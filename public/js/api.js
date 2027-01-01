// DOVECHEK API client — talks only to the contract in API-CONTRACT.md.
// Same-origin only. A ?api= override would send the bearer token to an
// attacker-chosen host, so it was removed Dec 23 2026 security package.
export const API_BASE = '';

export { PINNED_COUNTRIES, COUNTRY_NAMES, SUGGESTED_CITIES } from './countries.js?v=20261226b';
import { COUNTRY_NAMES } from './countries.js?v=20261226b';

// <option> list for a country <select>: pinned countries first, then the
// rest of the world alphabetically (COUNTRY_NAMES is already in that order).
export function countryOptions(selected) {
  return COUNTRY_NAMES.map(c =>
    `<option value="${esc(c)}"${c === selected ? ' selected' : ''}>${esc(c)}</option>`).join('');
}

export const CATEGORIES = ['crime', 'war', 'accident', 'flooding', 'fire', 'scam', 'road', 'health', 'other'];
export const SEVERITIES = ['low', 'medium', 'high', 'critical'];

// Real, verifiable official emergency numbers — used only as a fallback
// when /api/services/nearby is unreachable. Never invent local addresses.
export const EMERGENCY_FALLBACK = {
  Canada: [{ label: 'Emergency (police, fire, ambulance)', number: '911' }],
  Nigeria: [{ label: 'National Emergency Number', number: '112' }, { label: 'Police (alternative)', number: '199' }],
  UK: [{ label: 'Emergency', number: '999' }, { label: 'Emergency (EU)', number: '112' }, { label: 'Police (non-emergency)', number: '101' }],
  US: [{ label: 'Emergency (police, fire, ambulance)', number: '911' }],
};

export function getToken() { return localStorage.getItem('dovechek_token') || ''; }
export function setToken(t) { if (t) localStorage.setItem('dovechek_token', t); else localStorage.removeItem('dovechek_token'); }
export function getUser() { try { return JSON.parse(localStorage.getItem('dovechek_user') || 'null'); } catch { return null; } }
export function setUser(u) { if (u) localStorage.setItem('dovechek_user', JSON.stringify(u)); else localStorage.removeItem('dovechek_user'); }

export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `Request failed (${status})`);
    this.status = status; this.body = body;
  }
}

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) { const t = getToken(); if (t) headers.Authorization = 'Bearer ' + t; }
  let res;
  try {
    res = await fetch(API_BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (e) {
    throw new ApiError(0, { error: 'network_error', detail: 'Could not reach the DOVECHEK server. Check your connection and try again.' });
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok) throw new ApiError(res.status, data || { error: 'request_failed' });
  return data;
}

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function timeAgo(iso) {
  if (!iso) return '';
  const d = new Date(iso); const diff = Date.now() - d.getTime();
  if (isNaN(d.getTime()) || diff < 0) return d.toLocaleDateString();
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.floor(m / 60); if (h < 24) return h + 'h ago';
  const days = Math.floor(h / 24); if (days < 7) return days + 'd ago';
  return d.toLocaleDateString();
}
export function fmtDate(iso) { try { return new Date(iso).toLocaleString(); } catch { return iso || ''; } }
export function severityTag(s) { return `<span class="tag tag-sev-${esc(s || 'low')}">${esc(s || 'low')}</span>`; }
export function statusTag(v) {
  const cls = v === 'verified' ? 'tag-verified' : v === 'rejected' ? 'tag-rejected' : 'tag-pending';
  return `<span class="tag ${cls}">${esc(v || 'pending')}</span>`;
}
export function reportCard(r) {
  const loc = [r.city, r.country].filter(Boolean).join(', ');
  const href = '#/report/' + esc(r.id);
  const thumb = r.thumbnailUrl || (Array.isArray(r.photos) && r.photos.length ? r.photos[0] : '');
  const photos = thumb
    ? `<div style="margin:8px 0"><a href="${href}"><img src="${esc(thumb)}" alt="Photo attached to report" loading="lazy" style="max-height:180px;border-radius:10px"></a></div>` : '';
  // The whole card opens the report: on phones people tap the photo, the text
  // or the counts line — not just the title. The counts line is a real link so
  // tapping "comments" opens the report's comments instead of selecting text.
  return `<article class="report-card" style="cursor:pointer" onclick="location.hash='#/report/${esc(r.id)}'">
    <h3><a href="${href}">${esc(r.title)}</a></h3>
    <div class="report-meta">${loc ? esc(loc) + ' · ' : ''}${timeAgo(r.createdAt)}${r.authorUsername ? ' · by @' + esc(r.authorUsername) : ''}</div>
    <div style="margin-bottom:6px"><span class="tag tag-cat">${esc(r.category)}</span>${r.lgbt ? '<span class="tag tag-cat">LGBT Safety</span>' : ''}${severityTag(r.severity)}${statusTag(r.verification)}</div>
    ${photos}
    <p class="report-desc">${esc(r.description || '')}</p>
    <div class="report-meta"><a href="${href}">✓ ${r.confirmCount || 0} confirmed · ${r.commentCount || 0} comments</a> · <a href="${href}">View report &rarr;</a></div>
  </article>`;
}
// --- Image shrinking in the browser (feed speed, Dec 20 2026) ---
// Photos are resized before upload (max 1600px) and one small thumbnail
// (max 480px) is made from the first photo, so the home feed never has to
// download full-size photos. Falls back to the original data URL if the
// browser cannot decode/resize it.
export function resizeImageDataUrl(dataUrl, maxDim, quality = 0.82) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        if (scale >= 1 && dataUrl.length < 700000) return resolve(dataUrl);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch { resolve(dataUrl); }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
export const makeThumbnail = (dataUrl) => resizeImageDataUrl(dataUrl, 480, 0.72);

export function emptyReports(country) {
  return `<div class="empty"><strong>No reports here yet — be the first to report</strong>
    <p>Nothing has been reported${country ? ' in ' + esc(country) : ''} yet. If you see something, share it so others can check before they go.</p>
    <a class="btn btn-primary" href="#/report">Report something</a></div>`;
}
