'use strict';
const express = require('express');
const crypto = require('crypto');
const { db, rowToReport, rowToReportLight, REPORT_LIST_COLUMNS, publicUser, ownUser, usernameFor, validateUsername, createAlert, logModeration } = require('../db');
const { requireAuth, requireRole, requireNotRestricted, lookupUserByToken, rateLimited } = require('../auth');
const { emergencyFor, CITIES } = require('../services-data');
const { COUNTRY_NAMES, normalizeCountry, normalizeCity } = require('../countries');
const router = express.Router();

const CATEGORIES = ['crime', 'war', 'accident', 'flooding', 'fire', 'scam', 'road', 'health', 'other'];
const SEVERITIES = ['low', 'medium', 'high', 'critical'];
const STATUSES = ['pending', 'verified', 'rejected'];

function haversineKm(aLat, aLng, bLat, bLng) {
  const R = 6371, dLat = (bLat - aLat) * Math.PI / 180, dLng = (bLng - aLng) * Math.PI / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * Math.PI / 180) * Math.cos(bLat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
// Raster-only image validation with magic bytes. SVG is rejected: served
// inline from our origin it can carry script (stored XSS).
function rasterDataUrl(p, maxLen) {
  if (typeof p !== 'string' || p.length > maxLen) return false;
  const m = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(p);
  if (!m) return false;
  let b; try { b = Buffer.from(m[2].slice(0, 64), 'base64'); } catch { return false; }
  if (m[1] === 'jpeg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (m[1] === 'png') return b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (m[1] === 'gif') return b.subarray(0,4).toString() === 'GIF8';
  return b.subarray(0,4).toString() === 'RIFF' && b.subarray(8,12).toString() === 'WEBP';
}
function validatePhotos(photos) {
  if (photos === undefined) return [];
  if (!Array.isArray(photos) || photos.length > 4) return null;
  for (const p of photos) if (!rasterDataUrl(p, 2800000)) return null;
  return photos;
}
function validateThumbnail(thumbnail) {
  if (thumbnail === undefined || thumbnail === null || thumbnail === '') return '';
  return rasterDataUrl(thumbnail, 200000) ? thumbnail : null;
}
function optionalUser(req){ const h=req.headers.authorization||''; return h.startsWith('Bearer ')?lookupUserByToken(h.slice(7)):null; }
function canSeeReport(req,r){ if(r.verification==='verified') return true; const me=optionalUser(req); return !!me&&(me.id===r.author_id||me.role==='moderator'||me.role==='admin'); }
// Public list caching: verified-only lists are identical for everyone, so
// they may cache briefly and revalidate with an ETag. Anything that could
// include pending/rejected reports is never publicly cached.
function sendList(req, res, payload, publicCache) {
  const body = JSON.stringify(payload);
  if (publicCache) {
    const etag = '"' + crypto.createHash('sha1').update(body).digest('hex') + '"';
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
  } else {
    res.setHeader('Cache-Control', 'private, no-store');
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.send(body);
}

// --- Users ---
router.get('/users/me', requireAuth, (req, res) => res.json({ user: ownUser(req.user) }));
router.patch('/users/me', requireAuth, (req, res) => {
  // Real name is NOT editable by the user (accountability for whistleblower reports).
  const { bio, country, city } = req.body || {};
  const normCountry = country === undefined ? undefined : normalizeCountry(country);
  if (normCountry === null) return res.status(400).json({ error: 'invalid_country', detail: 'Please choose a country from the list.' });
  const normCity = city === undefined ? undefined : normalizeCity(city);
  if (normCity === null) return res.status(400).json({ error: 'invalid_city', detail: 'City must be 80 characters or fewer.' });
  const u = req.user;
  db.prepare('UPDATE users SET bio=?, country=?, city=? WHERE id=?').run(
    bio !== undefined ? String(bio).slice(0,500) : (u.bio || ''),
    normCountry !== undefined ? normCountry : (u.country || ''),
    normCity !== undefined ? normCity : (u.city || ''), u.id);
  res.json({ user: ownUser(db.prepare('SELECT * FROM users WHERE id=?').get(u.id)) });
});
// Change the public username. Real name (private) is checked against, but never returned.
router.post('/me/username', requireAuth, (req, res) => {
  const { username } = req.body || {};
  const err = validateUsername(username, req.user.name, req.user.id);
  if (err) return res.status(400).json({ error: err });
  db.prepare('UPDATE users SET username=? WHERE id=?').run(String(username).trim(), req.user.id);
  res.json({ user: ownUser(db.prepare('SELECT * FROM users WHERE id=?').get(req.user.id)) });
});
router.get('/users/:id', requireAuth, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'not_found' });
  res.json(publicUser(u));
});

