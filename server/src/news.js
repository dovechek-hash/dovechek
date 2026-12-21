'use strict';
// Safety news from 7 named publishers (RSS, server-side, no key needed).
// On any failure a source simply contributes nothing new — never invent
// articles. Articles are stored in SQLite (news_articles) and refreshed every
// 30 minutes, so the feed survives restarts. Per-source failure isolation:
// one dead feed (e.g. a 403) must not empty the whole feed.
const Parser = require('rss-parser');
const { db } = require('./db');

// media:content / media:thumbnail are not parsed by default — ask for them,
// they carry most publishers' story photos.
const parser = new Parser({ headers: { 'User-Agent': 'DOVECHEK/1.0' },
  customFields: { item: [['media:content', 'mediaContent'], ['media:thumbnail', 'mediaThumbnail']] } });

const SOURCES = [
  { name: 'CBC', country: 'Canada', url: 'https://www.cbc.ca/webfeed/rss/rss-topstories' },
  { name: 'Global News', country: 'Canada', url: 'https://globalnews.ca/feed/' },
  { name: 'BBC', country: 'UK', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { name: 'Premium Times', country: 'Nigeria', url: 'https://www.premiumtimesng.com/feed/' },
  { name: 'Vanguard', country: 'Nigeria', url: 'https://www.vanguardngr.com/feed/' },
  { name: 'Channels TV', country: 'Nigeria', url: 'https://www.channelstv.com/feed/' },
  { name: 'NPR', country: 'US', url: 'https://feeds.npr.org/1001/rss.xml' },
];
const REFRESH_MS = 30 * 60 * 1000;
// Archive: articles are kept permanently (headline, photo, link) so the
// Archive page can search all agency news ever received. Only the bulky
// stored feed text is trimmed after 7 days to keep the database small —
// the reader re-fetches the original page for older stories, and the
// archive entry itself is never deleted.
const RSS_TEXT_KEEP_MS = 7 * 24 * 60 * 60 * 1000;
const LIMIT = 20;

let lastRefreshAt = 0;
let refreshInFlight = null;

function sourceByName(name) {
  return SOURCES.find(s => s.name.toLowerCase() === String(name || '').trim().toLowerCase()) || null;
}

function sourcesFor(country) {
  const c = String(country || '').trim().toLowerCase();
  if (!c || c === 'global') return SOURCES;
  return SOURCES.filter(s => s.country.toLowerCase() === c);
}

// Story photo for the Facebook-style feed cards: enclosure, media:content /
// media:thumbnail, then the first image in the feed text. CBC and NPR feeds
// carry no per-item image, so those are filled in from the article page's
// og:image (see fillMissingImages) — a card without a photo stays text-only.
function mediaUrl(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) { for (const x of v) { const u = mediaUrl(x); if (u) return u; } return ''; }
  if (typeof v === 'object') return String(v.$?.url || v.url || '');
  return '';
}
function firstImgSrc(html) {
  const m = String(html || '').match(/<img[^>]*\ssrc="([^"]+)"/i);
  return m ? m[1] : '';
}
function pickImage(item) {
  const cands = [
    item.enclosure && String(item.enclosure.type || '').startsWith('image/') ? item.enclosure.url : '',
    mediaUrl(item.mediaContent),
    mediaUrl(item.mediaThumbnail),
    item.image ? (typeof item.image === 'string' ? item.image : item.image.url || '') : '',
    firstImgSrc(item['content:encoded'] || item.content || ''),
  ];
  for (const c of cands) { const u = String(c || '').trim(); if (/^https?:\/\//i.test(u)) return u; }
  return '';
}

// og:image from a page's <head> only: stream the first bytes and stop as
// soon as the meta tag is found (or 256KB), so a whole article page is never
// downloaded just for its photo. 5s per page, at most 10 pages per source.
function ogImageFromHead(html) {
  const metas = String(html || '').match(/<meta[^>]+>/gi) || [];
  for (const tag of metas) {
    if (/property=["']og:image["']/i.test(tag) || /name=["']twitter:image["']/i.test(tag)) {
      const m = tag.match(/content=["']([^"']+)["']/i);
      if (m && /^https?:\/\//i.test(m[1].trim())) return m[1].trim();
    }
  }
  return '';
}
async function fetchOgImage(url) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    let head = '';
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'DOVECHEK/1.0', Accept: 'text/html' } });
      if (!res.ok || !res.body) return '';
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let bytes = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.length;
        head += dec.decode(value, { stream: true });
        const img = ogImageFromHead(head);
        if (img) { try { await reader.cancel(); } catch {} return img; }
        if (bytes > 256 * 1024) { try { await reader.cancel(); } catch {} break; }
      }
      return ogImageFromHead(head);
    } finally { clearTimeout(t); }
  } catch { return ''; }
}
async function fillMissingImages(missing) {
  const setImg = db.prepare(`UPDATE news_articles SET image_url=? WHERE url=? AND (image_url IS NULL OR image_url='')`);
  for (const url of missing.slice(0, 10)) {
    const img = await fetchOgImage(url);
    if (img) { try { setImg.run(img, url); } catch {} }
  }
}

