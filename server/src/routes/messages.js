'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, publicUser, usernameFor } = require('../db');
const push = require('../push');
const { requireAuth, requireNotRestricted } = require('../auth');
const router = express.Router();

function isMember(conversationId, userId) {
  return !!db.prepare('SELECT 1 FROM conversation_participants WHERE conversation_id=? AND user_id=?').get(conversationId, userId);
}
// Push the other participant (never the sender) about a new message.
function notifyNewMessage(conversationId, senderId, preview) {
  const other = db.prepare(`SELECT p.user_id, u.message_alerts FROM conversation_participants p
    JOIN users u ON u.id=p.user_id
    WHERE p.conversation_id=? AND p.user_id<>? LIMIT 1`).get(conversationId, senderId);
  if (!other) return;
  // Settings: message alerts off = no message push (calls always ring).
  if (other.message_alerts === 0) return;
  const username = usernameFor(senderId);
  push.notifyUser(other.user_id, {
    title: username ? '@' + username : 'DOVECHEK',
    body: String(preview || '').slice(0, 160),
    data: { type: 'message', conversationId, username: username || '' },
    channelId: 'messages', collapseKey: 'conv-' + conversationId, ttlSeconds: 86400,
  });
}
function convoView(c, meId) {
  const other = db.prepare(`SELECT u.* FROM conversation_participants p JOIN users u ON u.id=p.user_id
    WHERE p.conversation_id=? AND p.user_id<>? LIMIT 1`).get(c.id, meId);
  const last = db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT 1').get(c.id);
  // Unread for ME: sender-visible receipt unstamped AND newer than my own
  // private read position (so badges clear even with read receipts off).
  const unread = db.prepare(`SELECT COUNT(*) n FROM messages m
    WHERE m.conversation_id=? AND m.sender_id<>? AND m.read_at IS NULL
    AND m.created_at > COALESCE((SELECT last_read_at FROM conversation_participants
      WHERE conversation_id=? AND user_id=?), '')`).get(c.id, meId, c.id, meId).n;
  return { id: c.id, otherUser: other ? publicUser(other) : null,
    lastMessage: last ? { id: last.id, text: last.text || (last.attachment_id ? attachmentLabel(last.attachment_id) : ''), senderId: last.sender_id, createdAt: last.created_at, readAt: last.read_at || null } : null,
    unreadCount: unread,
    updatedAt: c.updated_at };
}

// Read receipts (Dec 23, 2026): stamp read_at on every message in the
// conversation NOT sent by the reader. Only ever called after isMember().
// Broadcasts to participants so the sender's ticks turn blue live (polling
// is the fallback). Returns { readAt, marked } — marked 0 = nothing new.
function markRead(conversationId, readerId) {
  const now = new Date().toISOString();
  // Always advance the reader's private read position (their unread badge).
  db.prepare('UPDATE conversation_participants SET last_read_at=? WHERE conversation_id=? AND user_id=?')
    .run(now, conversationId, readerId);
  // Settings: read receipts off = sender never sees the read stamp.
  const reader = db.prepare('SELECT read_receipts FROM users WHERE id=?').get(readerId);
  if (reader && reader.read_receipts === 0) return { readAt: now, marked: 0 };
  const r = db.prepare(`UPDATE messages SET read_at=?
    WHERE conversation_id=? AND sender_id<>? AND read_at IS NULL`)
    .run(now, conversationId, readerId);
  const marked = Number(r.changes || 0);
  if (marked && global.__dovechekBroadcast) {
    global.__dovechekBroadcast(
      { type: 'messages_read', conversationId, readerId, readAt: now }, conversationId);
  }
  return { readAt: now, marked };
}

router.get('/conversations', requireAuth, (req, res) => {
  const rows = db.prepare(`SELECT c.* FROM conversations c JOIN conversation_participants p ON p.conversation_id=c.id
    WHERE p.user_id=? ORDER BY c.updated_at DESC`).all(req.user.id);
  res.json({ conversations: rows.map(c => convoView(c, req.user.id)) });
});

