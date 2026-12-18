# DOVECHEK update — call ringtone + incoming-call screen

Fixes: "When people call, it doesn't ring out. No ringing tone in the app.
No custom design when it starts ringing."

## What changed (5 files)
- `public/js/ringtone.js` (NEW) — WebAudio-generated tones, no audio files:
  outgoing ringback (classic 440+480 Hz dual tone, 2s on / 4s off) for the
  caller, incoming ringtone chime + vibration pattern for the callee.
  Audio unlocks on first tap/keypress anywhere in the app (browser autoplay
  policy). Tones stop on accept, decline, connect, failure, end, or after
  60 seconds unanswered.
- `public/js/app.js` — incoming call now plays the ringtone + vibrates,
  shows caller @username, stops on accept/decline/end/timeout.
- `public/index.html` — redesigned full-screen incoming-call overlay:
  DOVECHEK branding, pulsing avatar rings, caller name, green Accept /
  red Decline round buttons.
- `public/js/views/calls.js` — outgoing "Calling…" screen with pulsing
  avatar of the person being called + ringback tone; hero hides and tone
  stops when connected. Signalling/WebRTC logic untouched.
- `public/css/app.css` — navy/red branded call-screen styles + animations.

## Upload
1. Extract the zip.
2. Drag the `public` folder onto the GitHub repo (dovechek-hash/dovechek).
   Exactly **5 changed files** (1 new: public/js/ringtone.js).
3. Commit. Render redeploys automatically.
4. Say "Done" — then test: call between two accounts. Caller should hear
   ringing and see "Calling…"; callee should hear the ringtone, feel
   vibration (Android), and see the full-screen incoming-call screen.

## Honest limits
- Browsers block sound before the user has interacted with the page. If the
  callee opened the app and never tapped anything, the first ring may be
  silent (screen + vibration still alert). After any tap, rings are audible.
- iOS Safari: no vibration API, and stricter audio unlock — ringtone sounds
  only after the user has tapped in the app at least once since opening it.
- This does not change call connection itself (e.g. Nigeria relay issue);
  it only adds ringing sound/design around the existing call flow.
