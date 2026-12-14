# DOVECHEK Archive update — upload instructions

Adds a public **Archive** page (`#/archive`, no login needed) with two tabs —
**DOVECHEK News** (every verified update, searchable, category filters) and
**Agency News** (every stored story from CBC, Global News, BBC, Premium Times,
Vanguard, Channels TV, NPR — searchable, publisher filters) — plus "Load more"
paging on both tabs and an archive link on the Home page next to Safety news.

Agency stories are now **kept permanently**: the old rule that deleted agency
articles after 30 days is gone. Only the bulky stored feed text is trimmed
after 7 days (the reader re-fetches the original page for older stories), so
the database stays small while every headline, photo and link remains
searchable forever. The Home safety-news feed still shows the latest 20.

Notes:
- The DOVECHEK News archive is complete from the first report (Dec 4).
- The Agency archive contains everything still stored when this goes live and
  grows from there. Agency stories that already rolled off in past days
  cannot be recovered.
- Nothing else changes: calls, login, posting, moderation, auto-logout and
  the password eye are untouched.

## Files in this package (6 changed + this README)

- `public/js/views/archive.js` (new — the Archive page)
- `public/js/router.js` (adds the `#/archive` route)
- `public/js/views/home.js` (archive link + button by Safety news)
- `public/css/app.css` (archive tab/search styles)
- `server/src/news.js` (keep agency articles permanently; archive search)
- `server/src/routes/misc.js` (new public `GET /api/news/archive` endpoint)

## Upload steps (GitHub, same as before)

1. Unzip `dovechek-update-archive.zip` on your computer/phone.
2. Open the GitHub repo **dovechek-hash/dovechek**.
3. Drag the unzipped **`public`** folder onto the repo page. GitHub will stage
   the 4 changed/new files inside it at their exact paths.
4. Drag the unzipped **`server`** folder onto the repo page too. GitHub will
   stage the 2 changed files inside it.
5. Check the staged list shows exactly these 6 files:
   `public/js/views/archive.js`, `public/js/router.js`,
   `public/js/views/home.js`, `public/css/app.css`, `server/src/news.js`,
   `server/src/routes/misc.js`. (Do not upload this README — it is only
   instructions.)
6. Commit the changes (any message, e.g. "Add archive page").
7. Wait for Render to redeploy and show **Live** (a few minutes).

## Verify it worked

1. Open https://www.dovechek.com — Home → Safety news now has
   "Open the archive →" and a "Search the full archive" button.
2. Open the archive: DOVECHEK News tab lists all verified updates; tap a
   category chip (e.g. Crime) and type a word (e.g. Lagos) in search.
3. Agency News tab lists stored stories; tap a publisher chip (e.g. BBC);
   tap a story — it opens in the in-app reader as before.
4. "Load more" appears when there are more than 20 results.
