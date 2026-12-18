# DOVECHEK cache-busting update (18 Dec 2026)

Fixes the Android app / browsers showing an old cached screen after an
update (e.g. the old call screen with "You / Other person" labels).

## What changed
- Every local JS/CSS reference in `public/index.html`, `public/check.html`
  and the legal pages now carries `?v=20261218`.
- Every module import in the live JS graph (`public/js/*.js` +
  `public/js/views/*.js`) carries the same `?v=20261218`, so the whole
  chain — app.js → router.js → views/calls.js — is fetched fresh, not
  just the first file.
- `server/server.js`: HTML and app JS/CSS are served with
  `Cache-Control: no-cache, must-revalidate` (cheap ETag 304 when
  unchanged); vendor files cache 7 days, images 1 day.

## Upload
1. Extract the zip.
2. Drag BOTH folders — `public` and `server` — onto the GitHub repo,
   replacing files. Exactly **24 changed files** should show.
3. Commit. Render redeploys automatically.
4. Say "Done".
5. Force-close the DOVECHEK app completely (swipe it away), reopen it,
   and retest the call screen — the grey play box and "You / Other
   person" labels should be gone.

## For future updates
Bump the version string (e.g. `?v=20261219`) in the HTML references and
JS imports whenever JS/CSS changes, so every phone fetches the new files.