async function refreshSource(src) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    let text;
    try {
      const res = await fetch(src.url, { signal: ctrl.signal, headers: { 'User-Agent': 'DOVECHEK/1.0' } });
      if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);
      text = await res.text();
    } finally { clearTimeout(t); }
    const feed = await parser.parseString(text);
    const now = new Date().toISOString();
    // Upsert: new rows get stored; existing rows get their feed text refreshed
    // (fetched_at is left alone so it records when the story first arrived).
    // A stored photo is kept when the fresh item has none.
    const upsert = db.prepare(`INSERT INTO news_articles (url, source, title, published_at, fetched_at, rss_content, image_url)
      VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(url) DO UPDATE SET rss_content=excluded.rss_content,
        image_url=CASE WHEN excluded.image_url <> '' THEN excluded.image_url ELSE news_articles.image_url END`);
    let kept = 0;
    const missingImages = [];
    for (const item of (feed.items || []).slice(0, 20)) {
      const title = String(item.title || '').trim();
      const url = String(item.link || '').trim();
      if (!title || !url) continue;
      let publishedAt = null;
      if (item.pubDate) { const d = new Date(item.pubDate); if (!Number.isNaN(d.getTime())) publishedAt = d.toISOString(); }
      // rss-parser's item.content is only a short slice — the full feed text
      // lives in the raw content:encoded field.
      const rssContent = String(item['content:encoded'] || item.content || item.contentSnippet || '').slice(0, 200000);
      const imageUrl = pickImage(item);
      upsert.run(url, src.name, title, publishedAt, now, rssContent, imageUrl);
      if (!imageUrl) missingImages.push(url);
      kept++;
    }
    // CBC / NPR feeds carry no photo — fill those from the article pages,
    // in the background, so the refresh itself is not held up.
    if (missingImages.length) fillMissingImages(missingImages).catch(() => {});
    return kept;
  } catch (e) {
    console.error(`[news] ${src.name} fetch failed:`, e.message);
    return 0;
  }
}

async function refreshNews() {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    for (const src of SOURCES) await refreshSource(src);
    // Archive retention: never delete articles. Trim only the stored feed
    // text of stories older than 7 days (the reader re-fetches originals),
    // and drop cached reader bodies older than 30 days (re-fetched on tap).
    try {
      const cutoff = new Date(Date.now() - RSS_TEXT_KEEP_MS).toISOString();
      db.prepare("UPDATE news_articles SET rss_content='' WHERE fetched_at < ? AND rss_content <> ''").run(cutoff);
      const bodyCutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      db.prepare('DELETE FROM news_article_bodies WHERE fetched_at < ?').run(bodyCutoff);
    } catch (e) { console.error('[news] archive trim failed:', e.message); }
    lastRefreshAt = Date.now();
  })();
  try { await refreshInFlight; } finally { refreshInFlight = null; }
  return true;
}

function startNewsRefresh() {
  // First refresh shortly after boot (background — never blocks startup),
  // then every 30 minutes.
  setTimeout(() => { refreshNews().catch(() => {}); }, 2000);
  const timer = setInterval(() => { refreshNews().catch(() => {}); }, REFRESH_MS);
  if (typeof timer.unref === 'function') timer.unref();
  return timer;
}

async function fetchNews(country, sourceName) {
  const wanted = sourceName
    ? (sourceByName(sourceName) ? [sourceByName(sourceName)] : [])
    : sourcesFor(country);
  // Lazy refresh: if the stored feed is stale (or the table is empty), refresh
  // in the background and serve what is stored meanwhile — never block the
  // response on a feed, and never return invented articles.
  const stored = db.prepare('SELECT COUNT(*) c FROM news_articles').get().c;
  const stale = !lastRefreshAt || (Date.now() - lastRefreshAt > REFRESH_MS);
  if (wanted.length && (stale || stored === 0)) refreshNews().catch(() => {});
  const names = wanted.map(s => s.name);
  let rows = [];
  if (names.length) {
    const ph = names.map(() => '?').join(',');
    rows = db.prepare(`SELECT url, source, title, published_at, image_url, (SELECT COUNT(*) FROM news_comments nc WHERE nc.article_url=news_articles.url) AS comment_count FROM news_articles
      WHERE source IN (${ph}) ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT ?`).all(...names, LIMIT);
  }
  return {
    articles: rows.map(r => ({ title: r.title, url: r.url, source: r.source, publishedAt: r.published_at || null, imageUrl: r.image_url || '', commentCount: r.comment_count || 0 })),
    sources: SOURCES.map(s => ({ name: s.name, country: s.country })),
  };
}

// Archive search over every stored agency article (public, read-only).
// q matches the headline; source must be one of the 7 publishers.
function archiveNews({ q = '', source = '', limit = 20, offset = 0 } = {}) {
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);
  const off = Math.max(parseInt(offset, 10) || 0, 0);
  const where = [], params = [];
  if (source) {
    const src = sourceByName(source);
    if (!src) return { articles: [], total: 0, sources: SOURCES.map(s => ({ name: s.name, country: s.country })) };
    where.push('source=?'); params.push(src.name);
  }
  const query = String(q || '').trim().slice(0, 200);
  if (query) {
    // Escape LIKE wildcards so % and _ in a search are literal.
    where.push("title LIKE ? ESCAPE '\\'");
    params.push('%' + query.replace(/[\\%_]/g, c => '\\' + c) + '%');
  }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = db.prepare(`SELECT COUNT(*) c FROM news_articles ${w}`).get(...params).c;
  const rows = db.prepare(`SELECT url, source, title, published_at, fetched_at, image_url, (SELECT COUNT(*) FROM news_comments nc WHERE nc.article_url=news_articles.url) AS comment_count FROM news_articles
    ${w} ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT ? OFFSET ?`).all(...params, lim, off);
  return {
    articles: rows.map(r => ({ title: r.title, url: r.url, source: r.source, publishedAt: r.published_at || r.fetched_at || null, imageUrl: r.image_url || '', commentCount: r.comment_count || 0 })),
    total,
    sources: SOURCES.map(s => ({ name: s.name, country: s.country })),
  };
}

module.exports = { fetchNews, archiveNews, refreshNews, startNewsRefresh, SOURCES };
