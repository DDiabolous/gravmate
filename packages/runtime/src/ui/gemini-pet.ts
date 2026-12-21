import { composerEditors } from './composer-elements.ts';
import { getGeminiPetAssets } from '../assets/gemini-asset-reader.ts';
import { formatPluginText, PLUGIN_UI_LOCALES, type PluginUiKey } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import {
  detectDarkMode,
  type AppearanceManager,
  type AppearancePreferences,
  type PetCustomActionAsset,
} from './appearance-manager.ts';
import { findFloatingComposer } from './floating-composer.ts';
import {
  classifyPetAgentCategory,
  classifyPetEndCategory,
  isPetErrorBannerButton,
  PetConversationBusyTracker,
  type PetAgentActivityCategory,
  type PetAgentEndCategory,
} from './pet-agent-status.ts';

const STAGE_ID = 'ha-gemini-pet-stage';
const STYLE_ID = 'ha-gemini-pet-style';
const PATH_CONVERSATION_RE = /^\/c\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,127})(?:\/|$)/;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

type PetState = 'idle' | 'run' | 'wave' | 'think' | 'work' | 'happy' | 'sleep' | 'drag' | 'react' | 'action';

const PET_W = 68;
const PET_H = 74;
const CODEX_COLS = 8;
const CODEX_ROWS = 9;
const SLEEP_IDLE_MS = 90_000;
const HAPPY_DURATION_MS = 3_400;
const RETURN_ARC_MS = 320;

type PetIdleFacing = 'left' | 'right' | 'front';

interface LoadedPetAction extends PetCustomActionAsset {
  img: HTMLImageElement;
  frameW: number;
  frameH: number;
}

interface CodexSheetData {
  petId: string;
  img: HTMLImageElement;
  frameW: number;
  frameH: number;
  rowCounts: number[];
  defaultFacing: PetIdleFacing;
  rowFacing: Record<string, PetIdleFacing>;
  actions: LoadedPetAction[];
}

const PET_CSS = `
#${STAGE_ID} {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 20;
  overflow: visible;
  display: none;
  user-select: none;
  -webkit-user-select: none;
}
#${STAGE_ID}.ha-pet-visible {
  display: block;
}
#${STAGE_ID}[data-floating-composer] {
  z-index: 32;
}
#${STAGE_ID}[data-settings-perch] {
  z-index: 2147481900;
}
#${STAGE_ID} .ha-pet-actor {
  position: fixed;
  top: 0;
  left: 0;
  width: ${PET_W}px;
  height: ${PET_H}px;
  pointer-events: auto;
  cursor: pointer;
  will-change: transform;
  transform-origin: center bottom;
  touch-action: none;
}
#${STAGE_ID} .ha-pet-actor[data-state="drag"] {
  cursor: grabbing;
}
#${STAGE_ID} .ha-pet-sprite-wrap {
  width: 100%;
  height: 100%;
  transform-origin: center bottom;
  transition: transform 90ms ease-out;
}
#${STAGE_ID} .ha-pet-actor.ha-pet-land .ha-pet-sprite-wrap {
  animation: ha-pet-squash 260ms cubic-bezier(0.34, 1.56, 0.64, 1);
}
#${STAGE_ID} .ha-pet-sprite,
#${STAGE_ID} .ha-pet-canvas {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  filter: drop-shadow(0 3px 8px rgba(94, 74, 227, 0.28));
  pointer-events: none;
}
#${STAGE_ID} .ha-pet-actor[data-facing="left"] .ha-pet-sprite {
  transform: scaleX(-1);
}
#${STAGE_ID} .ha-pet-actor[data-mode="builtin"][data-state="idle"] .ha-pet-sprite-wrap {
  animation: ha-pet-breathe 2.6s ease-in-out infinite;
}
#${STAGE_ID} .ha-pet-actor[data-mode="builtin"][data-state="run"] .ha-pet-sprite-wrap {
  animation: ha-pet-jog 280ms ease-in-out infinite;
}
#${STAGE_ID} .ha-pet-actor[data-mode="builtin"][data-state="think"] .ha-pet-sprite-wrap {
  animation: ha-pet-think 1.8s ease-in-out infinite;
}
#${STAGE_ID} .ha-pet-actor[data-mode="builtin"][data-state="work"] .ha-pet-sprite-wrap {
  animation: ha-pet-work 0.55s ease-in-out infinite;
}
#${STAGE_ID} .ha-pet-actor[data-mode="builtin"][data-state="wave"] .ha-pet-sprite-wrap {
  animation: ha-pet-wave 0.6s ease-in-out infinite;
}
#${STAGE_ID} .ha-pet-actor[data-state="happy"] .ha-pet-sprite-wrap {
  animation: ha-pet-hop 480ms cubic-bezier(0.34, 1.56, 0.64, 1) infinite;
}
#${STAGE_ID} .ha-pet-actor[data-mode="builtin"][data-state="sleep"] .ha-pet-sprite-wrap {
  animation: ha-pet-sleep 3.4s ease-in-out infinite;
}
#${STAGE_ID} .ha-pet-bubble {
  position: absolute;
  bottom: ${PET_H - 4}px;
  left: 50%;
  transform: translateX(-50%) translateY(4px) scale(0.95);
  width: max-content;
  max-width: 210px;
  padding: 3px 9px;
  border-radius: 10px;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  font-size: 11px;
  line-height: 1.35;
  overflow: visible;
  pointer-events: auto;
  cursor: pointer;
  opacity: 0;
  z-index: 12;
  transition: opacity 180ms ease, transform 180ms cubic-bezier(0.16, 1, 0.3, 1);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  background: var(--ha-bubble-bg, rgba(255, 255, 255, 0.92));
  color: var(--ha-bubble-text, #1e1b4b);
  border: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.36));
  box-shadow: var(--ha-bubble-shadow, 0 3px 12px rgba(94, 74, 227, 0.14));
}
#${STAGE_ID} .ha-pet-bubble:hover {
  max-width: 240px;
}
#${STAGE_ID} .ha-pet-bubble::before {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -4px;
  width: 6px;
  height: 6px;
  transform: translateX(-50%) rotate(45deg);
  background: var(--ha-bubble-bg, rgba(255, 255, 255, 0.92));
  border-right: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.36));
  border-bottom: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.36));
  border-bottom-right-radius: 1.5px;
  pointer-events: none;
}
#${STAGE_ID} .ha-pet-bubble-text {
  display: block;
  max-width: 192px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${STAGE_ID} .ha-pet-bubble:hover .ha-pet-bubble-text {
  white-space: normal;
  max-width: 220px;
  text-align: center;
}
#${STAGE_ID} .ha-pet-action-menu {
  position: absolute;
  bottom: ${PET_H - 2}px;
  left: 50%;
  transform: translateX(-50%) scale(0.94);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px 5px;
  border-radius: 9999px;
  background: var(--ha-bubble-bg, rgba(255, 255, 255, 0.94));
  color: var(--ha-bubble-text, #1e1b4b);
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
  border: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.36));
  box-shadow: var(--ha-bubble-shadow, 0 6px 20px rgba(15, 23, 42, 0.14));
  pointer-events: auto;
  z-index: 30;
  opacity: 0;
  transition: opacity 140ms ease, transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
}
#${STAGE_ID} .ha-pet-action-menu[data-open="true"] {
  opacity: 1;
  transform: translateX(-50%) scale(1);
}
#${STAGE_ID} .ha-pet-action-btn {
  position: relative;
  appearance: none;
  border: 0;
  outline: none;
  width: 26px;
  height: 26px;
  border-radius: 9999px;
  background: transparent;
  color: var(--ha-bubble-text, rgba(15, 23, 42, 0.82));
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
  transition: background 110ms ease, transform 110ms ease, opacity 110ms ease;
}
#${STAGE_ID} .ha-pet-action-btn::after {
  content: attr(data-tip);
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%) translateY(2px);
  padding: 2px 7px;
  border-radius: 6px;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  font-size: 10.5px;
  line-height: 1.35;
  white-space: nowrap;
  background: var(--ha-bubble-bg, rgba(255, 255, 255, 0.94));
  color: var(--ha-bubble-text, #1e1b4b);
  border: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.36));
  box-shadow: var(--ha-bubble-shadow, 0 3px 10px rgba(15, 23, 42, 0.12));
  opacity: 0;
  pointer-events: none;
  transition: opacity 110ms ease, transform 110ms ease;
}
#${STAGE_ID} .ha-pet-action-btn:hover::after {
  opacity: 1;
  transform: translateX(-50%) translateY(0);
}
#${STAGE_ID} .ha-pet-action-btn:hover {
  background: rgba(127, 127, 127, 0.14);
  transform: scale(1.12);
}
html[data-ha-color-scheme="dark"] #${STAGE_ID} .ha-pet-action-btn:hover {
  background: rgba(255, 255, 255, 0.14);
}
#${STAGE_ID} .ha-pet-action-sep {
  width: 1px;
  height: 14px;
  margin: 0 2px;
  background: var(--ha-bubble-border, rgba(15, 23, 42, 0.14));
  opacity: 0.7;
  flex-shrink: 0;
}
html[data-ha-bubble-frame="true"] #${STAGE_ID} .ha-pet-bubble::before {
  display: none;
}
html[data-ha-bubble-frame="true"] #${STAGE_ID} .ha-pet-bubble {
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
html[data-ha-bubble-badge="true"] #${STAGE_ID} .ha-pet-bubble {
  overflow: visible;
}
html[data-ha-bubble-badge="true"] #${STAGE_ID} .ha-pet-bubble::after {
  content: '';
  position: absolute;
  top: -7px;
  right: -7px;
  width: var(--ha-bubble-badge-size, 18px);
  height: var(--ha-bubble-badge-size, 18px);
  background: var(--ha-bubble-badge-url, none) center / contain no-repeat;
  pointer-events: none;
}
#${STAGE_ID} .ha-pet-bubble.ha-bubble-show {
  opacity: 1;
  transform: translateX(-50%) translateY(0) scale(1);
}
#${STAGE_ID} .ha-pet-zzz {
  position: absolute;
  top: 2px;
  right: 2px;
  font-size: 11px;
  font-weight: 600;
  color: #a78bfa;
  opacity: 0;
  pointer-events: none;
  animation: ha-pet-zzz-float 2.2s ease-in-out infinite;
}
#${STAGE_ID} .ha-pet-spark {
  position: absolute;
  font-size: 11px;
  pointer-events: none;
  animation: ha-pet-spark-pop 680ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
}
@keyframes ha-pet-breathe {
  0%, 100% { transform: scaleY(1) translateY(0); }
  50% { transform: scaleY(1.03) translateY(-1px); }
}
@keyframes ha-pet-jog {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}
@keyframes ha-pet-think {
  0%, 100% { transform: translateY(0) rotate(0deg); }
  50% { transform: translateY(-2.5px) rotate(-1.5deg); }
}
@keyframes ha-pet-work {
  0%, 100% { transform: translateY(0) scale(1); }
  50% { transform: translateY(-2.5px) scale(1.03); }
}
@keyframes ha-pet-wave {
  0%, 100% { transform: rotate(0deg); }
  35% { transform: rotate(-5deg); }
  70% { transform: rotate(5deg); }
}
@keyframes ha-pet-hop {
  0%, 100% { transform: translateY(0) scale(1); }
  45% { transform: translateY(-9px) scale(1.04); }
}
@keyframes ha-pet-sleep {
  0%, 100% { transform: scale(1, 1); }
  50% { transform: scale(1.025, 0.97); }
}
@keyframes ha-pet-squash {
  0% { transform: scale(1, 1); }
  35% { transform: scale(1.12, 0.86); }
  70% { transform: scale(0.96, 1.05); }
  100% { transform: scale(1, 1); }
}
@keyframes ha-pet-zzz-float {
  0% { opacity: 0; transform: translate(0, 4px) scale(0.8); }
  35% { opacity: 0.9; }
  100% { opacity: 0; transform: translate(8px, -14px) scale(1.1); }
}
@keyframes ha-pet-spark-pop {
  0% { opacity: 1; transform: translate(0, 0) scale(0.6); }
  100% { opacity: 0; transform: translate(var(--dx, 0px), var(--dy, -22px)) scale(1.2); }
}
`;

