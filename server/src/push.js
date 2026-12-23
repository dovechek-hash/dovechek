'use strict';
// Native push notifications via Firebase Cloud Messaging HTTP v1
// (Dec 23, 2026). Credentials come ONLY from the Render environment
// variable FCM_SERVICE_ACCOUNT_JSON (the whole Firebase service-account
// JSON, pasted by the owner). No key material lives in code or the repo.
// If the env var is missing/invalid, push is a graceful no-op (logged
// once) — messages and calls keep working exactly as before.
//
// OAuth2: service-account JWT (RS256, Node crypto — no extra dependency)
// exchanged at Google's token endpoint, scope firebase.messaging.
// FCM_ENDPOINT_URL / FCM_OAUTH_URL env overrides exist for tests (mock).
const crypto = require('crypto');
const { db } = require('./db');

let warnedMissing = false;
let cachedAccount = null;   // parsed service account (from env)
let cachedAccountRaw = null;
let cachedToken = null;     // { value, expiresAt }

function serviceAccount() {
  const raw = process.env.FCM_SERVICE_ACCOUNT_JSON || '';
  if (!raw.trim()) {
    if (!warnedMissing) {
      warnedMissing = true;
      console.log('[push] FCM_SERVICE_ACCOUNT_JSON not set — push notifications disabled (messages/calls unaffected).');
    }
    return null;
  }
  if (raw === cachedAccountRaw && cachedAccount) return cachedAccount;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed.client_email || !parsed.private_key || !parsed.project_id) throw new Error('missing fields');
    cachedAccount = parsed; cachedAccountRaw = raw; cachedToken = null;
    return parsed;
  } catch (e) {
    if (!warnedMissing) {
      warnedMissing = true;
      console.log('[push] FCM_SERVICE_ACCOUNT_JSON is not valid service-account JSON — push disabled.');
    }
    return null;
  }
}
function isConfigured() { return !!serviceAccount(); }

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function accessToken() {
  const acct = serviceAccount();
  if (!acct) return null;
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60 * 1000) return cachedToken.value;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: acct.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: acct.token_uri || 'https://oauth2.googleapis.com/token',
    iat: now, exp: now + 3600,
  }));
  const unsigned = header + '.' + claims;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsigned);
  const jwt = unsigned + '.' + b64url(signer.sign(acct.private_key));
  const tokenUrl = process.env.FCM_OAUTH_URL || acct.token_uri || 'https://oauth2.googleapis.com/token';
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt,
    }).toString(),
  });
  if (!res.ok) throw new Error('FCM OAuth failed: HTTP ' + res.status);
  const data = await res.json();
  cachedToken = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in || 3600) * 1000) };
  return cachedToken.value;
}

function tokensForUser(userId) {
  return db.prepare('SELECT token FROM device_tokens WHERE user_id=?').all(userId).map(r => r.token);
}
function pruneToken(token) {
  try { db.prepare('DELETE FROM device_tokens WHERE token=?').run(token); } catch { /* ignore */ }
}

// payload: { title, body, data:{...strings}, priority:'high'|'normal',
//            ttlSeconds, channelId, collapseKey }
async function sendToToken(token, payload) {
  const acct = serviceAccount();
  if (!acct) return { skipped: true };
  const access = await accessToken();
  const data = {};
  for (const [k, v] of Object.entries(payload.data || {})) data[k] = String(v ?? '');
  if (payload.title) data.title = String(payload.title);
  if (payload.body) data.body = String(payload.body);
  const message = {
    token,
    notification: { title: String(payload.title || 'DOVECHEK'), body: String(payload.body || '') },
    data,
    android: {
      priority: payload.priority === 'high' ? 'HIGH' : 'NORMAL',
      ttl: Math.max(0, Math.round(payload.ttlSeconds ?? 3600)) + 's',
      notification: {
        channel_id: payload.channelId || 'messages',
        ...(payload.priority === 'high' ? { sound: 'default' } : {}),
      },
      ...(payload.collapseKey ? { collapse_key: String(payload.collapseKey) } : {}),
    },
  };
  const url = process.env.FCM_ENDPOINT_URL ||
    `https://fcm.googleapis.com/v1/projects/${acct.project_id}/messages:send`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + access },
    body: JSON.stringify({ message }),
  });
  if (res.ok) return { ok: true };
  let errBody = null;
  try { errBody = await res.json(); } catch { /* ignore */ }
  const details = (errBody && errBody.error && errBody.error.details) || [];
  const errorCode = (details.find(d => d && d.errorCode) || {}).errorCode || '';
  const status = (errBody && errBody.error && errBody.error.status) || '';
  // Dead token (app uninstalled / token rotated): prune so we stop paying
  // for it. INVALID_ARGUMENT alone can mean a bad payload, so only prune
  // when FCM says the registration itself is gone/invalid.
  if (errorCode === 'UNREGISTERED' || status === 'NOT_FOUND' || res.status === 404) {
    pruneToken(token);
    return { ok: false, pruned: true, status: res.status, errorCode };
  }
  console.log('[push] FCM send failed HTTP ' + res.status + (errorCode ? ' ' + errorCode : ''));
  return { ok: false, status: res.status, errorCode };
}

// Fire-and-forget friendly: never throws. Returns a small summary.
async function sendToUser(userId, payload) {
  try {
    if (!isConfigured()) return { skipped: true, sent: 0 };
    const tokens = tokensForUser(userId);
    let sent = 0, pruned = 0;
    for (const token of tokens) {
      try {
        const r = await sendToToken(token, payload);
        if (r.ok) sent++;
        if (r.pruned) pruned++;
      } catch (e) {
        console.log('[push] send error:', e && e.message ? e.message : e);
      }
    }
    return { sent, pruned, tokens: tokens.length };
  } catch (e) {
    console.log('[push] sendToUser error:', e && e.message ? e.message : e);
    return { sent: 0, error: true };
  }
}
function notifyUser(userId, payload) {
  // Deliberately not awaited by request handlers.
  sendToUser(userId, payload).catch(() => {});
}

module.exports = { isConfigured, sendToUser, sendToToken, notifyUser, tokensForUser,
  _resetForTests() { warnedMissing = false; cachedAccount = null; cachedAccountRaw = null; cachedToken = null; } };
