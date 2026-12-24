'use strict';
// In-app news reader: fetch a publisher article server-side, extract the
// readable body (Mozilla Readability), sanitize it, cache it, and serve it
// so members can read the full story inside DOVECHEK instead of being sent
// straight to the source site. The original link is always kept — the
// reader offers "Read original" as the other choice.
// Safety: only the 7 named publisher hosts are fetchable (allowlist — the
// ?url= parameter can never be used to reach other hosts). On any failure
// (blocked, paywall, timeout, no readable body) return ok:false with the
// article meta — the client then shows the original link. Never invent text.
const { JSDOM } = require('jsdom');
const { Readability } = require('@mozilla/readability');
const { db } = require('./db');

const ALLOWED_HOSTS = [
  'cbc.ca', 'globalnews.ca', 'bbc.com', 'bbc.co.uk', 'bbci.co.uk',
  'premiumtimesng.com', 'vanguardngr.com', 'channelstv.com', 'npr.org',
];
const FETCH_TIMEOUT_MS = 10000;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MIN_BODY_CHARS = 200;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 DOVECHEK-Reader/1.0';

function hostAllowed(url) {
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return ALLOWED_HOSTS.some(base => host === base || host.endsWith('.' + base));
}

function metaFor(url) {
  const row = db.prepare('SELECT url, source, title, published_at, image_url FROM news_articles WHERE url=?').get(url);
  if (row) return { url: row.url, source: row.source, title: row.title, publishedAt: row.published_at || null, imageUrl: row.image_url || '' };
  return { url, source: '', title: '', publishedAt: null, imageUrl: '' };
}

// Allowlist sanitizer for Readability HTML: keep readable text structure,
// drop everything executable or tracking (scripts, iframes, forms, event
// handlers, javascript: links). Unknown wrappers are unwrapped, not kept.
const KEEP_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote',
  'figure', 'figcaption', 'a', 'img', 'strong', 'em', 'b', 'i', 'br', 'hr', 'pre', 'code']);
const UNWRAP_TAGS = new Set(['div', 'span', 'article', 'section', 'main', 'aside', 'header', 'footer']);

function sanitizeHtml(html) {
  const dom = new JSDOM(`<body>${html}</body>`);
  const doc = dom.window.document;
  const walk = (node) => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) continue; // text
      if (child.nodeType !== 1) { child.remove(); continue; } // comments etc.
      const tag = child.tagName.toLowerCase();
      if (UNWRAP_TAGS.has(tag)) { walk(child); const frag = doc.createDocumentFragment(); while (child.firstChild) frag.appendChild(child.firstChild); node.replaceChild(frag, child); continue; }
      if (!KEEP_TAGS.has(tag)) { child.remove(); continue; }
      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on')) { child.removeAttribute(attr.name); continue; }
        if (tag === 'a') {
          if (name !== 'href') { child.removeAttribute(attr.name); continue; }
          if (!/^https?:\/\//i.test(attr.value)) { child.removeAttribute('href'); continue; }
          child.setAttribute('target', '_blank');
          child.setAttribute('rel', 'noopener noreferrer');
        } else if (tag === 'img') {
          if (name !== 'src' && name !== 'alt') child.removeAttribute(attr.name);
          if (name === 'src' && !/^https?:\/\//i.test(attr.value)) child.removeAttribute('src');
        } else {
          child.removeAttribute(attr.name);
        }
      }
      walk(child);
    }
  };
  walk(doc.body);
  return doc.body.innerHTML.trim();
}

// Lead photo: the story's og:image (twitter:image as fallback), resolved
// against the page URL. Readability drops the header photo from the body,
// so without this the reader shows no main image.
function extractLeadImage(html, pageUrl) {
  try {
    const dom = new JSDOM(html, { url: pageUrl });
    const doc = dom.window.document;
    const meta = doc.querySelector('meta[property="og:image"]') || doc.querySelector('meta[name="twitter:image"]');
    const raw = meta ? (meta.getAttribute('content') || '').trim() : '';
    if (!raw) return '';
    const abs = new URL(raw, pageUrl).toString();
    return /^https:\/\//i.test(abs) ? abs : '';
  } catch { return ''; }
}

function normImgUrl(u) {
  try { const p = new URL(u); return p.origin + p.pathname; } catch { return ''; }
}

// Drop the first body image that is the same photo as the hero (same
// origin+path, ignoring sizing query params) so the story photo is not
// shown twice — once as the hero and once in the body.
function dropMatchingImage(html, heroUrl) {
  const want = normImgUrl(heroUrl);
  if (!want) return html;
  const dom = new JSDOM(`<body>${html}</body>`);
  const doc = dom.window.document;
  for (const img of doc.querySelectorAll('img')) {
    if (normImgUrl(img.getAttribute('src') || '') === want) { img.remove(); break; }
  }
  return doc.body.innerHTML.trim();
}

// First image in already-sanitized body HTML (used for the RSS path, where
// there is no page to read og:image from).
function firstImageSrc(html) {
  const m = html.match(/<img[^>]*\ssrc="([^"]+)"/i);
  return m ? m[1] : '';
}

// Background hero backfill for stories cached before lead images existed:
// fetch the page once, store its og:image (and drop the duplicate from the
// stored body). Fire-and-forget — the current read is served immediately
// and the next read shows the hero.
async function backfillImage(url) {
  try {
    const html = await fetchHtml(url);
    const hero = extractLeadImage(html, url);
    if (!hero) return;
    const row = db.prepare('SELECT content_html FROM news_article_bodies WHERE url=?').get(url);
    if (!row) return;
    const clean = dropMatchingImage(row.content_html, hero);
    db.prepare('UPDATE news_article_bodies SET image_url=?, content_html=? WHERE url=?').run(hero, clean, url);
  } catch { /* keep the cached body as-is */ }
}

