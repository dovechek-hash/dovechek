# DOVECHEK Public — API & Build Contract

Standalone public website for DOVECHEK ("Check Before You Go"), a global community
safety intelligence platform. Fresh start: NO demo/seed data anywhere. Empty states only.

## Stack (decided)

- **Backend:** Node 24 (available: v24.22.1, `node:sqlite` works, npm registry reachable).
  Express + `ws` + `nodemailer` are allowed via npm. Passwords: `crypto.scrypt`.
  Photos: base64 data URLs in JSON (max 4 per report, max ~2 MB each) — no multipart.
- **Frontend:** vanilla HTML/CSS/JS SPA, no build step, served as static files by the
  backend. Leaflet vendored locally (`npm install leaflet`, copy `dist/` into
  `public/vendor/leaflet/`). Map tiles from OpenStreetMap; if tiles fail offline,
  the map must degrade to the list view with a clear note — never fake map data.
- **Realtime:** WebSocket at `/ws` (Bearer token) for messages, call signalling,
  live updates. REST polling fallbacks for signals/messages must also exist.
- **Database:** SQLite file (`data/dovechek.db`, created on first run). No seed rows.

## Repo layout (under ~/workspace/dovechek-public/)

```
server/            # Node backend (package.json, server.js, src/*.js)
public/            # frontend (index.html, css/, js/, vendor/leaflet/, legal/)
README.md          # quick start
DEPLOY.md          # hosting / env vars / domain / email / TURN
API-CONTRACT.md    # this file
```

## Auth & sessions

- `POST /api/auth/register` `{name, email, password}` → `201 {user, requiresConfirmation:true}`.
  Sends a 6-digit email code (30 min expiry). First registered user becomes `admin`.
- `POST /api/auth/confirm` `{email, code}` → `200 {token, user}`.
- `POST /api/auth/login` `{email, password}` → `200 {token, user}`.
  Unconfirmed account → `403 {error, requiresConfirmation:true}`.
- `POST /api/auth/logout` (auth) → `200`.
- `POST /api/auth/forgot` `{email}` → `200` (always 200; sends reset code if account exists).
- `POST /api/auth/reset` `{email, code, newPassword}` → `200 {token, user}`.
- `GET /api/auth/me` (auth) → `200 {user}`.
- Tokens: random 32-byte hex, Bearer header, 30-day expiry, stored hashed in DB.
- Passwords: scrypt, min 8 chars. Rate-limit login/confirm attempts (5/min per IP+email).
- Email sending: `nodemailer` SMTP via env (`SMTP_HOST/PORT/USER/PASS/FROM`).
  When SMTP is not configured, run in dev mode: codes are logged to the server
  console AND available at `GET /api/dev/outbox` (only when `DEV_MODE=1`; the
  endpoint must refuse when `DEV_MODE` is not `1`). Document this in DEPLOY.md.
- `GET /api/health` → `200 {ok:true}`.

## Users & profile

- `GET /api/users/me` (auth), `PATCH /api/users/me` (auth) `{name, bio, country, city}`.
- `GET /api/users/:id` (auth) → public profile `{id, name, country, createdAt, role}`.
- Roles: `user`, `moderator`, `admin`.

## Reports

- `POST /api/reports` (auth)
  `{title, category, description, country, city, location:{lat, lng, address}, severity, photos:[dataURL x0-4]}`
  → `201 {report}`. `category` ∈ `crime, accident, flooding, fire, scam, road, health, other`.
  `severity` ∈ `low, medium, high, critical`. New reports start `verification: "pending"`.
- `GET /api/reports?country=&category=&status=&q=&limit=20&offset=0`
  → `{reports:[...], total}`. `status` ∈ `pending, verified, rejected`.
- `GET /api/reports/:id` → `{report}` with photos and verification history.
- `GET /api/reports/nearby?lat=&lng=&radiusKm=10` → `{reports:[...]}`.
- `GET /api/route-safety?fromLat=&fromLng=&toLat=&toLng=` → `{reports:[...], summary}`
  (reports within a corridor around the straight line; simple bounding-box math is fine).
