# DOVECHEK — Space-likeness rebuild (2026-12-08)

Makes the live website (dovechek.com) look and flow like the in-Muse Space
prototype: same bottom navigation, same Home layout, news feed and live
broadcasts prominent on Home. Underneath it stays the live site — real
accounts, real reports, Confirm/comments, private real name + public
username, auto-logout, password eye, working calls.

**Features only — no demo data was imported from the Space.** Live
broadcasts are text threads, exactly like the Space; live *video* is NOT
part of this update.

## What changed (14 files)

| File (repo path) | What it does |
|---|---|
| `public/index.html` | Bottom nav now has 6 tabs: Home, Safety Map, Report, **Messages**, Alerts, Profile |
| `public/js/router.js` | Messages list + conversation pages highlight the Messages tab |
| `public/js/views/home.js` | Home rearranged Space-style: hero → **Live now** → Browse by country → Latest verified reports with **category filter chips** → **Safety news** with source + country filter chips |
| `public/js/views/live.js` | **End live thread** button (thread author or admin); **Flag** / **Delete** on live comments |
| `public/js/views/admin.js` | Flag queue now has a **Live comment flags** section (Resolve / Resolve & delete comment) |
| `public/css/app.css` | Small text-button style (`.linklike`) for Flag / Delete |
| `server/src/news.js` | News from 7 named publishers — CBC, Global News, BBC, Premium Times, Vanguard, Channels TV, NPR — RSS via `rss-parser`, 30-min refresh, stored in SQLite so the feed survives restarts; one dead feed never empties the whole feed |
| `server/src/db.js` | New tables `news_articles` and `live_comment_flags` (+ indexes) |
| `server/src/routes/misc.js` | `GET /api/live` filters to active by default (`?status=all` / `?status=ended`); `GET /api/news?country=&source=`; live-comment **flag** + **delete** endpoints |
| `server/src/routes/admin.js` | `GET /api/admin/live-flags` and `POST /api/admin/live-flags/:id/resolve` (moderator/admin) |
| `server/server.js` | Starts the 30-min news refresh timer on boot |
| `server/package.json` | Adds one dependency: `rss-parser@^3.13.0` |
| `server/package-lock.json` | Lockfile updated for `rss-parser` (+ `xml2js`, `sax`, `xmlbuilder`, `entities`) |
| `API-CONTRACT.md` | Documents the extended `/api/news`, `/api/live` and live-moderation endpoints |

Not touched: calls / Metered TURN config, auth, real-name/username logic,
Confirm/comments, auto-logout, password toggle, privacy policy, `render.yaml`.

## Upload steps (GitHub → Render auto-redeploys)

Repo: `dovechek-hash/dovechek`, branch `main`. Upload each file to the
**same folder shown in the table above** (this zip preserves those paths —
e.g. `public/js/views/home.js` goes to `public/js/views/` in the repo).

1. **First:** `server/package.json` + `server/package-lock.json` (so the
   `rss-parser` dependency is in place before the code that needs it).
2. **Then:** all the other files.
3. Render redeploys automatically. A failed intermediate deploy is harmless —
   Render keeps serving the previous version until a deploy succeeds; the
   final deploy is the one that counts.

Caveats, same as previous updates:
- Confirm the GitHub copies of the files match this package before
  overwriting (this package was built from a fresh clone of `main` on
  2026-12-08, verified byte-identical to the live served files).
- If the Messages-tab fix sent earlier was already uploaded, these
  `index.html` / `router.js` contain the same Messages change, so
  overwriting them is safe.

## Verify live afterwards

1. Bottom bar shows 6 tabs including **Messages**; tapping it highlights.
2. Home (top to bottom): hero → **Live now** section → Browse by country →
   Latest verified reports with category chips (All / Crime / Accident /
   Flooding / Fire / Scam / Road / Health / Other) → **Safety news** with
   source chips (CBC, Global News, BBC, Premium Times, Vanguard,
   Channels TV, NPR) and country chips.
3. `GET /api/news` returns articles from the 7 publishers;
   `?source=BBC` and `?country=Nigeria` filter correctly.
4. Go live from `#/live`: the thread appears under **Live now** on Home.
   The thread author (or admin) sees an **End live thread** button.
5. On a live comment: **Flag** (any signed-in user) and **Delete**
   (comment author, thread author, or moderator/admin). Flagged comments
   appear in `#/admin` → Flag queue → **Live comment flags**.
6. First `/api/news` call right after deploy may return `[]` while the
   first background refresh runs (a few seconds) — after that, articles
   are served from the database.

## Verified before delivery (2026-12-08)

- `node --check` passed on every changed JS file.
- Diffed every changed file against the fresh clone — only the 14 files
  above changed; nothing else.
- All 7 publisher feeds fetched and parsed successfully with `rss-parser`.
- Full end-to-end test against the real server (throwaway database):
  33/33 checks passed — health, static frontend, news from all 7
  publishers + filters, live create/comment/flag/delete/end, status
  filters, admin live-flag queue, and permission checks (403 for
  non-author end/delete). 105 news articles persisted to SQLite.

## Not verified (needs the live check above)

- The site was not run against the production database; the update was
  tested only with a throwaway database. Live behaviour after deploy
  should be confirmed with the checks in "Verify live afterwards".
- Render's `npm install` of `rss-parser` happens on deploy (declared in
  `server/package.json`); it was installed and tested locally, but the
  Render build itself can only be confirmed after upload.