async function fetchHtml(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    let current = url;
    for (let hop = 0; hop <= 3; hop++) {
      if (!hostAllowed(current) || !/^https:\/\//i.test(current)) throw new Error('redirect_not_allowed');
      const res = await fetch(current, { signal: ctrl.signal, redirect: 'manual',
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml' } });
      if ([301,302,303,307,308].includes(res.status)) {
        const loc = res.headers.get('location');
        if (!loc || hop === 3) throw new Error('too_many_redirects');
        current = new URL(loc, current).toString();
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const reader = res.body && res.body.getReader ? res.body.getReader() : null;
      if (!reader) { const text = await res.text(); if (Buffer.byteLength(text) > MAX_HTML_BYTES) throw new Error('page too large'); return text; }
      const chunks = []; let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.length;
        if (total > MAX_HTML_BYTES) { try { await reader.cancel(); } catch {} throw new Error('page too large'); }
        chunks.push(Buffer.from(value));
      }
      return Buffer.concat(chunks).toString('utf8');
    }
    throw new Error('too_many_redirects');
  } finally { clearTimeout(t); }
}

// Fallback for publishers that block page fetches (403): use the full text
// the publisher itself put in its RSS feed (content:encoded), sanitized the
// same way. Returns the read result, or null when the feed has no usable text.
async function rssFallback(url, article) {
  const row = db.prepare('SELECT rss_content FROM news_articles WHERE url=?').get(url);
  const raw = row ? String(row.rss_content || '') : '';
  if (!raw) return null;
  const clean0 = sanitizeHtml(raw);
  const textLen = clean0.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length;
  if (textLen < MIN_BODY_CHARS) return null;
  // The feed text usually opens with the story photo — use it as the hero
  // and drop it from the body so it is not shown twice. If the feed text
  // has no photo, fall back to the photo stored with the feed item.
  const imageUrl = firstImageSrc(clean0) || article.imageUrl || '';
  const clean = dropMatchingImage(clean0, imageUrl);
  const now = new Date().toISOString();
  db.prepare(`INSERT OR REPLACE INTO news_article_bodies (url, title, byline, content_html, image_url, fetched_at)
    VALUES (?,?,?,?,?,?)`).run(url, article.title || '', '', clean, imageUrl, now);
  return { ok: true, cached: false, fromRss: true, article,
    body: { title: article.title || '', byline: '', contentHtml: clean, imageUrl, excerpt: '' } };
}

async function readArticle(rawUrl) {
  const url = String(rawUrl || '').trim();
  const article = metaFor(url);
  if (!url || !/^https:\/\//i.test(url)) return { ok: false, reason: 'invalid_url', article };
  if (!hostAllowed(url)) return { ok: false, reason: 'source_not_allowed', article };

  const cached = db.prepare('SELECT title, byline, content_html, image_url, fetched_at FROM news_article_bodies WHERE url=?').get(url);
  if (cached && cached.content_html) {
    let imageUrl = cached.image_url || '';
    if (!imageUrl && article.imageUrl) {
      // Feed photo stored since this story was cached — use it as the hero
      // and remember it on the cached body.
      imageUrl = article.imageUrl;
      try { db.prepare('UPDATE news_article_bodies SET image_url=? WHERE url=?').run(imageUrl, url); } catch {}
    } else if (!imageUrl) backfillImage(url).catch(() => {}); // next read shows the hero
    return { ok: true, cached: true, article,
      body: { title: cached.title || article.title, byline: cached.byline || '', contentHtml: cached.content_html, imageUrl, excerpt: '' } };
  }

  let html;
  try { html = await fetchHtml(url); }
  catch (e) {
    return (await rssFallback(url, article)) || { ok: false, reason: 'fetch_failed', detail: e.message, article };
  }

  let parsed;
  try {
    const dom = new JSDOM(html, { url });
    parsed = new Readability(dom.window.document).parse();
  } catch (e) {
    return (await rssFallback(url, article)) || { ok: false, reason: 'parse_failed', detail: e.message, article };
  }
  if (!parsed || !parsed.content) {
    return (await rssFallback(url, article)) || { ok: false, reason: 'no_readable_body', article };
  }
  const clean0 = sanitizeHtml(parsed.content);
  const textLen = clean0.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().length;
  if (textLen < MIN_BODY_CHARS) {
    return (await rssFallback(url, article)) || { ok: false, reason: 'body_too_short', article };
  }

  const title = (parsed.title || article.title || '').trim();
  const byline = (parsed.byline || '').trim();
  const imageUrl = extractLeadImage(html, url) || article.imageUrl || '';
  const clean = dropMatchingImage(clean0, imageUrl);
  const now = new Date().toISOString();
  db.prepare(`INSERT OR REPLACE INTO news_article_bodies (url, title, byline, content_html, image_url, fetched_at)
    VALUES (?,?,?,?,?,?)`).run(url, title, byline, clean, imageUrl, now);
  return { ok: true, cached: false, article,
    body: { title, byline, contentHtml: clean, imageUrl, excerpt: (parsed.excerpt || '').trim() } };
}

module.exports = { readArticle, hostAllowed };
