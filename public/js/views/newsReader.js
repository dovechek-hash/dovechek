// In-app news reader: shows the full story inside DOVECHEK, with the
// original source one tap away. Route: #/news/read?url=<encoded story URL>.
// The body HTML comes from the server already sanitized (allowlist), so it
// is inserted as-is. When the publisher does not allow in-app reading the
// server answers ok:false and this view falls back to the original link.
import { api, esc } from '../api.js?v=20261219';

function articleUrl() {
  const m = (location.hash || '').match(/[?&]url=([^&]+)/);
  if (!m) return '';
  try { return decodeURIComponent(m[1]); } catch { return ''; }
}

export async function renderNewsReader(el) {
  const url = articleUrl();
  el.innerHTML = `<p style="margin-bottom:12px"><a href="#/home">&larr; Safety news</a></p>
    <div class="card" id="reader-box"><p class="muted">Loading the full story…</p></div>`;
  const box = el.querySelector('#reader-box');
  if (!url) {
    box.innerHTML = `<p class="muted">No story was selected.</p><p><a class="btn btn-navy" href="#/home">Back to news</a></p>`;
    return;
  }
  try {
    const data = await api('/api/news/read?url=' + encodeURIComponent(url), { auth: false });
    const a = data.article || {};
    const source = a.source || '';
    const date = a.publishedAt ? new Date(a.publishedAt).toLocaleDateString() : '';
    const meta = `${esc(source)}${date ? ' · ' + esc(date) : ''}`;
    const orig = `<a class="btn btn-navy" href="${esc(a.url || url)}" target="_blank" rel="noopener noreferrer">Read original at ${esc(source || 'the source')} ↗</a>`;
    if (data.ok && data.body) {
      const b = data.body;
      const originNote = data.fromRss ? `Full text from ${esc(source || 'the publisher')}’s news feed. ` : '';
      const hero = b.imageUrl ? `<img class="reader-hero" src="${esc(b.imageUrl)}" alt="">` : '';
      box.innerHTML = `
        <div class="news-source">${meta}</div>
        <h1 class="reader-title">${esc(b.title || a.title || 'News story')}</h1>
        ${b.byline ? `<p class="muted">${esc(b.byline)}</p>` : ''}
        ${hero}
        <div class="reader-actions">${orig}<a class="btn btn-ghost" href="#/home">Back to news</a></div>
        <div class="reader-body">${b.contentHtml}</div>
        <p class="muted" style="margin-top:18px">${originNote}Story from ${esc(source || 'the publisher')} — read here in DOVECHEK, or at the original site: <a href="${esc(a.url || url)}" target="_blank" rel="noopener noreferrer">open original ↗</a></p>`;
    } else {
      box.innerHTML = `
        <div class="news-source">${meta}</div>
        <h1 class="reader-title">${esc(a.title || 'News story')}</h1>
        <p class="muted">This publisher doesn't allow the full story to be read inside DOVECHEK, so please read it at the original site.</p>
        <div class="reader-actions">${orig}<a class="btn btn-ghost" href="#/home">Back to news</a></div>`;
    }
  } catch {
    box.innerHTML = `<p class="muted">The story could not be loaded right now. Please try again in a moment.</p>
      <p><a class="btn btn-navy" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Read original ↗</a> <a class="btn btn-ghost" href="#/home">Back to news</a></p>`;
  }
}