router.post('/conversations', requireAuth, requireNotRestricted, (req, res) => {
  const { userId } = req.body || {};
  if (!userId || userId === req.user.id) return res.status(400).json({ error: 'invalid_user' });
  const other = db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  if (!other) return res.status(404).json({ error: 'not_found' });
  // Idempotent: reuse an existing 1:1 conversation.
  const existing = db.prepare(`SELECT c.id FROM conversations c
    JOIN conversation_participants p1 ON p1.conversation_id=c.id AND p1.user_id=?
    JOIN conversation_participants p2 ON p2.conversation_id=c.id AND p2.user_id=?
    LIMIT 1`).get(req.user.id, userId);
  if (existing) return res.json({ conversation: convoView(db.prepare('SELECT * FROM conversations WHERE id=?').get(existing.id), req.user.id) });
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO conversations (id,created_at,updated_at) VALUES (?,?,?)').run(id, now, now);
  db.prepare('INSERT INTO conversation_participants (conversation_id,user_id) VALUES (?,?)').run(id, req.user.id);
  db.prepare('INSERT INTO conversation_participants (conversation_id,user_id) VALUES (?,?)').run(id, userId);
  res.json({ conversation: convoView(db.prepare('SELECT * FROM conversations WHERE id=?').get(id), req.user.id) });
});

// In-thread call events (Dec 23, 2026): calls between the two participants
// shown as cards inside the conversation, alongside the general Call
// history tab (unchanged). Legacy rows resolve outcome the same way the
// history endpoint does. Call events never touch messages.read_at/unread.
function callEventView(c, meId) {
  const outgoing = c.caller_id === meId;
  const outcome = c.outcome || (c.status === 'active' || c.status === 'ringing' ? 'ongoing'
    : c.answered_at ? 'completed' : outgoing ? 'cancelled' : 'missed');
  return { id: c.id, callerId: c.caller_id, calleeId: c.callee_id, kind: c.kind || 'audio',
    status: c.status, outcome,
    direction: outgoing ? 'outgoing' : (outcome === 'missed' ? 'missed' : 'incoming'),
    startedAt: c.created_at, answeredAt: c.answered_at || null, endedAt: c.ended_at || null,
    durationSeconds: (c.answered_at && c.ended_at)
      ? Math.max(0, Math.round((Date.parse(c.ended_at) - Date.parse(c.answered_at)) / 1000)) : null };
}
function notifyMissedCall(c) {
  const username = usernameFor(c.caller_id);
  push.notifyUser(c.callee_id, {
    title: 'Missed ' + (c.kind === 'video' ? 'video ' : '') + 'call',
    body: username ? '@' + username + ' called you on DOVECHEK' : 'You missed a DOVECHEK call',
    data: { type: 'missed_call', callId: c.id, kind: c.kind || 'audio', username: username || '' },
    channelId: 'messages', collapseKey: 'missed-' + c.id, ttlSeconds: 86400,
  });
}
function threadCallEvents(conversationId, meId, before, since) {
  const other = db.prepare(`SELECT user_id FROM conversation_participants
    WHERE conversation_id=? AND user_id<>? LIMIT 1`).get(conversationId, meId);
  if (!other) return [];
  const otherId = other.user_id;
  // Ringing >90s nobody answered = missed (same lazy sweep as calls route,
  // scoped to this pair) so the card appears even if history never opened.
  const cutoff = new Date(Date.now() - 90 * 1000).toISOString();
  const stale = db.prepare(`SELECT * FROM calls WHERE status='ringing' AND created_at<?
    AND ((caller_id=? AND callee_id=?) OR (caller_id=? AND callee_id=?))`)
    .all(cutoff, meId, otherId, otherId, meId);
  for (const c of stale) {
    const endedAt = new Date(Date.parse(c.created_at) + 90 * 1000).toISOString();
    db.prepare("UPDATE calls SET status='missed', outcome='missed', ended_at=?, updated_at=? WHERE id=? AND status='ringing'")
      .run(endedAt, new Date().toISOString(), c.id);
    if (global.__dovechekBroadcast) {
      const fresh = db.prepare('SELECT * FROM calls WHERE id=?').get(c.id);
      global.__dovechekBroadcast({ type: 'call_update', call: callEventView(fresh, meId) });
    }
    notifyMissedCall(c);
  }
  let sql = `SELECT * FROM calls
    WHERE ((caller_id=? AND callee_id=?) OR (caller_id=? AND callee_id=?))`;
  const params = [meId, otherId, otherId, meId];
  if (before) { sql += ' AND created_at<?'; params.push(before); }
  if (since) { sql += ' AND created_at>=?'; params.push(since); }
  sql += ' ORDER BY created_at DESC LIMIT 100';
  return db.prepare(sql).all(...params).reverse().map(c => callEventView(c, meId));
}

