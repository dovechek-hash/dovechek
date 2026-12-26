'use strict';
// Settings (Dec 26, 2026): account preferences, change password, delete
// account. All endpoints require auth; passwords are verified server-side
// and never logged. Password change mirrors the reset flow's secure
// pattern: revoke every session, then issue a fresh token so this device
// stays signed in and every other device is signed out.
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db, dataDir, ownUser, logModeration } = require('../db');
const { hashPassword, verifyPassword, createSession, revokeSessions, rateLimited, clientIp, requireAuth } = require('../auth');
const router = express.Router();

function settingsView(u) {
  return { readReceipts: u.read_receipts !== 0, messageAlerts: u.message_alerts !== 0 };
}

router.get('/settings', requireAuth, (req, res) => {
  res.json({ user: ownUser(req.user), settings: settingsView(req.user) });
});

router.patch('/settings', requireAuth, (req, res) => {
  const body = req.body || {};
  const updates = [];
  if ('readReceipts' in body) {
    if (typeof body.readReceipts !== 'boolean') return res.status(400).json({ error: 'invalid_setting', detail: 'readReceipts must be true or false.' });
    updates.push(['read_receipts', body.readReceipts ? 1 : 0]);
  }
  if ('messageAlerts' in body) {
    if (typeof body.messageAlerts !== 'boolean') return res.status(400).json({ error: 'invalid_setting', detail: 'messageAlerts must be true or false.' });
    updates.push(['message_alerts', body.messageAlerts ? 1 : 0]);
  }
  if (!updates.length) return res.status(400).json({ error: 'missing_fields', detail: 'Nothing to update.' });
  for (const [col, val] of updates) db.prepare(`UPDATE users SET ${col}=? WHERE id=?`).run(val, req.user.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id);
  res.json({ ok: true, settings: settingsView(fresh), user: ownUser(fresh) });
});

