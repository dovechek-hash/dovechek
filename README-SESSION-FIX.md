# DOVECHEK session-fix update (Dec 16, 2026)

## What was wrong
The red "Your session has expired. Please sign in again." banner on the
sign-in page was NOT an expired session. The server answers a wrong
email/password with error `invalid_credentials`, but the app showed the
"session expired" message for every 401 error. So anyone typing a wrong
password, using an email that has no account yet, or using a different
email than they registered with saw a confusing "session expired" banner.

Sessions themselves are fine: they are stored in the database for 30 days
and survive Render redeploys (verified by restart test). No secret/JWT
setting is needed.

## What this update changes (6 files)
- `public/js/auth.js` — wrong email/password now says so, with guidance
  (check both, Forgot password, or Create account). "Session expired"
  only shows for a genuinely expired session.
- `server/src/routes/auth.js` — login trims spaces from the email and
  returns a clear message for wrong credentials. (Email confirmation
  pause from earlier today is included unchanged.)
- `public/js/app.js` + `public/js/inactivity.js` — returning to the app
  (resume/focus) counts as activity, so the 5-minute inactivity logout
  no longer fires the instant the app reopens after being backgrounded.
  Typing/tapping/scrolling all reset the timer as before.
- `public/js/views/authView.js` — the "signed out after inactivity"
  note only shows right after an auto-logout, never stale on a fresh
  sign-in page.
- `server/src/routes/misc.js` — new public `/api/config` giving the
  inactivity window (see optional change below).

## Upload steps
1. Extract this zip.
2. Drag the `public` and `server` folders onto the GitHub repo
   `dovechek-hash/dovechek`. GitHub should show exactly **6 changed files**.
3. Commit. Render redeploys automatically.
4. Say "Done" and Muse will verify live (wrong-password message,
   config endpoint).

## Optional decision: longer inactivity window
The 5-minute auto-logout is unchanged (as requested). But in the app,
reading a long news story without touching the screen for 5 minutes
still signs the user out. If that is annoying testers, set one Render
environment variable — no new upload needed:

  INACTIVITY_MINUTES=30

Render dashboard → your service → Environment → Add → save (redeploys).
Remove the variable (or set 5) to go back. Muse can walk you through it.

## Note for testers
Anyone who saw "session expired" while signing in most likely used a
wrong password or an email with no account. After this update the
message will say so plainly; "Forgot your password?" resets by email
code, and new testers can tap "Create account" (no confirmation code
needed while confirmation is paused).
