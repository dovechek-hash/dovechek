# DOVECHEK update — pause email confirmation codes for new signups

Requested Dec 16, 2026: testers were finding it difficult to receive the
signup confirmation code, so confirmation is paused for now and will be
turned back on later.

## What changes while paused (the default after this update)

- **New users register and are signed in immediately.** No 6-digit code is
  asked for, and no confirmation email is sent (so no bounce noise either).
- **Existing accounts stuck unconfirmed can sign in** with their email and
  password. On that sign-in they are marked confirmed, so turning
  confirmation back on later will not lock them out.
- **Password reset by email code keeps working exactly as before.** Only
  signup confirmation is paused.
- Real-name/username rules, auto-logout, moderation (reports still start
  pending), and everything else are untouched. No accounts or code data
  are deleted.
- Terms wording adjusted to match: "You must provide a valid email
  address. We may ask you to confirm it with a code we send you."
  (both the public Terms page and the in-app copy). The Privacy Policy
  still mentions confirmation codes as a possible account email, which
  stays accurate, so it was left unchanged.

## How to turn confirmation back ON later (no code change)

1. Render dashboard → the DOVECHEK service → **Environment**.
2. Add variable: `REQUIRE_EMAIL_CONFIRMATION` = `1`
3. Save — Render redeploys/restarts automatically.

From then on, new signups get the confirmation code email again and must
enter it before signing in (the code screen is still in the app). To pause
again, set the variable to `0` or delete it and save.

Note: people who joined while confirmation was paused stay confirmed —
re-enabling only affects new signups and accounts that never signed in
during the pause.

## Security note

While paused, anyone can register with any email address, including one
they don't own. They still cannot see private real names, and every
report still starts pending until a moderator verifies it. The main risk
is junk/spam accounts; moderators can restrict accounts as usual.
Password-reset codes still prove mailbox ownership for resets.

## Upload steps

1. Extract this zip.
2. On GitHub, open the `dovechek-hash/dovechek` repository.
3. Drag the extracted **`server`** and **`public`** folders onto the repo
   file list. GitHub should show exactly **5 changed files**:
   - `server/src/routes/auth.js`
   - `public/js/auth.js`
   - `public/js/views/authView.js`
   - `public/js/views/legalText.js`
   - `public/legal/terms.html`
4. Commit the change. Render redeploys automatically.
5. Tell Muse "Done" so the live site can be checked (new signup should
   go straight in with no code).

Do not set `REQUIRE_EMAIL_CONFIRMATION` in Render now — leaving it unset
is what keeps confirmation paused.
