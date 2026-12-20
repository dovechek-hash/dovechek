# DOVECHEK all-countries location update (19 Dec 2026)

## What this does
- **Every country in the world (195)** is now offered everywhere a place is
  picked: report form, Safety Check, Browse by country, Safety Map filter,
  profile and live threads. Canada, Nigeria, UK and US stay pinned at the top;
  the rest follow alphabetically.
- **City is free-text** everywhere (with quick-pick suggestions for the four
  pinned countries). Kaduna, Londonderry, Portsmouth Township — anywhere files
  exactly. No more Toronto/London desk-city fallback.
- **One-tap backfill:** Moderation & admin gains a "Fix DOVECHEK News
  locations" card with a **Correct news locations** button. One tap corrects
  67 older DOVECHEK News updates to their stories' real country/city
  (France protests → France, Ecuador floods → Ecuador/San Vicente, India mine
  → India/Asansol, Kaduna/Zamfara → Nigeria/Kaduna, and so on). Community
  reports are never touched. Tapping again is safe — it reports
  "Nothing to correct" once done.
- **Per-report correction:** any report page now shows moderators a
  "Moderator: correct location" control (country dropdown + city box), like
  the existing category control — for any story the one-tap backfill misses,
  including updates posted between this build and the upload.
- Server now validates country against the list (aliases like
  "United Kingdom" still work and store as UK) and caps city at 80 characters,
  with plain error messages.
- Cache stamps bumped to `?v=20261219` so phones/the app WebView pick up the
  new code on first load after deploy — no second upload needed.

Not changed: sign-in, email-confirmation pause, 5-minute inactivity logout,
calls, analytics (public pages only), War category, legal pages' wording.

Deliberately NOT backfilled (no single honest place): the two open-sea boat
strikes, UN Congo mission vote, oil-tankers/Middle East, Hormuz dispute,
Ukraine-wide drone night, and the Dec 11 multi-country Security Brief. They
keep their filed location.

## Files changed (31)
New (3):
- `public/js/countries.js`
- `server/src/countries.js`
- `server/src/location-backfill.js`

Edited (27):
- `public/check.html`, `public/index.html`
- `public/js/api.js`, `public/js/app.js`, `public/js/auth.js`,
  `public/js/router.js`, `public/js/ws.js`
- `public/js/views/admin.js`, `alerts.js`, `archive.js`, `authView.js`,
  `calls.js`, `home.js`, `legal.js`, `live.js`, `map.js`, `messages.js`,
  `newsReader.js`, `profile.js`, `report.js`
- `public/legal/about.html`, `child-safety.html`, `privacy.html`, `terms.html`
  (cache-stamp only)
- `server/src/routes/admin.js`, `core.js`, `misc.js`

Plus this README. Most view files changed only their cache stamp so the new
code reaches phones; the real changes are in `api.js`, `home.js`, `report.js`,
`map.js`, `profile.js`, `live.js`, `admin.js`, `check.html` and the three
server route files.

## Upload steps
1. Extract the zip. Inside you should see two folders — `public` and
   `server` — plus this README. No wrapper folder.
2. On GitHub, open the `dovechek` repository root → **Add file → Upload files**.
3. Drag the **`public`** and **`server`** folders (and this README) onto the
   upload area. GitHub merges them into the existing folders.
4. Check the file list matches the 31 files above (no doubled extensions like
   `.js.js`), then **Commit changes**.
5. Wait for Render to redeploy (a few minutes), then force-close and reopen
   the app / hard-refresh the site.

## After deploy — the one tap
Sign in as admin (or Muse signs in as @dovecheknews) → **Moderation & admin**
→ **Correct news locations**. It should report **67 corrected**. Tapping
again should report nothing left to correct.

## How we prove it worked
- France protests story reads **France** (not UK/London).
- Safety Check **Toronto** no longer surfaces the Ecuador floods or India mine.
- Safety Check **France / Paris** finds the Paris shooting update; **Ecuador**
  finds the floods update.
- New report form offers France/Ecuador/Ukraine… and accepts a typed city.
- The next two-hourly DOVECHEK News update files its true country/city
  (posting instructions updated separately once this is live).
