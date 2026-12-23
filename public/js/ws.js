// Shared WebSocket client for messages, call signalling and live updates.
// REST polling fallbacks exist in each view; the socket is best-effort.
import { getToken, API_BASE } from './api.js?v=20261223j';

let ws = null;
const listeners = new Set();
let reconnectTimer = null;

export function onWsMessage(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function wsUrl() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  if (API_BASE) { const u = new URL(API_BASE, location.href); return (u.protocol === 'https:' ? 'wss:' : 'ws:') + '//' + u.host + '/ws'; }
  return proto + '//' + location.host + '/ws';
}

export function connectWs() {
  const token = getToken();
  if (!token) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  try {
    ws = new WebSocket(wsUrl() + '?token=' + encodeURIComponent(token));
  } catch { return; }
  ws.onmessage = (ev) => {
    let data; try { data = JSON.parse(ev.data); } catch { return; }
    listeners.forEach(fn => { try { fn(data); } catch (e) { console.error(e); } });
  };
  ws.onclose = () => {
    ws = null;
    clearTimeout(reconnectTimer);
    if (getToken()) reconnectTimer = setTimeout(connectWs, 5000);
  };
  ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
}

export function wsSend(obj) {
  if (ws && ws.readyState === WebSocket.OPEN) { ws.send(JSON.stringify(obj)); return true; }
  return false;
}
export function wsConnected() { return !!(ws && ws.readyState === WebSocket.OPEN); }
export function disconnectWs() { clearTimeout(reconnectTimer); if (ws) { try { ws.close(); } catch { /* ignore */ } ws = null; } }
