// Audio/video call UI — WebRTC via /api/calls + WS signalling, polling fallback.
// Contract rules honoured: queue ICE candidates arriving before the remote
// description is set; show "connected" ONLY on connectionstatechange === "connected".
import { api, esc } from '../api.js?v=20261218';
import { currentUser, friendlyError } from '../auth.js?v=20261218';
import { onWsMessage, wsSend } from '../ws.js?v=20261218';
import { toast } from '../app.js?v=20261218';
import { startRingback, stopTones, unlockAudio } from '../ringtone.js?v=20261218';

let pc = null, localStream = null, pollTimer = null, lastSeq = 0, remoteDescSet = false;
let queuedCandidates = [];
let callEnded = false;

function cleanupCall() {
  callEnded = true;
  stopTones();
  clearInterval(pollTimer);
  if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
  if (pc) { try { pc.close(); } catch { /* ignore */ } pc = null; }
  remoteDescSet = false; queuedCandidates = []; lastSeq = 0;
}

export async function renderCall(el, callId) {
  cleanupCall();
  callEnded = false;
  const me = currentUser() || {};
  el.innerHTML = `
    <div class="page-head"><h1>Call</h1><p>Audio and video calls are peer-to-peer. If the connection cannot be established, you will see a plain-language explanation — not a silent failure.</p></div>
    <div class="call-stage">
      <div class="call-hero" id="call-hero">
        <div class="incoming-avatar-wrap"><span class="incoming-pulse"></span><span class="incoming-pulse delay"></span><div class="incoming-avatar" id="call-avatar">?</div></div>
        <p class="call-hero-name" id="call-hero-name">DOVECHEK call</p>
      </div>
      <div class="call-videos hidden" id="call-videos">
        <video id="remote-video" class="call-remote-video" autoplay playsinline></video>
        <video id="local-video" class="call-local-video" autoplay muted playsinline></video>
      </div>
      <p class="call-status" id="call-status">Connecting…</p>
      <p class="small" id="call-detail" style="color:#c7d3e4">Setting up a secure connection.</p>
      <p class="small" id="call-diagnostics" style="display:none;color:#fbbf24;word-break:break-word"></p>
      <div class="call-controls">
        <button class="btn btn-navy" type="button" id="mute-btn" title="Mute microphone">🎙️</button>
        <button class="btn btn-danger" type="button" id="end-btn" title="End call">✕</button>
      </div>
    </div>
    <p class="small muted" style="margin-top:12px">Your browser will ask for microphone (and camera for video calls) permission. DOVECHEK does not record calls.</p>`;

  const statusEl = el.querySelector('#call-status');
  const detailEl = el.querySelector('#call-detail');
  const diagEl = el.querySelector('#call-diagnostics');
  // Diagnostics (counts only — never credentials, IPs or candidate strings):
  // how many local ICE candidates of each type were gathered, how many TURN
  // URLs the server handed us, and ICE errors. Shown only if the call fails,
  // so a screenshot of the failure screen tells us why.
  const diag = { host: 0, srflx: 0, relay: 0, prflx: 0, other: 0, turnUrls: 0, stunUrls: 0, iceErrors: 0, lastIceError: null, gatheringDone: false };
  function showDiagnostics() {
    if (!diagEl) return;
    const network = diag.host + diag.srflx + diag.prflx;
    const iceState = pc ? pc.iceConnectionState : 'unknown';
    diagEl.textContent = 'Diagnostics: relay candidates ' + diag.relay +
      ' \u00b7 network candidates ' + network + ' (host ' + diag.host + ', srflx ' + diag.srflx + ')' +
      ' \u00b7 TURN servers in config: ' + diag.turnUrls +
      ' \u00b7 ICE: ' + iceState +
      (diag.iceErrors ? ' \u00b7 ICE errors: ' + diag.iceErrors + ' (last code ' + diag.lastIceError + ')' : '') +
      (diag.gatheringDone ? '' : ' \u00b7 gathering incomplete');
    diagEl.style.display = '';
  }
  const localVideo = el.querySelector('#local-video');
  const remoteVideo = el.querySelector('#remote-video');
  const videosEl = el.querySelector('#call-videos');
  const heroEl = el.querySelector('#call-hero');
  // Video area appears ONLY for a connected video call with a live remote
  // stream. Ringing/connecting and audio-only calls show the hero alone —
  // never an empty <video> (which Android renders as a grey play placeholder).
  let callKind = 'audio', isConnected = false, remoteVideoActive = false;
  function updateVideoVisibility() {
    const showVideo = callKind === 'video' && isConnected && remoteVideoActive;
    videosEl.classList.toggle('hidden', !showVideo);
    heroEl.classList.toggle('hidden', showVideo);
    heroEl.classList.toggle('connected', isConnected && !showVideo);
  }
  remoteVideo.addEventListener('playing', () => { remoteVideoActive = true; updateVideoVisibility(); });

  function setStatus(text, cls, detail) {
    statusEl.textContent = text;
    statusEl.className = 'call-status' + (cls ? ' ' + cls : '');
    if (detail) detailEl.textContent = detail;
  }

  // 1. Load call state + ICE servers.
  let call, iceServers;
  try {
    const callData = await api('/api/calls/' + encodeURIComponent(callId));
    call = callData.call || callData;
    const ice = await api('/api/calls/ice');
    iceServers = ice.iceServers || [{ urls: 'stun:stun.l.google.com:19302' }];
    for (const srv of iceServers) {
      for (const u of [].concat(srv.urls || [])) {
        if (/^turns?:/i.test(u)) diag.turnUrls += 1;
        else if (/^stuns?:/i.test(u)) diag.stunUrls += 1;
      }
    }
  } catch (err) {
    setStatus('Call unavailable', 'failed', friendlyError(err));
    return;
  }
  const kind = call.kind || 'audio';
  callKind = kind;
  updateVideoVisibility();
  const isCaller = call.callerId === me.id || call.caller?.id === me.id;
  const otherUsername = isCaller ? call.calleeUsername : call.callerUsername;
  el.querySelector('#call-hero-name').textContent = otherUsername ? '@' + otherUsername : 'DOVECHEK user';
  el.querySelector('#call-avatar').textContent = String(otherUsername || '?').charAt(0).toUpperCase();

  // 2. Local media.
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' });
    if (kind === 'video') localVideo.srcObject = localStream;
  } catch {
    setStatus('Microphone unavailable', 'failed', 'Your browser blocked the microphone (or no microphone was found). Allow microphone access and try again — the call cannot start without it.');
    return;
  }

  // 3. Peer connection.
  pc = new RTCPeerConnection({ iceServers });
  localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
  pc.ontrack = (e) => {
    remoteVideo.srcObject = e.streams[0];
    remoteVideo.play?.().catch(() => { /* autoplay of remote media is allowed once call UI is open */ });
    if (e.track && e.track.kind === 'video') {
      e.track.addEventListener('unmute', () => { remoteVideoActive = true; updateVideoVisibility(); });
    }
  };

  async function flushQueuedCandidates() {
    if (!remoteDescSet) return;
    for (const c of queuedCandidates) {
      try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch (err) { console.warn('Queued ICE candidate rejected', err); }
    }
    queuedCandidates = [];
  }
  async function handleSignal(type, payload) {
    if (!pc || callEnded) return;
    try {
      if (type === 'offer' || type === 'answer') {
        await pc.setRemoteDescription(new RTCSessionDescription(payload));
        remoteDescSet = true;
        await flushQueuedCandidates();
        if (type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal('answer', answer);
        }
      } else if (type === 'candidate' || type === 'ice-candidate') {
        const cand = payload.candidate || payload;
        if (!cand) return;
        if (!remoteDescSet) { queuedCandidates.push(cand); return; } // queue until remote description is set
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } else if (type === 'end' || type === 'decline') {
        endCall('The other person ended the call.');
      }
    } catch (err) { console.warn('Signal handling failed', err); }
  }
  async function sendSignal(type, payload) {
    // The server's WS endpoint is receive-only (no inbound message handler);
    // REST POST is the delivery path, and the server then broadcasts call_signal.
    wsSend({ type: 'call_signal', callId, signalType: type, payload });
    try { await api(`/api/calls/${encodeURIComponent(callId)}/signal`, { method: 'POST', body: { type, payload } }); } catch { /* WS may have delivered it */ }
  }
  pc.onicecandidate = (e) => {
    if (!e.candidate) { diag.gatheringDone = true; return; }
    const type = e.candidate.type || ((/ typ (\w+)/.exec(e.candidate.candidate || '') || [])[1]) || 'other';
    if (Object.prototype.hasOwnProperty.call(diag, type)) diag[type] += 1; else diag.other += 1;
    sendSignal('candidate', { candidate: e.candidate });
  };
  pc.onicecandidateerror = (e) => { diag.iceErrors += 1; diag.lastIceError = e.errorCode || 'unknown'; };
  pc.onconnectionstatechange = () => {
    if (!pc) return;
    const s = pc.connectionState;
    if (s === 'connected') { stopTones(); isConnected = true; updateVideoVisibility(); setStatus('Connected', 'connected', 'You are now connected. Speak normally.'); }
    else if (s === 'connecting') { isConnected = false; updateVideoVisibility(); setStatus('Connecting…', '', 'Establishing a secure peer-to-peer connection.'); }
    else if (s === 'failed') { stopTones(); isConnected = false; updateVideoVisibility(); setStatus('Connection failed', 'failed', 'The call could not connect. This is often a network or firewall issue — try again, or switch to a different network. Your messages still work.'); showDiagnostics(); }
    else if (s === 'disconnected') { isConnected = false; updateVideoVisibility(); setStatus('Connection lost', 'failed', 'The connection dropped. It will try to recover — if it does not, end the call and try again.'); }
    else if (s === 'closed') { isConnected = false; updateVideoVisibility(); setStatus('Call ended', '', ''); }
  };
  pc.oniceconnectionstatechange = () => {
    if (pc && pc.iceConnectionState === 'failed') { setStatus('Connection failed', 'failed', 'The call could not connect (network/firewall). Try again on a different network.'); showDiagnostics(); }
  };

  // 4. Caller creates the offer; callee answers when the offer arrives.
  if (isCaller) {
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal('offer', offer);
      unlockAudio();
      startRingback(); // caller hears ringing while waiting
      setStatus('Calling…', '', 'Ringing — waiting for the other person to answer.');
    } catch (err) {
      setStatus('Call failed', 'failed', 'The call could not be started. ' + friendlyError(err));
    }
  } else {
    setStatus('Waiting for the caller…', '', 'The caller is setting up the connection.');
  }

  // 5. Signalling: WS first, polling fallback.
  // Backend broadcasts {type:'call_signal', signal:{seq, callId, senderId, type, payload}}
  // and {type:'call_update', call:{id, status, ...}} to both participants — so ignore
  // our own echoed signals (senderId === me.id) in both paths.
  const off = onWsMessage((d) => {
    if (d.type === 'call_signal' && d.signal && d.signal.callId === callId && d.signal.senderId !== me.id) {
      handleSignal(d.signal.type, d.signal.payload);
    }
    if (d.type === 'call_update' && d.call && d.call.id === callId && ['ended', 'declined'].includes(d.call.status)) {
      endCall('The other person ended the call.');
    }
  });
  pollTimer = setInterval(async () => {
    if (callEnded || !document.body.contains(el)) { clearInterval(pollTimer); off(); return; }
    try {
      const data = await api(`/api/calls/${encodeURIComponent(callId)}/signals?after=${lastSeq}`);
      for (const s of data.signals || []) {
        lastSeq = Math.max(lastSeq, s.seq ?? lastSeq + 1);
        if (s.senderId === me.id) continue;
        await handleSignal(s.type, s.payload);
      }
    } catch { /* polling is best-effort; WS may still deliver */ }
  }, 2500);

  let muted = false;
  el.querySelector('#mute-btn').addEventListener('click', (e) => {
    muted = !muted;
    localStream?.getAudioTracks().forEach(t => { t.enabled = !muted; });
    e.currentTarget.textContent = muted ? '🔇' : '🎙️';
    toast(muted ? 'Microphone muted.' : 'Microphone on.');
  });

  async function endCall(msg) {
    if (callEnded) return;
    cleanupCall(); off();
    isConnected = false; remoteVideoActive = false; updateVideoVisibility();
    setStatus('Call ended', '', msg || '');
    toast(msg || 'Call ended.');
    setTimeout(() => { if (document.body.contains(el)) location.hash = '#/messages'; }, 1200);
  }
  el.querySelector('#end-btn').addEventListener('click', async () => {
    try { await api(`/api/calls/${encodeURIComponent(callId)}/end`, { method: 'POST' }); } catch { /* ignore */ }
    endCall('Call ended.');
  });
}