router.post('/settings/password', requireAuth, (req, res) => {
  if (rateLimited(`${clientIp(req)}:${req.user.id}:change-password`, 5, 900000)) {
    return res.status(429).json({ error: 'too_many_attempts', detail: 'Too many attempts. Please wait a few minutes and try again.' });
  }
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) return res.status(400).json({ error: 'missing_fields', detail: 'Enter your current password and a new password.' });
  if (String(newPassword).length < 8) return res.status(400).json({ error: 'password_too_short', detail: 'Password must be at least 8 characters.' });
  if (String(newPassword).length > 128) return res.status(400).json({ error: 'field_too_long', detail: 'Password must be 128 characters or fewer.' });
  if (!verifyPassword(String(currentPassword), req.user.password_hash)) {
    return res.status(401).json({ error: 'invalid_current_password', detail: 'Your current password is incorrect.' });
  }
  if (String(newPassword) === String(currentPassword)) {
    return res.status(400).json({ error: 'password_unchanged', detail: 'Your new password must be different from your current password.' });
  }
  db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(hashPassword(String(newPassword)), req.user.id);
  // Sign out every other device; keep this one signed in with a fresh token.
  revokeSessions(req.user.id);
  const token = createSession(req.user.id);
  res.json({ ok: true, token, user: ownUser(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
});

// Delete account (Play-ready): password + typed DELETE confirmation, then
// anonymise in place. The user row becomes a tombstone so public reports
// stay visible without a name (privacy policy: profile/email removed,
// public reports anonymised, limited moderation records retained), while
// private data is removed: sessions, push tokens, alerts, email codes,
// private messages + attachment files, calls, comments, confirms, flags.
// The sole remaining admin cannot delete — the platform would be left
// with nobody able to moderate; another admin must exist first.
router.post('/settings/delete-account', requireAuth, (req, res) => {
  if (rateLimited(`${clientIp(req)}:${req.user.id}:delete-account`, 5, 900000)) {
    return res.status(429).json({ error: 'too_many_attempts', detail: 'Too many attempts. Please wait a few minutes and try again.' });
  }
  const { password, confirmation } = req.body || {};
  if (!password || confirmation !== 'DELETE') {
    return res.status(400).json({ error: 'confirmation_required', detail: 'Enter your password and type DELETE to confirm.' });
  }
  if (!verifyPassword(String(password), req.user.password_hash)) {
    return res.status(401).json({ error: 'invalid_current_password', detail: 'Your password is incorrect.' });
  }
  const me = req.user;
  if (me.role === 'admin') {
    const admins = db.prepare("SELECT COUNT(*) c FROM users WHERE role='admin' AND deleted_at IS NULL").get().c;
    if (admins <= 1) {
      return res.status(403).json({ error: 'last_admin', detail: 'You are the only admin. Make another account an admin before deleting this one, so DOVECHEK is not left without moderation.' });
    }
  }
  // Attachment files to unlink after the DB transaction commits.
  const attachments = db.prepare('SELECT stored_name FROM message_attachments WHERE sender_id=?').all(me.id);
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM sessions WHERE user_id=?').run(me.id);
    db.prepare('DELETE FROM device_tokens WHERE user_id=?').run(me.id);
    db.prepare('DELETE FROM alerts WHERE user_id=?').run(me.id);
    db.prepare('DELETE FROM email_codes WHERE email=?').run(String(me.email || '').toLowerCase());
    // Private messages + attachments sent by this user.
    db.prepare('DELETE FROM messages WHERE sender_id=?').run(me.id);
    db.prepare('DELETE FROM message_attachments WHERE sender_id=?').run(me.id);
    // Calls involving this user (signals first, FK order).
    db.prepare(`DELETE FROM call_signals WHERE call_id IN
      (SELECT id FROM calls WHERE caller_id=? OR callee_id=?)`).run(me.id, me.id);
    db.prepare('DELETE FROM calls WHERE caller_id=? OR callee_id=?').run(me.id, me.id);
    // Comments / confirms / flags authored by this user.
    db.prepare('DELETE FROM report_comments WHERE author_id=?').run(me.id);
    db.prepare('DELETE FROM report_confirms WHERE user_id=?').run(me.id);
    db.prepare('DELETE FROM news_comments WHERE author_id=?').run(me.id);
    db.prepare('DELETE FROM flags WHERE user_id=?').run(me.id);
    db.prepare('DELETE FROM news_comment_flags WHERE user_id=?').run(me.id);
    db.prepare('DELETE FROM live_comment_flags WHERE user_id=?').run(me.id);
    db.prepare('DELETE FROM live_comments WHERE author_id=?').run(me.id);
    // Comments/flags by others on this user's live threads go with the thread.
    db.prepare(`DELETE FROM live_comment_flags WHERE thread_id IN
      (SELECT id FROM live_threads WHERE author_id=?)`).run(me.id);
    db.prepare(`DELETE FROM live_comments WHERE thread_id IN
      (SELECT id FROM live_threads WHERE author_id=?)`).run(me.id);
    db.prepare('DELETE FROM live_threads WHERE author_id=?').run(me.id);
    // Tombstone: no name, no email, unusable password, reports anonymised
    // via the deleted- username. Moderation log / verification history
    // keep only this id (limited records, per privacy policy).
    db.prepare(`UPDATE users SET name='Deleted user', username=?, email=?,
      password_hash=?, role='user', restricted=1, restriction_reason='Account deleted',
      confirmed=0, bio='', country='', city='', deleted_at=? WHERE id=?`)
      .run('deleted-' + me.id.slice(0, 8),
        'deleted-' + me.id + '@deleted.dovechek.invalid',
        hashPassword(crypto.randomBytes(32).toString('hex')), now, me.id);
    logModeration(me.id, 'account_deleted', 'user', me.id, 'Self-service deletion from Settings');
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    console.error('[settings] delete-account failed', e && e.message);
    return res.status(500).json({ error: 'internal_error', detail: 'Your account could not be deleted right now. Please try again.' });
  }
  for (const a of attachments) {
    try { fs.unlinkSync(path.join(dataDir, 'attachments', a.stored_name)); } catch { /* already gone */ }
  }
  res.json({ ok: true, deleted: true });
});

module.exports = router;