// --- Countries ---
router.get('/countries', (req, res) => res.json({ countries: COUNTRY_NAMES.map(c => ({ name: c, cities: CITIES[c] || [] })) }));

// --- Reports ---
router.post('/reports', requireAuth, requireNotRestricted, (req, res) => {
  if (rateLimited(`${req.user.id}:report-create`,20,3600000)) return res.status(429).json({error:'too_many_attempts'});
  const { title, category, description, country, city, location, severity, photos, thumbnail, lgbt } = req.body || {};
  if (String(title||'').length>160||String(description||'').length>5000) return res.status(400).json({error:'field_too_long'});
  if (!title || !category) return res.status(400).json({ error: 'missing_fields', detail: 'title and category are required' });
  if (!CATEGORIES.includes(category)) return res.status(400).json({ error: 'invalid_category' });
  if (severity && !SEVERITIES.includes(severity)) return res.status(400).json({ error: 'invalid_severity' });
  // LGBT Safety tag (Jan 1, 2027): separate from category. Only a
  // moderator/admin (e.g. the @dovecheknews desk) may set it at creation,
  // so a report can never out someone into the section without review.
  // Community reports are tagged later by a moderator if appropriate.
  if (lgbt !== undefined && ![true, false, 1, 0].includes(lgbt)) {
    return res.status(400).json({ error: 'invalid_lgbt', detail: 'LGBT Safety tag must be true or false.' });
  }
  const lgbtTag = (lgbt === true || lgbt === 1) ? 1 : 0;
  if (lgbtTag && req.user.role !== 'moderator' && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'forbidden', detail: 'Only moderators can add a report to LGBT Safety. A moderator can tag it during review.' });
  }
  const normCountry = normalizeCountry(country);
  if (normCountry === null) return res.status(400).json({ error: 'invalid_country', detail: 'Please choose a country from the list.' });
  const normCity = normalizeCity(city);
  if (normCity === null) return res.status(400).json({ error: 'invalid_city', detail: 'City must be 80 characters or fewer.' });
  const ph = validatePhotos(photos);
  if (ph === null) return res.status(400).json({ error: 'invalid_photos', detail: 'Up to 4 photos, each a data URL under ~2 MB' });
  const thumb = validateThumbnail(thumbnail);
  if (thumb === null) return res.status(400).json({ error: 'invalid_thumbnail', detail: 'Thumbnail must be a small image data URL' });
  const loc = location || {};
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare(`INSERT INTO reports (id,author_id,title,category,lgbt,description,country,city,lat,lng,address,severity,verification,photos,thumbnail,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, req.user.id, String(title).trim(), category, lgbtTag, String(description || ''),
    normCountry, normCity, (isFinite(loc.lat)&&Math.abs(loc.lat)<=90)?loc.lat:null, (isFinite(loc.lng)&&Math.abs(loc.lng)<=180)?loc.lng:null, String(loc.address||'').slice(0,300),
    severity || 'medium', 'pending', JSON.stringify(ph), ph.length ? thumb : '', now, now);
  const report = rowToReport(db.prepare('SELECT * FROM reports WHERE id=?').get(id));
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'report_created', report: { ...report, photos: [] } });
  res.status(201).json({ report });
});

router.get('/reports', (req, res) => {
  const { country, city, category, status, q } = req.query;
  const limit = Math.min(Math.max(parseInt(req.query.limit || '20', 10) || 20, 1), 100);
  const offset = Math.max(parseInt(req.query.offset || '0', 10) || 0, 0);
  const where = [], params = [];
  if (country) { where.push('LOWER(country)=LOWER(?)'); params.push(normalizeCountry(country) || country); }
  if (city) {
    const normCity = normalizeCity(city);
    if (normCity === null) return res.status(400).json({ error: 'invalid_city', detail: 'City must be 80 characters or fewer.' });
    if (normCity) { where.push('LOWER(city)=LOWER(?)'); params.push(normCity); }
  }
  if (category) { where.push('category=?'); params.push(category); }
  // LGBT Safety section filter: ?lgbt=1 returns only tagged reports.
  // The verified-only rule below still applies to the public list, so a
  // tagged pending report never appears in the section before review.
  if (req.query.lgbt !== undefined) {
    if (!['1', 'true'].includes(String(req.query.lgbt).toLowerCase())) {
      return res.status(400).json({ error: 'invalid_lgbt_filter', detail: 'Use lgbt=1 to show the LGBT Safety section.' });
    }
    where.push('lgbt=1');
  }
  const me = optionalUser(req);
  const isMod = me && (me.role==='moderator'||me.role==='admin');
  if (req.query.mine==='1') {
    if (!me) return res.status(401).json({error:'unauthorized'});
    where.push('author_id=?'); params.push(me.id);
    if (status) { if (!STATUSES.includes(status)) return res.status(400).json({error:'invalid_status'}); where.push('verification=?'); params.push(status); }
  } else if (status && status!=='verified') {
    if (!isMod) return res.status(403).json({error:'forbidden'});
    where.push('verification=?'); params.push(status);
  } else {
    // Public list is verified-only, whatever was asked for.
    where.push("verification='verified'");
  }
  if (q) { where.push('(title LIKE ? OR description LIKE ? OR city LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) c FROM reports ${w}`).get(...params).c;
  const rows = db.prepare(`SELECT ${REPORT_LIST_COLUMNS} FROM reports ${w} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
  // Only a verified-only list is public-cacheable; no-status/pending lists
  // (moderation queue, profile) must never sit in a shared cache.
  sendList(req, res, { reports: rows.map(rowToReportLight), total }, req.query.mine!=='1' && (!status || status==='verified'));
});

router.get('/reports/nearby', (req, res) => {
  const lat = parseFloat(req.query.lat), lng = parseFloat(req.query.lng);
  const radiusKm = parseFloat(req.query.radiusKm || '10');
  if (Number.isNaN(lat) || Number.isNaN(lng)) return res.status(400).json({ error: 'missing_location', detail: 'lat and lng are required' });
  const rows = db.prepare(`SELECT ${REPORT_LIST_COLUMNS} FROM reports WHERE verification='verified' AND lat IS NOT NULL AND lng IS NOT NULL ORDER BY created_at DESC LIMIT 500`).all();
  const reports = rows.map(rowToReportLight).filter(r => haversineKm(lat, lng, r.location.lat, r.location.lng) <= radiusKm);
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ reports });
});

// One small thumbnail image per report, cacheable by the browser so repeat
// feed visits download no image data at all. Thumbnails only ever fill in
// (never replaced), so a day-long cache is safe.
router.get('/reports/:id/thumbnail', (req, res) => {
  const r = db.prepare('SELECT thumbnail, verification, author_id FROM reports WHERE id=?').get(req.params.id);
  if (r && !canSeeReport(req,r)) return res.status(404).json({error:'not_found'});
  const m = r && /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/i.exec(r.thumbnail || '');
  if (!m) return res.status(404).json({ error: 'not_found' });
  const buf = Buffer.from(m[2], 'base64');
  const etag = '"' + crypto.createHash('sha1').update(buf).digest('hex') + '"';
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=86400');
  if (req.headers['if-none-match'] === etag) return res.status(304).end();
  res.setHeader('Content-Type', m[1].toLowerCase());
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
  res.setHeader('Content-Length', buf.length);
  res.send(buf);
});

router.get('/reports/:id', (req, res) => {
  const r = db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id);
  if (!r || !canSeeReport(req,r)) return res.status(404).json({ error: 'not_found' });
  const history = db.prepare('SELECT * FROM verification_history WHERE report_id=? ORDER BY created_at').all(r.id)
    .map(h => ({ id: h.id, status: h.status, note: h.note, actorId: h.actor_id, createdAt: h.created_at }));
  // Optional auth: report detail is public, but a logged-in reader gets confirmedByMe.
  let confirmedByMe = false;
  const h = req.headers.authorization || '';
  const me = h.startsWith('Bearer ') ? lookupUserByToken(h.slice(7)) : null;
  if (me) confirmedByMe = !!db.prepare('SELECT 1 FROM report_confirms WHERE report_id=? AND user_id=?').get(r.id, me.id);
  res.json({ report: { ...rowToReport(r), confirmedByMe, verificationHistory: history } });
});

// --- Report comments + confirms ("Confirm — I saw this too") ---
// There is no like/heart anywhere: confirmation is the only endorsement, and
// comment deletion by the author or a moderator/admin is the moderation path.
function commentView(c) {
  return { id: c.id, reportId: c.report_id, authorId: c.author_id,
    authorUsername: usernameFor(c.author_id), text: c.text, createdAt: c.created_at };
}
router.get('/reports/:id/comments', (req, res) => {
  const r = db.prepare('SELECT id, verification, author_id FROM reports WHERE id=?').get(req.params.id);
  if (r && !canSeeReport(req,r)) return res.status(404).json({error:'not_found'});
  if (!r) return res.status(404).json({ error: 'not_found' });
  const rows = db.prepare('SELECT * FROM report_comments WHERE report_id=? ORDER BY created_at ASC').all(r.id);
  res.json({ comments: rows.map(commentView) });
});
router.post('/reports/:id/comments', requireAuth, requireNotRestricted, (req, res) => {
  if (rateLimited(`${req.user.id}:report-comment`,30,600000)) return res.status(429).json({error:'too_many_attempts'});
  const r = db.prepare('SELECT id, verification, author_id FROM reports WHERE id=?').get(req.params.id);
  if (r && !canSeeReport(req,r)) return res.status(404).json({error:'not_found'});
  if (!r) return res.status(404).json({ error: 'not_found' });
  const { text } = req.body || {};
  if (!text || !String(text).trim()) return res.status(400).json({ error: 'missing_fields', detail: 'text is required' });
  if (String(text).length > 1000) return res.status(400).json({ error: 'comment_too_long', detail: 'Comments are limited to 1000 characters' });
  const id = crypto.randomUUID(), now = new Date().toISOString();
  db.prepare('INSERT INTO report_comments (id,report_id,author_id,text,created_at) VALUES (?,?,?,?,?)')
    .run(id, r.id, req.user.id, String(text), now);
  res.status(201).json({ comment: commentView(db.prepare('SELECT * FROM report_comments WHERE id=?').get(id)) });
});
router.delete('/reports/:id/comments/:commentId', requireAuth, (req, res) => {
  const c = db.prepare('SELECT * FROM report_comments WHERE id=? AND report_id=?').get(req.params.commentId, req.params.id);
  if (!c) return res.status(404).json({ error: 'not_found' });
  const isMod = req.user.role === 'moderator' || req.user.role === 'admin';
  if (c.author_id !== req.user.id && !isMod) return res.status(403).json({ error: 'forbidden' });
  db.prepare('DELETE FROM report_comments WHERE id=?').run(c.id);
  if (isMod && c.author_id !== req.user.id) logModeration(req.user.id, 'comment_delete', 'report_comment', c.id, '');
  res.json({ ok: true });
});
router.post('/reports/:id/confirm', requireAuth, requireNotRestricted, (req, res) => {
  const r = db.prepare('SELECT id, verification, author_id FROM reports WHERE id=?').get(req.params.id);
  if (r && !canSeeReport(req,r)) return res.status(404).json({error:'not_found'});
  if (!r) return res.status(404).json({ error: 'not_found' });
  const existing = db.prepare('SELECT 1 FROM report_confirms WHERE report_id=? AND user_id=?').get(r.id, req.user.id);
  let confirmed;
  if (existing) {
    db.prepare('DELETE FROM report_confirms WHERE report_id=? AND user_id=?').run(r.id, req.user.id);
    confirmed = false;
  } else {
    db.prepare('INSERT INTO report_confirms (report_id,user_id,created_at) VALUES (?,?,?)')
      .run(r.id, req.user.id, new Date().toISOString());
    confirmed = true;
  }
  const confirmCount = db.prepare('SELECT COUNT(*) c FROM report_confirms WHERE report_id=?').get(r.id).c;
  res.json({ confirmed, confirmCount });
});

router.post('/reports/:id/flag', requireAuth, (req, res) => {
  const r = db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id);
  if (!r || !canSeeReport(req,r)) return res.status(404).json({ error: 'not_found' });
  const { reason } = req.body || {};
  if (!reason) return res.status(400).json({ error: 'missing_fields', detail: 'reason is required' });
  db.prepare('INSERT INTO flags (id,report_id,user_id,reason,status,created_at) VALUES (?,?,?,?,?,?)')
    .run(crypto.randomUUID(), r.id, req.user.id, String(reason).slice(0,500), 'open', new Date().toISOString());
  res.json({ ok: true });
});

// Moderators/admins can correct a report's category (e.g. conflict stories
// filed under "other" before the War category existed).
router.patch('/reports/:id/category', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const r = db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'not_found' });
  const { category } = req.body || {};
  if (!CATEGORIES.includes(category)) return res.status(400).json({ error: 'invalid_category' });
  const now = new Date().toISOString();
  db.prepare('UPDATE reports SET category=?, updated_at=? WHERE id=?').run(category, now, r.id);
  logModeration(req.user.id, 'recategorize', 'report', r.id, `${r.category} -> ${category}`);
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'report_recategorized', reportId: r.id, category });
  res.json({ report: rowToReport(db.prepare('SELECT * FROM reports WHERE id=?').get(r.id)) });
});

// Moderators/admins can add/remove the LGBT Safety tag on a report.
// This is also the backfill path for older reports: tag them one by one
// after review — never by keyword sweep (outing/misclassification risk).
router.patch('/reports/:id/lgbt', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const r = db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'not_found' });
  const { lgbt } = req.body || {};
  if (![true, false, 1, 0].includes(lgbt)) {
    return res.status(400).json({ error: 'invalid_lgbt', detail: 'Choose whether this report belongs in LGBT Safety (true) or not (false).' });
  }
  const tag = (lgbt === true || lgbt === 1) ? 1 : 0;
  const now = new Date().toISOString();
  db.prepare('UPDATE reports SET lgbt=?, updated_at=? WHERE id=?').run(tag, now, r.id);
  logModeration(req.user.id, tag ? 'lgbt_tag' : 'lgbt_untag', 'report', r.id, tag ? 'Added to LGBT Safety' : 'Removed from LGBT Safety');
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'report_lgbt_tagged', reportId: r.id, lgbt: !!tag });
  res.json({ report: rowToReport(db.prepare('SELECT * FROM reports WHERE id=?').get(r.id)) });
});

// Moderators/admins can correct a report's country/city (e.g. news updates
// filed under a desk city before every country was offered).
router.patch('/reports/:id/location', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const r = db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'not_found' });
  const { country, city } = req.body || {};
  const normCountry = normalizeCountry(country);
  if (!normCountry) return res.status(400).json({ error: 'invalid_country', detail: 'Please choose a country from the list.' });
  const normCity = normalizeCity(city);
  if (normCity === null) return res.status(400).json({ error: 'invalid_city', detail: 'City must be 80 characters or fewer.' });
  const now = new Date().toISOString();
  db.prepare('UPDATE reports SET country=?, city=?, updated_at=? WHERE id=?').run(normCountry, normCity, now, r.id);
  logModeration(req.user.id, 'relocate', 'report', r.id, `${r.city || ''}, ${r.country || ''} -> ${normCity || '(whole country)'}, ${normCountry}`);
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'report_relocated', reportId: r.id, country: normCountry, city: normCity });
  res.json({ report: rowToReport(db.prepare('SELECT * FROM reports WHERE id=?').get(r.id)) });
});

router.post('/reports/:id/verify', requireAuth, requireRole('moderator', 'admin'), (req, res) => {
  const r = db.prepare('SELECT * FROM reports WHERE id=?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'not_found' });
  const { status, note } = req.body || {};
  if (!['verified', 'rejected'].includes(status)) return res.status(400).json({ error: 'invalid_status' });
  const now = new Date().toISOString();
  db.prepare('UPDATE reports SET verification=?, updated_at=? WHERE id=?').run(status, now, r.id);
  db.prepare('INSERT INTO verification_history (id,report_id,actor_id,status,note,created_at) VALUES (?,?,?,?,?,?)')
    .run(crypto.randomUUID(), r.id, req.user.id, status, String(note || ''), now);
  logModeration(req.user.id, status === 'verified' ? 'verify' : 'reject', 'report', r.id, String(note || ''));
  createAlert(r.author_id, 'verification',
    status === 'verified' ? 'Your report was verified' : 'Your report was rejected',
    `"${r.title}" was ${status}. ${note || ''}`.trim(), 'report', r.id);
  if (status === 'verified' && r.country) {
    // Notify other users in the same country (capped) about the new verified report.
    const others = db.prepare('SELECT id FROM users WHERE country=? AND id<>? AND confirmed=1 LIMIT 100').all(r.country, r.author_id);
    for (const o of others) createAlert(o.id, 'new_report', `New verified report in ${r.country}`,
      `"${r.title}" — ${r.city || r.country} (${r.severity})`, 'report', r.id);
  }
  if (global.__dovechekBroadcast) global.__dovechekBroadcast({ type: 'report_verified', reportId: r.id, status });
  res.json({ report: rowToReport(db.prepare('SELECT * FROM reports WHERE id=?').get(r.id)) });
});

// --- Route safety ---
router.get('/route-safety', (req, res) => {
  const fromLat = parseFloat(req.query.fromLat), fromLng = parseFloat(req.query.fromLng);
  const toLat = parseFloat(req.query.toLat), toLng = parseFloat(req.query.toLng);
  if ([fromLat, fromLng, toLat, toLng].some(Number.isNaN)) return res.status(400).json({ error: 'missing_location' });
  const buf = 0.15;
  const minLat = Math.min(fromLat, toLat) - buf, maxLat = Math.max(fromLat, toLat) + buf;
  const minLng = Math.min(fromLng, toLng) - buf, maxLng = Math.max(fromLng, toLng) + buf;
  const rows = db.prepare(`SELECT ${REPORT_LIST_COLUMNS} FROM reports WHERE verification='verified' AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?
    ORDER BY created_at DESC LIMIT 200`).all(minLat, maxLat, minLng, maxLng);
  const reports = rows.map(rowToReportLight);
  const bySeverity = {}; for (const r of reports) bySeverity[r.severity] = (bySeverity[r.severity] || 0) + 1;
  const summary = { total: reports.length, bySeverity,
    level: reports.some(r => r.severity === 'critical') ? 'critical' : reports.some(r => r.severity === 'high') ? 'high' : reports.length ? 'moderate' : 'clear' };
  res.setHeader('Cache-Control', 'private, no-store');
  res.json({ reports, summary });
});

// --- Services ---
router.get('/services/nearby', (req, res) => {
  const info = emergencyFor(req.query.country || '');
  res.json({ emergencyNumbers: info.numbers, resources: info.resources });
});

module.exports = router;
