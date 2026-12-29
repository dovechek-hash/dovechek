// Inactivity auto-logout: when a signed-in user has no interaction for
// INACTIVITY_LIMIT_MS (30 minutes), the session is ended and the user is sent
// to the sign-in page. Any interaction resets the timer.
//
// The watcher is a small factory so the timing logic can be unit-tested with
// fake timers/listeners; in the app it runs against window/setTimeout.
export const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'input', 'touchstart', 'scroll', 'wheel'];

export function createInactivityWatcher({
  timeoutMs: initialTimeoutMs = INACTIVITY_LIMIT_MS,
  onTimeout,
  addEventListener,
  removeEventListener,
  setTimer,
  clearTimer,
} = {}) {
  if (typeof onTimeout !== 'function') throw new Error('createInactivityWatcher: onTimeout is required');
  const on = addEventListener || ((type, fn, opts) => window.addEventListener(type, fn, opts));
  const off = removeEventListener || ((type, fn, opts) => window.removeEventListener(type, fn, opts));
  const setT = setTimer || setTimeout;
  const clearT = clearTimer || clearTimeout;

  let timeoutMs = initialTimeoutMs;
  let timer = null;
  let running = false;

  function disarm() {
    if (timer !== null) { clearT(timer); timer = null; }
  }
  function arm() {
    disarm();
    timer = setT(() => { timer = null; onTimeout(); }, timeoutMs);
  }
  function handler() { poke(); }
  function poke() { if (running) arm(); }
  function start() {
    if (running) return;
    running = true;
    for (const e of ACTIVITY_EVENTS) on(e, handler, { passive: true });
    arm();
  }
  function stop() {
    if (!running) return;
    running = false;
    disarm();
    for (const e of ACTIVITY_EVENTS) off(e, handler, { passive: true });
  }
  function setTimeoutMs(ms) { if (ms > 0) { timeoutMs = ms; if (running) arm(); } }
  return { start, stop, poke, setTimeoutMs, get running() { return running; } };
}
