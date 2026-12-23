// Full-screen image viewer (Dec 23, 2026).
// Replaces window.open(blobUrl) for message photos, which the Android
// WebView rendered at natural (huge) size with panning. This viewer
// always opens fit-to-screen, then supports double-tap zoom, pinch
// zoom (1x-4x) and drag pan while zoomed. Close via ✕, tapping the
// background, Escape, or the phone Back button. State resets on close.

export const MIN_SCALE = 1;
export const MAX_SCALE = 4;
export const DOUBLE_TAP_SCALE = 2.5;

// Scale that fits the whole image inside the viewport (contain).
export function fitScale(imgW, imgH, viewW, viewH) {
  if (!imgW || !imgH || !viewW || !viewH) return 1;
  return Math.min(viewW / imgW, viewH / imgH);
}

export function clampScale(s) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
}

// Pan is clamped so the image edge never goes past the viewport centre:
// at scale 1 (fitted) there is no pan at all.
export function clampPan(pan, imgW, imgH, viewW, viewH, scale) {
  const fit = fitScale(imgW, imgH, viewW, viewH);
  const dispW = imgW * fit * scale;
  const dispH = imgH * fit * scale;
  const maxX = Math.max(0, (dispW - viewW) / 2);
  const maxY = Math.max(0, (dispH - viewH) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, pan.x)),
    y: Math.min(maxY, Math.max(-maxY, pan.y)),
  };
}

// Zoom to newScale keeping the point under (px, py) — viewport coords,
// origin centre — stationary on screen.
export function zoomAt(state, newScale, px, py) {
  const scale = clampScale(newScale);
  const ratio = scale / state.scale;
  return {
    scale,
    pan: {
      x: px - (px - state.pan.x) * ratio,
      y: py - (py - state.pan.y) * ratio,
    },
  };
}

let openViewer = null;

export function openImageViewer(src, alt = 'Photo') {
  if (openViewer) openViewer.close(true);
  const overlay = document.createElement('div');
  overlay.className = 'img-viewer';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-label', alt);
  overlay.innerHTML = `<button type="button" class="img-viewer-close" aria-label="Close photo">&times;</button>
    <img class="img-viewer-img" alt="">`;
  const img = overlay.querySelector('img');
  img.alt = alt;
  img.draggable = false;
  document.body.appendChild(overlay);
  document.body.classList.add('img-viewer-open');

  let state = { scale: 1, pan: { x: 0, y: 0 } };
  let closed = false;
  let pushedHistory = false;

  function apply() {
    const vw = overlay.clientWidth, vh = overlay.clientHeight;
    state.pan = clampPan(state.pan, img.naturalWidth, img.naturalHeight, vw, vh, state.scale);
    const fit = fitScale(img.naturalWidth, img.naturalHeight, vw, vh);
    const w = img.naturalWidth * fit, h = img.naturalHeight * fit;
    img.style.width = w + 'px';
    img.style.height = h + 'px';
    img.style.transform =
      `translate(-50%, -50%) translate(${state.pan.x}px, ${state.pan.y}px) scale(${state.scale})`;
  }
  img.onload = apply;
  img.src = src;
  if (img.complete && img.naturalWidth) apply();

  function close(fromHistory = false) {
    if (closed) return;
    closed = true;
    state = { scale: 1, pan: { x: 0, y: 0 } }; // reset for next open
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', apply);
    overlay.remove();
    document.body.classList.remove('img-viewer-open');
    if (openViewer && openViewer.overlay === overlay) openViewer = null;
    // If we pushed a history entry and the user closed via UI (not Back),
    // consume it so Back afterwards behaves normally.
    if (pushedHistory && !fromHistory) history.back();
  }
  function onPop() { close(true); }
  function onKey(e) { if (e.key === 'Escape') close(); }
  try {
    history.pushState({ dovechekImageViewer: true }, '');
    pushedHistory = true;
    window.addEventListener('popstate', onPop);
  } catch { /* history unavailable: ✕ / background tap still close */ }
  window.addEventListener('keydown', onKey);
  window.addEventListener('resize', apply);
  overlay.querySelector('.img-viewer-close').addEventListener('click', () => close());

  // --- Gestures: pinch, drag pan, double-tap, background tap ---
  const pointers = new Map();
  let pinchStart = null;   // {dist, scale, cx, cy}
  let dragStart = null;    // {x, y, pan}
  let lastTap = null;      // {t, x, y}
  let moved = 0;

  const centre = (e) => ({
    x: e.clientX - overlay.clientWidth / 2,
    y: e.clientY - overlay.clientHeight / 2,
  });

  overlay.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.img-viewer-close')) return;
    overlay.setPointerCapture?.(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = 0;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchStart = {
        dist: Math.hypot(a.x - b.x, a.y - b.y),
        scale: state.scale,
        pan: { ...state.pan },
        cx: (a.x + b.x) / 2 - overlay.clientWidth / 2,
        cy: (a.y + b.y) / 2 - overlay.clientHeight / 2,
      };
      dragStart = null;
    } else if (pointers.size === 1) {
      dragStart = { x: e.clientX, y: e.clientY, pan: { ...state.pan } };
    }
    e.preventDefault();
  });

  overlay.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchStart && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchStart.dist > 0) {
        const target = pinchStart.scale * (dist / pinchStart.dist);
        // Zoom around the pinch centre, from the state at pinch start.
        const base = { scale: pinchStart.scale, pan: pinchStart.pan };
        state = zoomAt(base, target, pinchStart.cx, pinchStart.cy);
        if (state.scale <= MIN_SCALE) state.pan = { x: 0, y: 0 };
        apply();
      }
      moved = 99;
    } else if (dragStart && pointers.size === 1) {
      const dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
      moved = Math.max(moved, Math.hypot(dx, dy));
      if (state.scale > MIN_SCALE) {
        state.pan = { x: dragStart.pan.x + dx, y: dragStart.pan.y + dy };
        apply();
      }
    }
    e.preventDefault();
  });

  function endPointer(e) {
    const wasPinch = !!pinchStart;
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStart = null;
    if (pointers.size === 0) {
      const isTap = !wasPinch && moved < 12;
      dragStart = null;
      if (isTap) {
        const now = Date.now();
        const c = centre(e);
        if (lastTap && now - lastTap.t < 320 &&
            Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
          // Double-tap: toggle fit <-> 2.5x at the tap point.
          lastTap = null;
          state = state.scale > MIN_SCALE
            ? { scale: 1, pan: { x: 0, y: 0 } }
            : zoomAt(state, DOUBLE_TAP_SCALE, c.x, c.y);
          apply();
        } else {
          lastTap = { t: now, x: e.clientX, y: e.clientY };
          // Single tap on the background (not the image) closes, after a
          // short wait so a double-tap on the background still zooms.
          if (e.target === overlay) {
            const tap = lastTap;
            setTimeout(() => { if (lastTap === tap && !closed) close(); }, 330);
          }
        }
      }
    } else if (pointers.size === 1) {
      const [p] = [...pointers.values()];
      dragStart = { x: p.x, y: p.y, pan: { ...state.pan } };
    }
  }
  overlay.addEventListener('pointerup', endPointer);
  overlay.addEventListener('pointercancel', endPointer);
  // Stop the page itself zooming/scrolling behind the viewer.
  overlay.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
  overlay.addEventListener('gesturestart', (e) => e.preventDefault());
  overlay.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });

  openViewer = { overlay, close };
  return openViewer;
}