function detectCodexRowFrameCounts(img: HTMLImageElement): number[] {
  const frameW = Math.floor(img.width / CODEX_COLS);
  const frameH = Math.floor(img.height / CODEX_ROWS);
  const defaults = [6, 8, 8, 4, 5, 8, 6, 6, 6];
  if (frameW < 8 || frameH < 8) return defaults;

  try {
    const canvas = document.createElement('canvas');
    canvas.width = frameW;
    canvas.height = frameH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return defaults;

    const counts: number[] = [];
    for (let row = 0; row < CODEX_ROWS; row++) {
      let lastNonEmpty = 0;
      for (let col = 0; col < CODEX_COLS; col++) {
        ctx.clearRect(0, 0, frameW, frameH);
        ctx.drawImage(img, col * frameW, row * frameH, frameW, frameH, 0, 0, frameW, frameH);
        const data = ctx.getImageData(0, 0, frameW, frameH).data;
        let hasPixel = false;
        for (let i = 3; i < data.length; i += 64) {
          if (data[i]! > 20) {
            hasPixel = true;
            break;
          }
        }
        if (hasPixel) lastNonEmpty = col + 1;
      }
      counts.push(Math.max(1, lastNonEmpty || defaults[row] || 1));
    }
    return counts;
  } catch {
    return defaults;
  }
}

function detectCodexIdleFacing(img: HTMLImageElement, frameW: number, frameH: number): PetIdleFacing {
  if (frameW < 8 || frameH < 8) return 'front';
  try {
    const N = 16;
    const c = document.createElement('canvas');
    c.width = N;
    c.height = N;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return 'front';

    const sample = (row: number, flipX = false): Uint8ClampedArray => {
      g.save();
      g.clearRect(0, 0, N, N);
      if (flipX) {
        g.translate(N, 0);
        g.scale(-1, 1);
      }
      g.drawImage(img, 0, row * frameH, frameW, frameH, 0, 0, N, N);
      g.restore();
      return g.getImageData(0, 0, N, N).data;
    };

    const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
      let sum = 0;
      for (let i = 0; i < a.length; i += 4) {
        sum +=
          Math.abs(a[i]! - b[i]!) +
          Math.abs(a[i + 1]! - b[i + 1]!) +
          Math.abs(a[i + 2]! - b[i + 2]!) +
          Math.abs(a[i + 3]! - b[i + 3]!) * 2;
      }
      return sum;
    };

    const idle = sample(0, false);
    const idleMirror = sample(0, true);
    const walkR = sample(1, false);
    const walkL = sample(2, false);

    const dR = diff(idle, walkR);
    const dL = diff(idle, walkL);
    const dSym = diff(idle, idleMirror);
    const minDir = Math.max(1, Math.min(dR, dL));

    // If idle pose is nearly symmetric or equally close to left/right walk, treat as front-facing
    if (dSym < minDir * 0.65 || Math.abs(dR - dL) / minDir < 0.06) {
      return 'front';
    }
    return dR < dL ? 'right' : 'left';
  } catch {
    return 'front';
  }
}

export class GeminiPetCompanion {
  private config: RuntimeConfig;
  private readonly manager: AppearanceManager;
  private prefs: AppearancePreferences;
  private stageEl: HTMLDivElement | null = null;
  private actorEl: HTMLDivElement | null = null;
  private spriteWrapEl: HTMLDivElement | null = null;
  private spriteImg: HTMLImageElement | null = null;
  private canvasEl: HTMLCanvasElement | null = null;
  private canvasCtx: CanvasRenderingContext2D | null = null;
  private bubbleEl: HTMLDivElement | null = null;
  private zzzEl: HTMLSpanElement | null = null;

  private codexSheet: CodexSheetData | null = null;
  private loadingPetId = '';
  private state: PetState = 'idle';
  private facing: 'left' | 'right' = 'right';
  private localX = 36;
  private runStartX = 36;
  private targetLocalX = 36;
  private viewportX = 120;
  private viewportY = 120;
  private lastDesktopSyncKey = '';

  // Dragging & elastic parabolic return
  private pointerDown = false;
  private isDragging = false;
  private dragStartClientX = 0;
  private dragStartClientY = 0;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private lastDragClientX = 0;
  private dragTiltDeg = 0;
  private returnAnim: {
    startAt: number;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
  } | null = null;

  // Interactions & random speech
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  private pokeTimestamps: number[] = [];
  private activeCustomAction: LoadedPetAction | null = null;
  private actionMenuEl: HTMLDivElement | null = null;
  private actionMenuCloseCleanup: (() => void) | null = null;
  private headpatLastX = 0;
  private headpatLastDir = 0;
  private headpatReversals = 0;
  private headpatWindowStart = 0;
  private headpatCooldownUntil = 0;
  private typingUntil = 0;
  private transientStateUntil = 0;
  private nextChatterAt = 0;
  private greetedOnce = false;

  // Animation & agent activity tracking
  private animFrame = 0;
  private lastFrameAt = 0;
  private nextDecisionAt = 0;
  private lastInteractionAt = Date.now();
  private manualBubbleUntil = 0;
  private manualBubbleText = '';
  private forcedBubbleUntil = 0;
  private forcedBubbleText = '';
  private forcedBubbleOnClick: (() => void) | null = null;
  private perchedOnSettings = false;
  private settingsPerchDetectedAt = 0;
  private settingsEnterStartAt = 0;
  private returningFromSettings = false;
  private lastSettingsPerchPos: { x: number; y: number } | null = null;
  private actorVisualOpacity = 1;
  private actorEnterScale = 1;
  private wasAgentBusy = false;
  private turnStartErrorCount = 0;
  private turnStartCancelledCount = 0;
  private pendingCompletionTimer: ReturnType<typeof setTimeout> | null = null;
  private busyStartedAt = 0;
  private readonly busyTracker = new PetConversationBusyTracker();
  private lastTickAt = 0;
  private lastActivityPollAt = 0;
  private liveBusyLabel = '';
  private liveBusyCategory: PetAgentActivityCategory | null = null;
  private liveBusyCategorySince = 0;
  private liveBusyVariant = 0;
  private liveBusyIsTool = false;
  private rafId: number | null = null;
  private unsubscribe: (() => void) | null = null;
  private unsubscribeRemoteAction: (() => void) | null = null;
  private unsubscribePetNotice: (() => void) | null = null;
  private lineIndex = 0;
  private chatterIndex = 0;

  constructor(config: RuntimeConfig, manager: AppearanceManager) {
    this.config = { ...config };
    this.manager = manager;
    this.prefs = manager.getPreferences();
  }

