'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, publicUser, ownUser, validateUsername } = require('../db');
const { hashPassword, verifyPassword, sha256, createSession, deleteSession, genCode, rateLimited, clientIp, revokeSessions, requireAuth } = require('../auth');
const { sendCode } = require('../email');
const router = express.Router();

// Email confirmation for NEW signups is PAUSED by default (Dec 16, 2026 —
// testers were struggling to receive codes). While paused, registration
// signs the user in immediately and no confirmation email is sent, and
// existing unconfirmed accounts can sign in (auto-confirmed on sign-in).
// To re-enable confirmation later, set REQUIRE_EMAIL_CONFIRMATION=1 in the
// Render environment and redeploy/restart — no code change needed.
// Password-reset codes are unaffected and always work.
// Auth-event logging (2026-12-29): one line per login/forgot/reset attempt
// so "which user tried to log in recently?" can be answered from Render
// logs. NEVER log passwords, codes, tokens or IP addresses.
function logAuth(event, outcome, email, username, reason) {
  const clean = (v) => String(v == null ? '' : v).replace(/[^\w@.+-]/g, '_').slice(0, 120);
  console.log(`[auth] event=${event} outcome=${outcome} email=${clean(String(email || '').toLowerCase()) || '-'} username=${clean(username) || '-'} reason=${reason}`);
}
function requireEmailConfirmation() {
  return /^(1|true|yes)$/i.test(String(process.env.REQUIRE_EMAIL_CONFIRMATION || '').trim());
}

function issueCode(email, purpose) {
  db.prepare('UPDATE email_codes SET used=1 WHERE email=? AND purpose=? AND used=0').run(email.toLowerCase(),purpose);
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
  const given=Buffer.from(sha256(String(code))), expected=Buffer.from(row.code_hash);
  if (given.length!==expected.length || !crypto.timingSafeEqual(given,expected)) {
    const attempts=(row.attempts||0)+1;
    db.prepare('UPDATE email_codes SET attempts=?, used=? WHERE id=?').run(attempts, attempts>=5?1:0, row.id);
    return false;
  }
  db.prepare('UPDATE email_codes SET used=1 WHERE id=?').run(row.id);
  return true;
}

