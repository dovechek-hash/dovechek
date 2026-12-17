# DOVECHEK Safety Check update

Adds a public **Safety Check** page at **https://www.dovechek.com/check** — no login needed.
A visitor picks a country and city and sees, on one shareable page
(e.g. `https://www.dovechek.com/check?country=Nigeria&city=Lagos`):

- Latest **verified** reports for that place (category, severity, date,
  confirm/comment counts; tapping opens the full report)
- Recent **DOVECHEK News** updates for that country
- **Agency safety news** for that country (CBC, Global News, BBC,
  Premium Times, Vanguard, Channels TV, NPR), opening in the in-app reader
- Last-updated time and the disclaimer: "DOVECHEK shows verified reports
  and news. No report here does not mean a place is safe."
- A Share button (phone share sheet, or copies the link)

Guardrails: the page never labels a place safe/unsafe and shows no score or
rating. Pending/rejected reports never appear. Places with no verified
reports yet show the news plus an invitation to file the first report.
Covered places are listed on the page (report-form countries/cities plus any
place that actually has verified reports). Reports are shown as filed, so a
city with few reports still shows country-wide news.

Also: Home hero and the About page link to Safety Check, and `/check` is
added to the sitemap for search engines. No auth, account, or data changes.

## Upload steps

1. Extract this zip.
2. Drag the `public` and `server` folders onto the GitHub repo
   (`dovechek-hash/dovechek`). GitHub should show exactly **6 changed files**:
   - `public/check.html` (new)
   - `public/js/views/home.js`
   - `public/legal/about.html`
   - `public/sitemap.xml`
   - `server/server.js`
   - `server/src/routes/misc.js`
3. Commit. Render redeploys automatically.
4. Say **"Done"** and Muse will verify https://www.dovechek.com/check live
   (page loads without login, place filter, share URL, sitemap).

No Render environment changes are needed.