  start(): void {
    if (typeof document === 'undefined' || !document.body) return;
    this.ensureStyle();
    this.ensureDom();

    this.unsubscribe?.();
    this.unsubscribe = this.manager.subscribe((next) => {
      const petChanged = next.activePetId !== this.prefs.activePetId;
      const titleChanged = next.petUserTitle !== this.prefs.petUserTitle;
      const enteredDesktop = next.petMode === 'desktop' && this.prefs.petMode !== 'desktop';
      this.prefs = next;
      this.syncVisibility();
      if (enteredDesktop) {
        this.lastDesktopSyncKey = '';
        this.pushDesktopStateSnapshot(Date.now());
      }
      if (petChanged) {
        void this.loadActivePet();
      }
      if (titleChanged && this.prefs.petEnabled && this.prefs.petBubbleEnabled) {
        const now = Date.now();
        this.setState('happy');
        this.transientStateUntil = now + 2200;
        this.spawnSparkles(5, false);
        const title = next.petUserTitle.trim();
        this.showManualBubble(
          title
            ? formatPluginText(this.config, 'pet.titleUpdated', { name: title })
            : formatPluginText(this.config, 'pet.titleCleared'),
          3400,
        );
      }
    });

    this.unsubscribeRemoteAction?.();
    this.unsubscribeRemoteAction = this.manager.onRemotePetAction((payload) => {
      const now = Date.now();
      const until = Number(payload.until || 0);
      if (!payload.actionId || until <= now) return;
      const match = this.codexSheet?.actions.find((a) => a.id === payload.actionId);
      if (match) {
        this.activeCustomAction = match;
        this.setState('action');
        this.transientStateUntil = until;
        this.nextDecisionAt = until + 2200;
        if (payload.bubbleText) {
          this.manualBubbleText = payload.bubbleText;
          this.manualBubbleUntil = Math.max(Number(payload.bubbleUntil || 0), until);
        }
        this.updateBubble();
      }
    });

    this.unsubscribePetNotice?.();
    this.unsubscribePetNotice = this.manager.onPetNotification((notice) => {
      const now = Date.now();
      this.forcedBubbleText = notice.text;
      this.forcedBubbleUntil = now + notice.durationMs;
      this.forcedBubbleOnClick = notice.onClick ?? null;
      this.lastInteractionAt = now;
      if (notice.wave !== false && !this.wasAgentBusy && !this.isDragging) {
        this.setState('wave');
        this.transientStateUntil = now + 1600;
        this.nextDecisionAt = now + 2600;
      }
      this.updateBubble();
      if (this.prefs.petMode === 'desktop') {
        this.pushDesktopStateSnapshot(now);
      }
    });

    window.addEventListener('keydown', this.handleUserKeydown, true);
    this.syncVisibility();
    void this.loadActivePet();
    this.scheduleNextChatter(Date.now());
    this.scheduleNextTick();
  }

  syncConfig(next: RuntimeConfig): void {
    this.config = { ...next };
  }

  private t(key: PluginUiKey, params?: Record<string, string | number>): string {
    const title = this.prefs.petUserTitle.trim();
    if (title) {
      const namedKey = `${key}.named` as PluginUiKey;
      if (Object.hasOwn(PLUGIN_UI_LOCALES.en!, namedKey)) {
        return formatPluginText(this.config, namedKey, { ...params, name: title });
      }
    }
    return formatPluginText(this.config, key, params);
  }