- `POST /api/reports/:id/flag` (auth) `{reason}` → `200`. Flags queue for moderators.
- `GET /api/services/nearby?country=&lat=&lng=` → `{emergencyNumbers, resources}`.
  ONLY real, verifiable official numbers/URLs (e.g. 911, 112, 999, 112 Nigeria).
  Never invent hospital/police-station addresses. If unsure, return numbers only.

## Verification & moderation (moderator/admin only unless noted)

- `POST /api/reports/:id/verify` `{status: verified|rejected, note}` → `200`.
  The report author gets an alert (see Alerts).
- `GET /api/admin/users` (admin) → list users with roles/restriction state.
- `POST /api/admin/users/:id/role` (admin) `{role}` → `200`.
- `POST /api/admin/users/:id/restrict` (admin) `{restricted:bool, reason}` → `200`.
  Restricted users cannot post reports/messages (API must enforce, 403).
- `GET /api/admin/flags` (moderator+) → queued flags.
- `GET /api/admin/log` (moderator+) → moderation action log, newest first.
- EVERY moderation action is written to `moderation_log`
  `{id, actorId, action, targetType, targetId, reason, createdAt}` and is
  visible in the admin log. `action` ∈ `verify, reject, flag_resolve, role_change,
  restrict, unrestrict`.

## Alerts

- `GET /api/alerts` (auth) → user's alerts (verification outcomes on own reports,
  moderator notices, new verified reports in their country/city). `{alerts:[...]}`.
- `PATCH /api/alerts/:id/read` (auth) → `200`.
- Alerts are created server-side only (never accept client-created alerts).

## Messaging

- `GET /api/conversations` (auth) → `{conversations:[{id, otherUser, lastMessage, updatedAt}]}`.
- `POST /api/conversations` (auth) `{userId}` → `200 {conversation}` (idempotent).
- `GET /api/conversations/:id/messages?limit=50&before=` (auth, member only).
- `POST /api/conversations/:id/messages` (auth, member only) `{text}` → `201`.
- Realtime delivery over `/ws`; REST polling fallback works.

## Calls (WebRTC)

- `POST /api/calls` (auth) `{calleeId, kind: audio|video}` → `201 {call}`.
  Creates a `ringing` call; callee is notified via WS (and appears in their UI).
- `POST /api/calls/:id/accept|decline|end` (auth, participant only).
- `POST /api/calls/:id/signal` (auth, participant only) `{type, payload}` — SDP/ICE.
- `GET /api/calls/:id/signals?after=<seq>` (auth, participant only) — polling fallback.
- `GET /api/calls/ice` (auth) → `{iceServers:[...]}`.
  Include `stun:stun.l.google.com:19302` plus the Open Relay Project free TURN
  (`turn:openrelay.metered.ca:80`, username `openrelayproject`, credential
  `openrelayproject`) as a fallback, and document in DEPLOY.md that production
  should use a dedicated TURN service. Client must queue ICE candidates that
  arrive before the remote description is set (this was a real bug in the
  Muse version) and must only show "connected" on `connectionstatechange ===
  "connected"`.
- `GET /api/calls/:id` (auth, participant only) → call state.

## Live reporting

- `POST /api/live` (auth) `{title, description, location:{lat,lng,address}, country, city}`
  → `201 {stream}`. `GET /api/live` → active live incident threads by default;
  `?status=all` lists everything, `?status=ended` lists ended threads only.
- `POST /api/live/:id/end` (auth, thread author or admin) → `200 {stream}`.
- `POST /api/live/:id/comments` (auth) `{text}`; `GET /api/live/:id/comments`.
- Live comment moderation: `POST /api/live/:threadId/comments/:commentId/flag`
  (auth) flags a comment for review (one flag per user per comment);
  `DELETE /api/live/:threadId/comments/:commentId` (auth — comment author,
  thread author, or moderator/admin) deletes it. Moderators review flags at
  `GET /api/admin/live-flags` and resolve them at
  `POST /api/admin/live-flags/:id/resolve` `{reason, deleteComment?}`.
- Live = real-time text updates + comments. Real live *video* streaming needs a
  media server and is OUT of scope — say so in README/DEPLOY, do not fake it.

## News feeds

