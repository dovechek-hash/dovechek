# DOVECHEK call diagnostics update

Purpose: make the next failed Nigeria call explain itself. No secrets are
shown or logged — counts, lengths and hostnames only.

## What changes (exactly 3 changed files)
- `public/js/views/calls.js` — tracks local ICE candidates by type
  (host/srflx/relay), ICE candidate errors, and how many TURN URLs the
  server handed the browser. On connection failure the call screen shows
  a yellow diagnostics line, e.g.:
  "Diagnostics: relay candidates 0 · network candidates 4 (host 2, srflx 2)
   · TURN servers in config: 5 · ICE: failed · ICE errors: 3 (last code 701)"
- `public/js/router.js` — version bump for calls.js so the app loads the
  new file immediately.
- `server/src/routes/calls.js` — logs at startup and on every
  `GET /calls/ice` whether TURN_USERNAME / TURN_CREDENTIAL are present
  (lengths only, never values), whether the private relay or the public
  Open Relay fallback is in use, and which TURN hostnames are handed out.
  ICE list is now built per request so the log reflects current env.

Signaling/WebRTC behavior is unchanged.

## How to read the result
- relay candidates 0 + TURN servers in config 5 + ICE errors
  → browser got the relay config but could not allocate on the relay
    (credentials rejected, or relay unreachable from that network).
- TURN servers in config 0
  → server is not handing out TURN at all (env vars missing on Render).
- relay candidates > 0 but still failed
  → relay allocation works; problem is on the other side / media path.
  Get the same screenshot from the Nigeria phone.

## Upload
1. Extract this zip.
2. Drag BOTH the `public` and `server` folders onto the GitHub repo
   (exactly 3 changed files), commit.
3. Wait for Render to redeploy to Live. Say "Done".
4. Force-close and reopen the app, call Nigeria again.
5. If it fails, screenshot the failure screen INCLUDING the yellow
   Diagnostics line, and send it. Ask the Nigeria side to screenshot
   their failure screen too.
6. Render Logs: Render dashboard → DOVECHEK service → Logs → search
   `[calls]`. You should see one line at startup and one per call
   attempt. Screenshot those lines (they contain no secrets).
