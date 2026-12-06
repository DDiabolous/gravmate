/**
 * Self-contained preload & HTML templates for the system-level floating
 * desktop pet BrowserWindow (transparent, always-on-top, frameless).
 * Sized at ~1.5x the in-app composer pet (104x112 vs 68x74) for clear desktop presence.
 */

export const DESKTOP_PET_PRELOAD_JS = `'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__GRAVMATE_PET_BRIDGE__', {
  getInit: () => ipcRenderer.invoke('gravmate:desktop-pet-get-init'),
  moveWindow: (dx, dy) => ipcRenderer.send('gravmate:desktop-pet-move', dx, dy),
  savePosition: () => ipcRenderer.send('gravmate:desktop-pet-save-pos'),
  focusApp: () => ipcRenderer.send('gravmate:desktop-pet-focus-app'),
  openContextMenu: () => ipcRenderer.send('gravmate:desktop-pet-context-menu'),
  syncAction: (payload) => ipcRenderer.send('gravmate:desktop-pet-sync-action', payload),
  onState: (cb) => {
    const listener = (_e, payload) => cb(payload);
    ipcRenderer.on('gravmate:desktop-pet-state', listener);
    return () => ipcRenderer.removeListener('gravmate:desktop-pet-state', listener);
  },
  onPetChanged: (cb) => {
    const listener = (_e, payload) => cb(payload);
    ipcRenderer.on('gravmate:desktop-pet-reload', listener);
    return () => ipcRenderer.removeListener('gravmate:desktop-pet-reload', listener);
  },
  onAction: (cb) => {
    const listener = (_e, action) => cb(action);
    ipcRenderer.on('gravmate:desktop-pet-action', listener);
    return () => ipcRenderer.removeListener('gravmate:desktop-pet-action', listener);
  },
});
`;

