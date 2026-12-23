// Audio/video call UI — WebRTC via /api/calls + WS signalling, polling fallback.
// Contract rules honoured: queue ICE candidates arriving before the remote
// description is set; show "connected" ONLY on connectionstatechange === "connected".
import { api, esc } from '../api.js?v=20261223e';
import { currentUser, friendlyError } from '../auth.js?v=20261223e';
import { onWsMessage, wsSend } from '../ws.js?v=20261223e';
import { toast } from '../app.js?v=20261223e';
import { startRingback, stopTones, unlockAudio } from '../ringtone.js?v=20261223e';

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
    <div class="call-stage" id="call-stage">
      <div class="call-top">
        <p class="call-hero-name" id="call-hero-name">DOVECHEK call</p>
        <p class="call-status" id="call-status">Connecting…</p>
      </div>
      <div class="call-centre">
        <div class="call-hero" id="call-hero">
          <div class="call-avatar" id="call-avatar"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" fill="currentColor"/><path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5z" fill="currentColor"/></svg><span id="call-avatar-initial">?</span></div>
        </div>
        <div class="call-videos hidden" id="call-videos">
          <video id="remote-video" class="call-remote-video" autoplay playsinline></video>
          <video id="local-video" class="call-local-video hidden" autoplay muted playsinline></video>
        </div>
      </div>
      <p class="small call-detail" id="call-detail">Setting up a secure connection.</p>
      <p class="small" id="call-diagnostics" style="display:none;color:#fbbf24;word-break:break-word"></p>
      <div class="call-controls" role="group" aria-label="Call controls">
        <div class="call-control"><button class="call-ctl-btn" type="button" id="speaker-btn" aria-pressed="false" aria-label="Speaker"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button><span>Speaker</span></div>
        <div class="call-control"><button class="call-ctl-btn off" type="button" id="video-btn" aria-pressed="false" aria-label="Video"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="7" width="12" height="10" rx="2" fill="currentColor"/><path d="M15 10.5 21 7v10l-6-3.5z" fill="currentColor"/></svg></button><span>Video</span></div>
        <div class="call-control"><button class="call-ctl-btn" type="button" id="mute-btn" aria-pressed="false" aria-label="Mute"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M6 11a6 6 0 0 0 12 0M12 17v4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button><span>Mute</span></div>
        <div class="call-control"><button class="call-ctl-btn end" type="button" id="end-btn" aria-label="End call"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15c-3.3 0-6.6-1.2-9-3.4L4.6 8c.5-.5 1.3-.5 1.8 0l1.7 1.7c.4.4.4 1.1 0 1.5l-.7.7a12.6 12.6 0 0 0 8.4 0l-.7-.7c-.4-.4-.4-1.1 0-1.5L16.8 8c.5-.5 1.3-.5 1.8 0l1.6 3.6C17.8 13.8 15.3 15 12 15z" fill="currentColor" transform="rotate(135 12 12)"/></svg></button><span>End</span></div>
      </div>
    </div>
    <p class="small muted" style="margin-top:12px">Your browser will ask for microphone (and camera for video) permission. DOVECHEK does not record calls.</p>`;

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
  let callKind = 'audio', isConnected = false, remoteVideoActive = false, localVideoOn = false;
  function updateVideoVisibility() {
    const showVideo = isConnected && remoteVideoActive;
    videosEl.classList.toggle('hidden', !showVideo);
    heroEl.classList.toggle('hidden', showVideo);
    localVideo.classList.toggle('hidden', !localVideoOn);
  }
  remoteVideo.addEventListener('playing', () => { remoteVideoActive = true; updateVideoVisibility(); });

  let connectedAt = null, timerInt = null;
  function startTimer() {
    if (timerInt) return;
    connectedAt = Date.now();
    const tick = () => {
      const s = Math.floor((Date.now() - connectedAt) / 1000);
      statusEl.textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    };
    tick(); timerInt = setInterval(tick, 1000);
  }
  function stopTimer() { clearInterval(timerInt); timerInt = null; connectedAt = null; }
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
  el.querySelector('#call-avatar-initial').textContent = String(otherUsername || '?').charAt(0).toUpperCase();

  // 2. Local media.
  try {
    try {
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: kind === 'video' });
    } catch (e) {
      if (kind !== 'video') throw e;
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      setTimeout(() => toast('Camera unavailable — continuing with audio only. Tap Video to try again.'), 600);
    }
    if (localStream.getVideoTracks().length) { localVideoOn = true; localVideo.srcObject = localStream; }
    const vb = el.querySelector('#video-btn'); vb.classList.toggle('off', !localVideoOn); vb.classList.toggle('on', localVideoOn); vb.setAttribute('aria-pressed', String(localVideoOn)); updateVideoVisibility();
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
      remoteVideoActive = !e.track.muted;
      e.track.addEventListener('unmute', () => { remoteVideoActive = true; updateVideoVisibility(); });
      e.track.addEventListener('mute', () => { remoteVideoActive = false; updateVideoVisibility(); });
      e.track.addEventListener('ended', () => { remoteVideoActive = false; updateVideoVisibility(); });
      updateVideoVisibility();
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
    if (s === 'connected') { stopTones(); isConnected = true; updateVideoVisibility(); setStatus('Connected', 'connected', 'You are now connected. Speak normally.'); startTimer(); }
    else if (s === 'connecting') { isConnected = false; updateVideoVisibility(); setStatus('Connecting…', '', 'Establishing a secure peer-to-peer connection.'); }
    else if (s === 'failed') { stopTones(); stopTimer(); isConnected = false; updateVideoVisibility(); setStatus('Connection failed', 'failed', 'The call could not connect. This is often a network or firewall issue — try again, or switch to a different network. Your messages still work.'); showDiagnostics(); }
    else if (s === 'disconnected') { isConnected = false; updateVideoVisibility(); setStatus('Connection lost', 'failed', 'The connection dropped. It will try to recover — if it does not, end the call and try again.'); }
    else if (s === 'closed') { stopTimer(); isConnected = false; updateVideoVisibility(); setStatus('Call ended', '', ''); }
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
  const muteBtn = el.querySelector('#mute-btn');
  muteBtn.addEventListener('click', () => {
    muted = !muted;
    localStream?.getAudioTracks().forEach(t => { t.enabled = !muted; });
    muteBtn.classList.toggle('off', muted);
    muteBtn.setAttribute('aria-pressed', String(muted));
    toast(muted ? 'Microphone muted.' : 'Microphone on.');
  });

  let speakerOn = false;
  const speakerBtn = el.querySelector('#speaker-btn');
  speakerBtn.addEventListener('click', async () => {
    speakerOn = !speakerOn;
    speakerBtn.classList.toggle('on', speakerOn);
    speakerBtn.setAttribute('aria-pressed', String(speakerOn));
    let applied = false;
    try {
      if (typeof remoteVideo.setSinkId === 'function') {
        let deviceId = '';
        if (speakerOn && navigator.mediaDevices?.enumerateDevices) {
          const outs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default');
          if (outs.length) deviceId = outs[0].deviceId;
        }
        await remoteVideo.setSinkId(deviceId);
        applied = true;
      }
    } catch { applied = false; }
    toast(speakerOn
      ? (applied ? 'Speaker on.' : 'Speaker on — if sound stays in the earpiece, your phone controls the route.')
      : 'Speaker off.');
  });

  const videoBtn = el.querySelector('#video-btn');
  function syncVideoBtn() {
    videoBtn.classList.toggle('off', !localVideoOn);
    videoBtn.classList.toggle('on', localVideoOn);
    videoBtn.setAttribute('aria-pressed', String(localVideoOn));
    updateVideoVisibility();
  }
  let renegotiating = false;
  async function renegotiate() {
    if (!pc || renegotiating || pc.signalingState !== 'stable') return;
    renegotiating = true;
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal('offer', offer);
    } catch (err) { console.warn('Renegotiation failed', err); }
    renegotiating = false;
  }
  videoBtn.addEventListener('click', async () => {
    if (!pc || callEnded) return;
    const existing = localStream?.getVideoTracks()[0];
    if (localVideoOn && existing) {
      existing.enabled = false;
      localVideoOn = false; syncVideoBtn();
      toast('Camera off.');
      return;
    }
    if (existing) {
      existing.enabled = true;
      localVideoOn = true; localVideo.srcObject = localStream; syncVideoBtn();
      toast('Camera on.');
      return;
    }
    // Audio call -> add camera and renegotiate over existing signalling.
    try {
      const cam = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      const track = cam.getVideoTracks()[0];
      localStream.addTrack(track);
      pc.addTrack(track, localStream);
      localVideoOn = true; localVideo.srcObject = localStream; syncVideoBtn();
      await renegotiate();
      toast('Camera on.');
    } catch {
      toast('Camera blocked or unavailable — audio continues. Allow camera access and tap Video again.');
    }
  });

  async function endCall(msg) {
    if (callEnded) return;
    stopTimer(); cleanupCall(); off();
    isConnected = false; remoteVideoActive = false; updateVideoVisibility();
    setStatus('Call ended', '', msg || '');
    toast(msg || 'Call ended.');
    setTimeout(() => { if (document.body.contains(el)) location.replace(location.pathname + location.search + '#/messages'); }, 1200); // replace, not push: Back must not re-enter the ended call screen
  }
  el.querySelector('#end-btn').addEventListener('click', async () => {
    try { await api(`/api/calls/${encodeURIComponent(callId)}/end`, { method: 'POST' }); } catch { /* ignore */ }
    endCall('Call ended.');
  });
}
