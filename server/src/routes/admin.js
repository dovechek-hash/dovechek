'use strict';
const express = require('express');
const { db, publicUser, logModeration } = require('../db');
const { requireAuth, requireRole } = require('../auth');
const { LOCATION_BACKFILL } = require('../location-backfill');
const router = express.Router();

// Alerts (server-generated only — no client-created alerts endpoint exists)
router.get('/alerts', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM alerts WHERE user_id=? ORDER BY created_at DESC LIMIT 100').all(req.user.id);
  res.json({ alerts: rows.map(a => ({ id: a.id, type: a.type, title: a.title, body: a.body, refType: a.ref_type, refId: a.ref_id, read: !!a.read, createdAt: a.created_at })) });
});
router.patch('/alerts/:id/read', requireAuth, (req, res) => {
  const a = db.prepare('SELECT * FROM alerts WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!a) return res.status(404).json({ error: 'not_found' });
  db.prepare('UPDATE alerts SET read=1 WHERE id=?').run(a.id);
  res.json({ ok: true });
});

// Admin / moderation
// Admin-only: real name is visible here (and only here) alongside the username.
router.get('/admin/users', requireAuth, requireRole('admin'), (req, res) => {
  const rows = db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
  res.json({ users: rows.map(u => ({ ...publicUser(u), name: u.name })) });
});
router.post('/admin/users/:id/role', requireAuth, requireRole('admin'), (req, res) => {
  const { role } = req.body || {};
  if (!['user', 'moderator', 'admin'].includes(role)) return res.status(400).json({ error: 'invalid_role' });
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'not_found' });
  db.prepare('UPDATE users SET role=? WHERE id=?').run(role, u.id);
  logModeration(req.user.id, 'role_change', 'user', u.id, `Role set to ${role}`);
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) });
});
router.post('/admin/users/:id/restrict', requireAuth, requireRole('admin'), (req, res) => {
  const { restricted, reason } = req.body || {};
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'not_found' });
  db.prepare('UPDATE users SET restricted=?, restriction_reason=? WHERE id=?')
    .run(restricted ? 1 : 0, String(reason || ''), u.id);
  logModeration(req.user.id, restricted ? 'restrict' : 'unrestrict', 'user', u.id, String(reason || ''));
  res.json({ user: publicUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) });
});
router.get('/admin/flags', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const rows = db.prepare(`SELECT f.*, r.title AS report_title FROM flags f
    LEFT JOIN reports r ON r.id=f.report_id ORDER BY f.created_at DESC LIMIT 200`).all();
  res.json({ flags: rows.map(f => ({ id: f.id, reportId: f.report_id, reportTitle: f.report_title || '', userId: f.user_id, reason: f.reason, status: f.status, createdAt: f.created_at, resolvedBy: f.resolved_by, resolvedAt: f.resolved_at })) });
});
router.post('/admin/flags/:id/resolve', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const f = db.prepare('SELECT * FROM flags WHERE id=?').get(req.params.id);
  if (!f) return res.status(404).json({ error: 'not_found' });
  const { reason } = req.body || {};
  db.prepare('UPDATE flags SET status=?, resolved_by=?, resolved_at=? WHERE id=?')
    .run('resolved', req.user.id, new Date().toISOString(), f.id);
  logModeration(req.user.id, 'flag_resolve', 'flag', f.id, String(reason || ''));
  res.json({ ok: true });
});

