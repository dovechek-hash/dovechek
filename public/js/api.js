// DOVECHEK API client — talks only to the contract in API-CONTRACT.md.
// Same-origin by default; base can be overridden via ?api= for local dev only.
const params = new URLSearchParams(location.search);
export const API_BASE = params.get('api') || '';

export const COUNTRIES = {
  Canada: ['Toronto', 'Vancouver', 'Montreal', 'Calgary', 'Ottawa', 'Edmonton', 'Winnipeg', 'Quebec City', 'Halifax', 'Victoria'],
  Nigeria: ['Lagos', 'Abuja', 'Kano', 'Ibadan', 'Port Harcourt', 'Benin City', 'Enugu', 'Abeokuta', 'Jos', 'Abakaliki'],
  UK: ['London', 'Manchester', 'Birmingham', 'Leeds', 'Glasgow', 'Liverpool', 'Bristol', 'Edinburgh', 'Sheffield', 'Cardiff'],
  US: ['New York', 'Los Angeles', 'Chicago', 'Houston', 'Phoenix', 'Philadelphia', 'San Antonio', 'San Diego', 'Dallas', 'Austin'],
};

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
  const photos = Array.isArray(r.photos) && r.photos.length
    ? `<div style="margin:8px 0"><a href="${href}"><img src="${esc(r.photos[0])}" alt="Photo attached to report" style="max-height:180px;border-radius:10px"></a></div>` : '';
  // The whole card opens the report: on phones people tap the photo, the text
  // or the counts line — not just the title. The counts line is a real link so
  // tapping "comments" opens the report's comments instead of selecting text.
  return `<article class="report-card" style="cursor:pointer" onclick="location.hash='#/report/${esc(r.id)}'">
    <h3><a href="${href}">${esc(r.title)}</a></h3>
    <div class="report-meta">${loc ? esc(loc) + ' · ' : ''}${timeAgo(r.createdAt)}${r.authorUsername ? ' · by @' + esc(r.authorUsername) : ''}</div>
    <div style="margin-bottom:6px"><span class="tag tag-cat">${esc(r.category)}</span>${severityTag(r.severity)}${statusTag(r.verification)}</div>
    ${photos}
    <p class="report-desc">${esc(r.description || '')}</p>
    <div class="report-meta"><a href="${href}">✓ ${r.confirmCount || 0} confirmed · ${r.commentCount || 0} comments</a> · <a href="${href}">View report &rarr;</a></div>
  </article>`;
}
export function emptyReports(country) {
  return `<div class="empty"><strong>No reports here yet — be the first to report</strong>
    <p>Nothing has been reported${country ? ' in ' + esc(country) : ''} yet. If you see something, share it so others can check before they go.</p>
    <a class="btn btn-primary" href="#/report">Report something</a></div>`;
}
