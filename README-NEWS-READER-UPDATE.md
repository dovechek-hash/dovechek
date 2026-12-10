# DOVECHEK — In-app news reader (2026-12-09)

News stories now open **inside DOVECHEK** instead of sending readers straight
to the publisher's site. Tapping a story title opens a reader page with the
full story; a **"Read original at [Source]"** button is always there for
anyone who prefers the original site, and every story card also keeps a small
"Open original ↗" link. Readers stay on dovechek.com.

## How it works

- `GET /api/news/read?url=<encoded story URL>` (no login needed) fetches the
  story page server-side, extracts the readable body with Mozilla Readability,
  sanitizes it (text, headings, lists, quotes, images, links — no scripts,
  iframes, forms or event handlers) and caches it in SQLite
  (`news_article_bodies`), so repeat reads are instant.
- Only the 7 publisher hosts are fetchable (allowlist in `server/src/reader.js`):
  CBC, Global News, BBC, Premium Times, Vanguard, Channels TV, NPR. Any other
  host is refused — the `?url=` parameter can never be used to reach other sites.
- Publishers that block page fetches (Vanguard and Channels TV return 403 to
  server-side requests) fall back to the full text the publisher itself put in
  its RSS feed (`content:encoded`, stored in `news_articles.rss_content`) —
  so all 7 publishers read fully in-app.
- When neither the page nor the feed text works, the reader shows the story
  title with the original link instead. It never invents text.

Tested 2026-12-09 on a local server against live feed stories: CBC, Global
News, BBC, Premium Times and NPR read from the page (10–35 paragraphs each);
Vanguard and Channels TV read from their RSS full text (37–41 paragraphs);
a non-publisher URL is refused (`source_not_allowed`); a dead link returns
`fetch_failed`; repeat reads are served from cache; the news list still works.

## What changed (11 files)

| File (repo path) | What it does |
|---|---|
| `server/src/reader.js` | NEW: fetch + Readability extract + sanitize + cache + RSS fallback |
| `server/src/news.js` | Stores each item's RSS full text (`rss_content`) on refresh |
| `server/src/db.js` | New `news_article_bodies` table; `rss_content` column + migration for existing databases |
| `server/src/routes/misc.js` | `GET /api/news/read` endpoint |
| `server/package.json` | Adds `jsdom` + `@mozilla/readability` |
| `server/package-lock.json` | Lockfile updated for the two new dependencies |
| `public/js/views/newsReader.js` | NEW: reader page (`#/news/read?url=...`) |
| `public/js/router.js` | `#/news/read` route (Home tab highlighted) |
| `public/js/views/home.js` | Story titles open the reader; source line keeps "Open original ↗" |
| `public/css/app.css` | Reader styles (title, body, images, quotes) |
| `API-CONTRACT.md` | Documents `/api/news/read` |

Not touched: calls / Metered TURN config, auth, real-name/username logic,
Confirm/comments, auto-logout, password toggle, reports, live threads,
messages, `render.yaml`.

## Upload steps (GitHub → Render auto-redeploys)

Repo: `dovechek-hash/dovechek`, branch `main`. Upload each file to the
**same folder shown in the table above** (this zip preserves those paths).

1. **First:** `server/package.json` + `server/package-lock.json` (so the two
   new dependencies are in place before the code that needs them).
2. **Then:** all the other files.
3. Render redeploys automatically. A failed intermediate deploy is harmless —
   Render keeps serving the previous version until a deploy succeeds; the
   final deploy is the one that counts.

## Verify live afterwards

1. Home → Safety news: tap a story title — the full story opens inside
   DOVECHEK (reader page), with a "Read original" button.
2. Try one story from each publisher (CBC, Global News, BBC, Premium Times,
   Vanguard, Channels TV, NPR) — all seven should show the full text.
3. Each story card still shows "Open original ↗" next to the source name.
