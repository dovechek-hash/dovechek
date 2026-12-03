# DOVECHEK — Deployment Guide

How to take the DOVECHEK public website live. This guide assumes no
particular hosting account — pick whichever option below fits.

## Hosting options

Any host that runs Node.js 24+ with a persistent disk works, because the
app is a single Node process + one SQLite file and serves its own frontend.
Examples (no affiliation, no account assumed):

- **VPS** (e.g. DigitalOcean, Hetzner, Linode): full control; run the app
  behind a reverse proxy with HTTPS (see below). Good fit for the SQLite
  file, which needs a persistent disk.
- **Render / Railway / Fly.io**: managed Node hosting. Use a persistent
  volume/disk for the data directory, or the SQLite file will be lost on
  redeploy/restart. Set the `DATA_DIR` variable to the mounted volume path.
- **Any other Node host** with persistent storage works the same way.

What does **not** work without changes: serverless-only hosts and hosts
with an ephemeral filesystem and no persistent volume (the database file
would disappear).

## Environment variables

| Variable | Required | Default | Notes |
|---|---|---|---|
| `PORT` | No | `3000` | Port the server listens on. |
| `DEV_MODE` | No | unset | Set to `1` **only** for local development. In production this **must** be unset or `0`: when `DEV_MODE=1`, email codes are exposed at `GET /api/dev/outbox`. |
| `SMTP_HOST` | Yes (prod) | — | SMTP server for confirmation/reset emails, e.g. `smtp.gmail.com`. Without it, codes only go to the console/dev outbox and real users cannot confirm accounts. |
| `SMTP_PORT` | No | `587` | `465` implies implicit TLS; anything else uses STARTTLS. |
| `SMTP_USER` | Yes (prod) | — | SMTP username. |
| `SMTP_PASS` | Yes (prod) | — | SMTP password or app password. |
| `SMTP_FROM` | No | `DOVECHEK <noreply@dovechek.com>` | The From address shown on emails. Set it to an address on your domain, e.g. `DOVECHEK <noreply@dovechek.com>`. |
| `DATA_DIR` | No | `server/data` | Directory holding `dovechek.db`. Point it at a persistent volume on managed hosts. |

Set secrets through the host's environment/secret settings, never in code
or in a committed file.

## Email provider notes

Any SMTP provider works (Gmail with an app password, SendGrid, Mailgun,
Amazon SES, your host's mail service, etc.). What matters:

- Use a dedicated sending address on your own domain
  (e.g. `noreply@dovechek.com`) and set up SPF/DKIM for that domain, or
  confirmation emails may land in spam.
- The app sends only two kinds of email: 6-digit account-confirmation
  codes and 6-digit password-reset codes (both 30-minute expiry).
- If SMTP is misconfigured, the server logs the failure and falls back to
  the dev outbox — which in production is disabled, so users would receive
  nothing. Verify email delivery before launch (see checklist).

## Database & backups

- The database is a single SQLite file: `$DATA_DIR/dovechek.db`
  (default `server/data/dovechek.db`), with WAL mode enabled, so you will
  also see `dovechek.db-wal` / `dovechek.db-shm` while the server runs.
- **Back up the file regularly.** A simple daily copy (while the server is
  running, copy the `.db` file; SQLite WAL tolerates a file copy) or the
  host's volume snapshots is enough at this scale. Keep at least one
  off-server copy.
- To restore, stop the server, replace the `.db` file (delete any stale
  `-wal`/`-shm` files), and restart.
- There is no seed/demo data: a fresh database is empty, and the first
  account created becomes admin.

## Domain wiring — dovechek.com

1. **DNS:** point the domain at the host.
   - VPS with a static IP: an `A` record for `@` (and `www`) to the
     server IP.
   - Managed host (Render/Railway/Fly.io): follow that host's custom-domain
     flow, usually a `CNAME` for `www` to the host-provided hostname and
     an `A`/`ALIAS`/`ANAME` for the apex as the host directs.
2. **HTTPS:** terminate TLS at the host (managed hosts do this
   automatically for custom domains) or with a reverse proxy in front of
   the Node process (e.g. Caddy or nginx + Let's Encrypt with certbot).
   The app itself serves plain HTTP on `PORT`; it does not terminate TLS.
   Do not serve the public site over plain HTTP.
3. **Reverse proxy (VPS example):** proxy `https://dovechek.com` to
   `http://127.0.0.1:3000`, and make sure WebSocket upgrades to `/ws`
   are proxied too (the app needs the socket for realtime messages,
   calls and live updates; polling fallbacks cover a failed socket, but
   realtime will be degraded without it).
4. **Process management:** run the app under a supervisor that restarts
   it (e.g. `systemd` service or `pm2`), with the environment variables
   above set in the service definition.

## TURN notes (calls)

- The bundled ICE servers are Google's public STUN
  (`stun:stun.l.google.com:19302`) plus the free Open Relay Project TURN
  (`turn:openrelay.metered.ca`, username/password `openrelayproject`).
  That TURN service is a shared, rate-limited public fallback — fine for
  testing, not for production traffic.
- For production, sign up for a dedicated TURN provider (e.g. Twilio
  Network Traversal, Metered.ca, Xirsys, or self-hosted coturn) and
  replace the `ICE_SERVERS` list in `server/src/routes/calls.js` with
  your credentials. Without a reliable TURN, calls between users behind
  symmetric NATs / strict firewalls will fail to connect.
- Calls are peer-to-peer WebRTC; the server only does signalling. No call
  audio/video passes through or is recorded by the server.

## Pre-launch checklist

- [ ] `DEV_MODE` is unset or `0` (confirm `GET /api/dev/outbox` returns 403).
- [ ] SMTP is configured and a real confirmation email arrives (register a
      test account with a real inbox and complete the code flow).
- [ ] `DATA_DIR` points at persistent storage (or the default `server/data`
      is on a persistent disk); a backup job/snapshot is in place.
- [ ] Domain DNS resolves to the host; HTTPS works; `https://dovechek.com`
      loads the app and `GET /api/health` returns `{ok:true}`.
- [ ] WebSocket `/ws` connects through the proxy (realtime messages work;
      if not, check the proxy's upgrade handling).
- [ ] The first admin account is created (the first registered user) and
      its credentials are stored safely.
- [ ] The database is empty of test data — no test reports, users or
      messages from staging. (Fresh start: the site launches empty.)
- [ ] A TURN provider is configured for production calls (or calls are
      knowingly limited to direct/STUN-only connectivity).
- [ ] Privacy Policy and Terms of Service pages load (`#/privacy`,
      `#/terms`) and contact details in them are real.
- [ ] The server process restarts automatically (systemd/pm2/host setting)
      and logs are visible.

## Updating

Pull the new code, run `npm install` in `server/` if dependencies changed,
and restart the process. The SQLite file is untouched by deploys — do not
delete `server/data/` when updating.
