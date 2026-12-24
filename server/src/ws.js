'use strict';
// WebSocket at /ws — Bearer token auth (query ?token= or Authorization header).
// Broadcasts: messages, call signals/updates, live updates, report events.
const { WebSocketServer } = require('ws');
const { lookupUserByToken } = require('./auth');
const { db } = require('./db');

const clients = new Map(); // userId -> Set<ws>

function attach(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536 });
  server.on('upgrade', (req, socket, head) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { socket.destroy(); return; }
    if (url.pathname !== '/ws') { socket.destroy(); return; }
    const origin = String(req.headers.origin || '');
    const allowedOrigin = !origin || /^https:\/\/(www\.)?dovechek\.com$/.test(origin)
      || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
      || origin === 'capacitor://localhost' || origin === 'https://localhost';
    if (!allowedOrigin) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    const token = url.searchParams.get('token') || (req.headers.authorization || '').replace(/^Bearer /i, '');
    const user = lookupUserByToken(token);
    if (!user) { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
    if ((clients.get(user.id)?.size || 0) >= 5) { socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.userId = user.id; ws.isAlive = true; ws.msgCount = 0; ws.msgWindow = Date.now();
      ws.on('pong', () => { ws.isAlive = true; });
      ws.on('message', () => { const now=Date.now(); if(now-ws.msgWindow>60000){ws.msgWindow=now;ws.msgCount=0;} if(++ws.msgCount>120) ws.close(1008,'rate limit'); });
      if (!clients.has(user.id)) clients.set(user.id, new Set());
      clients.get(user.id).add(ws);
      ws.send(JSON.stringify({ type: 'connected', userId: user.id }));
      ws.on('close', () => { const s = clients.get(user.id); if (s) { s.delete(ws); if (!s.size) clients.delete(user.id); } });
      ws.on('error', () => {});
    });
  });

  function sendTo(userId, payload) {
    const set = clients.get(userId);
    if (!set) return;
    const data = JSON.stringify(payload);
    for (const ws of set) if (ws.readyState === 1) ws.send(data);
  }
  function broadcastAll(payload) {
    const data = JSON.stringify(payload);
    for (const set of clients.values()) for (const ws of set) if (ws.readyState === 1) ws.send(data);
  }

  // Global broadcast hook used by REST routes.
  // payload.type decides routing: message/call_* go to the relevant participants,
  // live/report events go to everyone connected.
  global.__dovechekBroadcast = (payload, conversationId) => {
    try {
      if ((payload.type === 'message' || payload.type === 'messages_read') && conversationId) {
        const parts = db.prepare('SELECT user_id FROM conversation_participants WHERE conversation_id=?').all(conversationId);
        for (const p of parts) sendTo(p.user_id, payload);
        return;
      }
      if (payload.type === 'call_incoming' && payload.call) { sendTo(payload.call.calleeId, payload); return; }
      if ((payload.type === 'call_update' || payload.type === 'call_signal') && (payload.call || payload.signal)) {
        const call = payload.call || db.prepare('SELECT * FROM calls WHERE id=?').get(payload.signal.callId);
        // call_update carries a callView ({callerId/calleeId}); call_signal falls
        // back to the DB row ({caller_id/callee_id}). Accept both shapes.
        if (call) { sendTo(call.caller_id || call.callerId, payload); sendTo(call.callee_id || call.calleeId, payload); }
        return;
      }
      broadcastAll(payload);
    } catch (e) { console.error('[ws] broadcast error:', e.message); }
  };
  const heartbeat = setInterval(() => {
    for (const set of clients.values()) for (const ws of set) {
      if (!ws.isAlive) { try { ws.terminate(); } catch {} continue; }
      ws.isAlive = false; try { ws.ping(); } catch {}
    }
  }, 30000);
  if (heartbeat.unref) heartbeat.unref();
  return wss;
}
module.exports = { attach };