router.post('/register', async (req, res) => {
  if (rateLimited(`${clientIp(req)}:register`,5,3600000)) return res.status(429).json({error:'too_many_attempts'});
  const { name, username, password } = req.body || {}; const email=String((req.body||{}).email||'').trim().toLowerCase();
  if (String(name||'').length>100||email.length>254||String(password||'').length>128) return res.status(400).json({error:'field_too_long'});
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
  const confirmationRequired = requireEmailConfirmation();
  db.prepare(`INSERT INTO users (id,name,username,email,password_hash,role,confirmed,created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(id, String(name).trim(), String(username).trim(), String(email).toLowerCase(), hashPassword(password), isFirst ? 'admin' : 'user', confirmationRequired ? 0 : 1, new Date().toISOString());
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (confirmationRequired) {
    const code = issueCode(email, 'confirm');
    await sendCode(email, code, 'confirm');
    return res.status(201).json({ user: ownUser(user), requiresConfirmation: true });
  }
  // Confirmation paused: no code, no email — sign the new user in now.
  const token = createSession(id);
  res.status(201).json({ token, user: ownUser(user), requiresConfirmation: false });
});

router.post('/confirm', async (req, res) => {
  const { email, code } = req.body || {};
  if (!email || !code) return res.status(400).json({ error: 'missing_fields' });
  if (rateLimited(`${clientIp(req)}:${String(email).toLowerCase()}:confirm`)) return res.status(429).json({ error: 'too_many_attempts' });
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email).toLowerCase());
  if (!user) return res.status(400).json({ error: 'invalid_code' });
  if (!validCode(email, code, 'confirm')) return res.status(400).json({ error: 'invalid_code' });
  db.prepare('UPDATE users SET confirmed=1 WHERE id=?').run(user.id);
  const token = createSession(user.id);
  res.json({ token, user: ownUser({ ...user, confirmed: 1 }) });
});

router.post('/login', (req, res) => {
  const { password } = req.body || {};
  const email = String((req.body || {}).email || '').trim();
  if (!email || !password) { logAuth('login', 'failure', email, '', 'missing_fields'); return res.status(400).json({ error: 'missing_fields' }); }
  if (rateLimited(`${clientIp(req)}:${String(email).toLowerCase()}:login`)) { logAuth('login', 'failure', email, '', 'rate_limited'); return res.status(429).json({ error: 'too_many_attempts' }); }
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email).toLowerCase());
  if (!user || !verifyPassword(password, user.password_hash)) { logAuth('login', 'failure', email, user ? user.username : '', user ? 'invalid_credentials' : 'no_such_account'); return res.status(401).json({ error: 'invalid_credentials', detail: 'Email or password is incorrect. Check both and try again.' }); }
  if (!user.confirmed) {
    if (requireEmailConfirmation()) { logAuth('login', 'failure', email, user.username, 'unconfirmed'); return res.status(403).json({ error: 'account_unconfirmed', requiresConfirmation: true }); }
    // Confirmation paused: let accounts stuck unconfirmed sign in, and mark
    // them confirmed so re-enabling confirmation later doesn't lock them out.
    db.prepare('UPDATE users SET confirmed=1 WHERE id=?').run(user.id);
    user.confirmed = 1;
  }
  const token = createSession(user.id);
  logAuth('login', 'success', email, user.username, 'ok');
  res.json({ token, user: ownUser(user) });
});

router.post('/logout', requireAuth, (req, res) => { deleteSession(req.token); res.json({ ok: true }); });

router.post('/forgot', async (req, res) => {
  const email=String((req.body||{}).email||'').trim().toLowerCase();
  // Always 200 — never reveal whether the account exists or is rate limited.
  const limited=rateLimited(`${clientIp(req)}:${email}:forgot`,3,900000)||rateLimited(`${email}:forgot-email`,5,3600000);
  let forgotUser = null;
  if (email && !limited) {
    forgotUser = db.prepare('SELECT id, username FROM users WHERE email=?').get(String(email).toLowerCase());
    if (forgotUser) { const code = issueCode(email, 'reset'); await sendCode(email, code, 'reset'); }
  }
  logAuth('forgot', limited ? 'failure' : 'success', email, forgotUser ? forgotUser.username : '', limited ? 'rate_limited' : (forgotUser ? 'code_sent' : 'no_such_account'));
  res.json({ ok: true });
});

router.post('/reset', async (req, res) => {
  const { code, newPassword } = req.body || {}; const email=String((req.body||{}).email||'').trim().toLowerCase();
  if (rateLimited(`${clientIp(req)}:${email}:reset`,10,900000)) { logAuth('reset', 'failure', email, '', 'rate_limited'); return res.status(429).json({error:'too_many_attempts'}); }
  if (!email || !code || !newPassword) { logAuth('reset', 'failure', email, '', 'missing_fields'); return res.status(400).json({ error: 'missing_fields' }); }
  if (String(newPassword).length < 8) { logAuth('reset', 'failure', email, '', 'password_too_short'); return res.status(400).json({ error: 'password_too_short' }); }
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(String(email).toLowerCase());
  if (!user) { logAuth('reset', 'failure', email, '', 'no_such_account'); return res.status(400).json({ error: 'invalid_code' }); }
  if (!validCode(email, code, 'reset')) { logAuth('reset', 'failure', email, user.username, 'invalid_code'); return res.status(400).json({ error: 'invalid_code' }); }
  db.prepare('UPDATE users SET password_hash=?, confirmed=1 WHERE id=?').run(hashPassword(newPassword), user.id);
  revokeSessions(user.id);
  const token = createSession(user.id);
  logAuth('reset', 'success', email, user.username, 'ok');
  res.json({ token, user: ownUser({ ...user, confirmed: 1 }) });
});

router.get('/me', requireAuth, (req, res) => res.json({ user: ownUser(req.user) }));
module.exports = router;
