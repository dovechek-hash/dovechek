'use strict';
const express = require('express');
const { db, publicUser, logModeration } = require('../db');
const { requireAuth, requireRole } = require('../auth');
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
router.get('/admin/log', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const rows = db.prepare('SELECT * FROM moderation_log ORDER BY created_at DESC LIMIT 200').all();
  res.json({ log: rows.map(l => ({ id: l.id, actorId: l.actor_id, action: l.action, targetType: l.target_type, targetId: l.target_id, reason: l.reason, createdAt: l.created_at })) });
});

module.exports = router;
