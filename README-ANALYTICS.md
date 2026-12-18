# DOVECHEK update — traffic measurement (Google Analytics)

Adds the Google tag **GTM-P4J5XV2H** to public pages only, so Safety Check,
Home, Archive and news visits become visible in Google Analytics.

## What it does
- New shared loader `public/js/analytics.js`: loads gtag.js, configures the
  tag with automatic page_view OFF, IP anonymisation on, and Google Signals /
  ad personalisation OFF.
- SPA (`index.html`): page views are sent manually only for public hash
  routes — Home, Archive, Safety Map, news reader, public report pages
  (generic `/report` path, never the report ID), Privacy, Terms.
  Sign-in, the report form, messages, calls, profile, alerts, admin and live
  threads are never measured.
- Safety Check (`/check`): page view plus `safety_check_view`
  (country/city) and `safety_check_share` events. No personal data.
- Legal pages (About, Privacy, Terms, Child Safety): page view each.
- Privacy Policy gains an "Analytics and usage statistics" section
  (both `public/legal/privacy.html` and the in-app copy in
  `public/js/views/legalText.js`), last-updated 18 December 2026.
- No Content-Security-Policy exists on the site, so no header changes needed.

## Changed files (8)
- `public/js/analytics.js` (new)
- `public/index.html`
- `public/check.html`
- `public/legal/about.html`
- `public/legal/privacy.html`
- `public/legal/terms.html`
- `public/legal/child-safety.html`
- `public/js/views/legalText.js`

## Upload
1. Extract the zip.
2. Drag the `public` folder onto the `dovechek-hash/dovechek` GitHub repo
   (exactly 8 changed files).
3. Commit. Render redeploys automatically.
4. Say "Done" — then verify the tag is live and open Google Analytics →
   Reports → Realtime, visit dovechek.com/check, and confirm your visit
   appears within a minute or two.

## Before Play production: Data safety declaration
Analytics counts as data collection in Play Console. Update Data safety:
- Data collected: **App activity** (page views / in-app interactions) and
  **Device or other IDs** (analytics identifier).
- Collected, not shared (Google acts as processor); not ephemeral;
  users cannot opt out in-app (browser-level opt-out is in the policy).
- Purpose: **Analytics** only. Not for advertising or marketing.
- Encrypted in transit: Yes.
Prepare these answers before applying for production access.
