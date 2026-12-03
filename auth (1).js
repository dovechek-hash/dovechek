'use strict';
const crypto = require('crypto');
const { db } = require('./db');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }
function newToken() { return crypto.randomBytes(32).toString('hex'); }
function createSession(userId) {
  const token = newToken();
  const expires = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at,created_at) VALUES (?,?,?,?)')
    .run(sha256(token), userId, expires, new Date().toISOString());
  return token;
}
function lookupUserByToken(token) {
  if (!token) return null;
  const row = db.prepare('SELECT * FROM sessions WHERE token_hash=?').get(sha256(token));
  if (!row || new Date(row.expires_at) < new Date()) return null;
  return db.prepare('SELECT * FROM users WHERE id=?').get(row.user_id) || null;
}
function deleteSession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(sha256(token));
}
function genCode() { return String(Math.floor(100000 + Math.random() * 900000)); }

// In-memory rate limit: 5 attempts/min per IP+email (login/confirm).
const attempts = new Map();
function rateLimited(key) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter(t => now - t < 60_000);
  if (list.length >= 5) return true;
  list.push(now); attempts.set(key, list);
  return false;
}
function requireAuth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  const user = lookupUserByToken(token);
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  req.user = user; req.token = token; next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return res.status(403).json({ error: 'forbidden' });
    next();
  };
}
function requireNotRestricted(req, res, next) {
  if (req.user && req.user.restricted) return res.status(403).json({ error: 'account_restricted', detail: req.user.restriction_reason || 'Account is restricted.' });
  next();
}
module.exports = { hashPassword, verifyPassword, sha256, newToken, createSession, lookupUserByToken, deleteSession, genCode, rateLimited, requireAuth, requireRole, requireNotRestricted };
