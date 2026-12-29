'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, usernameFor, logModeration } = require('../db');
const { requireAuth, requireNotRestricted } = require('../auth');
const { fetchNews, archiveNews } = require('../news');
const { CITIES } = require('../services-data');
const { COUNTRY_NAMES, normalizeCountry, normalizeCity } = require('../countries');
const { readArticle } = require('../reader');
const { getOutbox } = require('../email');
const router = express.Router();

// Public client config. INACTIVITY_MINUTES (Render env) tunes the client's
// inactivity auto-logout window; default 30 minutes (lengthened 2026-12-29 —
// 5 minutes felt like login failure to users).
router.get('/config', (req, res) => {
  const mins = Number(process.env.INACTIVITY_MINUTES);
  res.json({ inactivityMinutes: mins > 0 ? mins : 30 });
});

// Live reporting (real-time text threads + comments; live *video* is out of scope)
router.post('/live', requireAuth, requireNotRestricted, (req, res) => {
  const { title, description, location, country, city } = req.body || {};
  if (!title) return res.status(400).json({ error: 'missing_fields', detail: 'title is required' });
  const normCountry = normalizeCountry(country);
  if (normCountry === null) return res.status(400).json({ error: 'invalid_country', detail: 'Please choose a country from the list.' });
  const normCity = normalizeCity(city);
  if (normCity === null) return res.status(400).json({ error: 'invalid_city', detail: 'City must be 80 characters or fewer.' });
  const loc = location || {};
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare(`INSERT INTO live_threads (id,author_id,title,description,lat,lng,address,country,city,status,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, req.user.id, String(title).trim(), String(description || ''),
    loc.lat ?? null, loc.lng ?? null, loc.address || '', normCountry, normCity, 'active', now, now);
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

// --- Safety-news comments (agency articles, keyed by stored article URL) ---
function newsCommentView(c) {
  return { id: c.id, articleUrl: c.article_url, authorId: c.author_id,
    authorUsername: usernameFor(c.author_id), text: c.text, createdAt: c.created_at };
}
function storedArticle(url) {
  const u = String(url || '').trim();
  if (!u || u.length > 2000) return null;
  return db.prepare('SELECT url, source, title FROM news_articles WHERE url=?').get(u) || null;
}
router.get('/news/comments', (req, res) => {
  const a = storedArticle(req.query.url);
  if (!a) return res.status(404).json({ error: 'not_found', detail: 'Story not found.' });
  const rows = db.prepare('SELECT * FROM news_comments WHERE article_url=? ORDER BY created_at ASC LIMIT 200').all(a.url);
  res.json({ comments: rows.map(newsCommentView), commentCount: rows.length });
});
router.post('/news/comments', requireAuth, requireNotRestricted, (req, res) => {
  const a = storedArticle((req.body || {}).url);
  if (!a) return res.status(404).json({ error: 'not_found', detail: 'Story not found.' });
  const text = String((req.body || {}).text || '');
  if (!text.trim()) return res.status(400).json({ error: 'missing_fields', detail: 'text is required' });
  if (text.length > 1000) return res.status(400).json({ error: 'comment_too_long', detail: 'Comments are limited to 1000 characters' });
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO news_comments (id,article_url,author_id,text,created_at) VALUES (?,?,?,?,?)')
    .run(id, a.url, req.user.id, text, now);
  res.status(201).json({ comment: newsCommentView(db.prepare('SELECT * FROM news_comments WHERE id=?').get(id)) });
});
router.delete('/news/comments/:commentId', requireAuth, (req, res) => {
  const c = db.prepare('SELECT * FROM news_comments WHERE id=?').get(req.params.commentId);
  if (!c) return res.status(404).json({ error: 'not_found' });
  const isMod = req.user.role === 'moderator' || req.user.role === 'admin';
  if (c.author_id !== req.user.id && !isMod) return res.status(403).json({ error: 'forbidden' });
  db.prepare('DELETE FROM news_comment_flags WHERE comment_id=?').run(c.id);
  db.prepare('DELETE FROM news_comments WHERE id=?').run(c.id);
  if (isMod && c.author_id !== req.user.id) logModeration(req.user.id, 'news_comment_delete', 'news_comment', c.id, '');
  res.json({ ok: true });
});
router.post('/news/comments/:commentId/flag', requireAuth, (req, res) => {
  const c = db.prepare('SELECT * FROM news_comments WHERE id=?').get(req.params.commentId);
  if (!c) return res.status(404).json({ error: 'not_found' });
  const info = db.prepare(`INSERT OR IGNORE INTO news_comment_flags
    (id,comment_id,article_url,user_id,reason,status,created_at) VALUES (?,?,?,?,?,'open',?)`)
    .run(crypto.randomUUID(), c.id, c.article_url, req.user.id,
      String((req.body || {}).reason || '').slice(0, 500), new Date().toISOString());
  res.status(201).json({ ok: true, already: info.changes === 0 });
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

// Safety Check (public, no login): verified reports for a place, recent
// DOVECHEK News updates for its country, and agency safety news. Verified
// reports only — pending/rejected never appear. No safety score or label is
// computed; the page shows evidence with dates and lets the reader judge.
// Photos and precise location fields are stripped to keep the payload light.
function safetyReportView(r) {
  return { id: r.id, title: r.title, category: r.category, description: r.description || '',
    country: r.country || '', city: r.city || '', severity: r.severity,
    authorUsername: r.author_username || '', confirmCount: r.confirm_count || 0,
    commentCount: r.comment_count || 0, createdAt: r.created_at };
}
const SAFETY_SELECT = `SELECT r.id, r.title, r.category, r.description, r.country, r.city,
    r.severity, r.created_at, u.username AS author_username,
    (SELECT COUNT(*) FROM report_confirms c WHERE c.report_id = r.id) AS confirm_count,
    (SELECT COUNT(*) FROM report_comments m WHERE m.report_id = r.id) AS comment_count
  FROM reports r LEFT JOIN users u ON u.id = r.author_id`;
router.get('/safety-check', async (req, res) => {
  const country = normalizeCountry(String(req.query.country || '').slice(0, 80)) || String(req.query.country || '').trim().slice(0, 80);
  const city = String(req.query.city || '').trim().slice(0, 80);
  // Covered places: every country in the world (pinned first), with city
  // suggestions from the pinned countries plus any city that actually has
  // verified reports. City itself is free-text on the page.
  const placesMap = new Map();
  for (const name of COUNTRY_NAMES) placesMap.set(name, new Set(CITIES[name] || []));
  for (const row of db.prepare(`SELECT DISTINCT country, city FROM reports
      WHERE verification='verified' AND TRIM(country) <> ''`).all()) {
    if (!placesMap.has(row.country)) placesMap.set(row.country, new Set());
    if (row.city && String(row.city).trim()) placesMap.get(row.country).add(row.city);
  }
  const order = new Map(COUNTRY_NAMES.map((c, i) => [c, i]));
  const places = [...placesMap.entries()]
    .map(([name, cities]) => ({ name, cities: [...cities].sort((a, b) => a.localeCompare(b)) }))
    .sort((a, b) => (order.get(a.name) ?? 999) - (order.get(b.name) ?? 999) || a.name.localeCompare(b.name));
  // Latest verified reports for the place (city-exact when a city is chosen).
  const where = [`r.verification='verified'`], params = [];
  if (country) { where.push('LOWER(r.country)=LOWER(?)'); params.push(country); }
  if (city) { where.push('LOWER(r.city)=LOWER(?)'); params.push(city); }
  const reports = db.prepare(`${SAFETY_SELECT} WHERE ${where.join(' AND ')}
    ORDER BY r.created_at DESC LIMIT 12`).all(...params).map(safetyReportView);
  // Recent DOVECHEK News updates for the country, excluding any already
  // shown above so the two sections never repeat the same story.
  const shown = new Set(reports.map(r => r.id));
  const updWhere = [`r.verification='verified'`, `LOWER(u.username)='dovecheknews'`], updParams = [];
  if (country) { updWhere.push('LOWER(r.country)=LOWER(?)'); updParams.push(country); }
  const newsUpdates = db.prepare(`${SAFETY_SELECT} WHERE ${updWhere.join(' AND ')}
    ORDER BY r.created_at DESC LIMIT 24`).all(...updParams)
    .map(safetyReportView).filter(r => !shown.has(r.id)).slice(0, 8);
  // Agency safety news for the country (all publishers when none chosen).
  let agencyNews = [];
  try {
    const news = await fetchNews(country, '');
    agencyNews = (news.articles || []).slice(0, 10);
  } catch { agencyNews = []; }
  const stamps = [...reports, ...newsUpdates].map(r => r.createdAt)
    .concat(agencyNews.map(a => a.publishedAt).filter(Boolean)).sort();
  res.json({
    place: { country, city },
    places,
    reports,
    newsUpdates,
    agencyNews,
    lastUpdated: stamps.length ? stamps[stamps.length - 1] : null,
    generatedAt: new Date().toISOString(),
  });
});

// Dev outbox — ONLY when DEV_MODE=1
router.get('/dev/outbox', (req, res) => {
  if (process.env.DEV_MODE !== '1') return res.status(403).json({ error: 'forbidden', detail: 'Dev outbox is only available when DEV_MODE=1' });
  res.json({ outbox: getOutbox() });
});

module.exports = router;
