'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, publicUser, ownUser, validateUsername } = require('../db');
const { hashPassword, verifyPassword, sha256, createSession, deleteSession, genCode, rateLimited, requireAuth } = require('../auth');
const { sendCode } = require('../email');
const router = express.Router();

function issueCode(email, purpose) {
  const code = genCode();
  const expires = new Date(Date.now() + 30 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO email_codes (id,email,code_hash,purpose,expires_at,used,created_at) VALUES (?,?,?,?,?,0,?)')
    .run(crypto.randomUUID(), email.toLowerCase(), sha256(code), purpose, expires, new Date().toISOString());
  return code;
}
function validCode(email, code, purpose) {
  const row = db.prepare(`SELECT * FROM email_codes WHERE email=? AND purpose=? AND used=0
    ORDER BY created_at DESC LIMIT 1`).get(email.toLowerCase(), purpose);
  if (!row) return false;
  if (new Date(row.expires_at) < new Date()) return false;
  if (sha256(String(code)) !== row.code_hash) return false;
  db.prepare('UPDATE email_codes SET used=1 WHERE id=?').run(row.id);
  return true;
}

router.post('/register', async (req, res) => {
  const { name, username, email, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: 'missing_fields', detail: 'name, email and password are required' });
  if (String(password).length < 8) return res.status(400).json({ error: 'password_too_short', detail: 'Password must be at least 8 characters' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) return res.status(400).json({ error: 'invalid_email' });
  // name is the private real name; username is the public handle.
  const usernameError = validateUsername(username, name);
  if (usernameError) return res.status(400).json({ error: usernameError });
  const existing = db.prepare('SELECT id FROM users WHERE email=?').get(String(email).toLowerCase());
  if (existing) return res.status(400).json({ error: 'email_in_use' });
  const isFirst = db.prepare('SELECT COUNT(*) c FROM users').get().c === 0;
  const id = crypto.randomUUID();
  db.prepare(`INSERT INTO users (id,name,username,email,password_hash,role,confirmed,created_at)
    VALUES (?,?,?,?,?,?,0,?)`).run(id, String(name).trim(), String(username).trim(), String(email).toLowerCase(), hashPassword(password), isFirst ? 'admin' : 'user', new Date().toISOString());
  const code = issueCode(email, 'confirm');
  await sendCode(email, code, 'confirm');
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  res.status(201).json({ user: ownUser(user), requiresConfirmation: true });
});

router.post('/confirm', async (req, res) => {
  const { email, code } = req.body || {};
  if (!email || !code) return res.status(400).json({ error: 'missing_fields' });
  if (rateLimited(`${req.ip}:${String(email).toLowerCase()}:confirm`)) return res.status(429).json({ error: 'too_many_attempts' });
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email).toLowerCase());
  if (!user) return res.status(400).json({ error: 'invalid_code' });
  if (!validCode(email, code, 'confirm')) return res.status(400).json({ error: 'invalid_code' });
  db.prepare('UPDATE users SET confirmed=1 WHERE id=?').run(user.id);
  const token = createSession(user.id);
  res.json({ token, user: ownUser({ ...user, confirmed: 1 }) });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'missing_fields' });
  if (rateLimited(`${req.ip}:${String(email).toLowerCase()}:login`)) return res.status(429).json({ error: 'too_many_attempts' });
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email).toLowerCase());
  if (!user || !verifyPassword(password, user.password_hash)) return res.status(401).json({ error: 'invalid_credentials' });
  if (!user.confirmed) return res.status(403).json({ error: 'account_unconfirmed', requiresConfirmation: true });
  const token = createSession(user.id);
  res.json({ token, user: ownUser(user) });
});

router.post('/logout', requireAuth, (req, res) => { deleteSession(req.token); res.json({ ok: true }); });

router.post('/forgot', async (req, res) => {
  const { email } = req.body || {};
  // Always 200 — never reveal whether the account exists.
  if (email) {
    const user = db.prepare('SELECT id FROM users WHERE email=?').get(String(email).toLowerCase());
    if (user) { const code = issueCode(email, 'reset'); await sendCode(email, code, 'reset'); }
  }
  res.json({ ok: true });
});

router.post('/reset', async (req, res) => {
  const { email, code, newPassword } = req.body || {};
  if (!email || !code || !newPassword) return res.status(400).json({ error: 'missing_fields' });
  if (String(newPassword).length < 8) return res.status(400).json({ error: 'password_too_short' });
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email).toLowerCase());
  if (!user) return res.status(400).json({ error: 'invalid_code' });
  if (!validCode(email, code, 'reset')) return res.status(400).json({ error: 'invalid_code' });
  db.prepare('UPDATE users SET password_hash=?, confirmed=1 WHERE id=?').run(hashPassword(newPassword), user.id);
  const token = createSession(user.id);
  res.json({ token, user: ownUser({ ...user, confirmed: 1 }) });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: ownUser(req.user) }));
module.exports = router;
