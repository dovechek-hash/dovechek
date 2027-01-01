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
CREATE TABLE IF NOT EXISTS live_comment_flags (
  id TEXT PRIMARY KEY, comment_id TEXT NOT NULL REFERENCES live_comments(id),
  thread_id TEXT NOT NULL REFERENCES live_threads(id),
  user_id TEXT NOT NULL REFERENCES users(id), reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL,
  resolved_by TEXT, resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS news_articles (
  url TEXT PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL,
  published_at TEXT, fetched_at TEXT NOT NULL, rss_content TEXT NOT NULL DEFAULT '',
  image_url TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS news_article_bodies (
  url TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', byline TEXT NOT NULL DEFAULT '',
  content_html TEXT NOT NULL, image_url TEXT NOT NULL DEFAULT '', fetched_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS news_comments (
  id TEXT PRIMARY KEY, article_url TEXT NOT NULL REFERENCES news_articles(url),
  author_id TEXT NOT NULL REFERENCES users(id), text TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS news_comment_flags (
  id TEXT PRIMARY KEY, comment_id TEXT NOT NULL REFERENCES news_comments(id),
  article_url TEXT NOT NULL, user_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL, resolved_by TEXT, resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS report_comments (
  id TEXT PRIMARY KEY, report_id TEXT NOT NULL REFERENCES reports(id),
  author_id TEXT NOT NULL REFERENCES users(id), text TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS report_confirms (
  report_id TEXT NOT NULL REFERENCES reports(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (report_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_reports_country ON reports(country);
CREATE INDEX IF NOT EXISTS idx_reports_created ON reports(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_user ON alerts(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_signals_call ON call_signals(call_id, id);
CREATE INDEX IF NOT EXISTS idx_news_source ON news_articles(source, fetched_at DESC);
CREATE INDEX IF NOT EXISTS idx_live_flags_status ON live_comment_flags(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_live_flags_unique ON live_comment_flags(comment_id, user_id);
CREATE INDEX IF NOT EXISTS idx_news_comments_url ON news_comments(article_url, created_at);
CREATE INDEX IF NOT EXISTS idx_news_flags_status ON news_comment_flags(status, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_news_flags_unique ON news_comment_flags(comment_id, user_id);
`);

// News reader migration: news_articles.rss_content holds the feed's full
// text (content:encoded) so stories from publishers that block page fetches
// can still be read in-app. Runs on every start; no-op once the column exists.
const _codeCols=db.prepare('PRAGMA table_info(email_codes)').all().map(c=>c.name);
if(!_codeCols.includes('attempts')) db.exec('ALTER TABLE email_codes ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0');
const _newsCols = db.prepare('PRAGMA table_info(news_articles)').all().map(c => c.name);
if (!_newsCols.includes('rss_content')) {
  db.exec("ALTER TABLE news_articles ADD COLUMN rss_content TEXT NOT NULL DEFAULT ''");
}
// Feed photo migration: news_articles.image_url holds the story photo for
// the Facebook-style feed cards (and as a reader-hero fallback). Same
// run-on-start pattern; no-op once the column exists.
if (!_newsCols.includes('image_url')) {
  db.exec("ALTER TABLE news_articles ADD COLUMN image_url TEXT NOT NULL DEFAULT ''");
}

// Feed-speed migration (Dec 20, 2026): reports.thumbnail holds one small
// (~480px JPEG data URL) thumbnail of the first photo, made in the browser
// at upload time or by the moderation backfill. List endpoints serve only
// this (via /api/reports/:id/thumbnail); full photos stay on the report
// page. Originals are never altered. No-op once the column exists.
const _reportCols = db.prepare('PRAGMA table_info(reports)').all().map(c => c.name);
if (!_reportCols.includes('thumbnail')) {
  db.exec("ALTER TABLE reports ADD COLUMN thumbnail TEXT NOT NULL DEFAULT ''");
}

// Call-history migration (Dec 23, 2026): lifecycle stamps + outcome on
// calls, so history can show missed/outgoing/incoming + duration.
// Run-on-start, no-op once columns exist. Old rows: outcome backfilled
// from status (ended->completed, declined->declined); durations unknown.
const _callCols = db.prepare('PRAGMA table_info(calls)').all().map(c => c.name);
for (const [col, def] of [['answered_at','TEXT'],['ended_at','TEXT'],['outcome','TEXT'],['missed_seen','INTEGER NOT NULL DEFAULT 0']]) {
  if (!_callCols.includes(col)) db.exec(`ALTER TABLE calls ADD COLUMN ${col} ${def}`);
}
// Only answered calls are 'completed'. Unanswered legacy rows keep null
// outcome; history maps them cancelled (caller) / missed (callee).
db.exec("UPDATE calls SET outcome='completed' WHERE outcome IS NULL AND status='ended' AND answered_at IS NOT NULL");
db.exec("UPDATE calls SET outcome='declined' WHERE outcome IS NULL AND status='declined'");
// Repair Dec 23 first backfill, which marked every ended legacy row
// 'completed' even when never answered (no lifecycle stamps).
db.exec("UPDATE calls SET outcome=NULL WHERE outcome='completed' AND answered_at IS NULL AND ended_at IS NULL");
db.exec('CREATE INDEX IF NOT EXISTS idx_calls_caller ON calls(caller_id, created_at DESC)');
db.exec('CREATE INDEX IF NOT EXISTS idx_calls_callee ON calls(callee_id, created_at DESC)');

// Username migration: users.username is the public handle; users.name stays the
// private real name. Runs on every start; no-op once the column exists.
const _userCols = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!_userCols.includes('username')) {
  db.exec('ALTER TABLE users ADD COLUMN username TEXT');
  // Backfill from the email local-part: lowercase, keep [a-z0-9._-], 3-30 chars,
  // unique case-insensitively (append 2, 3, ... when taken).
  const _taken = new Set(db.prepare(`SELECT LOWER(username) u FROM users
    WHERE username IS NOT NULL AND TRIM(username) <> ''`).all().map(r => r.u));
  const _rows = db.prepare(`SELECT id, email FROM users
    WHERE username IS NULL OR TRIM(username) = ''`).all();
  for (const _row of _rows) {
    let _base = String(_row.email || '').split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 30);
    if (_base.length < 3) _base = (_base + 'user').slice(0, 30);
    let _candidate = _base, _n = 2;
    while (_taken.has(_candidate.toLowerCase())) {
      const _suffix = String(_n);
      _candidate = _base.slice(0, 30 - _suffix.length) + _suffix;
      _n++;
    }
    _taken.add(_candidate.toLowerCase());
    db.prepare('UPDATE users SET username=? WHERE id=?').run(_candidate, _row.id);
  }
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower ON users(LOWER(username))');

// Message attachments migration (Dec 23, 2026): file sharing + voice notes.
// File bytes live on the persistent disk (DATA_DIR/attachments), never in
// the DB/feed; this table is metadata only. messages.attachment_id links a
// message to its attachment (text may be empty for attachment-only sends).
db.exec(`CREATE TABLE IF NOT EXISTS message_attachments (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id),
  sender_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL,
  mime TEXT NOT NULL, size INTEGER NOT NULL, original_name TEXT NOT NULL DEFAULT '',
  stored_name TEXT NOT NULL, duration_seconds REAL, created_at TEXT NOT NULL)`);
const _msgCols = db.prepare('PRAGMA table_info(messages)').all().map(c => c.name);
if (!_msgCols.includes('attachment_id')) db.exec('ALTER TABLE messages ADD COLUMN attachment_id TEXT');
db.exec('CREATE INDEX IF NOT EXISTS idx_attachments_conv ON message_attachments(conversation_id, created_at)');

// Read-receipts migration (Dec 23, 2026): messages.read_at is stamped when
// the recipient opens the conversation (1:1 only — conversations are created
// with exactly two participants). Null = not yet read. Old messages stay
// null until the recipient next opens the thread. Run-on-start, no-op once
// the column exists.
if (!_msgCols.includes('read_at')) db.exec('ALTER TABLE messages ADD COLUMN read_at TEXT');
db.exec('CREATE INDEX IF NOT EXISTS idx_messages_unread ON messages(conversation_id, sender_id, read_at)');

// Native push (Dec 23, 2026): one row per device FCM token. Token is
// unique — re-registering the same device moves it to the signed-in user.
// Dead tokens are pruned by server/src/push.js when FCM reports them gone.
db.exec(`CREATE TABLE IF NOT EXISTS device_tokens (
  token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
  platform TEXT NOT NULL DEFAULT 'android',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens(user_id)');

// LGBT Safety migration (Jan 1, 2027): reports.lgbt is a section tag,
// separate from the incident category — a report keeps its true category
// (crime, war, health, other...) and can also appear in LGBT Safety.
// Default 0: no existing report is tagged automatically. Only a
// moderator/admin can set or clear it (routes/core.js), so nobody is
// outed by a keyword sweep or by another member's report.
// Run-on-start, no-op once the column exists.
const _reportCols2 = db.prepare('PRAGMA table_info(reports)').all().map(c => c.name);
if (!_reportCols2.includes('lgbt')) {
  db.exec('ALTER TABLE reports ADD COLUMN lgbt INTEGER NOT NULL DEFAULT 0');
}
db.exec('CREATE INDEX IF NOT EXISTS idx_reports_lgbt ON reports(lgbt, verification, created_at DESC)');

// Settings migration (Dec 26, 2026): per-user preferences + deletion stamp.
// read_receipts / message_alerts default ON (1) so existing behaviour is
// unchanged until a user turns them off in Settings. deleted_at marks an
// anonymised tombstone account (see routes/settings.js delete-account).
const _userCols2 = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!_userCols2.includes('read_receipts')) db.exec('ALTER TABLE users ADD COLUMN read_receipts INTEGER NOT NULL DEFAULT 1');
if (!_userCols2.includes('message_alerts')) db.exec('ALTER TABLE users ADD COLUMN message_alerts INTEGER NOT NULL DEFAULT 1');
if (!_userCols2.includes('deleted_at')) db.exec('ALTER TABLE users ADD COLUMN deleted_at TEXT');
// Private per-participant read position, so a user's own unread badge
// still clears when they open a thread even with read receipts OFF
// (messages.read_at — the sender-visible receipt — stays unstamped then).
const _partCols = db.prepare('PRAGMA table_info(conversation_participants)').all().map(c => c.name);
if (!_partCols.includes('last_read_at')) db.exec('ALTER TABLE conversation_participants ADD COLUMN last_read_at TEXT');

function rowToReport(r) {
  if (!r) return null;
  const author = db.prepare('SELECT username FROM users WHERE id=?').get(r.author_id);
  const commentCount = db.prepare('SELECT COUNT(*) c FROM report_comments WHERE report_id=?').get(r.id).c;
  const confirmCount = db.prepare('SELECT COUNT(*) c FROM report_confirms WHERE report_id=?').get(r.id).c;
  const photos = safeJson(r.photos, []);
  const { thumbnail, lgbt, ...rest } = r;
  return { ...rest, lgbt: !!lgbt, authorId: r.author_id, authorUsername: author ? (author.username || '') : '',
    commentCount, confirmCount, createdAt: r.created_at, updatedAt: r.updated_at,
    photos, photoCount: photos.length,
    thumbnailUrl: thumbnail ? `/api/reports/${r.id}/thumbnail` : null,
    location: { lat: r.lat, lng: r.lng, address: r.address || '' } };
}
// Light list view (feed speed, Dec 20 2026): same shape minus the full
// photos. Cards render thumbnailUrl; the report page loads full photos
// from GET /api/reports/:id. Rows for this view are selected WITHOUT the
// photos column (photo_count computed in SQL), so heavy data never leaves
// the database for a list.
function rowToReportLight(r) {
  if (!r) return null;
  const author = db.prepare('SELECT username FROM users WHERE id=?').get(r.author_id);
  const commentCount = db.prepare('SELECT COUNT(*) c FROM report_comments WHERE report_id=?').get(r.id).c;
  const confirmCount = db.prepare('SELECT COUNT(*) c FROM report_confirms WHERE report_id=?').get(r.id).c;
  const { thumbnail, photos, photo_count, lgbt, ...rest } = r;
  return { ...rest, lgbt: !!lgbt, authorId: r.author_id, authorUsername: author ? (author.username || '') : '',
    commentCount, confirmCount, createdAt: r.created_at, updatedAt: r.updated_at,
    photos: [], photoCount: photo_count || 0,
    thumbnailUrl: thumbnail ? `/api/reports/${r.id}/thumbnail` : null,
    location: { lat: r.lat, lng: r.lng, address: r.address || '' } };
}
// Columns for list queries: everything except the photos blob.
const REPORT_LIST_COLUMNS = `id, author_id, title, category, lgbt, description, country, city,
  lat, lng, address, severity, verification, thumbnail, created_at, updated_at,
  COALESCE(json_array_length(photos), 0) AS photo_count`;
function safeJson(s, fallback) { try { return JSON.parse(s); } catch { return fallback; } }
// Public identity: the username only — the real name (u.name) is NEVER exposed here.
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, username: u.username || '', email: u.email || '', country: u.country || '', city: u.city || '',
    bio: u.bio || '', role: u.role, restricted: !!u.restricted, createdAt: u.created_at };
}
// Self identity: public fields plus the private real name. Use ONLY for the
// requesting user's own responses (/me, register, confirm, login, reset).
function ownUser(u) {
  if (!u) return null;
  return { ...publicUser(u), name: u.name,
    settings: { readReceipts: u.read_receipts !== 0, messageAlerts: u.message_alerts !== 0 } };
}
function usernameFor(userId) {
  const row = db.prepare('SELECT username FROM users WHERE id=?').get(userId);
  return row ? (row.username || '') : '';
}
// Normalize for the "same as real name" check: lowercase, strip spaces and ._- .
function normalizeForCompare(s) { return String(s || '').toLowerCase().replace(/[\s._-]+/g, ''); }
// Returns null when valid, otherwise an error code: 'invalid_username',
// 'username_same_as_name' or 'username_in_use'. excludeId skips one user id
// (used when a user changes their own username).
function validateUsername(username, realName, excludeId) {
  if (username === undefined || username === null) return 'invalid_username';
  const u = String(username).trim();
  if (u.length < 3 || u.length > 30 || !/^[A-Za-z0-9._-]+$/.test(u)) return 'invalid_username';
  if (realName !== undefined && realName !== null && String(realName).trim() !== '') {
    const rn = String(realName).trim();
    if (u.toLowerCase() === rn.toLowerCase() || normalizeForCompare(u) === normalizeForCompare(rn)) return 'username_same_as_name';
  }
  const taken = excludeId
    ? db.prepare('SELECT id FROM users WHERE LOWER(username)=? AND id<>?').get(u.toLowerCase(), excludeId)
    : db.prepare('SELECT id FROM users WHERE LOWER(username)=?').get(u.toLowerCase());
  if (taken) return 'username_in_use';
  return null;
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
module.exports = { db, dataDir, rowToReport, rowToReportLight, REPORT_LIST_COLUMNS, safeJson, publicUser, ownUser, usernameFor, validateUsername, createAlert, logModeration };
