# DOVECHEK — Public Website

**Check Before You Go.** DOVECHEK is a global community safety intelligence
platform: real people report safety conditions in their area — crime,
flooding, road hazards, scams and more — moderators verify them, and anyone
can check a place before travelling there.

This repository is the standalone public website: a Node.js backend
(Express + SQLite + WebSocket) that serves a vanilla HTML/CSS/JS single-page
app. No build step, no framework, no demo data.

## Fresh start

This site launches **empty**. There are no demo reports, no seed accounts,
no sample messages and no fake testimonials anywhere in the code or the
database. The first account created becomes the **admin**. Honest empty
states are shown throughout ("No reports here yet — be the first to report").

## Quick start

Requirements: **Node.js 24+** (the backend uses `node:sqlite`).

```bash
cd server
npm install
DEV_MODE=1 node server.js
```

Then open <http://localhost:3000>. The default port is **3000**
(override with `PORT`).

- `DEV_MODE=1` is for local development only: email confirmation codes are
  logged to the server console and exposed at `GET /api/dev/outbox`.
  **Never run production with `DEV_MODE=1`** — see [DEPLOY.md](DEPLOY.md).
- The SQLite database is created on first run at `server/data/dovechek.db`
  (override the directory with `DATA_DIR`).

## What is here

| Area | Detail |
|---|---|
| `server/` | Express backend: `server.js` + `src/` (routes, auth, WebSocket, email, news) |
| `public/` | Frontend SPA: `index.html`, `css/`, `js/`, `vendor/leaflet/`, `legal/` |
| `API-CONTRACT.md` | The full API contract this build implements |
| `DEPLOY.md` | Hosting, environment variables, domain, email, TURN, pre-launch checklist |

## Core flows

- **Accounts** — Sign up with name, email and password; a 6-digit code is
  emailed for confirmation (30-minute expiry). Sign in, forgot/reset
  password via emailed code. Sessions are random tokens (30-day expiry).
  The first registered user becomes `admin`; admins can grant `moderator`
  roles and restrict abusive accounts.
- **Reports** — Signed-in users post a report (title, category, severity,
  country/city, location, description, up to 4 photos as data URLs).
  New reports start as `pending`; moderators/admins verify or reject them,
  and the author gets an alert. Reports can be flagged for moderator review.
- **Safety Map** — Leaflet map with markers from real API data (OpenStreetMap
  tiles), list-view toggle, country browser (Canada, Nigeria, UK, US),
  nearby reports and a route-safety checker (reports along a from/to route).
- **Alerts** — Verification outcomes on your own reports, moderator notices,
  and new verified reports in your country/city.
- **Messages** — 1:1 conversations between users, realtime over WebSocket
  with a REST polling fallback.
- **Calls** — Peer-to-peer audio/video calls (WebRTC) with in-app ringing,
  accept/decline/end, SDP/ICE signalling over REST + WebSocket broadcast,
  and a polling fallback. ICE candidates arriving before the remote
  description is set are queued. STUN is Google's public server; TURN is
  the free Open Relay Project service — production should use a dedicated
  TURN provider (see [DEPLOY.md](DEPLOY.md)).
- **Live incidents** — Real-time *text* threads with comments for incidents
  happening right now.
- **News** — Safety-related headlines fetched server-side from Google News
  RSS (no key needed), cached 15 minutes. If the fetch fails the feed is
  empty — articles are never invented.
- **Nearby services** — Real, verifiable official emergency numbers only
  (e.g. 911, 112, 999). Hospital/police addresses are never invented;
  numbers only when an address cannot be verified.
- **Admin / moderation** — User list with roles and restriction state,
  flag queue with resolve, and a moderation action log where every action
  is recorded with a reason.
- **Legal** — Privacy Policy and Terms of Service as real pages
  (`#/privacy`, `#/terms`; full text also in `public/legal/`).

## Realtime

WebSocket at `/ws` (Bearer token via `?token=` or `Authorization` header).
The server broadcasts `message`, `call_incoming`, `call_update`,
`call_signal`, `live_created`, `live_comment`, `report_created` and
`report_verified`. Every realtime feature also has a REST polling fallback,
so the app keeps working if the socket drops.

## Out of scope (by design)

- **Live video streaming.** Live incidents are real-time text threads.
  Real live video needs a media server and is not part of this build —
  the UI says so plainly and nothing fakes it.
- **Push notifications and app-store packaging.** The site is a mobile-first
  web app; it can be added to a phone home screen from the browser.
- **TURN for production.** The bundled TURN is the free Open Relay Project
  service, a fallback for development. Production calls should use a
  dedicated TURN provider (see [DEPLOY.md](DEPLOY.md)).

## Data & privacy

- All data lives in one SQLite file (`server/data/dovechek.db`). Back it up
  (see [DEPLOY.md](DEPLOY.md)).
- Passwords are hashed with `crypto.scrypt`; session tokens are stored
  hashed. Email codes are never returned in API responses (except the
  dev-only outbox when `DEV_MODE=1`).
- Reports, photos and messages are user-submitted content. Moderation
  actions are logged with actor, action, target and reason.