router.get('/conversations/:id/messages', requireAuth, (req, res) => {
  if (!isMember(req.params.id, req.user.id)) return res.status(403).json({ error: 'forbidden' });
  // Opening/fetching the thread = read. Only the recipient's incoming
  // messages are stamped (sender_id<>reader inside markRead), so the
  // sender fetching their own thread never marks their messages read.
  // Paginated history fetches (?before=) do not mark.
  if (!req.query.before) markRead(req.params.id, req.user.id);
  const limit = Math.min(Math.max(parseInt(req.query.limit || '50', 10) || 50, 1), 100);
  let rows;
  if (req.query.before) {
    rows = db.prepare('SELECT * FROM messages WHERE conversation_id=? AND created_at<? ORDER BY created_at DESC LIMIT ?')
      .all(req.params.id, req.query.before, limit);
  } else {
    rows = db.prepare('SELECT * FROM messages WHERE conversation_id=? ORDER BY created_at DESC LIMIT ?').all(req.params.id, limit);
  }
  rows.reverse();
  // Call cards only for the window on screen: when the message page is
  // full, calls older than the oldest shown message stay out (they are
  // still in general Call history); otherwise show the pair's calls.
  const since = rows.length >= limit ? rows[0].created_at : null;
  const callEvents = threadCallEvents(req.params.id, req.user.id, req.query.before || null, since);
  const convo = db.prepare('SELECT * FROM conversations WHERE id=?').get(req.params.id);
  res.json({ messages: rows.map(messageView), callEvents,
    conversation: convo ? convoView(convo, req.user.id) : null });
});

router.post('/conversations/:id/messages', requireAuth, requireNotRestricted, (req, res) => {
  if (!isMember(req.params.id, req.user.id)) return res.status(403).json({ error: 'forbidden' });
  const { text } = req.body || {};
  if (!text || !String(text).trim()) return res.status(400).json({ error: 'missing_fields', detail: 'text is required' });
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO messages (id,conversation_id,sender_id,text,created_at) VALUES (?,?,?,?,?)')
    .run(id, req.params.id, req.user.id, String(text), now);
  db.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(now, req.params.id);
  const msg = { id, conversationId: req.params.id, senderId: req.user.id, text: String(text), createdAt: now, readAt: null };
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'message', message: msg }, req.params.id);
  notifyNewMessage(req.params.id, req.user.id, String(text));
  res.status(201).json({ message: msg });
});

// Explicit mark-read (the GET above already piggybacks it; this is for
// clients that want to mark without refetching). Participants only.
router.post('/conversations/:id/read', requireAuth, (req, res) => {
  if (!isMember(req.params.id, req.user.id)) return res.status(403).json({ error: 'forbidden' });
  const { readAt, marked } = markRead(req.params.id, req.user.id);
  res.json({ ok: true, conversationId: req.params.id, readAt, marked });
});


