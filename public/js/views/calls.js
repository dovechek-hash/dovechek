// Audio/video calls — WebRTC via /api/calls + WS signalling, polling fallback.
//
// GLOBAL CALL MANAGER: the active call (peer connection, local/remote streams,
// signalling, timer, mute/video/speaker state) lives in module-level state
// `S`, NOT in the call view. The call screen is just a UI bound to `S`.
// Navigating to news/messages/anywhere else therefore does NOT end the call:
// a persistent mini call bar (+ video PiP) is shown on every route, remote
// audio plays from an app-level <video> element that is never unmounted, and
// tapping the bar returns to the full call screen, which re-binds to the
// SAME peer connection (no duplicate PC, no re-dial).
// Contract rules honoured: queue ICE candidates arriving before the remote
// description is set; show "connected" ONLY on connectionstatechange === "connected".
import { api } from '../api.js?v=20261223s';
import { currentUser, friendlyError } from '../auth.js?v=20261223s';
import { onWsMessage, wsSend } from '../ws.js?v=20261223s';
import { toast } from '../app.js?v=20261223s';
import { startRingback, stopTones, unlockAudio } from '../ringtone.js?v=20261223s';
import { startOngoingCallNotification, stopOngoingCallNotification } from '../push.js?v=20261223s';

// ---- Global active-call state (survives route changes) ----
const S = {
  callId: null, active: false, ended: true, phase: 'idle', // ringing|connecting|connected|failed|ended
  pc: null, localStream: null, remoteStream: null,
  pollTimer: null, lastSeq: 0, remoteDescSet: false, queuedCandidates: [],
  offWs: null, meId: null, otherUsername: null, kind: 'audio', isCaller: false,
  muted: false, speakerOn: false, localVideoOn: false, remoteVideoActive: false,
  connectedAt: null, timerInt: null, renegotiating: false,
  statusText: '', statusCls: '', detailText: '',
  diag: null, showDiag: false,
};
function freshDiag() {
  return { host: 0, srflx: 0, relay: 0, prflx: 0, other: 0, turnUrls: 0, stunUrls: 0, iceErrors: 0, lastIceError: null, gatheringDone: false };
}
S.diag = freshDiag();

// ---- App-level persistent DOM: remote media + mini call bar ----
// Created once, appended to <body> (outside #app, which the router wipes on
// every navigation), so neither element is ever unmounted mid-call.
let remoteMedia = null, miniBar = null;
function ensurePersistentDom() {
  if (remoteMedia) return;
  remoteMedia = document.createElement('video');
  remoteMedia.id = 'global-remote-media';
  remoteMedia.autoplay = true; remoteMedia.playsInline = true;
  remoteMedia.setAttribute('playsinline', '');
  remoteMedia.className = 'call-pip hidden';
  remoteMedia.title = 'Return to call';
  remoteMedia.addEventListener('click', returnToCall);
  remoteMedia.removeAttribute('controls'); remoteMedia.controls = false;
  for (const ev of ['playing', 'loadedmetadata', 'resize', 'pause', 'waiting', 'emptied']) {
    remoteMedia.addEventListener(ev, () => { refreshRemoteVideo(); syncUi(); });
  }
  document.body.appendChild(remoteMedia);

  miniBar = document.createElement('div');
  miniBar.id = 'mini-call-bar';
  miniBar.className = 'mini-call-bar hidden';
  miniBar.innerHTML = `
    <button type="button" class="mini-call-main" id="mini-call-main" aria-label="Return to call">
      <span class="mini-call-dot" aria-hidden="true"></span>
      <span class="mini-call-text"><strong id="mini-call-name">DOVECHEK call</strong>
      <small id="mini-call-status">Calling…</small></span>
    </button>
    <button type="button" class="mini-call-btn" id="mini-mute-btn" aria-pressed="false" aria-label="Mute">🎤</button>
    <button type="button" class="mini-call-btn end" id="mini-end-btn" aria-label="End call">📞</button>`;
  document.body.appendChild(miniBar);
  miniBar.querySelector('#mini-call-main').addEventListener('click', returnToCall);
  miniBar.querySelector('#mini-mute-btn').addEventListener('click', (e) => { e.stopPropagation(); toggleMute(); });
  miniBar.querySelector('#mini-end-btn').addEventListener('click', async (e) => {
    e.stopPropagation();
    try { await api(`/api/calls/${encodeURIComponent(S.callId)}/end`, { method: 'POST' }); } catch { /* ignore */ }
    endCall('Call ended.');
  });
}