export const DESKTOP_PET_HTML = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    background: transparent;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
  }
  .root {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    padding-bottom: 10px;
    position: relative;
  }
  .bubble {
    max-width: 220px;
    padding: 4px 10px;
    margin-bottom: -6px;
    border-radius: 11px;
    font-size: 11.5px;
    line-height: 1.35;
    overflow: visible;
    cursor: pointer;
    opacity: 0;
    z-index: 5;
    transform: translateY(5px) scale(0.95);
    transition: opacity 180ms ease, transform 180ms cubic-bezier(0.16, 1, 0.3, 1);
    backdrop-filter: blur(14px);
    -webkit-backdrop-filter: blur(14px);
    background: var(--ha-bubble-bg, rgba(255, 255, 255, 0.92));
    color: var(--ha-bubble-text, #1e1b4b);
    border: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.38));
    box-shadow: var(--ha-bubble-shadow, 0 3px 14px rgba(94, 74, 227, 0.16));
    position: relative;
  }
  .bubble::before {
    content: '';
    position: absolute;
    left: 50%;
    bottom: -4px;
    width: 6px;
    height: 6px;
    transform: translateX(-50%) rotate(45deg);
    background: var(--ha-bubble-bg, rgba(255, 255, 255, 0.92));
    border-right: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.38));
    border-bottom: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.38));
    border-bottom-right-radius: 1.5px;
    pointer-events: none;
  }
  .bubble-text {
    display: block;
    max-width: 200px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  body.has-bubble-frame .bubble::before {
    display: none;
  }
  body.has-bubble-frame .bubble {
    border-style: solid;
    border-color: transparent;
    border-width: var(--ha-bubble-frame-width, 12px);
    border-image-source: var(--ha-bubble-frame-url, none);
    border-image-slice: var(--ha-bubble-frame-slice, 24) fill;
    border-image-repeat: round;
    background: transparent;
    border-radius: 0;
    overflow: visible;
  }
  body.has-bubble-badge .bubble {
    overflow: visible;
  }
  body.has-bubble-badge .bubble::after {
    content: '';
    position: absolute;
    top: -7px;
    right: -7px;
    width: var(--ha-bubble-badge-size, 18px);
    height: var(--ha-bubble-badge-size, 18px);
    background: var(--ha-bubble-badge-url, none) center / contain no-repeat;
    pointer-events: none;
  }
  .bubble.show {
    opacity: 1;
    transform: translateY(0) scale(1);
  }
  .actor {
    position: relative;
    width: 104px;
    height: 112px;
    cursor: pointer;
    transform-origin: center bottom;
    transition: transform 90ms ease-out;
  }
  .actor.dragging { cursor: grabbing; }
  .wrap {
    width: 100%;
    height: 100%;
    transform-origin: center bottom;
  }
  .actor[data-mode="builtin"][data-state="idle"] .wrap { animation: breathe 2.6s ease-in-out infinite; }
  .actor[data-mode="builtin"][data-state="think"] .wrap { animation: think 1.8s ease-in-out infinite; }
  .actor[data-mode="builtin"][data-state="work"] .wrap { animation: work 0.55s ease-in-out infinite; }
  .actor[data-mode="builtin"][data-state="wave"] .wrap { animation: wave 0.6s ease-in-out infinite; }
  .actor[data-state="happy"] .wrap { animation: hop 480ms cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }
  .actor[data-mode="builtin"][data-state="sleep"] .wrap { animation: sleep 3.4s ease-in-out infinite; }
  .sprite, .canvas {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    filter: drop-shadow(0 5px 12px rgba(94, 74, 227, 0.32));
    pointer-events: none;
  }
  .zzz {
    position: absolute;
    top: 4px;
    right: 4px;
    font-size: 13px;
    font-weight: 600;
    color: #a78bfa;
    display: none;
    animation: zzz 2.2s ease-in-out infinite;
  }
  .spark {
    position: absolute;
    font-size: 13px;
    pointer-events: none;
    animation: spark-pop 700ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
  }
  @keyframes breathe { 0%, 100% { transform: scaleY(1); } 50% { transform: scaleY(1.035) translateY(-1px); } }
  @keyframes think { 0%, 100% { transform: translateY(0) rotate(0deg); } 50% { transform: translateY(-3px) rotate(-1.5deg); } }
  @keyframes work { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-3px) scale(1.03); } }
  @keyframes wave { 0%, 100% { transform: rotate(0deg); } 35% { transform: rotate(-5deg); } 70% { transform: rotate(5deg); } }
  @keyframes hop { 0%, 100% { transform: translateY(0) scale(1); } 45% { transform: translateY(-10px) scale(1.04); } }
  @keyframes sleep { 0%, 100% { transform: scale(1, 1); } 50% { transform: scale(1.025, 0.97); } }
  @keyframes zzz { 0% { opacity: 0; transform: translate(0, 4px); } 35% { opacity: 0.9; } 100% { opacity: 0; transform: translate(10px, -16px); } }
  @keyframes spark-pop { 0% { opacity: 1; transform: translate(0, 0) scale(0.6); } 100% { opacity: 0; transform: translate(var(--dx, 0px), var(--dy, -26px)) scale(1.25); } }