// Live comment flags (moderator/admin): list open flags with the flagged
// comment and thread for review.
router.get('/admin/live-flags', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const rows = db.prepare(`SELECT f.*, c.text AS comment_text, c.author_id AS comment_author,
      t.title AS thread_title, u.username AS flagged_by_username
    FROM live_comment_flags f
    LEFT JOIN live_comments c ON c.id=f.comment_id
    LEFT JOIN live_threads t ON t.id=f.thread_id
    LEFT JOIN users u ON u.id=f.user_id
    ORDER BY f.created_at DESC LIMIT 200`).all();
  res.json({ flags: rows.map(f => ({ id: f.id, commentId: f.comment_id, threadId: f.thread_id,
    commentText: f.comment_text || '', commentAuthorId: f.comment_author || '',
    threadTitle: f.thread_title || '', flaggedByUsername: f.flagged_by_username || '',
    reason: f.reason, status: f.status, createdAt: f.created_at,
    resolvedBy: f.resolved_by, resolvedAt: f.resolved_at })) });
});
// Resolve a live comment flag. With deleteComment=true the flagged comment is
// removed as well (its other flags go with it); either way the action is logged.
router.post('/admin/live-flags/:id/resolve', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const f = db.prepare('SELECT * FROM live_comment_flags WHERE id=?').get(req.params.id);
  if (!f) return res.status(404).json({ error: 'not_found' });
  const { reason, deleteComment } = req.body || {};
  const now = new Date().toISOString();
  if (deleteComment) {
    db.prepare('DELETE FROM live_comment_flags WHERE comment_id=?').run(f.comment_id);
    db.prepare('DELETE FROM live_comments WHERE id=?').run(f.comment_id);
    logModeration(req.user.id, 'live_comment_delete', 'live_comment', f.comment_id, String(reason || ''));
    if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'live_comment_deleted', threadId: f.thread_id, commentId: f.comment_id });
  } else {
    db.prepare('UPDATE live_comment_flags SET status=?, resolved_by=?, resolved_at=? WHERE id=?')
      .run('resolved', req.user.id, now, f.id);
  }
  logModeration(req.user.id, 'live_flag_resolve', 'live_comment_flag', f.id, String(reason || ''));
  res.json({ ok: true });
});
// Safety-news comment flags (moderator/admin), same pattern as live flags.
router.get('/admin/news-flags', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const rows = db.prepare(`SELECT f.*, c.text AS comment_text, c.author_id AS comment_author,
      a.title AS article_title, a.source AS article_source, u.username AS flagged_by_username
    FROM news_comment_flags f
    LEFT JOIN news_comments c ON c.id=f.comment_id
    LEFT JOIN news_articles a ON a.url=f.article_url
    LEFT JOIN users u ON u.id=f.user_id
    ORDER BY f.created_at DESC LIMIT 200`).all();
  res.json({ flags: rows.map(f => ({ id: f.id, commentId: f.comment_id, articleUrl: f.article_url,
    articleTitle: f.article_title || '', articleSource: f.article_source || '',
    commentText: f.comment_text || '', commentAuthorId: f.comment_author || '',
    flaggedByUsername: f.flagged_by_username || '', reason: f.reason, status: f.status,
    createdAt: f.created_at, resolvedBy: f.resolved_by, resolvedAt: f.resolved_at })) });
});
router.post('/admin/news-flags/:id/resolve', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const f = db.prepare('SELECT * FROM news_comment_flags WHERE id=?').get(req.params.id);
  if (!f) return res.status(404).json({ error: 'not_found' });
  const { reason, deleteComment } = req.body || {};
  const now = new Date().toISOString();
  if (deleteComment) {
    db.prepare('DELETE FROM news_comment_flags WHERE comment_id=?').run(f.comment_id);
    db.prepare('DELETE FROM news_comments WHERE id=?').run(f.comment_id);
    logModeration(req.user.id, 'news_comment_delete', 'news_comment', f.comment_id, String(reason || ''));
  } else {
    db.prepare('UPDATE news_comment_flags SET status=?, resolved_by=?, resolved_at=? WHERE id=?')
      .run('resolved', req.user.id, now, f.id);
  }
  logModeration(req.user.id, 'news_flag_resolve', 'news_comment_flag', f.id, String(reason || ''));
  res.json({ ok: true });
});
router.get('/admin/log', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const rows = db.prepare('SELECT * FROM moderation_log ORDER BY created_at DESC LIMIT 200').all();
  res.json({ log: rows.map(l => ({ id: l.id, actorId: l.actor_id, action: l.action, targetType: l.target_type, targetId: l.target_id, reason: l.reason, createdAt: l.created_at })) });
});