- `GET /api/news?country=&source=` →
  `{articles:[{title, url, source, publishedAt, imageUrl}], sources:[{name, country}]}`.
  Server fetches RSS (no key needed) from 7 named publishers — CBC, Global
  News, BBC, Premium Times, Vanguard, Channels TV, NPR — refreshed every
  30 minutes and stored in SQLite (`news_articles`), so the feed survives
  restarts. **Feed photo:** each article carries `imageUrl` for the
  Facebook-style feed cards — from the feed itself (enclosure,
  media:content/thumbnail, or the first image in the feed text); CBC and
  NPR feeds carry no photo, so theirs is filled in from the article page's
  `og:image` in the background (head-only fetch, 5s, max 10 per source).
  A story whose photo cannot be found shows as a text-only card. `?country=` filters to that country's publishers; `?source=`
  filters to one publisher. Each source is fetched independently: if one feed
  fails (e.g. a 403), it contributes nothing new but the other sources still
  show. If a fetch fails, return stored articles (or `{articles:[]}` when
  none are stored) — never invent articles. The feed also stores each item's
  full feed text (`news_articles.rss_content`, from `content:encoded`) so the
  reader can fall back to it.

- `GET /api/news/read?url=<encoded story URL>` → in-app reader. No auth.
  `{ok:true, cached, fromRss, article:{url, source, title, publishedAt},
  body:{title, byline, contentHtml, imageUrl, excerpt}}` on success.
  The server fetches the story page (10s timeout, 2MB cap) from one of the
  7 publisher hosts only (allowlist — other hosts are refused with
  `ok:false, reason:'source_not_allowed'`), extracts the readable body with
  Mozilla Readability, sanitizes it (allowlist: text, headings, lists,
  quotes, images, links — no scripts, iframes, forms or event handlers) and
  caches it in SQLite (`news_article_bodies`). **Lead photo:** the reader
  also shows the story's main photo at the top (`body.imageUrl`): for a
  page read it is the story's `og:image` (Twitter image as fallback); for
  the RSS fallback it is the first image in the feed text. If no photo is
  found either way, it falls back to the photo stored with the feed item
  (`news_articles.image_url`). The same photo is removed from the body so
  it is not shown twice. Stories cached before lead photos existed get
  theirs filled in on the next read (background backfill — the current read
  is served immediately). When neither works it returns `ok:false` with the article
  meta (`reason: 'fetch_failed' | 'parse_failed' | 'no_readable_body' |
  'body_too_short' | 'invalid_url' | 'source_not_allowed'`) and the client
  shows the original link instead. Never invents text.

## Countries

- Supported: Canada, Nigeria, UK, US. Each has a small list of real major cities
  (for the country browser / report form). Cities are factual, not invented.

## Frontend routes (hash SPA)

`#/home #/map #/report #/alerts #/profile #/messages #/messages/:id #/call/:id
#/live #/auth #/privacy #/terms #/admin`
- Five main tabs: Home, Safety Map, Report, Alerts, Profile (bottom nav, mobile-first).
- Auth screens (sign up with email-code confirmation, sign in, forgot/reset).
- Report form (up to 4 photos, client-side preview + size check).
- Map view with Leaflet markers from real API data; list view toggle; country
  browser (Canada, Nigeria, UK, US); route safety checker (from/to + results);
  nearby services (emergency numbers).
- Messaging UI, audio/video call UI (getUserMedia, WebRTC, TURN fallback,
  connection-state handling, clean failure messages).
- Live reporting UI (start a live thread, comment in real time).
- News feed UI (real RSS-backed articles, empty state on failure).
- Admin/moderation UI (role grants, restrict, action log with reasons, flag queue).
- Legal pages: Privacy Policy and Terms of Service as real pages (drafted for a
  community safety app collecting emails, reports and photos; hosted as
  `#/privacy` and `#/terms`, with full text in `public/legal/` too).
- Premium design: deep navy + white + one restrained accent; clean typography,
  generous spacing, real DOVECHEK dove mark (original SVG, not copied), slogan
  "Check Before You Go". Mobile-first responsive. No lorem ipsum, no fake data,
  no fake testimonials. Honest empty states everywhere
  ("No reports here yet — be the first to report").

## Error & response conventions

- JSON everywhere. Errors: `{error: "short_message", detail?: "..."}` with
  proper HTTP codes (400 validation, 401 unauth, 403 forbidden, 404, 429, 500).
- Never leak password hashes, tokens, or email codes in API responses.
- CORS: same-origin only by default (frontend is served by the same server).