</style>
</head>
<body>
  <div class="root">
    <div id="bubble" class="bubble"><span id="bubble-text" class="bubble-text"></span></div>
    <div id="actor" class="actor" data-mode="builtin" data-state="idle">
      <div id="wrap" class="wrap">
        <img id="sprite" class="sprite" alt="Pet" draggable="false" />
        <canvas id="canvas" class="canvas" width="208" height="224" style="display:none"></canvas>
      </div>
      <span id="zzz" class="zzz">Zzz</span>
    </div>
  </div>
  <script>
    const bridge = window.__GRAVMATE_PET_BRIDGE__;
    const bubbleEl = document.getElementById('bubble');
    const bubbleTextEl = document.getElementById('bubble-text');
    const actorEl = document.getElementById('actor');
    const spriteEl = document.getElementById('sprite');
    const canvasEl = document.getElementById('canvas');
    const ctx = canvasEl.getContext('2d');
    const zzzEl = document.getElementById('zzz');

    const CODEX_COLS = 8;
    const CODEX_ROWS = 9;
    let builtinSprites = null;
    let codexSheet = null;
    let state = 'idle';
    let localOverrideUntil = 0;
    let bubbleEnabled = true;
    let bubbleText = '';
    let localBubbleUntil = 0;
    let localBubbleText = '';
    let animFrame = 0;
    let lastFrameAt = 0;
    let hoverTimer = null;
    let facingLeft = true;
    let activeAction = null;
    let pendingRemoteAction = null;
    let headpatLastX = 0, headpatLastDir = 0, headpatRev = 0, headpatWinStart = 0, headpatCooldown = 0;

    function updateInwardFacing() {
      try {
        const availLeft = typeof window.screen.availLeft === 'number' ? window.screen.availLeft : 0;
        const availW = window.screen.availWidth || window.screen.width || 1440;
        const winCenterX = (window.screenX || 0) + (window.outerWidth || 300) / 2;
        facingLeft = winCenterX >= availLeft + availW / 2;
      } catch (_) {
        facingLeft = true;
      }
    }
    updateInwardFacing();

    function detectRowCounts(img) {
      const fw = Math.floor(img.width / CODEX_COLS);
      const fh = Math.floor(img.height / CODEX_ROWS);
      const defs = [6, 8, 8, 4, 5, 8, 6, 6, 6];
      if (fw < 8 || fh < 8) return defs;
      try {
        const c = document.createElement('canvas');
        c.width = fw; c.height = fh;
        const g = c.getContext('2d', { willReadFrequently: true });
        const out = [];
        for (let r = 0; r < CODEX_ROWS; r++) {
          let last = 0;
          for (let col = 0; col < CODEX_COLS; col++) {
            g.clearRect(0, 0, fw, fh);
            g.drawImage(img, col * fw, r * fh, fw, fh, 0, 0, fw, fh);
            const d = g.getImageData(0, 0, fw, fh).data;
            let hit = false;
            for (let i = 3; i < d.length; i += 64) { if (d[i] > 20) { hit = true; break; } }
            if (hit) last = col + 1;
          }
          out.push(Math.max(1, last || defs[r] || 1));
        }
        return out;
      } catch (_) { return defs; }
    }

    function spawnSparkles(count) {
      const colors = ['#F5B951', '#F472D0', '#7C8CFF', '#C47DFF'];
      for (let i = 0; i < count; i++) {
        const s = document.createElement('span');
        s.className = 'spark';
        s.textContent = i % 2 === 0 ? '✦' : '✨';
        s.style.left = (20 + Math.random() * 64) + 'px';
        s.style.top = (12 + Math.random() * 28) + 'px';
        s.style.color = colors[i % colors.length];
        s.style.setProperty('--dx', Math.round((Math.random() - 0.5) * 56) + 'px');
        s.style.setProperty('--dy', (-18 - Math.round(Math.random() * 28)) + 'px');
        actorEl.appendChild(s);
        setTimeout(() => s.remove(), 720);
      }
    }

    function detectIdleFacing(img, fw, fh) {
      if (fw < 8 || fh < 8) return 'front';
      try {
        const N = 16;
        const c = document.createElement('canvas');
        c.width = N; c.height = N;
        const g = c.getContext('2d', { willReadFrequently: true });
        const sample = (row, flipX) => {
          g.save();
          g.clearRect(0, 0, N, N);
          if (flipX) { g.translate(N, 0); g.scale(-1, 1); }
          g.drawImage(img, 0, row * fh, fw, fh, 0, 0, N, N);
          g.restore();
          return g.getImageData(0, 0, N, N).data;
        };
        const diff = (a, b) => {
          let sum = 0;
          for (let i = 0; i < a.length; i += 4) {
            sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]) * 2;
          }
          return sum;
        };
        const idle = sample(0, false);
        const idleMirror = sample(0, true);
        const dR = diff(idle, sample(1, false));
        const dL = diff(idle, sample(2, false));
        const dSym = diff(idle, idleMirror);
        const minDir = Math.max(1, Math.min(dR, dL));
        if (dSym < minDir * 0.65 || Math.abs(dR - dL) / minDir < 0.06) return 'front';
        return dR < dL ? 'right' : 'left';
      } catch (_) { return 'front'; }
    }

    function applyPetAsset(payload) {
      if (payload.builtinSprites) builtinSprites = payload.builtinSprites;
      if (typeof payload.bubbleEnabled === 'boolean') bubbleEnabled = payload.bubbleEnabled;
      activeAction = null;
      if (payload.spritesheetDataUrl) {
        const img = new Image();
        img.onload = () => {
          const fw = Math.floor(img.width / CODEX_COLS);
          const fh = Math.floor(img.height / CODEX_ROWS);
          const loadedActions = [];
          const sheet = {
            img,
            fw,
            fh,
            rows: detectRowCounts(img),
            defaultFacing: payload.defaultFacing || detectIdleFacing(img, fw, fh),
            rowFacing: payload.rowFacing || {},
            actions: loadedActions,
          };
          codexSheet = sheet;
          if (Array.isArray(payload.actions)) {
            for (const act of payload.actions) {
              if (!act || !act.dataUrl) continue;
              const aImg = new Image();
              aImg.onload = () => {
                if (codexSheet !== sheet) return;
                const afw = Math.floor(aImg.width / Math.max(1, act.frames || 6));
                const afh = aImg.height;
                if (afw >= 8 && afh >= 8) {
                  const loaded = Object.assign({}, act, { img: aImg, fw: afw, fh: afh });
                  loadedActions.push(loaded);
                  if (pendingRemoteAction && pendingRemoteAction.id === loaded.id && pendingRemoteAction.until > Date.now()) {
                    const p = pendingRemoteAction;
                    pendingRemoteAction = null;
                    playCustomAction(loaded, {
                      until: p.until,
                      bubbleText: p.bubbleText,
                      silentSync: true,
                    });
                  }
                }
              };
              aImg.src = act.dataUrl;
            }
          }
          actorEl.dataset.mode = 'codex';
          spriteEl.style.display = 'none';
          canvasEl.style.display = 'block';
          drawFrame();
        };
        img.src = payload.spritesheetDataUrl;
      } else {
        codexSheet = null;
        actorEl.dataset.mode = 'builtin';
        spriteEl.style.display = 'block';
        canvasEl.style.display = 'none';
        drawFrame();
      }
      renderBubble();
    }

    function rowForState() {
      if (state === 'wave') return 3;
      if (state === 'think') return 4;
      if (state === 'sleep') return 5;
      if (state === 'happy') return 6;
      if (state === 'work') return 7;
      if (state === 'drag' || state === 'react') return 8;
      return 0;
    }

    function playCustomAction(act, opts) {
      if (!act) return;
      const now = Date.now();
      const o = opts || {};
      const dur = o.until ? Math.max(250, o.until - now) : (act.durationMs || 4000);
      const until = o.until || (now + dur);
      activeAction = act;
      localOverrideUntil = until;
      setState('action');
      if (!o.silentSync) spawnSparkles(4);
      let chosenBubble = '';
      if (typeof o.bubbleText === 'string' && o.bubbleText) {
        chosenBubble = o.bubbleText;
      } else if (Array.isArray(act.bubbles) && act.bubbles.length > 0) {
        chosenBubble = act.bubbles[Math.floor(Math.random() * act.bubbles.length)];
      }
      if (chosenBubble) {
        localBubbleText = chosenBubble;
        localBubbleUntil = Math.max(until, now + 2400);
        renderBubble();
      }
      if (!o.silentSync && bridge.syncAction) {
        bridge.syncAction({
          actionId: act.id,
          until,
          bubbleText: chosenBubble,
          bubbleUntil: chosenBubble ? localBubbleUntil : 0,
        });
      }
    }

    function resolveRowFacing() {
      if (!codexSheet) return 'front';
      const rf = codexSheet.rowFacing || {};
      if (state === 'drag') return rf.drag || rf.pinched || codexSheet.defaultFacing;
      if (state === 'think' || state === 'work') return rf[state] || rf.working || codexSheet.defaultFacing;
      return rf[state] || codexSheet.defaultFacing;
    }

    function drawFrame() {
      if (codexSheet) {
        const desiredFacing = facingLeft ? 'left' : 'right';
        if (state === 'action' && activeAction) {
          const cnt = Math.max(1, activeAction.frames || 6);
          const col = animFrame % cnt;
          ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
          const s = Math.min(canvasEl.width / activeAction.fw, canvasEl.height / activeAction.fh);
          const dw = activeAction.fw * s;
          const dh = activeAction.fh * s;
          const af = activeAction.facing || codexSheet.defaultFacing;
          const flip = (af === 'right' && desiredFacing === 'left') || (af === 'left' && desiredFacing === 'right');
          if (flip) { ctx.save(); ctx.translate(canvasEl.width, 0); ctx.scale(-1, 1); }
          ctx.drawImage(activeAction.img, col * activeAction.fw, 0, activeAction.fw, activeAction.fh, (canvasEl.width - dw) / 2, canvasEl.height - dh, dw, dh);
          if (flip) ctx.restore();
          return;
        }
        const row = rowForState();
        const cnt = Math.max(1, codexSheet.rows[row] || 1);
        const col = state === 'sleep' ? Math.min(animFrame, cnt - 1) : (animFrame % cnt);
        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
        const s = Math.min(canvasEl.width / codexSheet.fw, canvasEl.height / codexSheet.fh);
        const dw = codexSheet.fw * s;
        const dh = codexSheet.fh * s;
        const nativeFacing = resolveRowFacing();
        const shouldFlip =
          (nativeFacing === 'right' && desiredFacing === 'left') ||
          (nativeFacing === 'left' && desiredFacing === 'right');
        if (shouldFlip) {
          ctx.save();
          ctx.translate(canvasEl.width, 0);
          ctx.scale(-1, 1);
        }
        ctx.drawImage(
          codexSheet.img,
          col * codexSheet.fw, row * codexSheet.fh, codexSheet.fw, codexSheet.fh,
          (canvasEl.width - dw) / 2, canvasEl.height - dh, dw, dh
        );
        if (shouldFlip) {
          ctx.restore();
        }
      } else if (builtinSprites) {
        let src = builtinSprites.idle;
        if (state === 'think' || state === 'work') src = builtinSprites.think;
        else if (state === 'happy' || state === 'drag' || state === 'wave' || state === 'react') src = builtinSprites.happy;
        else if (state === 'sleep') src = builtinSprites.sleep;
        if (spriteEl.src !== src) spriteEl.src = src;
      }
    }

    function renderBubble() {
      const now = Date.now();
      const text = (now < localBubbleUntil && localBubbleText) ? localBubbleText : bubbleText;
      if (bubbleEnabled && text && state !== 'drag') {
        bubbleTextEl.textContent = text;
        bubbleEl.classList.add('show');
      } else {
        bubbleEl.classList.remove('show');
      }
    }

    function setState(next) {
      if (state === next) return;
      state = next;
      animFrame = 0;
      actorEl.dataset.state = next;
      zzzEl.style.display = next === 'sleep' ? 'block' : 'none';
      drawFrame();
      renderBubble();
    }

    // Hover > 1.1s triggers friendly wave
    actorEl.addEventListener('pointerenter', () => {
      if (hoverTimer) clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => {
        if (!dragging && (state === 'idle' || state === 'sleep')) {
          localOverrideUntil = Date.now() + 1800;
          setState('wave');
        }
      }, 1100);
    });
    actorEl.addEventListener('pointerleave', () => {
      if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
    });

    // Right-click opens native quick menu
    actorEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      bridge.openContextMenu();
    });

    // Drag across entire desktop screen; click focuses Antigravity
    let down = false;
    let dragging = false;
    let startSX = 0, startSY = 0, lastSX = 0, lastSY = 0;
    let prevStateBeforeDrag = 'idle';

    actorEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
      down = true;
      dragging = false;
      startSX = lastSX = e.screenX;
      startSY = lastSY = e.screenY;
      prevStateBeforeDrag = state;
      try { actorEl.setPointerCapture(e.pointerId); } catch (_) {}
    });

    actorEl.addEventListener('dblclick', (e) => {
      e.preventDefault();
      if (codexSheet && codexSheet.actions && codexSheet.actions.length > 0) {
        const act = codexSheet.actions[Math.floor(Math.random() * codexSheet.actions.length)];
        playCustomAction(act);
      }
    });

    actorEl.addEventListener('pointermove', (e) => {
      if (!down) {
        const now = Date.now();
        if (now >= headpatCooldown && !dragging) {
          const rect = actorEl.getBoundingClientRect();
          if (e.clientY - rect.top <= rect.height * 0.55) {
            if (now - headpatWinStart > 1200) {
              headpatWinStart = now; headpatRev = 0; headpatLastX = e.clientX; headpatLastDir = 0;
            } else {
              const dx = e.clientX - headpatLastX;
              if (Math.abs(dx) >= 8) {
                const dir = dx > 0 ? 1 : -1;
                headpatLastX = e.clientX;
                if (headpatLastDir !== 0 && dir !== headpatLastDir) {
                  headpatRev += 1;
                  if (headpatRev >= 2) {
                    headpatRev = 0; headpatCooldown = now + 4500;
                    const pat = codexSheet && codexSheet.actions && codexSheet.actions.find((a) => (a.triggers && a.triggers.includes('headpat')) || a.id.includes('pat'));
                    if (pat) playCustomAction(pat);
                    else { localOverrideUntil = now + 2200; setState('happy'); spawnSparkles(6); }
                  }
                }
                headpatLastDir = dir;
              }
            }
          }
        }
        return;
      }
      const dist = Math.hypot(e.screenX - startSX, e.screenY - startSY);
      if (!dragging && dist >= 5) {
        dragging = true;
        actorEl.classList.add('dragging');
        setState('drag');
      }
      if (dragging) {
        const dx = e.screenX - lastSX;
        const dy = e.screenY - lastSY;
        lastSX = e.screenX;
        lastSY = e.screenY;
        const tilt = Math.max(-16, Math.min(16, -dx * 0.6));
        actorEl.style.transform = 'rotate(' + tilt.toFixed(1) + 'deg) scale(1.04)';
        if (dx !== 0 || dy !== 0) {
          bridge.moveWindow(dx, dy);
          updateInwardFacing();
        }
      }
    });

    const endDrag = (e) => {
      if (!down) return;
      down = false;
      try { actorEl.releasePointerCapture(e.pointerId); } catch (_) {}
      actorEl.classList.remove('dragging');
      actorEl.style.transform = '';
      if (!dragging) {
        spawnSparkles(4);
        bridge.focusApp();
      } else {
        dragging = false;
        updateInwardFacing();
        setState(prevStateBeforeDrag === 'drag' ? 'idle' : prevStateBeforeDrag);
        bridge.savePosition();
      }
    };
    actorEl.addEventListener('pointerup', endDrag);
    actorEl.addEventListener('pointercancel', endDrag);
    bubbleEl.addEventListener('click', () => bridge.focusApp());

    function applyBubbleStyle(bs, isDark) {
      if (!bs || typeof bs !== 'object') return;
      const root = document.documentElement;
      root.style.setProperty('--ha-bubble-bg', isDark ? bs.darkBg : bs.lightBg);
      root.style.setProperty('--ha-bubble-text', isDark ? bs.darkText : bs.lightText);
      root.style.setProperty('--ha-bubble-border', isDark ? bs.darkBorder : bs.lightBorder);
      root.style.setProperty('--ha-bubble-shadow', isDark ? bs.darkShadow : bs.lightShadow);
      if (bs.frameDataUrl) {
        document.body.classList.add('has-bubble-frame');
        root.style.setProperty('--ha-bubble-frame-url', 'url("' + bs.frameDataUrl + '")');
        root.style.setProperty('--ha-bubble-frame-slice', String(bs.frameSlice || '24'));
        root.style.setProperty('--ha-bubble-frame-width', (bs.frameWidth || 12) + 'px');
      } else {
        document.body.classList.remove('has-bubble-frame');
      }
      if (bs.badgeDataUrl) {
        document.body.classList.add('has-bubble-badge');
        root.style.setProperty('--ha-bubble-badge-url', 'url("' + bs.badgeDataUrl + '")');
        root.style.setProperty('--ha-bubble-badge-size', (bs.badgeSize || 20) + 'px');
      } else {
        document.body.classList.remove('has-bubble-badge');
      }
    }

    function applyRemoteState(payload) {
      if (!payload || typeof payload !== 'object') return;
      const dark = typeof payload.isDark === 'boolean' ? payload.isDark : document.body.classList.contains('dark');
      if (typeof payload.isDark === 'boolean') document.body.classList.toggle('dark', payload.isDark);
      if (payload.bubbleStyle) applyBubbleStyle(payload.bubbleStyle, dark);
      if (typeof payload.bubbleEnabled === 'boolean') bubbleEnabled = payload.bubbleEnabled;
      if (typeof payload.bubbleText === 'string') bubbleText = payload.bubbleText;
      const now = Date.now();
      if (payload.customActionId && Number(payload.customActionUntil || 0) > now) {
        const match = codexSheet && codexSheet.actions && codexSheet.actions.find((a) => a.id === payload.customActionId);
        if (match) {
          if (!activeAction || activeAction.id !== match.id || Math.abs(localOverrideUntil - Number(payload.customActionUntil)) > 400) {
            playCustomAction(match, {
              until: Number(payload.customActionUntil),
              bubbleText: payload.bubbleText || '',
              silentSync: true,
            });
          }
        } else {
          pendingRemoteAction = {
            id: payload.customActionId,
            until: Number(payload.customActionUntil),
            bubbleText: payload.bubbleText || '',
          };
        }
        renderBubble();
        return;
      }
      if (!dragging && now >= localOverrideUntil && typeof payload.state === 'string') {
        const mapped = payload.state === 'run' || payload.state === 'action' ? 'idle' : payload.state;
        setState(mapped);
      }
      renderBubble();
    }

    bridge.onState((payload) => applyRemoteState(payload));

    bridge.onAction((action) => {
      if (typeof action === 'string' && action.startsWith('custom:')) {
        const id = action.slice('custom:'.length);
        const match = codexSheet && codexSheet.actions && codexSheet.actions.find((a) => a.id === id);
        if (match) {
          playCustomAction(match);
          return;
        }
      }
      if (action === 'pet') {
        const pat = codexSheet && codexSheet.actions && codexSheet.actions.find((a) => (a.triggers && a.triggers.includes('headpat')) || String(a.id || '').includes('pat'));
        if (pat) {
          playCustomAction(pat);
          return;
        }
        spawnSparkles(6);
        localOverrideUntil = Date.now() + 2200;
        localBubbleText = '✦ 摸头收到啦，继续加油！';
        localBubbleUntil = Date.now() + 2800;
        setState('happy');
      }
    });

    bridge.onPetChanged((payload) => applyPetAsset(payload));

    function loop() {
      const now = Date.now();
      if (localOverrideUntil && now >= localOverrideUntil && !dragging) {
        localOverrideUntil = 0;
        activeAction = null;
        setState('idle');
      }
      if (localBubbleUntil && now >= localBubbleUntil) {
        localBubbleUntil = 0;
        renderBubble();
      }
      const interval = state === 'sleep' ? 260 : (state === 'work' || state === 'happy' || state === 'drag' ? 125 : 180);
      if (codexSheet && now - lastFrameAt >= interval) {
        lastFrameAt = now;
        animFrame += 1;
        drawFrame();
      }
      requestAnimationFrame(loop);
    }

    bridge.getInit().then((init) => {
      if (init) {
        applyPetAsset(init);
        if (init.initialState) applyRemoteState(init.initialState);
      }
      requestAnimationFrame(loop);
    });
  </script>
</body>
</html>
`;