  private formatCustomBubble(raw: string): string {
    const title = this.prefs.petUserTitle.trim();
    return raw
      .replaceAll('{name}', title)
      .replaceAll('{user}', title)
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  private scheduleNextChatter(now: number): void {
    if (this.prefs.petActivity === 'quiet') {
      this.nextChatterAt = Number.MAX_SAFE_INTEGER;
      return;
    }
    const [minMs, maxMs] =
      this.prefs.petActivity === 'lively' ? [22_000, 44_000] : [48_000, 88_000];
    this.nextChatterAt = now + minMs + Math.random() * (maxMs - minMs);
  }

  private triggerGreetingIfNeeded(now: number): void {
    if (this.greetedOnce || this.prefs.petActivity === 'quiet') return;
    if (this.wasAgentBusy || this.isDragging || this.transientStateUntil > now) return;
    this.greetedOnce = true;
    const hour = new Date().getHours();
    let key: PluginUiKey = 'pet.greet.day';
    if (hour >= 5 && hour < 11) key = 'pet.greet.morning';
    else if (hour >= 11 && hour < 14) key = 'pet.greet.noon';
    else if (hour >= 22 || hour < 5) key = 'pet.greet.night';
    this.setState('wave');
    this.transientStateUntil = now + 2200;
    this.showManualBubble(this.t(key), 4200);
  }

  private showManualBubble(text: string, durationMs: number): void {
    this.manualBubbleText = text;
    this.manualBubbleUntil = Date.now() + durationMs;
    this.updateBubble();
  }

  private async loadActivePet(): Promise<void> {
    const petId = this.prefs.activePetId || 'gemini';

    if (this.codexSheet?.petId === petId) {
      this.syncRendererMode();
      return;
    }

    this.closeActionMenu();
    this.activeCustomAction = null;
    this.loadingPetId = petId;
    const bundle = petId === 'gemini' ? null : await this.manager.getPetBundle(petId);
    const dataUrl = bundle?.dataUrl || getGeminiPetAssets().sheet;
    if (this.loadingPetId !== petId) return;

    const img = new Image();
    img.onload = () => {
      if (this.loadingPetId !== petId) return;
      const frameW = Math.floor(img.width / CODEX_COLS);
      const frameH = Math.floor(img.height / CODEX_ROWS);
      if (frameW < 8 || frameH < 8) return;
      const loadedActions: LoadedPetAction[] = [];
      const sheet: CodexSheetData = {
        petId,
        img,
        frameW,
        frameH,
        rowCounts: detectCodexRowFrameCounts(img),
        defaultFacing: bundle?.defaultFacing ?? detectCodexIdleFacing(img, frameW, frameH),
        rowFacing: bundle?.rowFacing ?? {},
        actions: loadedActions,
      };
      this.codexSheet = sheet;

      // Preload optional 1xN custom action strips in the background
      const actionSources: readonly PetCustomActionAsset[] =
        petId === 'gemini'
          ? (getGeminiPetAssets().actions as readonly PetCustomActionAsset[])
          : (bundle?.actions ?? []);
      for (const act of actionSources) {
        const actImg = new Image();
        actImg.onload = () => {
          if (this.codexSheet !== sheet) return;
          const aFrameW = Math.floor(actImg.width / Math.max(1, act.frames));
          const aFrameH = actImg.height;
          if (aFrameW < 8 || aFrameH < 8) return;
          loadedActions.push({ ...act, img: actImg, frameW: aFrameW, frameH: aFrameH });
        };
        actImg.src = act.dataUrl;
      }

      this.animFrame = 0;
      this.syncRendererMode();
      this.drawCodexFrame();
    };
    img.src = dataUrl;
  }

  private syncRendererMode(): void {
    const isCodex = Boolean(this.codexSheet);
    if (this.actorEl) {
      this.actorEl.dataset.mode = isCodex ? 'codex' : 'builtin';
    }
    if (this.spriteImg) {
      this.spriteImg.style.display = isCodex ? 'none' : 'block';
    }
    if (this.canvasEl) {
      this.canvasEl.style.display = isCodex ? 'block' : 'none';
    }
  }

  private handleUserKeydown = (e: KeyboardEvent): void => {
    const now = Date.now();
    this.lastInteractionAt = now;
    if (this.state === 'sleep') {
      this.setState('wave');
      this.transientStateUntil = now + 1600;
      this.showManualBubble(this.t('pet.wakeup'), 2800);
      this.nextDecisionAt = now + 2600;
      return;
    }
    // Sync typing pose when user actively types printable keys in composer
    const target = e.target as HTMLElement | null;
    if (
      target &&
      !e.metaKey &&
      !e.ctrlKey &&
      e.key.length === 1 &&
      (target.isContentEditable || target.tagName === 'TEXTAREA')
    ) {
      this.typingUntil = now + 2400;
    }
  };

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID) || !document.head) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute('data-ha-ignore', 'true');
    style.textContent = PET_CSS;
    document.head.appendChild(style);
  }

  private ensureDom(): void {
    if (this.stageEl && this.stageEl.isConnected) return;

    const stage = document.createElement('div');
    stage.id = STAGE_ID;
    stage.setAttribute('data-ha-ignore', 'true');

    const actor = document.createElement('div');
    actor.className = 'ha-pet-actor';
    actor.dataset.state = 'idle';
    actor.dataset.facing = 'right';
    actor.dataset.mode = 'builtin';

    const wrap = document.createElement('div');
    wrap.className = 'ha-pet-sprite-wrap';

    const img = document.createElement('img');
    img.className = 'ha-pet-sprite';
    img.alt = 'Pet';
    img.draggable = false;
    img.style.display = 'none';

    const canvas = document.createElement('canvas');
    canvas.className = 'ha-pet-canvas';
    canvas.width = PET_W * 2;
    canvas.height = PET_H * 2;

    const zzz = document.createElement('span');
    zzz.className = 'ha-pet-zzz';
    zzz.textContent = 'Zzz';
    zzz.style.display = 'none';

    const bubble = document.createElement('div');
    bubble.className = 'ha-pet-bubble';
    bubble.addEventListener('pointerdown', (e) => {
      if (this.forcedBubbleOnClick && Date.now() < this.forcedBubbleUntil) {
        e.stopPropagation();
      }
    });
    bubble.addEventListener('click', (e) => {
      if (this.forcedBubbleOnClick && Date.now() < this.forcedBubbleUntil) {
        e.stopPropagation();
        const fn = this.forcedBubbleOnClick;
        this.forcedBubbleOnClick = null;
        fn();
      }
    });
    const bubbleText = document.createElement('span');
    bubbleText.className = 'ha-pet-bubble-text';
    bubble.appendChild(bubbleText);

    wrap.append(img, canvas);
    actor.append(wrap, zzz, bubble);
    stage.appendChild(actor);
    document.body.appendChild(stage);

    // Hover > 1.1s triggers friendly wave greeting
    actor.addEventListener('pointerenter', () => {
      if (this.hoverTimer) clearTimeout(this.hoverTimer);
      this.hoverTimer = setTimeout(() => {
        if (!this.isDragging && !this.wasAgentBusy && (this.state === 'idle' || this.state === 'run')) {
          this.setState('wave');
          this.transientStateUntil = Date.now() + 1800;
          if (this.prefs.petActivity !== 'quiet' && Date.now() > this.manualBubbleUntil) {
            this.showManualBubble(this.t('pet.hoverWave'), 2400);
          }
        }
      }, 1100);
    });
    actor.addEventListener('pointerleave', () => {
      if (this.hoverTimer) {
        clearTimeout(this.hoverTimer);
        this.hoverTimer = null;
      }
    });

    // Pointer dragging + click distinction
    actor.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (this.hoverTimer) {
        clearTimeout(this.hoverTimer);
        this.hoverTimer = null;
      }
      this.returnAnim = null;
      this.pointerDown = true;
      this.isDragging = false;
      this.dragStartClientX = e.clientX;
      this.dragStartClientY = e.clientY;
      this.lastDragClientX = e.clientX;
      this.dragOffsetX = e.clientX - this.viewportX;
      this.dragOffsetY = e.clientY - this.viewportY;
      this.dragTiltDeg = 0;
      try {
        actor.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    });

    actor.addEventListener('pointermove', (e) => {
      if (!this.pointerDown) {
        this.trackHeadpatGesture(e, actor);
        return;
      }
      const dist = Math.hypot(e.clientX - this.dragStartClientX, e.clientY - this.dragStartClientY);
      if (!this.isDragging && dist >= 5) {
        this.isDragging = true;
        this.lastInteractionAt = Date.now();
        this.activeCustomAction = null;
        this.transientStateUntil = 0;
        this.setState('drag');
      }
      if (this.isDragging) {
        const vx = e.clientX - this.lastDragClientX;
        this.lastDragClientX = e.clientX;
        this.dragTiltDeg = Math.max(-18, Math.min(18, -vx * 0.55));
        this.viewportX = Math.max(4, Math.min(window.innerWidth - PET_W - 4, e.clientX - this.dragOffsetX));
        this.viewportY = Math.max(4, Math.min(window.innerHeight - PET_H - 4, e.clientY - this.dragOffsetY));
        this.applyActorTransform();
      }
    });

    const finishDrag = (e: PointerEvent) => {
      if (!this.pointerDown) return;
      this.pointerDown = false;
      try {
        actor.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }

      if (!this.isDragging) {
        this.handlePetClick();
        return;
      }

      this.isDragging = false;
      this.dragTiltDeg = 0;
      if (this.spriteWrapEl) this.spriteWrapEl.style.transform = '';

      // Elastic parabolic return smoothly back onto the active perch (settings card or composer)
      const settingsPerch = this.findSettingsPetPerch();
      const composer = settingsPerch ? null : findFloatingComposer() ?? this.findComposerContainer();
      const rect = settingsPerch?.rect ?? composer?.getBoundingClientRect();
      if (rect) {
        const minX = settingsPerch ? settingsPerch.minX : 12;
        const maxX = settingsPerch ? settingsPerch.maxX : Math.max(12, rect.width - PET_W - 12);
        const clampedLocalX = Math.max(minX, Math.min(maxX, this.viewportX - rect.left));
        this.localX = clampedLocalX;
        this.targetLocalX = clampedLocalX;
        this.returnAnim = {
          startAt: performance.now(),
          fromX: this.viewportX,
          fromY: this.viewportY,
          toX: rect.left + clampedLocalX,
          toY: rect.top - PET_H + 5,
        };
      }
      // Immediately leave the pinched/dragged pose (Row 8) upon release so no hand floats while falling back
      if (this.wasAgentBusy) {
        this.setState(
          this.liveBusyCategory === 'waiting'
            ? 'wave'
            : this.liveBusyIsTool
              ? 'work'
              : 'think',
        );
        this.transientStateUntil = 0;
      } else {
        this.setState('happy');
        this.transientStateUntil = Date.now() + RETURN_ARC_MS + 420;
      }
      this.nextDecisionAt = Date.now() + 2400;
    };

    actor.addEventListener('pointerup', finishDrag);
    actor.addEventListener('pointercancel', finishDrag);

    actor.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.toggleActionMenu(this.getActionsByTrigger('menu'));
    });

    actor.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      const act = this.pickActionByTrigger('menu') ?? this.pickActionByTrigger('idle-random');
      if (act) {
        this.playCustomAction(act);
      }
    });

    bubble.addEventListener('click', (e) => {
      e.stopPropagation();
      this.scrollToLatestMessage();
    });

    this.stageEl = stage;
    this.actorEl = actor;
    this.spriteWrapEl = wrap;
    this.spriteImg = img;
    this.canvasEl = canvas;
    this.canvasCtx = canvas.getContext('2d');
    this.bubbleEl = bubble;
    this.zzzEl = zzz;
  }

  private syncVisibility(): void {
    if (!this.stageEl) return;
    if (!this.prefs.petEnabled || this.prefs.petMode === 'desktop') {
      this.closeActionMenu();
      this.stageEl.classList.remove('ha-pet-visible');
    }
  }

  private getActionsByTrigger(trigger: string): LoadedPetAction[] {
    const actions = this.codexSheet?.actions ?? [];
    return actions.filter((a) => a.triggers.includes(trigger));
  }

  private pickActionByTrigger(trigger: string): LoadedPetAction | null {
    const list = this.getActionsByTrigger(trigger);
    if (list.length === 0) return null;
    return list[Math.floor(Math.random() * list.length)] ?? null;
  }

  private playCustomAction(act: LoadedPetAction): void {
    this.closeActionMenu();
    const now = Date.now();
    this.lastInteractionAt = now;
    this.activeCustomAction = act;
    this.setState('action');
    this.transientStateUntil = now + act.durationMs;
    this.nextDecisionAt = now + act.durationMs + 2200;
    this.spawnSparkles(4, false);
    if (act.bubbles.length > 0) {
      const line = act.bubbles[Math.floor(Math.random() * act.bubbles.length)]!;
      this.showManualBubble(this.formatCustomBubble(line), Math.max(2800, act.durationMs));
    }
  }

  private closeActionMenu(): void {
    if (this.actionMenuCloseCleanup) {
      this.actionMenuCloseCleanup();
      this.actionMenuCloseCleanup = null;
    }
    if (this.actionMenuEl) {
      this.actionMenuEl.remove();
      this.actionMenuEl = null;
      this.updateBubble();
    }
  }

  private toggleActionMenu(actions: LoadedPetAction[]): void {
    if (this.actionMenuEl) {
      this.closeActionMenu();
      return;
    }
    if (!this.actorEl) return;

    const menu = document.createElement('div');
    menu.className = 'ha-pet-action-menu';
    menu.setAttribute('data-ha-ignore', 'true');
    menu.addEventListener('pointerdown', (e) => e.stopPropagation());

    for (const act of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ha-pet-action-btn';
      btn.setAttribute('data-tip', act.label);
      btn.setAttribute('aria-label', act.label);
      if (act.id === 'jump-rope') {
        btn.innerHTML =
          '<svg width="17" height="17" viewBox="0 0 20 20" fill="none" aria-hidden="true">' +
          '<defs>' +
          '<linearGradient id="ha-jr-rope" x1="3" y1="15" x2="17" y2="3" gradientUnits="userSpaceOnUse">' +
          '<stop offset="0%" stop-color="#c084fc"/>' +
          '<stop offset="50%" stop-color="#f472b6"/>' +
          '<stop offset="100%" stop-color="#a855f7"/>' +
          '</linearGradient>' +
          '<linearGradient id="ha-jr-handle" x1="0" y1="0" x2="0" y2="1">' +
          '<stop offset="0%" stop-color="#fbbf24"/>' +
          '<stop offset="35%" stop-color="#8b5cf6"/>' +
          '<stop offset="100%" stop-color="#6d28d9"/>' +
          '</linearGradient>' +
          '</defs>' +
          '<path d="M5.4 12.6C3.4 5.5 6.4 2.4 10 2.4s6.6 3.1 4.6 10.2" stroke="url(#ha-jr-rope)" stroke-width="1.85" stroke-linecap="round"/>' +
          '<path d="M7.2 4.3a5.8 3.2 0 0 1 5.6 0" stroke="#fdf2f8" stroke-opacity="0.7" stroke-width="0.9" stroke-linecap="round"/>' +
          '<rect x="3.2" y="12.2" width="2.8" height="5.4" rx="1.2" transform="rotate(24 4.6 14.9)" fill="url(#ha-jr-handle)" stroke="#4c1d95" stroke-width="0.7"/>' +
          '<rect x="14" y="12.2" width="2.8" height="5.4" rx="1.2" transform="rotate(-24 15.4 14.9)" fill="url(#ha-jr-handle)" stroke="#4c1d95" stroke-width="0.7"/>' +
          '</svg>';
      } else {
        btn.textContent = act.icon;
      }
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.playCustomAction(act);
      });
      menu.appendChild(btn);
    }

    if (actions.length > 0) {
      const sep = document.createElement('span');
      sep.className = 'ha-pet-action-sep';
      menu.appendChild(sep);
    }

    const floatBtn = document.createElement('button');
    floatBtn.type = 'button';
    floatBtn.className = 'ha-pet-action-btn';
    floatBtn.setAttribute('data-tip', '浮到桌面');
    floatBtn.setAttribute('aria-label', '浮到桌面');
    floatBtn.innerHTML =
      '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 2.5h4v4"/><path d="M13.5 2.5L7.5 8.5"/><path d="M12.5 9.5v3a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1h3"/></svg>';
    floatBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeActionMenu();
      this.lastDesktopSyncKey = '';
      this.pushDesktopStateSnapshot(Date.now());
      void this.manager.updatePreferences({ petMode: 'desktop' });
    });
    menu.appendChild(floatBtn);

    this.actorEl.appendChild(menu);
    this.actionMenuEl = menu;
    this.updateBubble();
    requestAnimationFrame(() => {
      if (this.actionMenuEl === menu) {
        menu.setAttribute('data-open', 'true');
      }
    });

    const onOutside = (ev: MouseEvent) => {
      const target = ev.target as Node | null;
      if (target && (menu.contains(target) || this.actorEl?.contains(target))) return;
      this.closeActionMenu();
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') this.closeActionMenu();
    };
    window.addEventListener('mousedown', onOutside, true);
    window.addEventListener('keydown', onKeyDown, true);
    this.actionMenuCloseCleanup = () => {
      window.removeEventListener('mousedown', onOutside, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }

  private trackHeadpatGesture(e: PointerEvent, actor: HTMLElement): void {
    const now = Date.now();
    if (
      now < this.headpatCooldownUntil ||
      this.wasAgentBusy ||
      this.isDragging ||
      this.state === 'action' ||
      this.transientStateUntil > now
    ) {
      return;
    }
    const rect = actor.getBoundingClientRect();
    // Only count gentle rubbing across the top half (head area) of the pet
    if (e.clientY - rect.top > rect.height * 0.55) return;

    if (now - this.headpatWindowStart > 1200) {
      this.headpatWindowStart = now;
      this.headpatReversals = 0;
      this.headpatLastX = e.clientX;
      this.headpatLastDir = 0;
      return;
    }

    const dx = e.clientX - this.headpatLastX;
    if (Math.abs(dx) < 8) return;
    const dir = dx > 0 ? 1 : -1;
    this.headpatLastX = e.clientX;
    if (this.headpatLastDir !== 0 && dir !== this.headpatLastDir) {
      this.headpatReversals += 1;
      if (this.headpatReversals >= 2) {
        this.headpatReversals = 0;
        this.headpatCooldownUntil = now + 4500;
        const patAct =
          this.pickActionByTrigger('headpat') ??
          this.codexSheet?.actions.find((a) => a.id.includes('headpat') || a.id.includes('pat')) ??
          null;
        if (patAct) {
          this.playCustomAction(patAct);
        } else {
          this.lastInteractionAt = now;
          this.setState('happy');
          this.transientStateUntil = now + 2200;
          this.spawnSparkles(6, false);
          this.showManualBubble(this.t('pet.line.4'), 2800);
        }
      }
    }
    this.headpatLastDir = dir;
  }

  private handlePetClick(): void {
    const now = Date.now();
    this.lastInteractionAt = now;

    if (this.state === 'action' && this.transientStateUntil > now) {
      return;
    }

    if (this.state === 'think' || this.state === 'work') {
      this.scrollToLatestMessage();
      return;
    }

    // Track rapid pokes within 3 seconds -> 4x triggers tsundere easter egg!
    this.pokeTimestamps = this.pokeTimestamps.filter((ts) => now - ts < 3000);
    this.pokeTimestamps.push(now);

    if (this.pokeTimestamps.length >= 4) {
      this.pokeTimestamps = [];
      this.activeCustomAction = null;
      this.spawnSparkles(6, true);
      this.setState('work');
      this.transientStateUntil = now + 2200;
      this.showManualBubble(this.t('pet.pokeAngry'), 3600);
      return;
    }

    this.activeCustomAction = null;
    this.spawnSparkles(4, false);
    const lines: PluginUiKey[] = ['pet.line.1', 'pet.line.2', 'pet.line.3', 'pet.line.4'];
    const key = lines[this.lineIndex % lines.length]!;
    this.lineIndex += 1;

    this.setState(this.lineIndex % 2 === 0 ? 'happy' : 'react');
    this.transientStateUntil = now + 2000;
    this.showManualBubble(this.t(key), 3400);
  }

  private scrollToLatestMessage(): void {
    const composer = this.findComposerContainer();
    if (!composer) return;
    const main = composer.closest('main') ?? composer.parentElement?.parentElement;
    if (!main) return;
    const scrollers = Array.from(main.querySelectorAll<HTMLElement>('*')).filter((el) => {
      if (el.contains(composer)) return false;
      const cs = getComputedStyle(el);
      return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 40;
    });
    const target = scrollers[scrollers.length - 1];
    if (target) {
      target.scrollTo({ top: target.scrollHeight, behavior: 'smooth' });
    }
  }

  private spawnSparkles(count: number, excited: boolean): void {
    if (!this.actorEl) return;
    const colors = excited
      ? ['#F43F5E', '#F59E0B', '#EC4899', '#A855F7']
      : ['#F5B951', '#F472D0', '#7C8CFF', '#C47DFF'];
    const glyphs = excited ? ['!', '✦', '⚡', '✨'] : ['✦', '✨', '♥', '✦'];
    for (let i = 0; i < count; i++) {
      const spark = document.createElement('span');
      spark.className = 'ha-pet-spark';
      spark.textContent = glyphs[i % glyphs.length]!;
      spark.style.left = `${14 + Math.random() * 40}px`;
      spark.style.top = `${8 + Math.random() * 20}px`;
      spark.style.color = colors[i % colors.length]!;
      spark.style.setProperty('--dx', `${Math.round((Math.random() - 0.5) * 48)}px`);
      spark.style.setProperty('--dy', `${-16 - Math.round(Math.random() * 24)}px`);
      this.actorEl.appendChild(spark);
      setTimeout(() => spark.remove(), 700);
    }
  }

  private findComposerContainer(): HTMLElement | null {
    const editors = composerEditors();
    let bestEditor: HTMLElement | null = null;
    let bestBottom = -1;
    for (const el of editors) {
      if (el.closest('[data-ha-ignore="true"]') || el.closest('[role="dialog"]')) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < 180 || rect.height < 16 || rect.bottom <= 0) continue;
      if (rect.bottom > bestBottom) {
        bestBottom = rect.bottom;
        bestEditor = el;
      }
    }
    if (!bestEditor) return null;

    let node: HTMLElement | null = bestEditor;
    let bestCard: HTMLElement | null = bestEditor;
    for (let i = 0; i < 6 && node && node.parentElement && node.parentElement !== document.body; i++) {
      const rect = node.getBoundingClientRect();
      const cs = getComputedStyle(node);
      const radius = Number.parseFloat(cs.borderTopLeftRadius) || 0;
      const hasBorderOrBg =
        radius >= 10 &&
        rect.width >= 260 &&
        rect.width <= window.innerWidth * 0.92 &&
        rect.height >= 48 &&
        rect.height <= 360;
      if (hasBorderOrBg) {
        bestCard = node;
      }
      node = node.parentElement;
    }
    return bestCard;
  }

  private formatBusyStatusBubble(category: PetAgentActivityCategory, sec: number, variant: number): string {
    let keys: readonly PluginUiKey[];
    if (category === 'thinking') {
      keys =
        sec < 10
          ? ['pet.status.thinking.1', 'pet.status.thinking.2']
          : sec < 30
            ? ['pet.status.thinkingMid.1', 'pet.status.thinkingMid.2']
            : ['pet.status.thinkingDeep.1', 'pet.status.thinkingDeep.2'];
    } else if (category === 'reading') {
      keys = ['pet.status.reading.1', 'pet.status.reading.2'];
    } else if (category === 'searching') {
      keys = ['pet.status.searching.1', 'pet.status.searching.2'];
    } else if (category === 'editing') {
      keys = ['pet.status.editing.1', 'pet.status.editing.2'];
    } else if (category === 'running') {
      keys = ['pet.status.running.1', 'pet.status.running.2'];
    } else if (category === 'browsing') {
      keys = ['pet.status.browsing.1'];
    } else if (category === 'delegating') {
      keys = ['pet.status.delegating.1'];
    } else if (category === 'waiting') {
      keys = ['pet.status.waiting.1'];
    } else {
      keys = ['pet.status.working.1', 'pet.status.working.2'];
    }
    const key = keys[Math.abs(variant) % keys.length]!;
    return this.t(key, { sec });
  }

  // Walk from the live end. Filtering out code before descending avoids
  // enumerating every syntax-highlighted token in historical messages.
  private *activityElements(selector: string, limit: number): Generator<HTMLElement> {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        const el = node as Element;
        if (el.matches('pre,code,svg,[data-ha-ignore="true"],[role="dialog"],[data-testid="user-message-content"]')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    while (walker.lastChild()) { /* seek the last visible branch */ }
    let remaining = limit;
    for (let node: Node | null = walker.currentNode; node && node !== document.body; node = walker.previousNode()) {
      if (!(node instanceof HTMLElement) || !node.matches(selector)) continue;
      yield node;
      if (--remaining === 0) break;
    }
  }

  private countVisibleEndSignals(): { hasErrorBanner: boolean; errorCount: number; cancelledCount: number } {
    let hasErrorBanner = false;
    let errorCount = 0;
    let cancelledCount = 0;

    const candidates = this.activityElements(
      'button, [role="button"], span, div, p, h1, h2, h3, h4, [role="status"], [role="alert"]',
      Infinity,
    );
    const seen = new Set<HTMLElement>();
    for (const candidate of candidates) {
      if (!hasErrorBanner && candidate.matches('button, [role="button"]') &&
          isPetErrorBannerButton(candidate.textContent?.trim() ?? '') && candidate.checkVisibility({ visibilityProperty: true })) {
        hasErrorBanner = true;
      }
      if (candidate.tagName === 'BUTTON') continue;
      if (
        candidate.childElementCount > 0 &&
        !candidate.matches('[role="status"], [role="alert"]') &&
        !Array.from(candidate.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
      ) {
        continue;
      }
      const el = candidate.closest<HTMLElement>('[role="status"], [role="alert"]') ?? candidate;
      if (seen.has(el)) continue;
      seen.add(el);
      if (el.closest('[data-ha-ignore="true"], [role="dialog"]')) continue;
      const text = el.textContent?.trim();
      if (!text || text.length < 3 || text.length > 140) continue;
      const endCat = classifyPetEndCategory(text);
      if (!endCat || !el.checkVisibility({ visibilityProperty: true })) continue;
      if (endCat === 'error') {
        errorCount += 1;
      } else if (endCat === 'cancelled') {
        cancelledCount += 1;
      }
    }

    return { hasErrorBanner, errorCount, cancelledCount };
  }

  private clearPendingCompletion(): void {
    if (this.pendingCompletionTimer !== null) {
      clearTimeout(this.pendingCompletionTimer);
      this.pendingCompletionTimer = null;
    }
  }

  private detectActiveConversationId(): string {
    const pathMatch = PATH_CONVERSATION_RE.exec(window.location.pathname);
    if (pathMatch?.[1]) return pathMatch[1];

    const hrefMatch = UUID_RE.exec(
      window.location.pathname + window.location.search + window.location.hash,
    );
    if (hrefMatch) return hrefMatch[0];

    const activeRow = document.querySelector<HTMLElement>(
      '[data-testid^="conversation-row-"][data-cascade-id][aria-current="page"], ' +
        '[data-testid^="conversation-row-"][data-cascade-id][data-active="true"]',
    );
    const rowId = activeRow?.getAttribute('data-cascade-id');
    if (rowId) return rowId;

    const activeLink = document.querySelector<HTMLElement>(
      '[data-testid^="conversation-row-"][data-cascade-id] a[aria-current="page"]',
    );
    const parentId = activeLink
      ?.closest<HTMLElement>('[data-cascade-id]')
      ?.getAttribute('data-cascade-id');
    if (parentId) return parentId;

    return '';
  }

  private pollAgentActivity(now: number): void {
    if (now - this.lastActivityPollAt < 450) return;
    this.lastActivityPollAt = now;

    const composer = this.findComposerContainer();
    let busy = false;
    let detectedCategory: PetAgentActivityCategory | null = null;
    let sawWaitingApproval = false;

    if (composer) {
      for (const btn of composer.querySelectorAll<HTMLElement>('button')) {
        const label = `${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('title') ?? ''} ${btn.textContent ?? ''}`.toLowerCase();
        if (
          label.includes('stop') ||
          label.includes('cancel') ||
          label.includes('停止') ||
          label.includes('取消') ||
          label.includes('중지')
        ) {
          busy = true;
          break;
        }
      }
    }

    const conversationId = this.detectActiveConversationId();
    const transition = this.busyTracker.update(conversationId, busy, now);

    if (transition.kind === 'busy') {
      for (const candidate of this.activityElements('span, div, p, button, [role="status"]', 140)) {
        const statusRegion = candidate.closest<HTMLElement>('[role="status"]');
        if (
          !statusRegion &&
          candidate.tagName !== 'BUTTON' &&
          candidate.childElementCount > 0 &&
          !Array.from(candidate.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
        ) {
          continue;
        }
        const el = statusRegion ?? candidate;
        const text = el.textContent?.trim();
        if (!text || text.length < 2 || text.length > 72) continue;
        const cat = classifyPetAgentCategory(text);
        if (!cat || el.closest('[data-ha-ignore="true"], [role="dialog"]') || !el.checkVisibility({ visibilityProperty: true })) {
          continue;
        }
        if (cat === 'waiting') {
          if (candidate.tagName === 'BUTTON') sawWaitingApproval = true;
          continue;
        }
        detectedCategory = cat;
        break;
      }
      this.wasAgentBusy = true;
      this.busyStartedAt = transition.startedAt;
      if (transition.newlyBusy || transition.switched) {
        this.clearPendingCompletion();
        const snap = this.countVisibleEndSignals();
        this.turnStartErrorCount = snap.errorCount;
        this.turnStartCancelledCount = snap.cancelledCount;
        this.lastInteractionAt = now;
        this.liveBusyCategory = null;
        this.liveBusyCategorySince = now;
        this.liveBusyVariant = Math.floor(Math.random() * 4);
      }
      const effectiveCategory: PetAgentActivityCategory = sawWaitingApproval
        ? 'waiting'
        : detectedCategory ?? 'thinking';
      if (effectiveCategory !== this.liveBusyCategory) {
        this.liveBusyCategory = effectiveCategory;
        this.liveBusyCategorySince = now;
        this.liveBusyVariant += 1;
      } else if (now - this.liveBusyCategorySince >= 10_000) {
        this.liveBusyCategorySince = now;
        this.liveBusyVariant += 1;
      }
      const sec = Math.max(1, Math.round((now - this.busyStartedAt) / 1000));
      this.liveBusyIsTool = effectiveCategory !== 'thinking' && effectiveCategory !== 'waiting';
      this.liveBusyLabel = this.formatBusyStatusBubble(effectiveCategory, sec, this.liveBusyVariant);
      const targetState: PetState =
        effectiveCategory === 'waiting'
          ? 'wave'
          : effectiveCategory === 'thinking'
            ? 'think'
            : 'work';
      if (!this.isDragging && !(this.transientStateUntil > now) && this.state !== targetState) {
        this.setState(targetState);
      }
    } else if (transition.kind === 'idle') {
      if (transition.switched || this.wasAgentBusy) {
        this.clearPendingCompletion();
        this.wasAgentBusy = false;
        this.liveBusyIsTool = false;
        this.liveBusyCategory = null;
        this.liveBusyLabel = '';
        if (
          !this.isDragging &&
          !(this.transientStateUntil > now) &&
          (this.state === 'work' || this.state === 'think' || this.state === 'wave')
        ) {
          this.setState('idle');
        }
      }
    } else if (transition.kind === 'completed') {
      this.wasAgentBusy = false;
      this.liveBusyIsTool = false;
      this.liveBusyCategory = null;
      this.liveBusyLabel = '';
      const sec = transition.durationSec;
      const finishedConvId = conversationId;
      this.clearPendingCompletion();
      this.pendingCompletionTimer = setTimeout(() => {
        this.pendingCompletionTimer = null;
        if (this.wasAgentBusy || this.detectActiveConversationId() !== finishedConvId) return;
        const doneNow = Date.now();
        this.lastInteractionAt = doneNow;
        const canOverrideState = !this.isDragging && !(this.transientStateUntil > doneNow);
        const snap = this.countVisibleEndSignals();
        const endCategory: PetAgentEndCategory | null =
          snap.hasErrorBanner || snap.errorCount > this.turnStartErrorCount
            ? 'error'
            : snap.cancelledCount > this.turnStartCancelledCount
              ? 'cancelled'
              : null;
        if (endCategory === 'cancelled') {
          if (canOverrideState) {
            this.activeCustomAction = null;
            this.setState('idle');
            this.showManualBubble(this.t('pet.doneCancelled'), 3600);
          }
        } else if (endCategory === 'error') {
          if (canOverrideState) {
            this.activeCustomAction = null;
            this.setState('react');
            this.transientStateUntil = doneNow + 2600;
            this.showManualBubble(this.t('pet.doneError'), 4800);
          }
        } else {
          if (canOverrideState) {
            const longDoneAct = sec >= 25 ? this.pickActionByTrigger('on-long-done') : null;
            if (longDoneAct) {
              this.playCustomAction(longDoneAct);
            } else {
              this.activeCustomAction = null;
              this.setState('happy');
              this.transientStateUntil = doneNow + HAPPY_DURATION_MS;
            }
          }
          this.spawnSparkles(6, false);
          if (canOverrideState && this.state !== 'action') {
            const doneKey: PluginUiKey = sec <= 8 ? 'pet.doneFast' : sec >= 30 ? 'pet.doneLong' : 'pet.done';
            this.showManualBubble(this.t(doneKey, { sec }), 5200);
          }
        }
      }, 220);
    }
  }

  private setState(next: PetState): void {
    if (this.state === next) return;
    this.state = next;
    this.animFrame = 0;
    this.lastFrameAt = Date.now();
    if (this.actorEl) {
      this.actorEl.dataset.state = next;
    }
    if (this.zzzEl) {
      this.zzzEl.style.display = next === 'sleep' ? 'block' : 'none';
    }
    if (this.codexSheet) {
      this.drawCodexFrame();
    } else {
      this.updateBuiltinSprite();
    }
  }

  private getCodexRowForState(): number {
    switch (this.state) {
      case 'run':
        return this.facing === 'right' ? 1 : 2;
      case 'wave':
        return 3;
      case 'think':
        return 4;
      case 'sleep':
        return 5;
      case 'happy':
        return 6;
      case 'work':
        return 7;
      case 'drag':
      case 'react':
        return 8;
      case 'idle':
      default:
        return 0;
    }
  }

  private getFrameIntervalMs(): number {
    if (this.state === 'action' && this.activeCustomAction) {
      return Math.max(40, Math.round(1000 / Math.max(1, this.activeCustomAction.fps)));
    }
    if (this.codexSheet) {
      if (this.state === 'run') return 98;
      if (this.state === 'work') return 115;
      if (this.state === 'sleep') return 260;
      if (this.state === 'happy' || this.state === 'drag' || this.state === 'wave' || this.state === 'react') {
        return 130;
      }
      return 185;
    }
    return 165;
  }

  private resolveStateNativeFacing(sheet: CodexSheetData): PetIdleFacing {
    if (this.state === 'drag') return sheet.rowFacing.drag ?? sheet.rowFacing.pinched ?? sheet.defaultFacing;
    if (this.state === 'think' || this.state === 'work') {
      return sheet.rowFacing[this.state] ?? sheet.rowFacing.working ?? sheet.defaultFacing;
    }
    return sheet.rowFacing[this.state] ?? sheet.defaultFacing;
  }

  private drawCodexFrame(): void {
    const sheet = this.codexSheet;
    const ctx = this.canvasCtx;
    const canvas = this.canvasEl;
    if (!sheet || !ctx || !canvas) return;

    // Render custom 1xN action strip when in 'action' state
    if (this.state === 'action' && this.activeCustomAction) {
      const act = this.activeCustomAction;
      const col = this.animFrame % Math.max(1, act.frames);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const scale = Math.min(canvas.width / act.frameW, canvas.height / act.frameH);
      const dw = act.frameW * scale;
      const dh = act.frameH * scale;
      const dx = (canvas.width - dw) / 2;
      const dy = canvas.height - dh;
      const actFacing = act.facing ?? sheet.defaultFacing;
      const shouldFlip =
        (actFacing === 'right' && this.facing === 'left') ||
        (actFacing === 'left' && this.facing === 'right');
      if (shouldFlip) {
        ctx.save();
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(act.img, col * act.frameW, 0, act.frameW, act.frameH, dx, dy, dw, dh);
      if (shouldFlip) ctx.restore();
      return;
    }

    const row = this.getCodexRowForState();
    const count = Math.max(1, sheet.rowCounts[row] ?? 1);
    // Sleep plays the falling-asleep transition once, then holds the final sleeping pose
    const col =
      this.state === 'sleep' ? Math.min(this.animFrame, count - 1) : this.animFrame % count;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / sheet.frameW, canvas.height / sheet.frameH);
    const dw = sheet.frameW * scale;
    const dh = sheet.frameH * scale;
    const dx = (canvas.width - dw) / 2;
    const dy = canvas.height - dh;
    // Flip non-running poses only when the row's native facing differs from desired inward facing
    const nativeFacing = this.resolveStateNativeFacing(sheet);
    const shouldFlip =
      this.state !== 'run' &&
      ((nativeFacing === 'right' && this.facing === 'left') ||
        (nativeFacing === 'left' && this.facing === 'right'));
    if (shouldFlip) {
      ctx.save();
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(
      sheet.img,
      col * sheet.frameW,
      row * sheet.frameH,
      sheet.frameW,
      sheet.frameH,
      dx,
      dy,
      dw,
      dh,
    );
    if (shouldFlip) {
      ctx.restore();
    }
  }

  private updateBuiltinSprite(): void {
    // Built-in Gemini now uses the unified 8x9 canvas spritesheet renderer.
  }

  private applyActorTransform(): void {
    if (!this.actorEl) return;
    this.actorEl.style.transform = `translate3d(${this.viewportX.toFixed(1)}px, ${this.viewportY.toFixed(1)}px, 0)`;
    this.actorEl.style.opacity = this.actorVisualOpacity < 0.995 ? this.actorVisualOpacity.toFixed(3) : '';
    if (this.spriteWrapEl) {
      if (this.isDragging) {
        this.spriteWrapEl.style.transform = `rotate(${this.dragTiltDeg.toFixed(1)}deg) scale(1.06)`;
      } else {
        this.spriteWrapEl.style.transform =
          this.actorEnterScale < 0.999 ? `scale(${this.actorEnterScale.toFixed(3)})` : '';
      }
    }
  }

  private findSettingsPetPerch(): {
    rect: DOMRect;
    minX: number;
    maxX: number;
    edgeOpacity: number;
  } | null {
    const card = document.getElementById('ha-settings-appearance-section')?.querySelector<HTMLElement>('[data-ha-pet-perch="true"]');
    if (!card || !card.isConnected) return null;
    if (typeof card.checkVisibility === 'function' && !card.checkVisibility({ visibilityProperty: true })) {
      return null;
    }
    const rect = card.getBoundingClientRect();
    if (rect.width < 180 || rect.height < 40) return null;
    const dialog = card.closest<HTMLElement>('[role="dialog"]');
    const dialogRect = dialog?.getBoundingClientRect();
    const topBound = dialogRect ? Math.max(36, dialogRect.top + 34) : 56;
    const bottomBound = dialogRect ? Math.min(window.innerHeight - 8, dialogRect.bottom - 10) : window.innerHeight - 8;
    if (rect.top < topBound || rect.top > bottomBound) return null;

    // Measure actual heading text right edge so the pet uses full horizontal space without overlapping "Pet Companion"
    let headingRight = rect.left + 72;
    const heading = card.previousElementSibling;
    if (heading && typeof document.createRange === 'function') {
      try {
        const range = document.createRange();
        range.selectNodeContents(heading);
        const headingRect = range.getBoundingClientRect();
        if (headingRect.width > 0) headingRight = headingRect.right;
      } catch {
        // Fallback to default offset when range measurement is unavailable
      }
    }
    const maxX = Math.max(12, rect.width - PET_W - 14);
    const rawMinX = Math.max(12, Math.min(maxX, Math.round(headingRight - rect.left + 12)));
    const minX = Math.min(rawMinX, Math.round(rect.width * 0.45));

    const topFade = rect.top < topBound + 36 ? Math.max(0, (rect.top - topBound) / 36) : 1;
    const bottomFade = rect.top > bottomBound - 36 ? Math.max(0, (bottomBound - rect.top) / 36) : 1;
    const edgeOpacity = Math.min(topFade, bottomFade);

    return { rect, minX, maxX, edgeOpacity };
  }

  private getActiveBubbleText(now: number): string {
    if (this.isDragging || this.actionMenuEl) return '';
    if (now < this.forcedBubbleUntil && this.forcedBubbleText) {
      return this.forcedBubbleText;
    }
    if (!this.prefs.petBubbleEnabled) return '';
    if ((this.state === 'think' || this.state === 'work' || (this.wasAgentBusy && this.state === 'wave')) && this.liveBusyLabel) {
      return this.liveBusyLabel;
    }
    if (now < this.manualBubbleUntil && this.manualBubbleText) {
      return this.manualBubbleText;
    }
    return '';
  }

  private updateBubble(): void {
    if (!this.bubbleEl) return;
    if (Date.now() >= this.forcedBubbleUntil) {
      this.forcedBubbleOnClick = null;
    }
    const textTarget = (this.bubbleEl.firstElementChild as HTMLElement | null) ?? this.bubbleEl;
    const text = this.getActiveBubbleText(Date.now());
    if (text) {
      if (textTarget.textContent !== text) {
        textTarget.textContent = text;
      }
      this.bubbleEl.classList.add('ha-bubble-show');
    } else {
      this.bubbleEl.classList.remove('ha-bubble-show');
    }
  }

  private maybeSpeakRandomChatter(wallNow: number): void {
    if (this.prefs.petActivity !== 'lively') return;
    if (wallNow < this.nextChatterAt) return;
    if (
      this.wasAgentBusy ||
      this.isDragging ||
      this.state === 'sleep' ||
      this.state === 'action' ||
      wallNow < this.transientStateUntil ||
      wallNow < this.manualBubbleUntil
    ) {
      this.scheduleNextChatter(wallNow);
      return;
    }
    const keys: PluginUiKey[] = [
      'pet.chatter.1',
      'pet.chatter.2',
      'pet.chatter.3',
      'pet.chatter.4',
      'pet.chatter.5',
    ];
    const key = keys[this.chatterIndex % keys.length]!;
    this.chatterIndex += 1;
    this.showManualBubble(this.t(key), 3800);
    if (Math.random() < 0.35 && this.state === 'idle') {
      this.setState('wave');
      this.transientStateUntil = wallNow + 1500;
    }
    this.scheduleNextChatter(wallNow);
  }

  private pushDesktopStateSnapshot(wallNow: number): void {
    const bubbleText = this.getActiveBubbleText(wallNow);
    const bubbleForced = wallNow < this.forcedBubbleUntil && Boolean(this.forcedBubbleText);
    const effectiveBubbleEnabled = this.prefs.petBubbleEnabled || bubbleForced;
    const isDark = detectDarkMode();
    const bubbleStyle = this.manager.getActiveBubbleStyle();
    const customActionId =
      this.state === 'action' && this.activeCustomAction && this.transientStateUntil > wallNow
        ? this.activeCustomAction.id
        : '';
    const customActionUntil = customActionId ? this.transientStateUntil : 0;
    const syncKey = `${this.state}|${customActionId}|${customActionUntil}|${bubbleText}|${effectiveBubbleEnabled}|${isDark}|${this.prefs.activeThemeId}|${Boolean(bubbleStyle.frameDataUrl)}|${Boolean(bubbleStyle.badgeDataUrl)}`;
    if (syncKey === this.lastDesktopSyncKey) return;
    this.lastDesktopSyncKey = syncKey;
    this.manager.syncDesktopPetState({
      state: this.state,
      bubbleText,
      bubbleEnabled: effectiveBubbleEnabled,
      isDark,
      bubbleStyle,
      customActionId,
      customActionUntil,
    });
  }

  private scheduleNextTick(): void {
    const tick = (now: number) => {
      this.rafId = requestAnimationFrame(tick);
      if (!this.prefs.petEnabled || !this.stageEl || !this.actorEl) return;

      const dt = this.lastTickAt ? Math.min(0.05, (now - this.lastTickAt) / 1000) : 0.016;
      this.lastTickAt = now;
      const wallNow = Date.now();
      this.pollAgentActivity(wallNow);
      this.triggerGreetingIfNeeded(wallNow);
      this.maybeSpeakRandomChatter(wallNow);

      // System-level floating desktop mode: hide in-app pet and push live state to desktop window
      if (this.prefs.petMode === 'desktop') {
        this.stageEl.classList.remove('ha-pet-visible');
        if (this.transientStateUntil && wallNow >= this.transientStateUntil) {
          this.transientStateUntil = 0;
          this.activeCustomAction = null;
          this.setState(
            this.wasAgentBusy
              ? this.liveBusyCategory === 'waiting'
                ? 'wave'
                : this.liveBusyIsTool
                  ? 'work'
                  : 'think'
              : 'idle',
          );
        }
        if (!this.wasAgentBusy && !this.transientStateUntil) {
          if (wallNow < this.typingUntil) {
            this.setState('think');
          } else if (wallNow - this.lastInteractionAt > SLEEP_IDLE_MS) {
            this.setState('sleep');
          } else if (this.state === 'think') {
            this.setState('idle');
          }
        }
        this.pushDesktopStateSnapshot(wallNow);
        return;
      }

      const rawSettingsPerch = this.findSettingsPetPerch();
      let settingsPerch = rawSettingsPerch;
      if (rawSettingsPerch && !this.perchedOnSettings) {
        if (!this.settingsPerchDetectedAt) {
          this.settingsPerchDetectedAt = now;
        }
        // Wait briefly for the Settings modal open scale animation to settle before hopping in
        if (now - this.settingsPerchDetectedAt < 110) {
          settingsPerch = null;
        }
      } else if (!rawSettingsPerch) {
        this.settingsPerchDetectedAt = 0;
      }

      const floatingComposer = settingsPerch ? null : findFloatingComposer();
      const composer = settingsPerch ? null : floatingComposer ?? this.findComposerContainer();
      const composerRect = settingsPerch?.rect ?? composer?.getBoundingClientRect() ?? null;
      const composerVisible = settingsPerch
        ? true
        : Boolean(composerRect) &&
          composerRect!.width >= (floatingComposer ? PET_W + 24 : 180) &&
          composerRect!.top >= 70 &&
          composerRect!.top <= window.innerHeight;

      if (!composerVisible && !this.isDragging) {
        this.stageEl.classList.remove('ha-pet-visible');
        this.stageEl.removeAttribute('data-settings-perch');
        this.perchedOnSettings = false;
        this.settingsPerchDetectedAt = 0;
        this.settingsEnterStartAt = 0;
        this.returningFromSettings = false;
        this.actorVisualOpacity = 1;
        this.actorEnterScale = 1;
        return;
      }

      if (Boolean(settingsPerch) !== this.perchedOnSettings) {
        if (settingsPerch) {
          this.perchedOnSettings = true;
          this.returningFromSettings = false;
          this.returnAnim = null;
          this.settingsEnterStartAt = now;
          if (this.state === 'run') this.setState('idle');
          this.localX = Math.round(settingsPerch.minX + (settingsPerch.maxX - settingsPerch.minX) * 0.65);
          this.targetLocalX = this.localX;
        } else {
          this.perchedOnSettings = false;
          this.settingsPerchDetectedAt = 0;
          this.settingsEnterStartAt = 0;
          this.actorEnterScale = 1;
          const cardStillInDom = Boolean(
            document.querySelector('#ha-settings-appearance-section [data-ha-pet-perch="true"]'),
          );
          if (!cardStillInDom && composerVisible && composerRect && this.lastSettingsPerchPos) {
            const clampedLocalX = Math.max(
              12,
              Math.min(Math.max(12, composerRect.width - PET_W - 12), this.lastSettingsPerchPos.x - composerRect.left),
            );
            this.localX = clampedLocalX;
            this.targetLocalX = clampedLocalX;
            this.returningFromSettings = true;
            this.actorVisualOpacity = 1;
            this.returnAnim = {
              startAt: now,
              fromX: this.lastSettingsPerchPos.x,
              fromY: this.lastSettingsPerchPos.y,
              toX: composerRect.left + clampedLocalX,
              toY: composerRect.top - PET_H + 5,
            };
          } else {
            this.actorVisualOpacity = 1;
          }
        }
      }

      this.stageEl.classList.add('ha-pet-visible');
      this.stageEl.toggleAttribute('data-floating-composer', Boolean(floatingComposer));
      this.stageEl.toggleAttribute('data-settings-perch', Boolean(settingsPerch) || this.returningFromSettings);

      // Advance sprite animation frames
      if (wallNow - this.lastFrameAt >= this.getFrameIntervalMs()) {
        this.lastFrameAt = wallNow;
        this.animFrame += 1;
        if (this.codexSheet) {
          this.drawCodexFrame();
        } else if (this.state === 'run') {
          this.updateBuiltinSprite();
        }
      }

      if (!this.isDragging && composerRect) {
        // Elastic parabolic return arc after drag release or Settings close
        if (this.returnAnim) {
          const t = Math.min(1, (now - this.returnAnim.startAt) / RETURN_ARC_MS);
          const ease = 1 - Math.pow(1 - t, 3);
          const arcLift = Math.sin(t * Math.PI) * 26;
          this.viewportX = this.returnAnim.fromX + (this.returnAnim.toX - this.returnAnim.fromX) * ease;
          this.viewportY = this.returnAnim.fromY + (this.returnAnim.toY - this.returnAnim.fromY) * ease - arcLift;
          this.actorVisualOpacity = 1;
          this.actorEnterScale = 1;
          if (t >= 1) {
            this.returnAnim = null;
            if (this.returningFromSettings) {
              this.returningFromSettings = false;
              this.stageEl.toggleAttribute('data-settings-perch', Boolean(settingsPerch));
            }
            this.actorEl.classList.remove('ha-pet-land');
            void this.actorEl.offsetWidth;
            this.actorEl.classList.add('ha-pet-land');
          }
          this.applyActorTransform();
          this.updateBubble();
          return;
        }

        if (this.transientStateUntil && wallNow >= this.transientStateUntil) {
          this.transientStateUntil = 0;
          this.activeCustomAction = null;
          this.setState(
            this.wasAgentBusy
              ? this.liveBusyCategory === 'waiting'
                ? 'wave'
                : this.liveBusyIsTool
                  ? 'work'
                  : 'think'
              : 'idle',
          );
          this.nextDecisionAt = wallNow + 2000;
        }

        const minLocalX = settingsPerch ? settingsPerch.minX : 12;
        const maxLocalX = settingsPerch ? settingsPerch.maxX : Math.max(12, composerRect.width - PET_W - 12);
        this.localX = Math.min(maxLocalX, Math.max(minLocalX, this.localX));

        // When stationary, automatically face inward toward the center of the composer
        if (this.state !== 'run') {
          const centerRatio = (this.localX + PET_W / 2) / Math.max(1, composerRect.width);
          const nextFacing = centerRatio > 0.55 ? 'left' : centerRatio < 0.45 ? 'right' : this.facing;
          if (nextFacing !== this.facing) {
            this.facing = nextFacing;
            this.actorEl.dataset.facing = nextFacing;
            if (this.codexSheet) this.drawCodexFrame();
          }
        }

        if (!this.wasAgentBusy && !this.transientStateUntil) {
          if (wallNow < this.typingUntil) {
            // Sync typing animation with user keystrokes
            if (this.state !== 'think') this.setState('think');
          } else if (wallNow - this.lastInteractionAt > SLEEP_IDLE_MS) {
            this.setState('sleep');
          } else if (this.state === 'think') {
            this.setState('idle');
            this.nextDecisionAt = wallNow + 1800;
          } else if (this.state === 'run') {
            const dx = this.targetLocalX - this.localX;
            const totalDist = Math.max(1, Math.abs(this.targetLocalX - this.runStartX));
            const progress = 1 - Math.min(1, Math.abs(dx) / totalDist);
            // Smooth ease-in & ease-out speed multiplier
            const easeFactor = 0.42 + 0.78 * Math.sin(Math.min(1, Math.max(0.05, progress)) * Math.PI);
            const baseSpeed = this.prefs.petActivity === 'lively' ? 84 : 66;
            const step = baseSpeed * easeFactor * dt;

            if (Math.abs(dx) <= step + 1.5) {
              this.localX = this.targetLocalX;
              this.setState('idle');
              const pauseBase = this.prefs.petActivity === 'lively' ? 1400 : 2800;
              this.nextDecisionAt = wallNow + pauseBase + Math.random() * 3400;
            } else {
              this.facing = dx >= 0 ? 'right' : 'left';
              this.actorEl.dataset.facing = this.facing;
              this.localX += Math.sign(dx) * step;
            }
          } else if (this.state === 'idle' && wallNow >= this.nextDecisionAt) {
            // Occasionally play an idle-random custom action, wave, or patrol to a new spot
            const idleAct =
              this.prefs.petActivity !== 'quiet' && Math.random() < 0.22
                ? this.pickActionByTrigger('idle-random')
                : null;
            if (idleAct) {
              this.playCustomAction(idleAct);
            } else if (this.prefs.petActivity !== 'quiet' && Math.random() < 0.14) {
              this.setState('wave');
              this.transientStateUntil = wallNow + 1500;
              this.nextDecisionAt = wallNow + 3200;
            } else {
              const nextX = minLocalX + Math.random() * Math.max(1, maxLocalX - minLocalX);
              if (Math.abs(nextX - this.localX) > 40) {
                this.runStartX = this.localX;
                this.targetLocalX = nextX;
                this.facing = nextX >= this.localX ? 'right' : 'left';
                this.actorEl.dataset.facing = this.facing;
                this.setState('run');
              } else {
                this.nextDecisionAt = wallNow + 2000 + Math.random() * 2500;
              }
            }
          }
        }

        this.viewportX = composerRect.left + this.localX;
        this.viewportY = composerRect.top - PET_H + 5;
        if (settingsPerch) {
          this.lastSettingsPerchPos = { x: this.viewportX, y: this.viewportY };
          if (this.settingsEnterStartAt > 0) {
            const t = Math.min(1, (now - this.settingsEnterStartAt) / 220);
            const ease = 1 - Math.pow(1 - t, 3);
            this.viewportY += (1 - ease) * -14;
            this.actorEnterScale = 0.88 + 0.12 * ease;
            this.actorVisualOpacity = ease * settingsPerch.edgeOpacity;
            if (t >= 1) {
              this.settingsEnterStartAt = 0;
              this.actorEnterScale = 1;
              this.actorVisualOpacity = settingsPerch.edgeOpacity;
              this.actorEl.classList.remove('ha-pet-land');
              void this.actorEl.offsetWidth;
              this.actorEl.classList.add('ha-pet-land');
            }
          } else {
            this.actorEnterScale = 1;
            this.actorVisualOpacity = settingsPerch.edgeOpacity;
          }
        } else {
          this.settingsEnterStartAt = 0;
          this.actorEnterScale = 1;
          this.actorVisualOpacity = 1;
        }
      } else if (this.isDragging) {
        this.settingsEnterStartAt = 0;
        this.actorEnterScale = 1;
        this.actorVisualOpacity = 1;
      }

      this.applyActorTransform();
      this.updateBubble();
    };

    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = requestAnimationFrame(tick);
  }
}
