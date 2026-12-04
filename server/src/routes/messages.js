'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, publicUser } = require('../db');
const { requireAuth, requireNotRestricted } = require('../auth');
const router = express.Router();

function isMember(conversationId, userId) {
  return !!db.prepare('SELECT 1 FROM conversation_participants WHERE conversation_id=? AND user_id=?').get(conversationId, userId);
}
function convoView(c, meId) {
  const other = db.prepare(`SELECT u.* FROM conversation_participants p JOIN users u ON u.id=p.user_id
    WHERE p.conversation_id=? AND p.user_id<>? LIMIT 1`).get(c.id, meId);
  const last = db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT 1').get(c.id);
  return { id: c.id, otherUser: other ? publicUser(other) : null,
    lastMessage: last ? { id: last.id, text: last.text, senderId: last.sender_id, createdAt: last.created_at } : null,
    updatedAt: c.updated_at };
}

router.get('/conversations', requireAuth, (req, res) => {
  const rows = db.prepare(`SELECT c.* FROM conversations c JOIN conversation_participants p ON p.conversation_id=c.id
    WHERE p.user_id=? ORDER BY c.updated_at DESC`).all(req.user.id);
  res.json({ conversations: rows.map(c => convoView(c, req.user.id)) });
});

router.post('/conversations', requireAuth, requireNotRestricted, (req, res) => {
  const { userId } = req.body || {};
  if (!userId || userId === req.user.id) return res.status(400).json({ error: 'invalid_user' });
  const other = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  if (!other) return res.status(404).json({ error: 'not_found' });
  // Idempotent: reuse an existing 1:1 conversation.
  const existing = db.prepare(`SELECT c.id FROM conversations c
    JOIN conversation_participants p1 ON p1.conversation_id=c.id AND p1.user_id=?
    JOIN conversation_participants p2 ON p2.conversation_id=c.id AND p2.user_id=?
    LIMIT 1`).get(req.user.id, userId);
  if (existing) return res.json({ conversation: convoView(db.prepare('SELECT * FROM conversations WHERE id=?').get(existing.id), req.user.id) });
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO conversations (id,created_at,updated_at) VALUES (?,?,?)').run(id, now, now);
  db.prepare('INSERT INTO conversation_participants (conversation_id,user_id) VALUES (?,?)').run(id, req.user.id);
  db.prepare('INSERT INTO conversation_participants (conversation_id,user_id) VALUES (?,?)').run(id, userId);
  res.json({ conversation: convoView(db.prepare('SELECT * FROM conversations WHERE id=?').get(id), req.user.id) });
});

router.get('/conversations/:id/messages', requireAuth, (req, res) => {
  if (!isMember(req.params.id, req.user.id)) return res.status(403).json({ error: 'forbidden' });
  const limit = Math.min(Math.max(parseInt(req.query.limit || '50', 10) || 50, 1), 100);
  let rows;
  if (req.query.before) {
    rows = db.prepare('SELECT * FROM messages WHERE conversation_id=? AND created_at<? ORDER BY created_at DESC LIMIT ?')
      .all(req.params.id, req.query.before, limit);
  } else {
    rows = db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT ?').all(req.params.id, limit);
  }
  rows.reverse();
  const convo = db.prepare('SELECT * FROM conversations WHERE id=?').get(req.params.id);
  res.json({ messages: rows.map(m => ({ id: m.id, conversationId: m.conversation_id, senderId: m.sender_id, text: m.text, createdAt: m.created_at })),
    conversation: convo ? convoView(convo, req.user.id) : null });
});

router.post('/conversations/:id/messages', requireAuth, requireNotRestricted, (req, res) => {
  if (!isMember(req.params.id, req.user.id)) return res.status(403).json({ error: 'forbidden' });
  const { text } = req.body || {};
  if (!text || !String(text).trim()) return res.status(400).json({ error: 'missing_fields', detail: 'text is required' });
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO messages (id,conversation_id,sender_id,text,created_at) VALUES (?,?,?,?,?)')
    .run(id, req.params.id, req.user.id, String(text), now);
  db.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(now, req.params.id);
  const msg = { id, conversationId: req.params.id, senderId: req.user.id, text: String(text), createdAt: now };
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'message', message: msg }, req.params.id);
  res.status(201).json({ message: msg });
});

module.exports = router;
