// DOVECHEK call tones — generated with WebAudio, no audio files needed.
// Outgoing ringback (caller hears ringing) + incoming ringtone (callee).
//
// Browser autoplay policy: an AudioContext created without a user gesture
// starts "suspended" and stays silent. We therefore create/resume it on the
// first pointer/key/touch interaction anywhere in the app (unlockAudio is
// wired at module load), and again whenever a tone is requested. If the
// callee has never interacted with the page since it loaded, the first
// incoming ring may be silent until they tap — vibration (where supported)
// and the full-screen incoming-call screen still alert them. iOS Safari is
// the strictest: no sound before a tap, and no navigator.vibrate at all.

let ctx = null;
let master = null;
let active = null; // { kind, timers: [], nodes: [] }

function ensureContext() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);
  return ctx;
}

export function unlockAudio() {
  const c = ensureContext();
  if (c && c.state === 'suspended') c.resume().catch(() => { /* stays locked until a gesture */ });
}

if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'touchstart', 'keydown']) {
    window.addEventListener(ev, unlockAudio, { passive: true });
  }
}

function tone(freq, startAt, dur, gainPeak, type = 'sine') {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const t0 = ctx.currentTime + startAt;
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gainPeak, t0 + 0.03);
  g.gain.setValueAtTime(gainPeak, t0 + Math.max(0.03, dur - 0.05));
  g.gain.linearRampToValueAtTime(0, t0 + dur);
  osc.connect(g); g.connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
  active.nodes.push(osc);
}

// One ringback burst: classic dual-tone 440+480 Hz for 2s (repeats every 6s).
function ringbackBurst() {
  if (!active || active.kind !== 'ringback') return;
  tone(440, 0, 2, 0.08);
  tone(480, 0, 2, 0.08);
}

// One ringtone burst: bright two-note chime, twice (repeats every 3s).
function ringtoneBurst() {
  if (!active || active.kind !== 'ringtone') return;
  for (const off of [0, 0.9]) {
    tone(880, off, 0.35, 0.16);
    tone(1174.66, off + 0.35, 0.45, 0.16);
  }
  try { navigator.vibrate && navigator.vibrate([400, 200, 400]); } catch { /* unsupported */ }
}

function start(kind, burst, periodMs) {
  stopTones();
  const c = ensureContext();
  active = { kind, timers: [], nodes: [] };
  if (c && c.state === 'suspended') c.resume().catch(() => { /* silent until gesture; vibrate/UI still fire */ });
  if (c) {
    burst();
    active.timers.push(setInterval(burst, periodMs));
  } else if (kind === 'ringtone') {
    // No WebAudio at all: at least vibrate on a loop.
    const buzz = () => { try { navigator.vibrate && navigator.vibrate([400, 200, 400]); } catch { /* ignore */ } };
    buzz();
    active.timers.push(setInterval(buzz, periodMs));
  }
  return true;
}

export function startRingback() { return start('ringback', ringbackBurst, 6000); }
export function startRingtone() { return start('ringtone', ringtoneBurst, 3000); }

export function stopTones() {
  if (!active) return;
  for (const t of active.timers) clearInterval(t);
  for (const n of active.nodes) { try { n.stop(); } catch { /* already stopped */ } try { n.disconnect(); } catch { /* ignore */ } }
  active = null;
  try { navigator.vibrate && navigator.vibrate(0); } catch { /* ignore */ }
}

export function tonesPlaying() { return active ? active.kind : null; }