// One-tap location backfill (Dec 19, 2026): corrects DOVECHEK News updates
// filed under desk cities before every country was offered. Only reports
// authored by @dovecheknews are touched, only where the filed location
// differs from the prepared true location — idempotent, safe to re-run.
router.post('/admin/location-backfill', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  let corrected = 0, alreadyCorrect = 0, notFound = 0;
  const now = new Date().toISOString();
  const get = db.prepare(`SELECT r.id, r.country, r.city FROM reports r
    JOIN users u ON u.id = r.author_id
    WHERE r.id = ? AND LOWER(u.username) = 'dovecheknews'`);
  const upd = db.prepare('UPDATE reports SET country=?, city=?, updated_at=? WHERE id=?');
  for (const entry of LOCATION_BACKFILL) {
    const r = get.get(entry.id);
    if (!r) { notFound++; continue; }
    if (r.country === entry.country && (r.city || '') === entry.city) { alreadyCorrect++; continue; }
    upd.run(entry.country, entry.city, now, r.id);
    logModeration(req.user.id, 'relocate', 'report', r.id,
      `${r.city || ''}, ${r.country || ''} -> ${entry.city || '(whole country)'}, ${entry.country} (all-countries backfill)`);
    corrected++;
  }
  if (corrected && global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'reports_relocated', corrected });
  res.json({ ok: true, corrected, alreadyCorrect, notFound, total: LOCATION_BACKFILL.length });
});

// Thumbnail backfill (Dec 20, 2026): existing reports predate thumbnails.
// The moderation page fetches a small batch of first-photos, shrinks each
// in the browser (no server image library needed), and posts the results
// back. Only empty thumbnails are filled — originals untouched, safe to
// re-run, and new reports already carry a thumbnail from the report form.
router.get('/admin/thumbnail-backfill', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const limit = Math.min(Math.max(parseInt(req.query.limit || '10', 10) || 10, 1), 25);
  const remaining = db.prepare(`SELECT COUNT(*) c FROM reports
    WHERE (thumbnail IS NULL OR thumbnail = '') AND photos IS NOT NULL
      AND photos <> '[]' AND COALESCE(json_array_length(photos), 0) > 0`).get().c;
  const rows = db.prepare(`SELECT id, json_extract(photos, '$[0]') AS photo FROM reports
    WHERE (thumbnail IS NULL OR thumbnail = '') AND photos IS NOT NULL
      AND photos <> '[]' AND COALESCE(json_array_length(photos), 0) > 0
    ORDER BY created_at DESC LIMIT ?`).all(limit);
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ remaining, items: rows.filter(r => r.photo).map(r => ({ id: r.id, photo: r.photo })) });
});
router.post('/admin/thumbnail-backfill', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const items = (req.body || {}).items;
  if (!Array.isArray(items) || items.length > 25) return res.status(400).json({ error: 'invalid_items' });
  const upd = db.prepare(`UPDATE reports SET thumbnail=? WHERE id=?
    AND (thumbnail IS NULL OR thumbnail = '')`);
  let filled = 0, skipped = 0;
  for (const item of items) {
    const t = item && item.thumbnail;
    if (!item || typeof item.id !== 'string' || typeof t !== 'string'
        || !/^data:image\/(jpeg|png|webp|gif);base64,/.test(t) || t.length > 200000) { skipped++; continue; }
    const info = upd.run(t, item.id);
    if (info.changes) filled++; else skipped++;
  }
  if (filled) logModeration(req.user.id, 'thumbnail_backfill', 'report', '', `${filled} thumbnail(s) filled`);
  const remaining = db.prepare(`SELECT COUNT(*) c FROM reports
    WHERE (thumbnail IS NULL OR thumbnail = '') AND photos IS NOT NULL
      AND photos <> '[]' AND COALESCE(json_array_length(photos), 0) > 0`).get().c;
  res.json({ ok: true, filled, skipped, remaining });
});

module.exports = router;