// Remote video is "active" ONLY when a live video track is delivering real
// frames. The media element's 'playing' event also fires for audio-only
// streams — trusting it showed an empty grey <video> with a giant native
// play button over the avatar on audio calls (Ancient, 2026-12-23).
function remoteVideoLive() {
  if (!remoteMedia || !S.remoteStream) return false;
  const track = S.remoteStream.getVideoTracks().find(
    t => t.readyState === 'live' && t.enabled && !t.muted);
  return !!track && remoteMedia.videoWidth > 0 && remoteMedia.videoHeight > 0;
}
function refreshRemoteVideo() {
  const live = remoteVideoLive();
  if (live !== S.remoteVideoActive) { S.remoteVideoActive = live; }
  return live;
}

function onCallRoute() {
  return S.callId && (location.hash || '').split('?')[0] === '#/call/' + S.callId;
}
function returnToCall() {
  if (S.callId) location.hash = '#/call/' + S.callId;
}

// Route changes must NEVER end the call. This listener is registered at
// module load — before the router's hashchange listener (app.js registers
// the router after imports) — so on leaving the call screen we can move the
// remote-media element out of #app into <body> before the router wipes #app.
window.addEventListener('hashchange', () => {
  if (!S.active) return;
  ensurePersistentDom();
  if (onCallRoute()) {
    miniBar.classList.add('hidden');
    remoteMedia.classList.add('hidden'); // renderCall re-parents it into the stage
  } else if (S.phase === 'failed') {
    cleanupCall(); // leaving a failed call screen dismisses it
  } else {
    // Park remote media at app level (audio keeps playing, video = PiP)
    // and show the mini bar over whatever page the user opened.
    remoteMedia.className = 'call-pip' + ((refreshRemoteVideo() && S.phase === 'connected') ? '' : ' hidden');
    document.body.appendChild(remoteMedia);
    if (S.remoteStream) { remoteMedia.srcObject = S.remoteStream; remoteMedia.play?.().catch(() => {}); }
    miniBar.classList.remove('hidden');
    syncUi();
  }
});

// End tapped on the Android ongoing-call notification.
window.addEventListener('dovechek:call-end-requested', async (e) => {
  const callId = e && e.detail && e.detail.callId;
  if (!S.active || (callId && callId !== S.callId)) return;
  try { await api(`/api/calls/${encodeURIComponent(S.callId)}/end`, { method: 'POST' }); } catch { /* ignore */ }
  endCall('Call ended.');
});

