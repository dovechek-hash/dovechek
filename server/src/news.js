'use strict';
// Safety news from 7 named publishers (RSS, server-side, no key needed).
// On any failure a source simply contributes nothing new — never invent
// articles. Articles are stored in SQLite (news_articles) and refreshed every
// 30 minutes, so the feed survives restarts. Per-source failure isolation:
// one dead feed (e.g. a 403) must not empty the whole feed.
const Parser = require('rss-parser');
const { db } = require('./db');

const parser = new Parser({ headers: { 'User-Agent': 'DOVECHEK/1.0' } });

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
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // prune articles older than 30 days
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
    // (fetched_at is left alone so the 30-day prune keeps working).
    const upsert = db.prepare(`INSERT INTO news_articles (url, source, title, published_at, fetched_at, rss_content)
      VALUES (?,?,?,?,?,?)
      ON CONFLICT(url) DO UPDATE SET rss_content=excluded.rss_content`);
    let kept = 0;
    for (const item of (feed.items || []).slice(0, 20)) {
      const title = String(item.title || '').trim();
      const url = String(item.link || '').trim();
      if (!title || !url) continue;
      let publishedAt = null;
      if (item.pubDate) { const d = new Date(item.pubDate); if (!Number.isNaN(d.getTime())) publishedAt = d.toISOString(); }
      // rss-parser's item.content is only a short slice — the full feed text
      // lives in the raw content:encoded field.
      const rssContent = String(item['content:encoded'] || item.content || item.contentSnippet || '').slice(0, 200000);
      upsert.run(url, src.name, title, publishedAt, now, rssContent);
      kept++;
    }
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
    // Prune stale rows so the table stays small.
    try {
      const cutoff = new Date(Date.now() - MAX_AGE_MS).toISOString();
      db.prepare('DELETE FROM news_articles WHERE fetched_at < ?').run(cutoff);
    } catch (e) { console.error('[news] prune failed:', e.message); }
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
    rows = db.prepare(`SELECT url, source, title, published_at FROM news_articles
      WHERE source IN (${ph}) ORDER BY COALESCE(published_at, fetched_at) DESC LIMIT ?`).all(...names, LIMIT);
  }
  return {
    articles: rows.map(r => ({ title: r.title, url: r.url, source: r.source, publishedAt: r.published_at || null })),
    sources: SOURCES.map(s => ({ name: s.name, country: s.country })),
  };
}

module.exports = { fetchNews, refreshNews, startNewsRefresh, SOURCES };
