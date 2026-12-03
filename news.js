'use strict';
// Google News RSS, server-side, 15-min cache. On any failure return [] — never invent articles.
const cache = new Map(); // key -> {at, articles}
const TTL = 15 * 60 * 1000;

function parseRss(xml) {
  const items = [];
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  for (const b of blocks.slice(0, 20)) {
    const pick = (tag) => { const m = b.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`)); return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim() : ''; };
    const title = pick('title');
    const url = pick('link');
    if (!title || !url) continue;
    const source = (b.match(/<source[^>]*>([\s\S]*?)<\/source>/) || [])[1] || '';
    const pub = pick('pubDate');
    items.push({ title, url, source: source.trim(), publishedAt: pub ? new Date(pub).toISOString() : null });
  }
  return items;
}

async function fetchNews(country) {
  const key = (country || 'global').toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.articles;
  let articles = [];
  try {
    const q = encodeURIComponent(`safety ${country || ''} emergency`.trim());
    const hl = 'en-US';
    const gl = key === 'nigeria' ? 'NG' : key === 'canada' ? 'CA' : key === 'uk' ? 'GB' : key === 'us' ? 'US' : 'US';
    const url = `https://news.google.com/rss/search?q=${q}&hl=${hl}&gl=${gl}&ceid=${gl}:en`;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'DOVECHEK/1.0' } });
    clearTimeout(t);
    if (!res.ok) throw new Error(`RSS HTTP ${res.status}`);
    articles = parseRss(await res.text());
  } catch (e) {
    console.error('[news] fetch failed:', e.message);
    articles = [];
  }
  cache.set(key, { at: Date.now(), articles });
  return articles;
}
module.exports = { fetchNews };
