'use strict';
// Push-token registration (Dec 23, 2026). The Android app registers its
// FCM token after sign-in; signing out / token rotation unregisters it.
const express = require('express');
const { db } = require('../db');
const { requireAuth, rateLimited } = require('../auth');
const router = express.Router();

router.post('/push/register', requireAuth, (req, res) => {
  if (rateLimited(`${req.user.id}:push-register`,30,3600000)) return res.status(429).json({error:'too_many_attempts'});
  const token = String((req.body || {}).token || '').trim();
  const platform = String((req.body || {}).platform || 'android').slice(0, 32);
  if (!token || token.length > 4096) return res.status(400).json({ error: 'invalid_token' });
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO device_tokens (token,user_id,platform,created_at,updated_at)
    VALUES (?,?,?,?,?)
    ON CONFLICT(token) DO UPDATE SET user_id=excluded.user_id,
      platform=excluded.platform, updated_at=excluded.updated_at`)
    .run(token, req.user.id, platform, now, now);
  // Cap tokens per user (oldest pruned) so one account cannot flood push.
  db.prepare(`DELETE FROM device_tokens WHERE user_id=? AND token NOT IN
    (SELECT token FROM device_tokens WHERE user_id=? ORDER BY updated_at DESC LIMIT 5)`).run(req.user.id,req.user.id);
  res.json({ ok: true });
});

function unregister(req, res) {
  const token = String((req.body || {}).token || '').trim();
  if (!token) return res.status(400).json({ error: 'invalid_token' });
  // Only ever remove the caller's own token row.
  db.prepare('DELETE FROM device_tokens WHERE token=? AND user_id=?').run(token, req.user.id);
  res.json({ ok: true });
}
router.delete('/push/register', requireAuth, unregister);
router.post('/push/unregister', requireAuth, unregister);

module.exports = router;