function setStatus(text, cls, detail) {
  S.statusText = text; S.statusCls = cls || '';
  if (detail !== undefined) S.detailText = detail;
  syncUi();
}
function elapsedText() {
  if (!S.connectedAt) return S.statusText;
  const s = Math.floor((Date.now() - S.connectedAt) / 1000);
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function startTimer() {
  if (!S.connectedAt) S.connectedAt = Date.now();
  // Android: ongoing-call notification over other apps while connected.
  startOngoingCallNotification({ username: S.otherUsername, callId: S.callId, kind: S.kind, startedAt: S.connectedAt });
  if (S.timerInt) return;
  S.timerInt = setInterval(syncUi, 1000);
}
function diagText() {
  const d = S.diag, network = d.host + d.srflx + d.prflx;
  return 'Diagnostics: relay candidates ' + d.relay +
    ' · network candidates ' + network + ' (host ' + d.host + ', srflx ' + d.srflx + ')' +
    ' · TURN servers in config: ' + d.turnUrls +
    ' · ICE: ' + (S.pc ? S.pc.iceConnectionState : 'unknown') +
    (d.iceErrors ? ' · ICE errors: ' + d.iceErrors + ' (last code ' + d.lastIceError + ')' : '') +
    (d.gatheringDone ? '' : ' · gathering incomplete');
}

// ---- UI sync: full call screen (if mounted) + mini bar ----
function syncUi() {
  ensurePersistentDom();
  const name = S.otherUsername ? '@' + S.otherUsername : 'DOVECHEK user';
  const status = S.phase === 'connected' ? elapsedText() : S.statusText;
  // Mini bar
  miniBar.querySelector('#mini-call-name').textContent = name;
  miniBar.querySelector('#mini-call-status').textContent =
    (S.phase === 'connected' ? 'On call · ' + status : status || 'Calling…');
  const mm = miniBar.querySelector('#mini-mute-btn');
  mm.classList.toggle('off', S.muted);
  mm.setAttribute('aria-pressed', String(S.muted));
  mm.textContent = S.muted ? '🔇' : '🎤';
  if (!S.active || onCallRoute() || S.phase === 'failed') miniBar.classList.add('hidden');
  else miniBar.classList.remove('hidden');
  // PiP visibility when away from the call screen
  if (!onCallRoute()) {
    remoteMedia.className = 'call-pip' + ((S.active && refreshRemoteVideo() && S.phase === 'connected') ? '' : ' hidden');
  }
  document.body.dataset.callActive = S.active && S.phase !== 'failed' ? '1' : '';
  // Full screen (only if currently mounted)
  const stage = document.getElementById('call-stage');
  if (!stage || !onCallRoute()) return;
  stage.querySelector('#call-hero-name').textContent = S.otherUsername ? name : 'DOVECHEK call';
  stage.querySelector('#call-avatar-initial').textContent = String(S.otherUsername || '?').charAt(0).toUpperCase();
  const st = stage.querySelector('#call-status');
  st.textContent = status; st.className = 'call-status' + (S.statusCls ? ' ' + S.statusCls : '');
  stage.querySelector('#call-detail').textContent = S.detailText || '';
  const dg = stage.querySelector('#call-diagnostics');
  if (S.showDiag) { dg.textContent = diagText(); dg.style.display = ''; } else dg.style.display = 'none';
  const showVideo = S.phase === 'connected' && refreshRemoteVideo();
  stage.querySelector('#call-videos').classList.toggle('hidden', !showVideo);
  stage.querySelector('#call-hero').classList.toggle('hidden', showVideo);
  const lv = stage.querySelector('#local-video');
  const localTrack = S.localStream?.getVideoTracks().find(t => t.readyState === 'live' && t.enabled && !t.muted);
  if (S.localVideoOn && S.localStream && lv.srcObject !== S.localStream) {
    lv.srcObject = S.localStream;
    lv.onloadedmetadata = () => syncUi();
  }
  if (S.localVideoOn && localTrack && lv.paused) lv.play?.().catch(() => {});
  lv.classList.toggle('hidden', !(S.localVideoOn && localTrack && lv.videoWidth > 0));
  const vb = stage.querySelector('#video-btn');
  vb.classList.toggle('off', !S.localVideoOn); vb.classList.toggle('on', S.localVideoOn);
  vb.setAttribute('aria-pressed', String(S.localVideoOn));
  const mb = stage.querySelector('#mute-btn');
  mb.classList.toggle('off', S.muted); mb.setAttribute('aria-pressed', String(S.muted));
  const sb = stage.querySelector('#speaker-btn');
  sb.classList.toggle('on', S.speakerOn); sb.setAttribute('aria-pressed', String(S.speakerOn));
}

function cleanupCall() {
  S.ended = true; S.active = false; S.phase = 'ended';
  stopOngoingCallNotification();
  stopTones();
  clearInterval(S.pollTimer); S.pollTimer = null;
  clearInterval(S.timerInt); S.timerInt = null; S.connectedAt = null;
  if (S.offWs) { S.offWs(); S.offWs = null; }
  if (S.localStream) { S.localStream.getTracks().forEach(t => t.stop()); S.localStream = null; }
  if (S.pc) { try { S.pc.close(); } catch { /* ignore */ } S.pc = null; }
  S.remoteStream = null; S.remoteDescSet = false; S.queuedCandidates = []; S.lastSeq = 0;
  S.muted = false; S.speakerOn = false; S.localVideoOn = false; S.remoteVideoActive = false;
  ensurePersistentDom();
  remoteMedia.srcObject = null;
  remoteMedia.className = 'call-pip hidden';
  document.body.appendChild(remoteMedia); // park at app level, never inside #app
  miniBar.classList.add('hidden');
  document.body.dataset.callActive = '';
}

function endCall(msg) {
  if (S.ended) return;
  const wasOnCallRoute = onCallRoute();
  cleanupCall();
  setStatus('Call ended', '', msg || '');
  toast(msg || 'Call ended.');
  if (wasOnCallRoute) {
    // replace, not push: Back must not re-enter the ended call screen
    setTimeout(() => { if ((location.hash || '').startsWith('#/call/')) location.replace(location.pathname + location.search + '#/messages'); }, 1200);
  }
  // If the user is reading news etc., do not yank them anywhere.
}

async function sendSignal(type, payload) {
  wsSend({ type: 'call_signal', callId: S.callId, signalType: type, payload });
  try { await api(`/api/calls/${encodeURIComponent(S.callId)}/signal`, { method: 'POST', body: { type, payload } }); } catch { /* WS may have delivered it */ }
}
async function flushQueuedCandidates() {
  if (!S.remoteDescSet || !S.pc) return;
  for (const c of S.queuedCandidates) {
    try { await S.pc.addIceCandidate(new RTCIceCandidate(c)); } catch (err) { console.warn('Queued ICE candidate rejected', err); }
  }
  S.queuedCandidates = [];
}
async function handleSignal(type, payload) {
  if (!S.pc || S.ended) return;
  try {
    if (type === 'offer' || type === 'answer') {
      await S.pc.setRemoteDescription(new RTCSessionDescription(payload));
      S.remoteDescSet = true;
      await flushQueuedCandidates();
      if (type === 'offer') {
        const answer = await S.pc.createAnswer();
        await S.pc.setLocalDescription(answer);
        await sendSignal('answer', answer);
      }
    } else if (type === 'candidate' || type === 'ice-candidate') {
      const cand = payload.candidate || payload;
      if (!cand) return;
      if (!S.remoteDescSet) { S.queuedCandidates.push(cand); return; }
      await S.pc.addIceCandidate(new RTCIceCandidate(cand));
    } else if (type === 'end' || type === 'decline') {
      endCall('The other person ended the call.');
    }
  } catch (err) { console.warn('Signal handling failed', err); }
}

function toggleMute() {
  if (!S.active) return;
  S.muted = !S.muted;
  S.localStream?.getAudioTracks().forEach(t => { t.enabled = !S.muted; });
  toast(S.muted ? 'Microphone muted.' : 'Microphone on.');
  syncUi();
}
async function toggleSpeaker() {
  if (!S.active) return;
  S.speakerOn = !S.speakerOn;
  ensurePersistentDom();
  let applied = false;
  try {
    if (typeof remoteMedia.setSinkId === 'function') {
      let deviceId = '';
      if (S.speakerOn && navigator.mediaDevices?.enumerateDevices) {
        const outs = (await navigator.mediaDevices.enumerDevices()).filter(d => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default');
        if (outs.length) deviceId = outs[0].deviceId;
      }
      await remoteMedia.setSinkId(deviceId);
      applied = true;
    }
  } catch { applied = false; }
  toast(S.speakerOn
    ? (applied ? 'Speaker on.' : 'Speaker on — if sound stays in the earpiece, your phone controls the route.')
    : 'Speaker off.');
  syncUi();
}
async function renegotiate() {
  if (!S.pc || S.renegotiating || S.pc.signalingState !== 'stable') return;
  S.renegotiating = true;
  try {
    const offer = await S.pc.createOffer();
    await S.pc.setLocalDescription(offer);
    await sendSignal('offer', offer);
  } catch (err) { console.warn('Renegotiation failed', err); }
  S.renegotiating = false;
}
async function toggleVideo() {
  if (!S.pc || S.ended) return;
  const existing = S.localStream?.getVideoTracks()[0];
  if (S.localVideoOn && existing) {
    existing.enabled = false; S.localVideoOn = false;
    toast('Camera off.'); syncUi(); return;
  }
  if (existing) {
    existing.enabled = true; S.localVideoOn = true;
    toast('Camera on.'); syncUi(); return;
  }
  try {
    const cam = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    const track = cam.getVideoTracks()[0];
    S.localStream.addTrack(track);
    S.pc.addTrack(track, S.localStream);
    S.localVideoOn = true; syncUi();
    await renegotiate();
    toast('Camera on.');
  } catch {
    toast('Camera blocked or unavailable — audio continues. Allow camera access and tap Video again.');
  }
}

// ---- Start a NEW call (only when no live call with this id exists) ----
async function startCall(callId) {
  ensurePersistentDom();
  S.callId = callId; S.active = true; S.ended = false; S.phase = 'connecting';
  S.diag = freshDiag(); S.showDiag = false;
  S.muted = false; S.speakerOn = false; S.localVideoOn = false; S.remoteVideoActive = false;
  S.connectedAt = null; S.lastSeq = 0; S.remoteDescSet = false; S.queuedCandidates = [];
  const me = currentUser() || {};
  S.meId = me.id;
  setStatus('Connecting…', '', 'Setting up a secure connection.');

  let call, iceServers;
  try {
    const callData = await api('/api/calls/' + encodeURIComponent(callId));
    call = callData.call || callData;
    const ice = await api('/api/calls/ice');
    iceServers = ice.iceServers || [{ urls: 'stun:stun.l.google.com:19302' }];
    for (const srv of iceServers) {
      for (const u of [].concat(srv.urls || [])) {
        if (/^turns?:/i.test(u)) S.diag.turnUrls += 1;
        else if (/^stuns?:/i.test(u)) S.diag.stunUrls += 1;
      }
    }
  } catch (err) {
    S.phase = 'failed';
    setStatus('Call unavailable', 'failed', friendlyError(err));
    return;
  }
  if (S.ended || S.callId !== callId) return; // ended/superseded while loading
  S.kind = call.kind || 'audio';
  S.isCaller = call.callerId === me.id || call.caller?.id === me.id;
  S.otherUsername = S.isCaller ? call.calleeUsername : call.callerUsername;
  syncUi();

  try {
    try {
      S.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: S.kind === 'video' });
    } catch (e) {
      if (S.kind !== 'video') throw e;
      S.localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      setTimeout(() => toast('Camera unavailable — continuing with audio only. Tap Video to try again.'), 600);
    }
    if (S.localStream.getVideoTracks().length) S.localVideoOn = true;
    syncUi();
  } catch {
    S.phase = 'failed';
    setStatus('Microphone unavailable', 'failed', 'Your browser blocked the microphone (or no microphone was found). Allow microphone access and try again — the call cannot start without it.');
    return;
  }
  if (S.ended || S.callId !== callId) { S.localStream?.getTracks().forEach(t => t.stop()); return; }

  S.pc = new RTCPeerConnection({ iceServers });
  const pc = S.pc;
  S.localStream.getTracks().forEach(t => pc.addTrack(t, S.localStream));
  pc.ontrack = (e) => {
    S.remoteStream = e.streams[0];
    ensurePersistentDom();
    remoteMedia.srcObject = S.remoteStream;
    remoteMedia.play?.().catch(() => {});
    if (e.track && e.track.kind === 'video') {
      // Track presence alone is not video: camera-off peers send muted/black
      // tracks. refreshRemoteVideo() requires live frames (videoWidth>0).
      for (const ev of ['unmute', 'mute', 'ended']) {
        e.track.addEventListener(ev, () => { refreshRemoteVideo(); syncUi(); });
      }
      refreshRemoteVideo();
    }
    syncUi();
  };
  pc.onicecandidate = (e) => {
    if (!e.candidate) { S.diag.gatheringDone = true; return; }
    const type = e.candidate.type || ((/ typ (\w+)/.exec(e.candidate.candidate || '') || [])[1]) || 'other';
    if (Object.prototype.hasOwnProperty.call(S.diag, type)) S.diag[type] += 1; else S.diag.other += 1;
    sendSignal('candidate', { candidate: e.candidate });
  };
  pc.onicecandidateerror = (e) => { S.diag.iceErrors += 1; S.diag.lastIceError = e.errorCode || 'unknown'; };
  pc.onconnectionstatechange = () => {
    if (S.pc !== pc) return;
    const s = pc.connectionState;
    if (s === 'connected') { stopTones(); S.phase = 'connected'; setStatus('Connected', 'connected', 'You are now connected. Speak normally.'); startTimer(); }
    else if (s === 'connecting') { if (S.phase !== 'ringing') S.phase = 'connecting'; setStatus(S.isCaller && !S.connectedAt ? 'Calling…' : 'Connecting…', '', S.isCaller ? 'Ringing — waiting for the other person to answer.' : 'Establishing a secure peer-to-peer connection.'); }
    else if (s === 'failed') { stopTones(); S.phase = 'failed'; S.showDiag = true; setStatus('Connection failed', 'failed', 'The call could not connect. This is often a network or firewall issue — try again, or switch to a different network. Your messages still work.'); }
    else if (s === 'disconnected') { setStatus('Connection lost', 'failed', 'The connection dropped. It will try to recover — if it does not, end the call and try again.'); }
    else if (s === 'closed') { if (!S.ended) endCall('Call ended.'); }
    syncUi();
  };
  pc.oniceconnectionstatechange = () => {
    if (S.pc === pc && pc.iceConnectionState === 'failed' && S.phase !== 'connected') {
      S.phase = 'failed'; S.showDiag = true;
      setStatus('Connection failed', 'failed', 'The call could not connect (network/firewall). Try again on a different network.');
    }
  };

  if (S.isCaller) {
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await sendSignal('offer', offer);
      unlockAudio();
      startRingback();
      S.phase = 'ringing';
      setStatus('Calling…', '', 'Ringing — waiting for the other person to answer.');
    } catch (err) {
      S.phase = 'failed';
      setStatus('Call failed', 'failed', 'The call could not be started. ' + friendlyError(err));
    }
  } else {
    setStatus('Waiting for the caller…', '', 'The caller is setting up the connection.');
  }

  // Signalling lives in the manager: WS + polling keep running on ANY route.
  S.offWs = onWsMessage((d) => {
    if (S.ended) return;
    if (d.type === 'call_signal' && d.signal && d.signal.callId === S.callId && d.signal.senderId !== S.meId) {
      handleSignal(d.signal.type, d.signal.payload);
    }
    if (d.type === 'call_update' && d.call && d.call.id === S.callId && ['ended', 'declined'].includes(d.call.status)) {
      endCall('The other person ended the call.');
    }
  });
  S.pollTimer = setInterval(async () => {
    if (S.ended || !S.active) { clearInterval(S.pollTimer); return; }
    try {
      const data = await api(`/api/calls/${encodeURIComponent(S.callId)}/signals?after=${S.lastSeq}`);
      for (const s of data.signals || []) {
        S.lastSeq = Math.max(S.lastSeq, s.seq ?? S.lastSeq + 1);
        if (s.senderId === S.meId) continue;
        await handleSignal(s.type, s.payload);
      }
    } catch { /* polling is best-effort; WS may still deliver */ }
  }, 2500);
  syncUi();
}

