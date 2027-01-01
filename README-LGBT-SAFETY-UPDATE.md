# DOVECHEK LGBT Safety section — update package (1 January 2027)

Approved by Ancient 2027-01-01: “Go — build LGBT Safety as a section with privacy safeguards.”
Plan: `workspace/proactivity/dovechek-lgbt-safety-section-plan-2027-01-01.md`.
Build folder: `workspace/dovechek-lgbt-safety-build/` (`repo/` = working copy, `upload/` = files to upload, `test-lgbt-safety.js` = tests).
**Not deployed.** Nothing was pushed, uploaded, or changed on the live site.

## What Ancient / visitors will see after deploy

- **LGBT Safety** button in the Home hero, an LGBT Safety card on Home, a link in the Archive intro, an “LGBT Safety updates” button on Safety Check (`/check`, carrying the chosen country/city), and mentions on About and in the Privacy Policy analytics section.
- New public page **`#/lgbt`** (alias `#/lgbt-safety`): latest verified LGBT Safety updates, filterable by country and city, readable **without login**. Empty at launch until a moderator tags a verified report — the empty state says plainly that no update does not mean a place is safe.
- **Quick exit** button → neutral Safety Check page (`location.replace('/check')`).
- Privacy wording on the page: no account needed, visits not measured with analytics, honest caveat that DOVECHEK cannot erase browser history or hide the visit from a network provider.
- Dated-evidence rule (never “safe/unsafe”), legal-information disclaimer, no-outing moderation note.
- Report cards and report pages show an **LGBT Safety** chip on tagged reports, beside the unchanged incident category.
- **Moderator/admin only:** a “Moderator: add to LGBT Safety” checkbox in the report form (the @dovecheknews desk path), and a “Moderator: LGBT Safety section” save control on every report page, beside the existing category/location controls. Community members do not see either control.
- Version stamp **20270101a** (was 20261229a) so phones/WebView pick up the new assets.

## Design decisions

1. **Tag, not category.** New `reports.lgbt INTEGER NOT NULL DEFAULT 0` column (additive run-on-start migration in `server/src/db.js`, same pattern as thumbnail/settings; index `idx_reports_lgbt`). A report keeps crime/war/health/other and can also be in LGBT Safety. `lgbt` as a category value is still rejected.
2. **Only moderators/admins tag.** At creation (`POST /api/reports` with `lgbt:true`) and afterwards (`PATCH /api/reports/:id/lgbt`). A community member sending `lgbt:true` gets a plain 403 (“Only moderators can add a report to LGBT Safety…”); invalid values get a plain 400. This prevents outing/misclassification without review. Community reports can be tagged by a moderator during review.
3. **Public list:** `GET /api/reports?status=verified&lgbt=1[&country=…][&city=…]`. Verified-only rule unchanged — a tagged pending report never appears in the section. New generic `city` filter (exact, case-insensitive, same as Safety Check). Invalid `lgbt` filter value → plain 400.
4. **No analytics on the section — tag never loads there.** `public/js/analytics.js` now loads the Google tag lazily on the first allowlisted public page view/event. Landing directly on `#/lgbt` creates no Google script element and sends nothing; navigating into it sends no page_view; `event()` is refused on that route. Allowlisted measurement (Home, Archive, Map, report, legal, Safety Check) is unchanged. Generic `/report` measurement carries no report ID or LGBT marker.
5. **No automatic backfill.** Existing reports default untagged. Backfill = moderator opens a past report and uses the new toggle, one by one after review. No keyword sweep (outing/misclassification risk). Tagging therefore starts with new desk reports plus any past reports a moderator deliberately tags.
6. **Alerts:** no new alert type was added, so nothing LGBT-labelled can appear on a lock screen. (Existing generic verified-report alerts are unchanged and carry only the report title/country.)
7. **ws 8.23.4 preserved** in the working copy's package files; this package does not touch package.json/package-lock.json (already deployed 2026-12-31).

## Exact changed files (14 + this README)

Server (upload first):
1. `server/src/db.js`
2. `server/src/routes/core.js`

