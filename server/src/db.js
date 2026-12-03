'use strict';
// SQLite setup (node:sqlite, Node 24). DB file created on first run. No seed data.
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const dbPath = path.join(dataDir, 'dovechek.db');
const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'user',
  restricted INTEGER NOT NULL DEFAULT 0, restriction_reason TEXT,
  confirmed INTEGER NOT NULL DEFAULT 0,
  bio TEXT DEFAULT '', country TEXT DEFAULT '', city TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS email_codes (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, code_hash TEXT NOT NULL,
  purpose TEXT NOT NULL, expires_at TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY, author_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  lat REAL, lng REAL, address TEXT DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'medium', verification TEXT NOT NULL DEFAULT 'pending',
  photos TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS verification_history (
  id TEXT PRIMARY KEY, report_id TEXT NOT NULL REFERENCES reports(id),
  actor_id TEXT, status TEXT NOT NULL, note TEXT DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS flags (
  id TEXT PRIMARY KEY, report_id TEXT NOT NULL REFERENCES reports(id),
  user_id TEXT NOT NULL REFERENCES users(id), reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL,
  resolved_by TEXT, resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS moderation_log (
  id TEXT PRIMARY KEY, actor_id TEXT, action TEXT NOT NULL,
  target_type TEXT NOT NULL, target_id TEXT NOT NULL,
  reason TEXT DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL, title TEXT NOT NULL, body TEXT DEFAULT '',
  ref_type TEXT DEFAULT '', ref_id TEXT DEFAULT '',
  read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS conversation_participants (
  conversation_id TEXT NOT NULL REFERENCES conversations(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
  sender_id TEXT NOT NULL REFERENCES users(id), text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY, caller_id TEXT NOT NULL REFERENCES users(id),
  callee_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL DEFAULT 'audio',
  status TEXT NOT NULL DEFAULT 'ringing', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS call_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, call_id TEXT NOT NULL REFERENCES calls(id),
  sender_id TEXT NOT NULL, type TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS live_threads (
  id TEXT PRIMARY KEY, author_id TEXT NOT NULL REFERENCES users(id),
  title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  lat REAL, lng REAL, address TEXT DEFAULT '',
  country TEXT DEFAULT '', city TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS live_comments (
  id TEXT PRIMARY KEY, thread_id TEXT NOT NULL REFERENCES live_threads(id),
  author_id TEXT NOT NULL REFERENCES users(id), text TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reports_country ON reports(country);
CREATE INDEX IF NOT EXISTS idx_reports_created ON reports(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_user ON alerts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_signals_call ON call_signals(call_id, id);
`);

function rowToReport(r) {
  if (!r) return null;
  return { ...r, authorId: r.author_id, createdAt: r.created_at, updatedAt: r.updated_at,
    photos: safeJson(r.photos, []),
    location: { lat: r.lat, lng: r.lng, address: r.address || '' } };
}
function safeJson(s, fallback) { try { return JSON.parse(s); } catch { return fallback; } }
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, email: u.email || '', country: u.country || '', city: u.city || '',
    bio: u.bio || '', role: u.role, restricted: !!u.restricted, createdAt: u.created_at };
}
function createAlert(userId, type, title, body, refType = '', refId = '') {
  const { randomUUID } = require('crypto');
  db.prepare(`INSERT INTO alerts (id,user_id,type,title,body,ref_type,ref_id,read,created_at)
    VALUES (?,?,?,?,?,?,?,0,?)`).run(randomUUID(), userId, type, title, body, refType, refId, new Date().toISOString());
}
function logModeration(actorId, action, targetType, targetId, reason = '') {
  const { randomUUID } = require('crypto');
  db.prepare(`INSERT INTO moderation_log (id,actor_id,action,target_type,target_id,reason,created_at)
    VALUES (?,?,?,?,?,?,?)`).run(randomUUID(), actorId, action, targetType, targetId, reason, new Date().toISOString());
}
module.exports = { db, rowToReport, safeJson, publicUser, createAlert, logModeration };
