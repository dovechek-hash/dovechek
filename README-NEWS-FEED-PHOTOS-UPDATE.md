# DOVECHEK update — Facebook-style news feed (photos on the timeline)

**What it does:** the Safety news feed on Home now looks like a Facebook
timeline — every story is a card with its photo on top, the headline
underneath, then source · date · Open original. Tapping the photo or the
headline opens the full story inside DOVECHEK, and the story's main photo
is at the top of the reader too.

- Feed photos come from the publisher's own feed (enclosure,
  media:content/thumbnail, or the first image in the feed text). Verified
  on the live feeds: Global News, BBC, Premium Times and Vanguard give a
  photo for every story; Channels TV for about half.
- CBC and NPR feeds carry no photo at all, so theirs is filled in from the
  story page's `og:image` in the background (head-only fetch — the page is
  never fully downloaded for this). A story whose photo cannot be found
  anywhere still shows as a text-only card, never a broken image.
- The reader's lead photo now also falls back to the feed photo when the
  page has no `og:image`.

**This zip supersedes the lead-photo zip** (`dovechek-update-news-reader-images.zip`):
it contains everything from that update plus the feed cards. Upload this
one (even if you already uploaded the other — it updates the same files).

**Files in this zip (8):**

| File | Repo folder |
| --- | --- |
| `server/src/news.js` | `server/src/` |
| `server/src/db.js` | `server/src/` |
| `server/src/reader.js` | `server/src/` |
| `public/js/views/home.js` | `public/js/views/` |
| `public/js/views/newsReader.js` | `public/js/views/` |
| `public/css/app.css` | `public/css/` |
| `API-CONTRACT.md` | repo root |
| `README-NEWS-FEED-PHOTOS-UPDATE.md` | (this file — repo root, optional) |

**No package changes.** No new dependencies (rss-parser and jsdom are
already installed). Do NOT upload `package.json` / `package-lock.json`.

**Upload steps (GitHub web UI):** extract the zip first, then drag each
file into its matching folder in the repo (same folders as the table
above), commit, and Render redeploys automatically. Photos appear as the
feed refreshes (up to 30 minutes, or right away for stories already
stored). When it says Live, open Home — the Safety news should show
photo cards like a timeline.

**Verified before packaging (2026-12-10):** `node --check` clean on all
changed JS files; live-feed check (Global News, BBC, Premium Times,
Vanguard 10/10 photos; Channels TV 4/10; CBC and NPR 0/10 in the feed);
full server refresh + feed test against a real database — 18 of the 20
newest stories carried a photo, including CBC stories filled in from
`og:image`; photos persist across fetches.