Public (upload last):
3. `public/index.html` (stamp 20270101a)
4. `public/check.html` (entry point + stamp)
5. `public/js/analytics.js` (lazy tag load / LGBT exclusion)
6. `public/js/api.js` (LGBT chip on report cards)
7. `public/js/app.js` (router import stamp)
8. `public/js/router.js` (`#/lgbt` + `#/lgbt-safety` routes, changed-view stamps)
9. `public/js/views/home.js` (hero button + section card)
10. `public/js/views/archive.js` (section link)
11. `public/js/views/report.js` (moderator checkbox, detail chip + toggle)
12. `public/js/views/lgbtSafety.js` (**new** section page)
13. `public/legal/about.html` (LGBT Safety bullet + stamp)
14. `public/legal/privacy.html` (analytics exclusion sentence + stamp)
15. `README-LGBT-SAFETY-UPDATE.md` (this file, repo root — optional, upload last)

`upload/` mirrors these repo-relative paths exactly. No other files changed; no flattened duplicate root files touched.

## Deploy order (folder-by-folder GitHub upload, dovechek-hash/dovechek)

Each folder commit can restart Render and briefly serve errors — do them in one sitting, server first, public last, then health-check before telling Ancient to test.

1. `server/src/` — upload `db.js` (commit). The additive column migration runs on server start; old public code ignores the new column/field, so the site stays working.
2. `server/src/routes/` — upload `core.js` (commit).
3. `public/js/views/` — upload `lgbtSafety.js` (new), `home.js`, `archive.js`, `report.js` (one commit).
4. `public/js/` — upload `analytics.js`, `api.js`, `app.js`, `router.js` (one commit).
5. `public/legal/` — upload `about.html`, `privacy.html` (one commit).
6. `public/` — upload `check.html`, then `index.html` **last** (the new stamp in index.html is what points phones at the new assets; uploading it before the JS would 404 the new view).
7. Optional: repo root — upload `README-LGBT-SAFETY-UPDATE.md`.
8. Wait for Render Live after the final commit, health-check `https://www.dovechek.com/` and `/api/health`, then verify live:
   - Open `https://www.dovechek.com/#/lgbt` signed out: section loads, empty state, Quick exit → `/check`.
   - Home hero/card, Archive link, Safety Check button all reach the section.
   - Sign in as moderator/admin, open a verified report, use “Moderator: LGBT Safety section” to tag it, confirm it appears in `#/lgbt` and shows the chip; untag or leave as Ancient directs.
   - File a test desk report with the checkbox only if Ancient wants a live test report (it would start pending; verify/reject as he directs). Do not tag real past reports without his word on which.
   - Confirm stamp `20270101a` in page source; ask Ancient to force-close/reopen the app and check Home → LGBT Safety on his phone.
9. After live verification, update the DOVECHEK News desk instructions: file LGBT-central stories with the moderator checkbox ticked, category unchanged, no outing details.

## Rollback

Re-upload the previous versions of the 14 files (from git history at the pre-deploy commit), `index.html` last again, and delete `public/js/views/lgbtSafety.js`. The `reports.lgbt` column and index can safely stay in place — old code ignores them, and any tags set remain stored if the section is relaunched. No data is destroyed by rolling back.

## Tests

`test-lgbt-safety.js` boots the real server with a throwaway `DATA_DIR` (`DEV_MODE=1`) and runs 47 checks — **47 passed, 0 failed** (2027-01-01):

- Static: root serves stamp 20270101a (old stamp gone), section view served signed-out, quick-exit present, privacy/dated-evidence/legal wording present, entry points on Home/Archive/Safety Check, moderator controls in report view.
- Analytics: allowlist null for `#/lgbt` (with/without query), lazy tag load, executing analytics.js landed directly on `#/lgbt` creates **no** Google script element, `event()` there loads nothing, landing on `#/home` still loads the tag.
- Creation: admin/moderator can file tagged (category kept), community member self-tag refused 403 with plain detail, ordinary report defaults `lgbt=false`, invalid tag value 400, `lgbt` rejected as a category.
- Public list signed-out: tagged pending hidden, tagged verified shown, country+city filter exact, wrong city/country empty, general list and category filter unchanged, invalid filter 400.
- Toggle: anonymous 401, member 403, invalid value 400 plain detail, admin tag/untag (backfill path, category kept), missing report 404, promoted moderator can toggle and file tagged, moderation log records tag/untag, column is `INTEGER NOT NULL DEFAULT 0`, public detail exposes `lgbt` + category.
- `node --check` passes on every changed JS file.

Not tested: real-phone rendering (Ancient's phone check after deploy), GA4 console (no access — exclusion is proven at the tag-load level in tests), and live data (deliberately untouched).
