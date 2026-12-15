# DOVECHEK SEO update — 15 December 2026

Makes dovechek.com findable on Google: tells search engines the site exists,
what it is, and which pages to index; adds an About page and a share-preview
card for WhatsApp/Facebook links. No app logic changed (auth, calls,
moderation, news, archive untouched).

## Files in this zip (repo-relative paths)
- `public/robots.txt` (new) — allows search engines everywhere except /api/, points to the sitemap.
- `public/sitemap.xml` (new) — lists home, About, Privacy, Terms, Child Safety pages.
- `public/legal/about.html` (new) — About DOVECHEK page, same style as Privacy/Terms.
- `public/og-image.png` (new) — 1200x630 navy/red share card (DOVECHEK / Check Before You Go).
- `public/index.html` (edited, head only) — canonical URL, robots meta, Open Graph + Twitter share tags, Organization/WebSite structured data (JSON-LD) linking the YouTube channel.
- `public/legal/privacy.html`, `terms.html`, `child-safety.html` (edited, footer only) — "About DOVECHEK" link added.

## Upload steps (same as the archive update)
1. Extract this zip.
2. On GitHub, open the dovechek repo and drag the extracted `public` folder
   (and this README) onto the repo page. GitHub stages the files at their
   exact paths — check the list matches the files above.
3. Commit. Render redeploys automatically (a few minutes).
4. Check live: https://www.dovechek.com/robots.txt should show plain text
   (not the app), https://www.dovechek.com/sitemap.xml should show the list,
   https://www.dovechek.com/legal/about.html should open the About page.

## Then: Google Search Console (one-time, free)
1. Go to search.google.com/search-console, sign in with the DOVECHEK Google account.
2. Add property → Domain → dovechek.com. Google gives a TXT record.
3. Add that TXT record in Namecheap (Domain List → dovechek.com → Advanced DNS → Add New Record → TXT). Muse can walk you through it.
4. Back in Search Console, click Verify, then Sitemaps → enter `sitemap.xml` → Submit.
5. URL Inspection → https://www.dovechek.com/ → Request Indexing.
Brand searches for "dovechek" should start finding the site within days.
