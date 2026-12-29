// DOVECHEK app bootstrap: top bar, alerts badge, incoming-call listener, toasts.
import { initRouter, navigate, route } from './router.js?v=20261229a';
import { currentUser, isAuthed, logout, refreshMe } from './auth.js?v=20261229a';
import { api } from './api.js?v=20261229a';
import { connectWs, disconnectWs, onWsMessage } from './ws.js?v=20261229a';
import { createInactivityWatcher } from './inactivity.js?v=20261229a';
import { startRingtone, stopTones } from './ringtone.js?v=20261229a';
import { initPush, unregisterPushToken } from './push.js?v=20261229a';

// Auto-logout after 30 minutes with no interaction (click, tap, keypress,
// scroll). Runs only while signed in; the auth listener below starts/stops it.
const inactivity = createInactivityWatcher({
  onTimeout: async () => {
    // A live call is genuine activity — never sign someone out mid-call.
    if (location.hash.startsWith('#/call/') || document.body?.dataset.callActive === '1') { inactivity.poke(); return; } // live call on ANY route (mini bar) is activity
    inactivity.stop();
    try { sessionStorage.setItem('dovechek_inactivity_logout', String(Date.now())); } catch { /* private mode */ }
    await logout(); // ends the session server-side too, then fires dovechek:auth
    toast('Signed out after a period of inactivity.');
    navigate('#/auth');
  },
});

export function toast(msg, ms = 3500) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add('hidden'), ms);
}

function syncTopbar() {
  const u = currentUser();
  const btn = document.getElementById('top-auth-btn');
  const chip = document.getElementById('top-user-chip');
  if (u) {
    btn.textContent = 'Sign out';
    btn.onclick = async () => { await unregisterPushToken(); await logout(); disconnectWs(); toast('Signed out.'); navigate('#/home'); };
    chip.textContent = u.name || u.email || 'Account';
    chip.classList.remove('hidden');
    chip.onclick = () => navigate('#/profile');
    chip.style.cursor = 'pointer';
  } else {
    btn.textContent = 'Sign in';
    btn.onclick = () => navigate('#/auth');
    chip.classList.add('hidden');
  }
}

async function refreshAlertsBadge() {
  const badge = document.getElementById('alerts-badge');
  if (!isAuthed()) { badge.classList.add('hidden'); return; }
  try {
    const data = await api('/api/alerts');
    const unread = (data.alerts || []).filter(a => !a.read).length;
    badge.textContent = String(unread);
    badge.classList.toggle('hidden', unread === 0);
  } catch { badge.classList.add('hidden'); }
  const missedBadge = document.getElementById('missed-calls-badge');
  if (missedBadge) {
    try {
      const h = await api('/api/calls/history?limit=1');
      const n = h.missedUnseen || 0;
      missedBadge.textContent = String(n);
      missedBadge.classList.toggle('hidden', n === 0);
    } catch { missedBadge.classList.add('hidden'); }
  }
}

// Incoming-call overlay: shown when WS (or polling) reports a ringing call for us.
let incomingCallId = null;
let incomingRingTimer = null;
function showIncomingCall(call) {
  incomingCallId = call.id;
  const box = document.getElementById('incoming-call');
  document.getElementById('incoming-title').textContent = (call.kind === 'video' ? 'Incoming video call…' : 'Incoming call…');
  const callerLabel = call.callerUsername ? '@' + call.callerUsername : 'a DOVECHEK user';
  document.getElementById('incoming-name').textContent = callerLabel;
  document.getElementById('incoming-sub').textContent = 'DOVECHEK ' + (call.kind === 'video' ? 'video' : 'audio') + ' call';
  document.getElementById('incoming-avatar').textContent = String(call.callerUsername || '?').charAt(0).toUpperCase();
  box.classList.remove('hidden');
  startRingtone(); // audible ring + vibration where supported
  clearTimeout(incomingRingTimer);
  incomingRingTimer = setTimeout(hideIncomingCall, 60000); // stop ringing after 60s unanswered
}
function hideIncomingCall() {
  incomingCallId = null;
  clearTimeout(incomingRingTimer);
  stopTones();
  document.getElementById('incoming-call').classList.add('hidden');
}

document.getElementById('incoming-accept').addEventListener('click', async () => {
  if (!incomingCallId) return;
  const id = incomingCallId; hideIncomingCall();
  try { await api(`/api/calls/${id}/accept`, { method: 'POST' }); } catch { /* call view will surface the state */ }
  navigate('#/call/' + id);
});
document.getElementById('incoming-decline').addEventListener('click', async () => {
  if (!incomingCallId) return;
  const id = incomingCallId; hideIncomingCall();
  try { await api(`/api/calls/${id}/decline`, { method: 'POST' }); } catch { /* ignore */ }
});

onWsMessage((data) => {
  // Backend event names (underscore): call_incoming, call_update, report_created,
  // report_verified. See server/src/ws.js and the route broadcasts.
  if (data.type === 'call_incoming' && data.call && data.call.status === 'ringing') {
    inactivity.poke(); // a ringing call is activity — don't time out while it rings
    showIncomingCall(data.call);
  }
  if (data.type === 'call_update' && data.call && ['ended', 'declined'].includes(data.call.status)) {
    hideIncomingCall();
  }
  if (data.type === 'report_created' || data.type === 'report_verified') {
    // Refresh the list views if the user is looking at one; other views reload on navigation.
    const h = (location.hash || '#/home').split('?')[0];
    if (h === '#/home' || h === '#/' || h === '#/map') route();
  }
  if (data.type === 'alert') { refreshAlertsBadge(); toast('New alert: ' + (data.alert?.message || data.alert?.title || 'update')); }
});

// Returning to the app is activity: in the Android WebView timers pause
// while backgrounded and would otherwise fire the instant the app reopens,
// signing out someone who was active when they left. Restart the clock on
// resume/focus instead.
document.addEventListener('visibilitychange', () => { if (!document.hidden) inactivity.poke(); });
window.addEventListener('pageshow', () => inactivity.poke());
window.addEventListener('focus', () => inactivity.poke());

// Inactivity window is tunable server-side (INACTIVITY_MINUTES env on
// Render, default 30). Fetch once at boot; failure keeps the 30-minute default.
fetch('/api/config').then(r => r.ok ? r.json() : null).then(cfg => {
  const mins = Number(cfg && cfg.inactivityMinutes);
  if (mins > 0) inactivity.setTimeoutMs(mins * 60 * 1000);
}).catch(() => { /* keep default */ });

window.addEventListener('dovechek:auth', () => {
  syncTopbar();
  if (isAuthed()) { connectWs(); refreshAlertsBadge(); inactivity.start(); initPush(); } else { disconnectWs(); refreshAlertsBadge(); inactivity.stop(); }
});

window.addEventListener('dovechek:alerts-read', refreshAlertsBadge);

initRouter();
syncTopbar();
if (isAuthed()) { refreshMe().then(syncTopbar); connectWs(); refreshAlertsBadge(); inactivity.start(); initPush(); }
