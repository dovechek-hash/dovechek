'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, usernameFor } = require('../db');
const { requireAuth, requireNotRestricted } = require('../auth');
const { fetchNews } = require('../news');
const { getOutbox } = require('../email');
const router = express.Router();

// Live reporting (real-time text threads + comments; live *video* is out of scope)
router.post('/live', requireAuth, requireNotRestricted, (req, res) => {
  const { title, description, location, country, city } = req.body || {};
  if (!title) return res.status(400).json({ error: 'missing_fields', detail: 'title is required' });
  const loc = location || {};
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare(`INSERT INTO live_threads (id,author_id,title,description,lat,lng,address,country,city,status,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, req.user.id, String(title).trim(), String(description || ''),
    loc.lat ?? null, loc.lng ?? null, loc.address || '', String(country || ''), String(city || ''), 'active', now, now);
  const stream = threadView(db.prepare('SELECT * FROM live_threads WHERE id=?').get(id));
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'live_created', stream });
  res.status(201).json({ stream });
});
function threadView(t) {
  return { id: t.id, authorId: t.author_id, authorUsername: usernameFor(t.author_id), title: t.title, description: t.description,
    location: { lat: t.lat, lng: t.lng, address: t.address || '' },
    country: t.country, city: t.city, status: t.status, createdAt: t.created_at, updatedAt: t.updated_at };
}
router.get('/live', (req, res) => {
  const rows = db.prepare('SELECT * FROM live_threads ORDER BY created_at DESC LIMIT 50').all();
  res.json({ streams: rows.map(threadView) });
});
router.get('/live/:id', (req, res) => {
  const t = db.prepare('SELECT * FROM live_threads WHERE id=?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'not_found' });
  res.json({ stream: threadView(t) });
});
router.post('/live/:id/end', requireAuth, (req, res) => {
  const t = db.prepare('SELECT * FROM live_threads WHERE id=?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'not_found' });
  if (t.author_id !== req.user.id && req.user.role !== 'admin') return res.status(403).json({ error: 'forbidden' });
  db.prepare('UPDATE live_threads SET status=?, updated_at=? WHERE id=?').run('ended', new Date().toISOString(), t.id);
  res.json({ stream: threadView(db.prepare('SELECT * FROM live_threads WHERE id=?').get(t.id)) });
});
function liveCommentView(c) {
  return { id: c.id, threadId: c.thread_id, authorId: c.author_id,
    authorUsername: usernameFor(c.author_id), text: c.text, createdAt: c.created_at };
}
router.get('/live/:id/comments', (req, res) => {
  const t = db.prepare('SELECT * FROM live_threads WHERE id=?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'not_found' });
  const rows = db.prepare('SELECT * FROM live_comments WHERE thread_id=? ORDER BY created_at LIMIT 200').all(t.id);
  res.json({ comments: rows.map(liveCommentView) });
});
router.post('/live/:id/comments', requireAuth, requireNotRestricted, (req, res) => {
  const t = db.prepare('SELECT * FROM live_threads WHERE id=?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'not_found' });
  const { text } = req.body || {};
  if (!text || !String(text).trim()) return res.status(400).json({ error: 'missing_fields', detail: 'text is required' });
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO live_comments (id,thread_id,author_id,text,created_at) VALUES (?,?,?,?,?)').run(id, t.id, req.user.id, String(text), now);
  const comment = liveCommentView(db.prepare('SELECT * FROM live_comments WHERE id=?').get(id));
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'live_comment', comment });
  res.status(201).json({ comment });
});

// News (Google News RSS, server-side; [] on failure)
router.get('/news', async (req, res) => {
  const articles = await fetchNews(req.query.country || '');
  res.json({ articles });
});

// Dev outbox — ONLY when DEV_MODE=1
router.get('/dev/outbox', (req, res) => {
  if (process.env.DEV_MODE !== '1') return res.status(403).json({ error: 'forbidden', detail: 'Dev outbox is only available when DEV_MODE=1' });
  res.json({ outbox: getOutbox() });
});

module.exports = router;
