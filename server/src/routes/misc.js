'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, usernameFor } = require('../db');
const { requireAuth, requireNotRestricted } = require('../auth');
const { fetchNews, archiveNews } = require('../news');
const { readArticle } = require('../reader');
const { getOutbox } = require('../email');
const router = express.Router();

// Public client config. INACTIVITY_MINUTES (Render env) tunes the client's
// inactivity auto-logout window; default 5 minutes as originally requested.
router.get('/config', (req, res) => {
  const mins = Number(process.env.INACTIVITY_MINUTES);
  res.json({ inactivityMinutes: mins > 0 ? mins : 5 });
});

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
  // Active threads by default; ?status=all lists everything, ?status=ended
  // lists ended threads only.
  const status = String(req.query.status || 'active').toLowerCase();
  let rows;
  if (status === 'all') {
    rows = db.prepare('SELECT * FROM live_threads ORDER BY created_at DESC LIMIT 50').all();
  } else if (status === 'ended') {
    rows = db.prepare(`SELECT * FROM live_threads WHERE status='ended' ORDER BY updated_at DESC LIMIT 50`).all();
  } else {
    rows = db.prepare(`SELECT * FROM live_threads WHERE status='active' ORDER BY created_at DESC LIMIT 50`).all();
  }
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

// Flag a live comment for moderator review (any signed-in user; one flag per
// user per comment — repeats are ignored, not errors).
router.post('/live/:threadId/comments/:commentId/flag', requireAuth, (req, res) => {
  const t = db.prepare('SELECT * FROM live_threads WHERE id=?').get(req.params.threadId);
  if (!t) return res.status(404).json({ error: 'not_found' });
  const c = db.prepare('SELECT * FROM live_comments WHERE id=? AND thread_id=?').get(req.params.commentId, t.id);
  if (!c) return res.status(404).json({ error: 'not_found' });
  const { reason } = req.body || {};
  const id = crypto.randomUUID(), now = new Date().toISOString();
  const info = db.prepare(`INSERT OR IGNORE INTO live_comment_flags
    (id,comment_id,thread_id,user_id,reason,status,created_at) VALUES (?,?,?,?,?,'open',?)`)
    .run(id, c.id, t.id, req.user.id, String(reason || '').slice(0, 500), now);
  res.status(201).json({ ok: true, already: info.changes === 0 });
});

// Delete a live comment: its author, the thread author, or a moderator/admin.
// Any flags on the comment are removed with it.
router.delete('/live/:threadId/comments/:commentId', requireAuth, (req, res) => {
  const t = db.prepare('SELECT * FROM live_threads WHERE id=?').get(req.params.threadId);
  if (!t) return res.status(404).json({ error: 'not_found' });
  const c = db.prepare('SELECT * FROM live_comments WHERE id=? AND thread_id=?').get(req.params.commentId, t.id);
  if (!c) return res.status(404).json({ error: 'not_found' });
  const isMod = req.user.role === 'moderator' || req.user.role === 'admin';
  if (c.author_id !== req.user.id && t.author_id !== req.user.id && !isMod) {
    return res.status(403).json({ error: 'forbidden' });
  }
  if (isMod && c.author_id !== req.user.id) {
    const { logModeration } = require('../db');
    logModeration(req.user.id, 'live_comment_delete', 'live_comment', c.id, 'Deleted by moderator');
  }
  db.prepare('DELETE FROM live_comment_flags WHERE comment_id=?').run(c.id);
  db.prepare('DELETE FROM live_comments WHERE id=?').run(c.id);
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'live_comment_deleted', threadId: t.id, commentId: c.id });
  res.json({ ok: true });
});

// News (7 named publishers, server-side RSS; [] on failure — never invent)
router.get('/news', async (req, res) => {
  const result = await fetchNews(req.query.country || '', req.query.source || '');
  res.json(result);
});

// Agency-news archive: every stored story, searchable. Public, read-only.
// ?q= headline search, ?source= publisher, ?limit=&offset= paging.
router.get('/news/archive', (req, res) => {
  res.json(archiveNews({ q: req.query.q || '', source: req.query.source || '',
    limit: req.query.limit, offset: req.query.offset }));
});

// In-app reader: full article body inside DOVECHEK. ?url= must be a story
// from one of the 7 publishers. On failure (blocked, paywall, timeout)
// returns ok:false with the article meta — the client then shows the
// original link instead. Never invents text.
router.get('/news/read', async (req, res) => {
  try {
    const result = await readArticle(req.query.url || '');
    res.json(result);
  } catch (e) {
    console.error('[news] read failed:', e.message);
    res.status(500).json({ ok: false, reason: 'server_error', article: { url: String(req.query.url || ''), source: '', title: '', publishedAt: null } });
  }
});

// Dev outbox — ONLY when DEV_MODE=1
router.get('/dev/outbox', (req, res) => {
  if (process.env.DEV_MODE !== '1') return res.status(403).json({ error: 'forbidden', detail: 'Dev outbox is only available when DEV_MODE=1' });
  res.json({ outbox: getOutbox() });
});

module.exports = router;
