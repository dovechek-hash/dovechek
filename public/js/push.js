// Native push bridge (Dec 23, 2026). Inside the Android app the local
// DovechekPush Capacitor plugin provides permission/token/tap events;
// @capacitor/push-notifications is also honoured if ever present. In a
// plain browser this module is a harmless no-op.
import { api } from './api.js?v=20261223s';
import { isAuthed } from './auth.js?v=20261223s';

let started = false;
let lastToken = '';

function plugin() {
  const plugins = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins) || {};
  return plugins.DovechekPush || null;
}
function capPushPlugin() {
  const plugins = (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins) || {};
  return plugins.PushNotifications || null;
}

async function registerToken(token) {
  if (!token || !isAuthed()) return;
  lastToken = token;
  try { await api('/api/push/register', { method: 'POST', body: { token, platform: 'android' } }); }
  catch { /* offline — next launch/refresh retries */ }
}
export async function unregisterPushToken() {
  if (!lastToken) return;
  try { await api('/api/push/unregister', { method: 'POST', body: { token: lastToken } }); } catch { /* ignore */ }
  lastToken = '';
}

function handleTap(data) {
  if (!data || typeof data !== 'object') return;
  const type = data.type || '';
  if (type === 'message' && data.conversationId) {
    location.hash = '#/messages/' + encodeURIComponent(data.conversationId);
  } else if (type === 'incoming_call' && data.callId) {
    // Call screen re-binds; the in-app incoming overlay/WS takes it from
    // there if the call is still ringing.
    location.hash = '#/call/' + encodeURIComponent(data.callId);
  } else if (type === 'missed_call') {
    location.hash = '#/messages/calls';
  } else if ((type === 'end_call' || type === 'call_end') && data.callId) {
    window.dispatchEvent(new CustomEvent('dovechek:call-end-requested', { detail: { callId: data.callId } }));
  }
}

export async function initPush() {
  if (started || !isAuthed()) return;
  const native = plugin();
  const cap = capPushPlugin();
  if (!native && !cap) return; // browser: nothing to do
  started = true;
  try {
    if (native) {
      if (native.addListener) {
        native.addListener('token', (e) => registerToken(e && e.token));
        native.addListener('notificationTap', (e) => handleTap(e));
        native.addListener('callEndRequested', (e) => handleTap({ type: 'end_call', callId: e && e.callId }));
      }
      const perm = native.requestPermission ? await native.requestPermission() : { granted: true };
      if (perm && perm.granted === false) return;
      if (native.getToken) {
        const t = await native.getToken();
        await registerToken(t && t.token);
      }
      if (native.getPendingTap) {
        const pending = await native.getPendingTap();
        if (pending && pending.type) handleTap(pending);
      }
    } else if (cap) {
      if (cap.addListener) {
        cap.addListener('registration', (e) => registerToken(e && e.value));
        cap.addListener('pushNotificationActionPerformed', (e) => {
          handleTap(e && e.notification && e.notification.data);
        });
      }
      const perm = cap.requestPermissions ? await cap.requestPermissions() : { receive: 'granted' };
      if (perm && perm.receive && perm.receive !== 'granted') return;
      if (cap.register) await cap.register();
    }
  } catch { /* push is best-effort; never break the app for it */ }
}

// Ongoing-call foreground-service notification (Android): started when a
// call connects, stopped when it ends. No-op in browser.
export function startOngoingCallNotification({ username, callId, kind, startedAt }) {
  const native = plugin();
  if (!native || !native.startOngoingCall) return;
  try {
    const r = native.startOngoingCall({
      username: username || '', callId: callId || '', kind: kind || 'audio',
      startedAt: startedAt || Date.now(),
    });
    if (r && r.catch) r.catch(() => {});
  } catch { /* ignore */ }
}
export function stopOngoingCallNotification() {
  const native = plugin();
  if (!native || !native.stopOngoingCall) return;
  try {
    const r = native.stopOngoingCall();
    if (r && r.catch) r.catch(() => {});
  } catch { /* ignore */ }
}
