# DOVECHEK — Call screen polish update

Fixes the outgoing/incoming call screen: the huge grey video placeholder
(with black play button) and the stray "You" / "Other person" labels are gone.

- Ringing / connecting: pulsing avatar + @username + status + controls only.
- Audio-only calls: same hero for the whole call (pulse stops once connected).
- Video calls: video area appears only once connected with a live remote
  stream — remote video full width, your preview small in the corner.

## Upload
1. Extract the zip.
2. Drag the `public` folder onto your GitHub repo
   (exactly **2 changed files**: `public/js/views/calls.js`,
   `public/css/app.css`).
3. Commit. Render redeploys automatically.
4. Say "Done", then retest a call: ringing screen should show avatar +
   @username with no grey box; a video call should show video only after
   the other person answers and connects.