// ---- File sharing + voice notes (Dec 23, 2026) ----
// Bytes on persistent disk DATA_DIR/attachments; metadata in DB. Raw-body
// upload (no multipart dependency): metadata via query string, caption via
// X-Message-Text header (encodeURIComponent). Allowlist only — no
// executables, scripts, HTML or SVG ever.
const fs = require('fs');
const path = require('path');
const { dataDir } = require('../db');
const ATTACH_DIR = path.join(dataDir, 'attachments');
fs.mkdirSync(ATTACH_DIR, { recursive: true });
const MB = 1024 * 1024;
// ext -> [kind, canonical mime, capBytes]
const ALLOW = {
  jpg: ['photo', 'image/jpeg', 5 * MB], jpeg: ['photo', 'image/jpeg', 5 * MB],
  png: ['photo', 'image/png', 5 * MB], gif: ['photo', 'image/gif', 5 * MB],
  webp: ['photo', 'image/webp', 5 * MB],
  mp4: ['video', 'video/mp4', 20 * MB], webm: ['video', 'video/webm', 20 * MB],
  mov: ['video', 'video/quicktime', 20 * MB], '3gp': ['video', 'video/3gpp', 20 * MB],
  mp3: ['audio', 'audio/mpeg', 20 * MB], m4a: ['audio', 'audio/mp4', 20 * MB],
  ogg: ['audio', 'audio/ogg', 20 * MB], wav: ['audio', 'audio/wav', 20 * MB],
  opus: ['audio', 'audio/opus', 20 * MB], aac: ['audio', 'audio/aac', 20 * MB],
  pdf: ['document', 'application/pdf', 20 * MB],
  txt: ['document', 'text/plain', 20 * MB],
  doc: ['document', 'application/msword', 20 * MB],
  docx: ['document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 20 * MB],
  xls: ['document', 'application/vnd.ms-excel', 20 * MB],
  xlsx: ['document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 20 * MB],
  ppt: ['document', 'application/vnd.ms-powerpoint', 20 * MB],
  pptx: ['document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 20 * MB],
  zip: ['document', 'application/zip', 20 * MB],
};
// Voice notes arrive as webm/opus (Chrome/Android) or mp4/m4a (Safari).
const VOICE_MIME = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };
function sanitizeName(name) {
  return String(name || 'file').replace(/[\\/\0-\x1f\x7f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120) || 'file';
}
function sniffOk(ext, buf) {
  const hex = (a, b) => buf.subarray(a, b).toString('hex');
  const ascii = (a, b) => buf.subarray(a, b).toString('latin1');
  switch (ext) {
    case 'jpg': case 'jpeg': return hex(0, 3) === 'ffd8ff';
    case 'png': return hex(0, 8) === '89504e470d0a1a0a';
    case 'gif': return ascii(0, 4) === 'GIF8';
    case 'webp': return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP';
    case 'pdf': return ascii(0, 5) === '%PDF-';
    case 'zip': case 'docx': case 'xlsx': case 'pptx': return hex(0, 4) === '504b0304';
    case 'doc': case 'xls': case 'ppt': return hex(0, 8) === 'd0cf11e0a1b11ae1';
    case 'mp4': case 'mov': case 'm4a': case '3gp': return ascii(4, 8) === 'ftyp';
    case 'webm': return hex(0, 4) === '1a45dfa3';
    case 'ogg': case 'opus': return ascii(0, 4) === 'OggS';
    case 'wav': return ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE';
    case 'mp3': return ascii(0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
    case 'aac': return buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0;
    case 'txt': return !buf.subarray(0, 4096).includes(0);
    default: return false;
  }
}
function attachmentView(a) {
  if (!a) return null;
  return { id: a.id, kind: a.kind, mime: a.mime, size: a.size, name: a.original_name,
    durationSeconds: a.duration_seconds, url: `/api/attachments/${a.id}` };
}
function messageView(m) {
  const att = m.attachment_id
    ? db.prepare('SELECT * FROM message_attachments WHERE id=?').get(m.attachment_id) : null;
  return { id: m.id, conversationId: m.conversation_id, senderId: m.sender_id,
    text: m.text, createdAt: m.created_at, readAt: m.read_at || null,
    attachment: attachmentView(att) };
}
const KIND_LABEL = { photo: '📷 Photo', video: '🎥 Video', audio: '🎵 Audio', voice: '🎤 Voice note', document: '📄 Document' };

function attachmentLabel(attId) {
  const a = db.prepare('SELECT kind, original_name FROM message_attachments WHERE id=?').get(attId);
  if (!a) return '📎 Attachment';
  return a.kind === 'document' ? '📄 ' + a.original_name : (KIND_LABEL[a.kind] || '📎 Attachment');
}
router.post('/conversations/:id/attachments', requireAuth, requireNotRestricted,
  express.raw({ type: () => true, limit: '21mb' }), (req, res) => {
  if (!isMember(req.params.id, req.user.id)) return res.status(403).json({ error: 'forbidden' });
  const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!buf.length) return res.status(400).json({ error: 'empty_file', detail: 'No file was received.' });
  const voice = req.query.voice === '1';
  let name = sanitizeName(req.query.filename);
  let ext = (name.split('.').pop() || '').toLowerCase();
  if (voice) {
    const declared = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    ext = VOICE_MIME[declared] || ext;
    if (!name.includes('.')) name = 'voice-note.' + ext;
  }
  const rule = ALLOW[ext];
  if (!rule) return res.status(415).json({ error: 'file_type_not_allowed', detail: 'That file type is not allowed on DOVECHEK.' });
  const [baseKind, mime, cap] = rule;
  const kind = voice ? 'voice' : baseKind;
  if (voice && baseKind !== 'audio' && ext !== 'webm') return res.status(415).json({ error: 'file_type_not_allowed', detail: 'Voice notes must be audio.' });
  if (buf.length > cap) return res.status(413).json({ error: 'file_too_large',
    detail: `${kind === 'photo' ? 'Photos' : 'Files'} must be under ${Math.round(cap / MB)} MB.` });
  if (!sniffOk(ext, buf)) return res.status(415).json({ error: 'file_type_mismatch', detail: 'The file contents do not match its type.' });
  let duration = parseFloat(req.query.duration);
  if (!isFinite(duration) || duration < 0) duration = null;
  if (voice && duration != null && duration > 125) return res.status(413).json({ error: 'voice_too_long', detail: 'Voice notes are limited to 2 minutes.' });
  let caption = '';
  try { caption = decodeURIComponent(String(req.headers['x-message-text'] || '')).slice(0, 2000); } catch { caption = ''; }
  const attId = crypto.randomUUID(), msgId = crypto.randomUUID(), now = new Date().toISOString();
  const stored = attId + '.' + ext;
  try { fs.writeFileSync(path.join(ATTACH_DIR, stored), buf); }
  catch (e) { console.error('[attachments] write failed', e); return res.status(500).json({ error: 'storage_failed', detail: 'The file could not be saved. Try again.' }); }
  db.prepare(`INSERT INTO message_attachments (id,conversation_id,sender_id,kind,mime,size,original_name,stored_name,duration_seconds,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(attId, req.params.id, req.user.id, kind, voice && ext === 'webm' ? 'audio/webm' : mime,
    buf.length, name, stored, (kind === 'audio' || kind === 'voice') ? duration : null, now);
  db.prepare('INSERT INTO messages (id,conversation_id,sender_id,text,created_at,attachment_id) VALUES (?,?,?,?,?,?)')
    .run(msgId, req.params.id, req.user.id, caption, now, attId);
  db.prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(now, req.params.id);
  const msg = messageView(db.prepare('SELECT * FROM messages WHERE id=?').get(msgId));
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'message', message: msg }, req.params.id);
  notifyNewMessage(req.params.id, req.user.id, caption || attachmentLabel(attId));
  res.status(201).json({ message: msg });
});

router.get('/attachments/:id', requireAuth, (req, res) => {
  const a = db.prepare('SELECT * FROM message_attachments WHERE id=?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not_found' });
  if (!isMember(a.conversation_id, req.user.id)) return res.status(403).json({ error: 'forbidden' });
  const file = path.join(ATTACH_DIR, a.stored_name);
  let stat; try { stat = fs.statSync(file); } catch { return res.status(404).json({ error: 'not_found' }); }
  const inline = ['photo', 'video', 'audio', 'voice'].includes(a.kind) || a.mime === 'application/pdf';
  res.setHeader('Content-Type', a.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${a.original_name.replace(/"/g, '')}"`);
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  if (range && (range[1] || range[2])) {
    let start = range[1] ? parseInt(range[1], 10) : 0;
    let end = range[2] ? parseInt(range[2], 10) : stat.size - 1;
    if (!range[1]) { start = Math.max(0, stat.size - parseInt(range[2], 10)); end = stat.size - 1; }
    if (start > end || start >= stat.size) { res.setHeader('Content-Range', `bytes */${stat.size}`); return res.status(416).end(); }
    end = Math.min(end, stat.size - 1);
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Length', end - start + 1);
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Length', stat.size);
  fs.createReadStream(file).pipe(res);
});

module.exports = router;