// ---- Call screen view: binds UI to the global manager, owns nothing ----
export async function renderCall(el, callId) {
  ensurePersistentDom();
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
    <p class="small muted" style="margin-top:12px">You can leave this screen to read news or check other features — the call stays connected and a call bar follows you. DOVECHEK does not record calls.</p>`;

  // Re-parent the app-level remote media into the stage (same element, same
  // stream — moving it does not restart the call). Local preview on top.
  const videosEl = el.querySelector('#call-videos');
  remoteMedia.removeAttribute('controls'); remoteMedia.controls = false;
  remoteMedia.className = 'call-remote-video';
  videosEl.insertBefore(remoteMedia, videosEl.firstChild);
  if (S.remoteStream) { remoteMedia.srcObject = S.remoteStream; remoteMedia.play?.().catch(() => {}); }

  el.querySelector('#mute-btn').addEventListener('click', toggleMute);
  el.querySelector('#speaker-btn').addEventListener('click', toggleSpeaker);
  el.querySelector('#video-btn').addEventListener('click', toggleVideo);
  el.querySelector('#end-btn').addEventListener('click', async () => {
    try { await api(`/api/calls/${encodeURIComponent(callId)}/end`, { method: 'POST' }); } catch { /* ignore */ }
    endCall('Call ended.');
  });

  if (S.active && S.callId === callId && !S.ended) {
    // Returning to a live call: re-bind only. No cleanup, no new PC.
    syncUi();
    return;
  }
  if (S.active && S.callId !== callId) {
    // Starting a different call ends the previous one first (server + local).
    const prev = S.callId;
    try { await api(`/api/calls/${encodeURIComponent(prev)}/end`, { method: 'POST' }); } catch { /* ignore */ }
    cleanupCall();
  }
  await startCall(callId);
  syncUi();
}

// Exposed for logic tests / debugging; not used by the UI.
export const __callManager = { S, cleanupCall, endCall, onCallRoute, remoteVideoLive, refreshRemoteVideo, ensurePersistentDom, get remoteMedia() { return remoteMedia; } };
