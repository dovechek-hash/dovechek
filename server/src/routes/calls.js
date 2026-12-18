'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, usernameFor } = require('../db');
const { requireAuth } = require('../auth');
const router = express.Router();

// TURN relay: your own private Metered relay when TURN_USERNAME and
// TURN_CREDENTIAL are set (Render Environment — never commit the credential),
// otherwise the public Open Relay servers. TURN_URLS is optional
// (comma-separated); it defaults to Metered's global relay.
const METERED_TURN_URLS = [
  'turn:global.relay.metered.ca:80',
  'turn:global.relay.metered.ca:80?transport=tcp',
  'turn:global.relay.metered.ca:443',
  'turns:global.relay.metered.ca:443',
  'turns:global.relay.metered.ca:443?transport=tcp',
];

function buildIceServers() {
  const username = (process.env.TURN_USERNAME || '').trim();
  const credential = (process.env.TURN_CREDENTIAL || '').trim();
  if (username && credential) {
    const urls = (process.env.TURN_URLS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const turnUrls = urls.length ? urls : METERED_TURN_URLS;
    return [
      { urls: 'stun:stun.relay.metered.ca:80' },
      ...turnUrls.map((u) => ({ urls: u, username, credential })),
    ];
  }
  return [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'turn:openrelay.metered.ca:80', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turn:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
    { urls: 'turns:openrelay.metered.ca:443', username: 'openrelayproject', credential: 'openrelayproject' },
  ];
}

// Diagnostics logging: presence + lengths of the TURN env vars and the TURN
// hostnames handed out — never the username/credential values themselves.
function turnHostnames(servers) {
  const hosts = new Set();
  for (const srv of servers) {
    for (const u of [].concat(srv.urls || [])) {
      const m = /^turns?:([^:?/]+)/i.exec(String(u));
      if (m) hosts.add(m[1]);
    }
  }
  return [...hosts];
}
function logIceConfig(context, servers) {
  const username = (process.env.TURN_USERNAME || '').trim();
  const credential = (process.env.TURN_CREDENTIAL || '').trim();
  const privateRelay = Boolean(username && credential);
  console.log('[calls] ICE config (' + context + '): private relay ' + (privateRelay ? 'ON' : 'OFF (public Open Relay fallback)') +
    ' | TURN_USERNAME ' + (username ? 'present, length ' + username.length : 'MISSING') +
    ' | TURN_CREDENTIAL ' + (credential ? 'present, length ' + credential.length : 'MISSING') +
    ' | TURN hostnames: ' + (turnHostnames(servers).join(', ') || 'none'));
}
logIceConfig('startup', buildIceServers());

function callView(c) {
  return { id: c.id, callerId: c.caller_id, callerUsername: usernameFor(c.caller_id), calleeId: c.callee_id, calleeUsername: usernameFor(c.callee_id), kind: c.kind, status: c.status, createdAt: c.created_at, updatedAt: c.updated_at };
}
function getCall(req, res) {
  const c = db.prepare('SELECT * FROM calls WHERE id=?').get(req.params.id);
  if (!c) { res.status(404).json({ error: 'not_found' }); return null; }
  if (c.caller_id !== req.user.id && c.callee_id !== req.user.id) { res.status(403).json({ error: 'forbidden' }); return null; }
  return c;
}

router.get('/calls/ice', requireAuth, (req, res) => {
  const iceServers = buildIceServers(); // per request, so the log reflects current env
  logIceConfig('GET /calls/ice', iceServers);
  res.json({ iceServers });
});

router.post('/calls', requireAuth, (req, res) => {
  const { calleeId, kind } = req.body || {};
  if (!calleeId || calleeId === req.user.id) return res.status(400).json({ error: 'invalid_user' });
  if (kind && !['audio', 'video'].includes(kind)) return res.status(400).json({ error: 'invalid_kind' });
  const callee = db.prepare('SELECT * FROM users WHERE id=?').get(calleeId);
  if (!callee) return res.status(404).json({ error: 'not_found' });
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO calls (id,caller_id,callee_id,kind,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, req.user.id, calleeId, kind || 'audio', 'ringing', now, now);
  const call = callView(db.prepare('SELECT * FROM calls WHERE id=?').get(id));
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'call_incoming', call });
  res.status(201).json({ call });
});

router.get('/calls/:id', requireAuth, (req, res) => {
  const c = getCall(req, res); if (!c) return;
  res.json({ call: callView(c) });
});

function transition(req, res, to, allowedFrom) {
  const c = getCall(req, res); if (!c) return;
  if (!allowedFrom.includes(c.status)) return res.status(400).json({ error: 'invalid_state', detail: `Call is ${c.status}` });
  db.prepare('UPDATE calls SET status=?, updated_at=? WHERE id=?').run(to, new Date().toISOString(), c.id);
  const call = callView(db.prepare('SELECT * FROM calls WHERE id=?').get(c.id));
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'call_update', call });
  res.json({ call });
}
router.post('/calls/:id/accept', requireAuth, (req, res) => transition(req, res, 'active', ['ringing']));
router.post('/calls/:id/decline', requireAuth, (req, res) => transition(req, res, 'declined', ['ringing']));
router.post('/calls/:id/end', requireAuth, (req, res) => transition(req, res, 'ended', ['ringing', 'active']));

router.post('/calls/:id/signal', requireAuth, (req, res) => {
  const c = getCall(req, res); if (!c) return;
  if (!['ringing', 'active'].includes(c.status)) return res.status(400).json({ error: 'invalid_state' });
  const { type, payload } = req.body || {};
  if (!type) return res.status(400).json({ error: 'missing_fields', detail: 'type is required' });
  const now = new Date().toISOString();
  const info = db.prepare('INSERT INTO call_signals (call_id,sender_id,type,payload,created_at) VALUES (?,?,?,?,?)')
    .run(c.id, req.user.id, String(type), JSON.stringify(payload ?? {}), now);
  const signal = { seq: info.lastInsertRowid, callId: c.id, senderId: req.user.id, type: String(type), payload: payload ?? {}, createdAt: now };
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'call_signal', signal });
  res.status(201).json({ signal });
});

router.get('/calls/:id/signals', requireAuth, (req, res) => {
  const c = getCall(req, res); if (!c) return;
  const after = parseInt(req.query.after || '0', 10) || 0;
  const rows = db.prepare('SELECT * FROM call_signals WHERE call_id=? AND id>? ORDER BY id LIMIT 100').all(c.id, after);
  res.json({ signals: rows.map(s => ({ seq: s.id, callId: s.call_id, senderId: s.sender_id, type: s.type, payload: JSON.parse(s.payload || '{}'), createdAt: s.created_at })) });
});

module.exports = router;
