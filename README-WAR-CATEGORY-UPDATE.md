# DOVECHEK update — new "War" report category

Adds a new report category **War** (value `war`), placed second after Crime.
War/conflict updates no longer have to be filed under Crime or Other.
Existing reports keep their current categories — nothing is moved or deleted.

## Files changed (4, one line each)

- `public/js/api.js` — shared CATEGORIES list. This drives the report
  creation form dropdown, the Home "Latest verified reports" filter chips,
  and the Archive category chips, so all three gain "War" automatically.
- `public/js/views/map.js` — Safety Map category filter (its own list).
- `server/src/routes/core.js` — server-side category allowlist, so creating
  a report with category `war` is accepted (invalid categories still rejected).
- `public/legal/about.html` — About page now mentions "war and conflict"
  in the list of report types.

Nothing else is touched: auth, calls, auto-logout, password eye, verify
dialog, news reader and SEO files are unchanged.

## How to upload

1. Download and extract this zip.
2. On GitHub, open the **dovechek-hash/dovechek** repository.
3. Drag the extracted `public` and `server` folders onto the repository
   (or use "Add file → Upload files"). GitHub will show exactly the 4 files
   above as changed — if it shows more, stop and check.
4. Commit the changes. Render redeploys automatically (a minute or two;
   the site may briefly show 502 while it restarts — that is normal).
5. Tell Muse "Done" so the live site can be verified: the War chip should
   appear on Home and in the Archive, and the report form should offer War.

## Tested locally before delivery

- Creating a report with category `war` succeeds (201, pending as usual).
- An invalid category is still rejected (400 invalid_category).
- Existing categories (e.g. `crime`) still work.
- After verifying the test report, `GET /api/reports?status=verified&category=war`
  returns it.
- Served `api.js`, `map.js` and About page all contain the new category.
