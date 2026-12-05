import {
  formatPluginText,
  localizeBreakdownLabel,
  type PluginUiKey,
} from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import {
  formatTokenCount,
  formatUsd,
  type ContextBreakdownItem,
  type ContextUsageSummary,
  type SessionUsagePayload,
  type ThroughputSummary,
  type TurnTokenSummary,
} from './context-usage-parser.ts';

const COMPOSER_GROUP_CLASS = 'ha-composer-metrics-group';
const RING_BTN_CLASS = 'ha-composer-context-ring-btn';
const SPEED_BADGE_CLASS = 'ha-composer-speed-badge';
const REPLY_BADGE_CLASS = 'ha-reply-metrics-badge';
const POPOVER_ID = 'ha-usage-popover';
const STYLE_ID = 'ha-composer-context-style';
const IPC_CHANNEL = 'gravmate:get-session-usage';
const POLL_INTERVAL_MS = 2500;
const SYNC_DEBOUNCE_MS = 120;
const HOVER_OPEN_DELAY_MS = 350;
const HOVER_SKIP_DELAY_MS = 200;
const HOVER_CLOSE_DELAY_MS = 140;
const MODEL_TRIGGER_SELECTOR = '[data-testid="model-selector-trigger"]';
const FEEDBACK_GOOD_LABELS = [
  'Good response',
  'Good Response',
  '赞',
  '良い回答',
  '좋은 응답',
];
const FEEDBACK_GOOD_SELECTOR = FEEDBACK_GOOD_LABELS.flatMap((label) => [
  `button[aria-label="${label}"]`,
  `button[title="${label}"]`,
]).join(',');
const PATH_CONVERSATION_RE = /^\/c\/([a-zA-Z0-9][a-zA-Z0-9_-]{0,127})(?:\/|$)/;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TIMESTAMP_TEXT_RE = /(?:刚刚|たった今|방금|前$|ago$|just now|\d{1,2}:\d{2}|^\d+[smhd]$)/i;

const BADGE_CSS = `
.${COMPOSER_GROUP_CLASS} {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-left: 4px;
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}
.${RING_BTN_CLASS} {
  appearance: none;
  border: 0;
  outline: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 3px 7px;
  border-radius: 9999px;
  background: transparent;
  color: color-mix(in srgb, currentColor 68%, transparent);
  font-family: inherit;
  font-size: inherit;
  font-weight: inherit;
  line-height: inherit;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  cursor: pointer;
  flex-shrink: 0;
  box-sizing: border-box;
  transition: background 0.15s ease, color 0.15s ease;
}
.${RING_BTN_CLASS}:hover,
.${RING_BTN_CLASS}[aria-expanded="true"] {
  background: color-mix(in srgb, currentColor 8%, transparent);
  color: color-mix(in srgb, currentColor 92%, transparent);
}
.${RING_BTN_CLASS}:focus-visible {
  box-shadow: 0 0 0 2px color-mix(in srgb, currentColor 22%, transparent);
}
.${RING_BTN_CLASS}[data-level="warn"] {
  color: #f59e0b;
}
.${RING_BTN_CLASS}[data-level="danger"] {
  color: #ef4444;
}
.${RING_BTN_CLASS} .ha-ctx-ring {
  width: 1.05em;
  height: 1.05em;
  display: block;
  flex-shrink: 0;
  transform: rotate(-90deg);
}
.${RING_BTN_CLASS} .ha-ctx-track {
  fill: none;
  stroke: currentColor;
  opacity: 0.22;
}
.${RING_BTN_CLASS} .ha-ctx-fill {
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  transition: stroke-dashoffset 0.25s ease;
}
.${SPEED_BADGE_CLASS} {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 7px;
  border-radius: 9999px;
  background: transparent;
  color: color-mix(in srgb, currentColor 62%, transparent);
  font-family: inherit;
  font-size: inherit;
  font-weight: inherit;
  line-height: inherit;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
  user-select: none;
  cursor: default;
  transition: background 0.15s ease, color 0.15s ease;
}
.${SPEED_BADGE_CLASS}[data-live="true"] {
  color: color-mix(in srgb, currentColor 84%, transparent);
}
.${SPEED_BADGE_CLASS}:hover {
  background: color-mix(in srgb, currentColor 7%, transparent);
  color: color-mix(in srgb, currentColor 90%, transparent);
}
.${SPEED_BADGE_CLASS} .ha-speed-icon {
  width: 1.05em;
  height: 1.05em;
  display: block;
  flex-shrink: 0;
  opacity: 0.85;
}
.${REPLY_BADGE_CLASS} {
  display: inline-flex;
  align-items: center;
  margin: 0 6px 0 4px;
  padding: 1px 6px;
  border-radius: 6px;
  color: color-mix(in srgb, currentColor 54%, transparent);
  font-family: inherit;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.3;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  flex-shrink: 0;
  user-select: none;
  cursor: default;
  transition: color 0.15s ease, background 0.15s ease;
}
.${REPLY_BADGE_CLASS}:hover {
  color: color-mix(in srgb, currentColor 84%, transparent);
  background: color-mix(in srgb, currentColor 7%, transparent);
}
#${POPOVER_ID} {
  position: fixed;
  z-index: 2147482000;
  min-width: 232px;
  max-width: 292px;
  padding: 12px 14px;
  border-radius: 16px;
  border: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.04);
  box-sizing: border-box;
  font-size: 12.5px;
  font-weight: 400;
  line-height: 1.45;
  font-variant-numeric: tabular-nums;
  opacity: 0;
  transform: translateY(4px) scale(0.97);
  transform-origin: bottom center;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1),
              transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
  will-change: opacity, transform;
  pointer-events: none;
}
#${POPOVER_ID}[data-theme="dark"] {
  border-color: color-mix(in srgb, currentColor 12%, transparent);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.36), 0 1px 4px rgba(0, 0, 0, 0.22);
}
html[data-ha-theme]:not([data-ha-theme="default"]):not([data-ha-theme="none"]) #${POPOVER_ID} {
  background: var(--ha-bubble-bg) !important;
  border-color: var(--ha-bubble-border);
  box-shadow: var(--ha-bubble-shadow);
  backdrop-filter: blur(16px);
  -webkit-backdrop-filter: blur(16px);
}
#${POPOVER_ID}[data-placement="bottom"] {
  transform: translateY(-4px) scale(0.97);
  transform-origin: top center;
}
#${POPOVER_ID}[data-state="open"] {
  opacity: 1;
  transform: translateY(0) scale(1);
  pointer-events: auto;
}
#${POPOVER_ID}[data-state="closing"] {
  opacity: 0;
  transform: translateY(3px) scale(0.98);
  transition: opacity 100ms ease-in, transform 100ms ease-in;
  pointer-events: none;
}
#${POPOVER_ID}[data-placement="bottom"][data-state="closing"] {
  transform: translateY(-3px) scale(0.98);
}
#${POPOVER_ID} .ha-pop-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  font-size: 13px;
  font-weight: 500;
  margin-bottom: 8px;
}
#${POPOVER_ID} .ha-pop-pct {
  font-weight: 500;
}
#${POPOVER_ID} .ha-pop-pct[data-level="warn"] {
  color: #d97706;
}
#${POPOVER_ID} .ha-pop-pct[data-level="danger"] {
  color: #dc2626;
}
#${POPOVER_ID} .ha-pop-bar {
  width: 100%;
  height: 5px;
  border-radius: 9999px;
  background: color-mix(in srgb, currentColor 10%, transparent);
  overflow: hidden;
  display: flex;
  gap: 1px;
  margin-bottom: 8px;
}
#${POPOVER_ID} .ha-pop-summary {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 12px;
  margin-bottom: 2px;
}
#${POPOVER_ID} .ha-pop-summary-main {
  font-weight: 500;
}
#${POPOVER_ID} .ha-pop-muted {
  opacity: 0.52;
  font-weight: 400;
}
#${POPOVER_ID} .ha-pop-bar-seg {
  height: 100%;
  min-width: 2px;
  transition: width 0.2s ease;
}
#${POPOVER_ID} .ha-pop-bar-fill {
  height: 100%;
  border-radius: 9999px;
  background: currentColor;
  opacity: 0.65;
  transition: width 0.2s ease;
}
#${POPOVER_ID} .ha-pop-bar-fill[data-level="warn"] {
  background: #f59e0b;
  opacity: 1;
}
#${POPOVER_ID} .ha-pop-bar-fill[data-level="danger"] {
  background: #ef4444;
  opacity: 1;
}
#${POPOVER_ID} .ha-pop-bd-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto 42px;
  align-items: center;
  column-gap: 10px;
}
#${POPOVER_ID} .ha-pop-bd-val {
  text-align: right;
  font-weight: 400;
  opacity: 0.92;
}
#${POPOVER_ID} .ha-pop-bd-pct {
  text-align: right;
  font-size: 11.5px;
  opacity: 0.48;
}
#${POPOVER_ID} .ha-pop-key-dot {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
#${POPOVER_ID} .ha-pop-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  flex-shrink: 0;
}
#${POPOVER_ID} .ha-pop-footer {
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  font-size: 11.5px;
  opacity: 0.56;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
#${POPOVER_ID} .ha-pop-warn-note {
  margin-top: 8px;
  padding: 5px 8px;
  border-radius: 8px;
  background: color-mix(in srgb, #f59e0b 12%, transparent);
  color: #d97706;
  font-size: 11.5px;
  line-height: 1.4;
}
#${POPOVER_ID}[data-theme="dark"] .ha-pop-warn-note {
  color: #fbbf24;
}
#${POPOVER_ID} .ha-pop-rows {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${POPOVER_ID} .ha-pop-divider {
  height: 1px;
  margin: 7px 0;
  background: color-mix(in srgb, currentColor 8%, transparent);
}
#${POPOVER_ID} .ha-pop-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
#${POPOVER_ID} .ha-pop-key {
  opacity: 0.58;
  font-weight: 400;
}
#${POPOVER_ID} .ha-pop-val {
  font-weight: 400;
  text-align: right;
  opacity: 0.9;
}
#${POPOVER_ID} .ha-pop-note {
  margin-top: 8px;
  padding-top: 7px;
  border-top: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  opacity: 0.58;
  font-size: 11.5px;
}
`;

const RING_RADIUS = 6;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

type IpcInvokeFn = (channel: string, ...args: unknown[]) => Promise<unknown>;

type PopoverContent =
  | { kind: 'context'; usage: ContextUsageSummary }
  | { kind: 'speed'; speed: ThroughputSummary }
  | { kind: 'turn'; summary: TurnTokenSummary };

const BREAKDOWN_COLORS: Record<string, string> = {
  'Chat Messages': '#3b82f6',
  Tools: '#8b5cf6',
  'System Prompt': '#64748b',
  Skills: '#10b981',
  Subagents: '#f59e0b',
  Plugins: '#ec4899',
  Rules: '#06b6d4',
  MCP: '#14b8a6',
};

function getBreakdownColor(label: string, idx: number): string {
  const palette = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#64748b'];
  return BREAKDOWN_COLORS[label] ?? palette[idx % palette.length]!;
}

function formatDurationMs(ms: number): string {
  if (ms >= 1000) {
    const s = ms / 1000;
    return `${s >= 10 ? s.toFixed(1) : s.toFixed(2)}s`;
  }
  return `${Math.round(ms)}ms`;
}

function getIpcInvoke(): IpcInvokeFn | null {
  const fn = (globalThis as unknown as { __GRAVMATE_IPC_INVOKE__?: unknown }).__GRAVMATE_IPC_INVOKE__;
  return typeof fn === 'function' ? (fn as IpcInvokeFn) : null;
}

function isOpaqueColor(color: string | null | undefined): boolean {
  if (!color || color === 'transparent') return false;
  const rgbaMatch = color.match(
    /^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*([\d.]+)\s*)?\)$/i,
  );
  if (rgbaMatch) {
    return rgbaMatch[1] === undefined ? true : parseFloat(rgbaMatch[1]) >= 0.98;
  }
  const slashMatch = color.match(/\/\s*([\d.]+)(%?)\s*\)$/);
  if (slashMatch) {
    const val = parseFloat(slashMatch[1]!);
    return slashMatch[2] === '%' ? val >= 98 : val >= 0.98;
  }
  return true;
}

function isDarkRgb(color: string): boolean {
  const m = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (!m) return false;
  const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
  return lum < 128;
}

function resolveOpaqueSurfaceColors(
  anchor: HTMLElement,
): { background: string; color: string; isDark: boolean; fontFamily: string } {
  let background = '';
  let color = '';
  let node: HTMLElement | null = anchor.parentElement;
  while (node) {
    const cs = getComputedStyle(node);
    if (!background && isOpaqueColor(cs.backgroundColor)) {
      background = cs.backgroundColor;
    }
    if (!color && cs.color && cs.color !== 'rgba(0, 0, 0, 0)') {
      color = cs.color;
    }
    if (background && color) break;
    node = node.parentElement;
  }
  const prefersDark =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const resolvedBg = background || (prefersDark ? '#1e1e1e' : '#ffffff');
  const resolvedColor = color || (prefersDark ? '#e5e5e5' : '#1f1f1f');
  const fontFamily = getComputedStyle(anchor).fontFamily || 'inherit';
  return {
    background: resolvedBg,
    color: resolvedColor,
    isDark: background ? isDarkRgb(background) : prefersDark,
    fontFamily,
  };
}

export class ComposerContextIndicator {
  private config: RuntimeConfig;
  private observer: MutationObserver | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private refreshDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  private openPopoverTimer: ReturnType<typeof setTimeout> | null = null;
  private hidePopoverTimer: ReturnType<typeof setTimeout> | null = null;
  private closeCleanupTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPopoverClosedAt = 0;
  private inflight = false;
  private lastConversationId = '';
  private latestPayload: SessionUsagePayload | null = null;

  private popoverEl: HTMLDivElement | null = null;
  private popoverAnchor: HTMLElement | null = null;
  private popoverPinned = false;
  private popoverContent: PopoverContent | null = null;
  private turnSummaryByEl = new WeakMap<HTMLElement, TurnTokenSummary>();
  private footerTurnPin = new WeakMap<HTMLElement, { convId: string; startStepIndex: number }>();

  constructor(initialConfig: RuntimeConfig) {
    this.config = { ...initialConfig };
  }

  public start(): void {
    this.ensureStyle();
    window.addEventListener('popstate', this.handleNavigation);
    window.addEventListener('hashchange', this.handleNavigation);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    document.addEventListener('pointerdown', this.handleDocumentPointerDown, true);
    document.addEventListener('keydown', this.handleDocumentKeyDown, true);

    this.observer = new MutationObserver(() => {
      this.scheduleSync();
      this.scheduleRefresh(350);
    });
    this.observeBody();

    this.pollTimer = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void this.refreshUsage();
      }
    }, POLL_INTERVAL_MS);

    void this.refreshUsage();
    this.scheduleSync();
  }

  public syncConfig(config: RuntimeConfig): void {
    this.config = { ...config };
    this.scheduleSync();
    if (this.popoverEl && this.popoverContent) {
      this.renderPopoverBody(this.popoverEl, this.popoverContent);
    }
  }

  public getSnapshot(): SessionUsagePayload | null {
    return this.latestPayload;
  }

  private observeBody(): void {
    if (!this.observer || !document.body) return;
    this.observer.observe(document.body, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = BADGE_CSS;
    (document.head ?? document.documentElement).appendChild(style);
  }

  private readonly handleNavigation = (): void => {
    this.closePopover(true);
    this.scheduleRefresh(80);
  };

  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState !== 'hidden') {
      void this.refreshUsage();
    }
  };

  private readonly handleDocumentPointerDown = (event: PointerEvent): void => {
    if (!this.popoverEl) return;
    const target = event.target as Node | null;
    if (target && (this.popoverEl.contains(target) || this.popoverAnchor?.contains(target))) {
      return;
    }
    this.closePopover(false);
  };

  private readonly handleDocumentKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.popoverEl) {
      this.closePopover(false);
    }
  };

  private scheduleRefresh(delayMs: number): void {
    const activeId = this.detectActiveConversationId();
    if (activeId !== this.lastConversationId) {
      this.lastConversationId = activeId;
      this.closePopover(true);
      if (!activeId) {
        this.latestPayload = null;
        this.scheduleSync();
        return;
      }
      void this.refreshUsage();
      return;
    }
    if (this.refreshDebounceTimer !== null) return;
    this.refreshDebounceTimer = setTimeout(() => {
      this.refreshDebounceTimer = null;
      void this.refreshUsage();
    }, delayMs);
  }

  private scheduleSync(): void {
    if (this.syncTimer !== null) return;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      this.runSyncSafely();
    }, SYNC_DEBOUNCE_MS);
  }

  private runSyncSafely(): void {
    this.observer?.disconnect();
    try {
      this.syncDom();
    } catch {
      // Never let UI sync break the host app
    } finally {
      this.observeBody();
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

  private async refreshUsage(): Promise<void> {
    if (this.inflight) return;
    const ipcInvoke = getIpcInvoke();
    if (!ipcInvoke) return;

    const conversationId = this.detectActiveConversationId();
    this.lastConversationId = conversationId;
    if (!conversationId) {
      if (this.latestPayload !== null) {
        this.latestPayload = null;
        this.scheduleSync();
      }
      return;
    }

    this.inflight = true;
    try {
      const result = (await ipcInvoke(IPC_CHANNEL, conversationId)) as SessionUsagePayload | null;
      if (this.detectActiveConversationId() !== conversationId) return;
      this.latestPayload = result ?? null;
      this.scheduleSync();
    } catch {
      // Ignore IPC errors
    } finally {
      this.inflight = false;
    }
  }

  private cancelOpenTimer(): void {
    if (this.openPopoverTimer !== null) {
      clearTimeout(this.openPopoverTimer);
      this.openPopoverTimer = null;
    }
  }

  private cancelHideTimer(): void {
    if (this.hidePopoverTimer !== null) {
      clearTimeout(this.hidePopoverTimer);
      this.hidePopoverTimer = null;
    }
  }

  private scheduleOpenPopover(
    anchor: HTMLElement,
    getContent: () => PopoverContent | null,
    pinned: boolean,
  ): void {
    this.cancelOpenTimer();
    this.cancelHideTimer();

    // If another popover is already open or was just closed within skip-delay, open immediately
    const skipDelay =
      this.popoverEl !== null || Date.now() - this.lastPopoverClosedAt <= HOVER_SKIP_DELAY_MS;
    if (skipDelay) {
      const content = getContent();
      if (content) this.openPopover(anchor, content, pinned);
      return;
    }

    this.openPopoverTimer = setTimeout(() => {
      this.openPopoverTimer = null;
      if (!anchor.isConnected) return;
      const content = getContent();
      if (content) this.openPopover(anchor, content, pinned);
    }, HOVER_OPEN_DELAY_MS);
  }

  private scheduleHidePopover(): void {
    this.cancelOpenTimer();
    if (this.popoverPinned) return;
    this.cancelHideTimer();
    this.hidePopoverTimer = setTimeout(() => {
      this.hidePopoverTimer = null;
      if (!this.popoverPinned) {
        this.closePopover(false);
      }
    }, HOVER_CLOSE_DELAY_MS);
  }

  private openPopover(anchor: HTMLElement, content: PopoverContent, pinned: boolean): void {
    this.cancelOpenTimer();
    this.cancelHideTimer();
    if (this.closeCleanupTimer !== null) {
      clearTimeout(this.closeCleanupTimer);
      this.closeCleanupTimer = null;
    }

    if (this.popoverAnchor && this.popoverAnchor !== anchor) {
      this.popoverAnchor.setAttribute('aria-expanded', 'false');
    }

    this.popoverAnchor = anchor;
    this.popoverContent = content;
    this.popoverPinned = pinned;
    if (anchor.classList.contains(RING_BTN_CLASS)) {
      anchor.setAttribute('aria-expanded', 'true');
    }

    let pop = this.popoverEl;
    if (!pop || !pop.isConnected) {
      pop = document.createElement('div');
      pop.id = POPOVER_ID;
      pop.setAttribute('data-ha-ignore', 'true');
      pop.setAttribute('role', 'tooltip');
      pop.addEventListener('mouseenter', () => this.cancelHideTimer());
      pop.addEventListener('mouseleave', () => this.scheduleHidePopover());
      this.observer?.disconnect();
      try {
        document.body.appendChild(pop);
      } finally {
        this.observeBody();
      }
      this.popoverEl = pop;
    }

    const { background, color, isDark, fontFamily } = resolveOpaqueSurfaceColors(anchor);
    pop.style.background = background;
    pop.style.color = color;
    pop.style.fontFamily = fontFamily;
    pop.dataset.theme = isDark ? 'dark' : 'light';

    this.renderPopoverBody(pop, content);
    this.positionPopover(pop, anchor);

    pop.dataset.state = '';
    requestAnimationFrame(() => {
      if (this.popoverEl === pop) {
        pop.dataset.state = 'open';
      }
    });
  }

  private positionPopover(pop: HTMLDivElement, anchor: HTMLElement): void {
    const rect = anchor.getBoundingClientRect();
    const gap = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Use unscaled layout dimensions (offsetWidth/offsetHeight) instead of
    // getBoundingClientRect(), which is skewed by the opening `scale(0.97)` transform.
    const popWidth = pop.offsetWidth;
    const popHeight = pop.offsetHeight;

    const spaceAbove = rect.top - gap - 8;
    const spaceBelow = vh - rect.bottom - gap - 8;
    const preferTop = spaceAbove >= popHeight || spaceAbove >= spaceBelow;
    const placement = preferTop ? 'top' : 'bottom';
    pop.dataset.placement = placement;

    let left = rect.left + rect.width / 2 - popWidth / 2;
    left = Math.max(8, Math.min(vw - popWidth - 8, left));

    const top = preferTop
      ? Math.max(8, rect.top - popHeight - gap)
      : Math.min(vh - popHeight - 8, rect.bottom + gap);

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  private closePopover(immediate: boolean): void {
    this.cancelOpenTimer();
    this.cancelHideTimer();
    this.popoverPinned = false;
    if (this.popoverEl) {
      this.lastPopoverClosedAt = Date.now();
    }
    if (this.popoverAnchor?.classList.contains(RING_BTN_CLASS)) {
      this.popoverAnchor.setAttribute('aria-expanded', 'false');
    }
    this.popoverAnchor = null;
    this.popoverContent = null;

    const pop = this.popoverEl;
    if (!pop) return;

    if (immediate) {
      if (this.closeCleanupTimer !== null) {
        clearTimeout(this.closeCleanupTimer);
        this.closeCleanupTimer = null;
      }
      this.observer?.disconnect();
      try {
        pop.remove();
      } finally {
        this.observeBody();
      }
      this.popoverEl = null;
      return;
    }

    pop.dataset.state = 'closing';
    if (this.closeCleanupTimer !== null) clearTimeout(this.closeCleanupTimer);
    this.closeCleanupTimer = setTimeout(() => {
      this.closeCleanupTimer = null;
      if (this.popoverEl === pop) {
        this.observer?.disconnect();
        try {
          pop.remove();
        } finally {
          this.observeBody();
        }
        this.popoverEl = null;
      }
    }, 110);
  }

  private t(key: PluginUiKey, params?: Record<string, string | number>): string {
    return formatPluginText(this.config, key, params);
  }

  private renderPopoverBody(pop: HTMLDivElement, content: PopoverContent): void {
    pop.replaceChildren();

    if (content.kind === 'context') {
      const { usage } = content;
      const ratio = Math.max(0, Math.min(1, usage.usedTokens / usage.maxTokens));
      const pct = ratio * 100;
      const level = pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : 'normal';
      const remaining = Math.max(0, usage.maxTokens - usage.usedTokens);

      const header = document.createElement('div');
      header.className = 'ha-pop-header';
      const titleEl = document.createElement('span');
      titleEl.textContent = this.t('context.title');
      const pctEl = document.createElement('span');
      pctEl.className = 'ha-pop-pct';
      pctEl.dataset.level = level;
      pctEl.textContent = `${pct.toFixed(1)}%`;
      header.append(titleEl, pctEl);

      const bar = document.createElement('div');
      bar.className = 'ha-pop-bar';
      const breakdown = usage.breakdown ?? [];
      if (breakdown.length > 0 && usage.maxTokens > 0) {
        const bdTotal = breakdown.reduce((s, item) => s + item.tokens, 0);
        const scale = bdTotal > 0 ? Math.min(1, ratio) / bdTotal : 0;
        breakdown.forEach((item: ContextBreakdownItem, idx: number) => {
          const segPct = item.tokens * scale * 100;
          if (segPct < 0.2) return;
          const seg = document.createElement('div');
          seg.className = 'ha-pop-bar-seg';
          seg.style.width = `${segPct.toFixed(2)}%`;
          seg.style.background = getBreakdownColor(item.label, idx);
          bar.appendChild(seg);
        });
      } else {
        const barFill = document.createElement('div');
        barFill.className = 'ha-pop-bar-fill';
        barFill.dataset.level = level;
        barFill.style.width = `${Math.min(100, pct).toFixed(1)}%`;
        bar.appendChild(barFill);
      }

      const summaryLine = document.createElement('div');
      summaryLine.className = 'ha-pop-summary';
      const usedPart = document.createElement('span');
      const usedMain = document.createElement('span');
      usedMain.className = 'ha-pop-summary-main';
      usedMain.textContent = formatTokenCount(usage.usedTokens);
      const maxMuted = document.createElement('span');
      maxMuted.className = 'ha-pop-muted';
      maxMuted.textContent = ` / ${formatTokenCount(usage.maxTokens)}`;
      usedPart.append(usedMain, maxMuted);

      const remPart = document.createElement('span');
      remPart.className = 'ha-pop-muted';
      remPart.textContent = this.t('context.left', { amount: formatTokenCount(remaining) });
      summaryLine.append(usedPart, remPart);

      pop.append(header, bar, summaryLine);

      if (breakdown.length > 0) {
        const divider = document.createElement('div');
        divider.className = 'ha-pop-divider';
        const bdRows = document.createElement('div');
        bdRows.className = 'ha-pop-rows';
        const bdTotal = breakdown.reduce((s, item) => s + item.tokens, 0) || 1;
        breakdown.slice(0, 6).forEach((item: ContextBreakdownItem, idx: number) => {
          const itemPct = `${((item.tokens / bdTotal) * 100).toFixed(1)}%`;
          bdRows.appendChild(
            this.createBreakdownRow(
              localizeBreakdownLabel(this.config, item.label),
              formatTokenCount(item.tokens),
              itemPct,
              getBreakdownColor(item.label, idx),
            ),
          );
        });
        pop.append(divider, bdRows);
      }

      const footerParts: string[] = [];
      if (usage.compactionCount > 0) {
        footerParts.push(this.t('context.compactions', { count: usage.compactionCount }));
      }
      const sessionCost = this.latestPayload?.sessionCostUsd ?? 0;
      if (sessionCost > 0) {
        footerParts.push(this.t('context.sessionCost', { cost: formatUsd(sessionCost) }));
      }
      if (footerParts.length > 0) {
        const footer = document.createElement('div');
        footer.className = 'ha-pop-footer';
        footer.textContent = footerParts.join(' · ');
        pop.appendChild(footer);
      }

      if (usage.estimatedAfterCompaction) {
        const note = document.createElement('div');
        note.className = 'ha-pop-note';
        note.textContent = this.t('context.compactedNote');
        pop.appendChild(note);
      }
      return;
    }

    if (content.kind === 'speed') {
      const { speed } = content;
      const header = document.createElement('div');
      header.className = 'ha-pop-header';
      const titleEl = document.createElement('span');
      titleEl.textContent = this.t('speed.title');
      const valEl = document.createElement('span');
      valEl.className = 'ha-pop-pct';
      valEl.textContent = `${speed.latestTps.toFixed(1)} tok/s`;
      header.append(titleEl, valEl);

      const rows = document.createElement('div');
      rows.className = 'ha-pop-rows';
      rows.appendChild(
        this.createPopoverRow(
          this.t('speed.latestOutput'),
          `${formatTokenCount(speed.latestOutputTokens)} token · ${formatDurationMs(speed.latestStreamingMs)}`,
        ),
      );
      if (speed.sampleCount > 1) {
        rows.appendChild(
          this.createPopoverRow(this.t('speed.sessionAvg'), `${speed.avgTps.toFixed(1)} tok/s`),
        );
      }
      if (speed.latestTtftMs !== null && speed.latestTtftMs > 0) {
        rows.appendChild(
          this.createPopoverRow(this.t('speed.ttft'), formatDurationMs(speed.latestTtftMs)),
        );
      }
      pop.append(header, rows);

      if (speed.sampleCount > 1) {
        const footer = document.createElement('div');
        footer.className = 'ha-pop-footer';
        footer.textContent = this.t('speed.sessionCalls', { count: speed.sampleCount });
        pop.appendChild(footer);
      }
      return;
    }

    // Unified turn popover: uncached token breakdown + timing & speed
    const { summary } = content;
    const uncachedTotal = summary.inputTokens + summary.cacheWriteTokens + summary.outputTokens;
    const cacheHitRate =
      summary.totalInputTokens > 0
        ? (summary.cacheReadTokens / summary.totalInputTokens) * 100
        : 0;

    const header = document.createElement('div');
    header.className = 'ha-pop-header';
    const titleEl = document.createElement('span');
    titleEl.textContent = this.t('turn.title');
    const totalEl = document.createElement('span');
    totalEl.className = 'ha-pop-pct';
    totalEl.textContent = `${uncachedTotal.toLocaleString('en-US')} token`;
    header.append(titleEl, totalEl);

    const tokenRows = document.createElement('div');
    tokenRows.className = 'ha-pop-rows';
    tokenRows.appendChild(
      this.createPopoverRow(this.t('turn.input'), formatTokenCount(summary.inputTokens)),
    );
    if (summary.cacheWriteTokens > 0) {
      tokenRows.appendChild(
        this.createPopoverRow(this.t('turn.cacheWrite'), formatTokenCount(summary.cacheWriteTokens)),
      );
    }
    const outputVal =
      summary.thinkingTokens > 0
        ? `${formatTokenCount(summary.outputTokens)} · ${this.t('turn.thinking', { amount: formatTokenCount(summary.thinkingTokens) })}`
        : formatTokenCount(summary.outputTokens);
    tokenRows.appendChild(this.createPopoverRow(this.t('turn.output'), outputVal));
    if (summary.cacheReadTokens > 0) {
      const cacheVal =
        summary.totalInputTokens > 0
          ? `${formatTokenCount(summary.cacheReadTokens)} · ${cacheHitRate.toFixed(1)}%`
          : formatTokenCount(summary.cacheReadTokens);
      tokenRows.appendChild(this.createPopoverRow(this.t('turn.cacheRead'), cacheVal));
    }

    pop.append(header, tokenRows);

    const timingRows = document.createElement('div');
    timingRows.className = 'ha-pop-rows';
    if (summary.ttftMs !== null && summary.ttftMs > 0) {
      timingRows.appendChild(
        this.createPopoverRow(this.t('turn.ttft'), formatDurationMs(summary.ttftMs)),
      );
    }
    if (summary.streamingMs > 0) {
      timingRows.appendChild(
        this.createPopoverRow(this.t('turn.generationTime'), formatDurationMs(summary.streamingMs)),
      );
    }
    if (summary.toolTimeMs >= 100) {
      timingRows.appendChild(
        this.createPopoverRow(this.t('turn.toolTime'), formatDurationMs(summary.toolTimeMs)),
      );
    }
    if (summary.avgTps !== null) {
      timingRows.appendChild(
        this.createPopoverRow(this.t('turn.avgSpeed'), `${summary.avgTps.toFixed(1)} tok/s`),
      );
    }
    if (summary.estimatedCostUsd > 0) {
      timingRows.appendChild(
        this.createPopoverRow(this.t('turn.estCost'), formatUsd(summary.estimatedCostUsd)),
      );
    }
    if (summary.retries > 0) {
      timingRows.appendChild(
        this.createPopoverRow(
          this.t('turn.retries'),
          this.t('turn.retriesValue', { count: summary.retries }),
        ),
      );
    }
    timingRows.appendChild(
      this.createPopoverRow(
        this.t('turn.modelCalls'),
        this.t('turn.modelCallsValue', { count: summary.llmCalls }),
      ),
    );

    const divider = document.createElement('div');
    divider.className = 'ha-pop-divider';
    pop.append(divider, timingRows);

    if (summary.cacheDropped) {
      const warn = document.createElement('div');
      warn.className = 'ha-pop-warn-note';
      const resent = summary.resentTokens ?? 0;
      warn.textContent =
        resent > 0
          ? this.t('turn.cacheDropWarnResent', { amount: formatTokenCount(resent) })
          : this.t('turn.cacheDropWarn');
      pop.appendChild(warn);
    }
  }

  private createBreakdownRow(
    key: string,
    val: string,
    pct: string,
    color: string,
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ha-pop-bd-row';
    const left = document.createElement('span');
    left.className = 'ha-pop-key-dot';
    const dot = document.createElement('span');
    dot.className = 'ha-pop-dot';
    dot.style.background = color;
    const k = document.createElement('span');
    k.className = 'ha-pop-key';
    k.textContent = key;
    left.append(dot, k);

    const v = document.createElement('span');
    v.className = 'ha-pop-bd-val';
    v.textContent = val;

    const p = document.createElement('span');
    p.className = 'ha-pop-bd-pct';
    p.textContent = pct;

    row.append(left, v, p);
    return row;
  }

  private createPopoverRow(key: string, val: string): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ha-pop-row';
    const k = document.createElement('span');
    k.className = 'ha-pop-key';
    k.textContent = key;
    const v = document.createElement('span');
    v.className = 'ha-pop-val';
    v.textContent = val;
    row.append(k, v);
    return row;
  }

  private findHorizontalToolbarSlot(
    trigger: HTMLElement,
  ): { row: HTMLElement; slot: HTMLElement } | null {
    let slot: HTMLElement = trigger;
    let parent = trigger.parentElement;

    for (let depth = 0; depth < 5 && parent; depth++) {
      let hostChildren = 0;
      for (const child of parent.children) {
        if (!child.classList.contains(COMPOSER_GROUP_CLASS)) hostChildren++;
      }
      if (hostChildren >= 2) {
        const cs = getComputedStyle(parent);
        if (cs.display.includes('flex') && !cs.flexDirection.startsWith('column')) {
          return { row: parent, slot };
        }
      }
      slot = parent;
      parent = parent.parentElement;
    }

    return trigger.parentElement ? { row: trigger.parentElement, slot: trigger } : null;
  }

  private createComposerGroup(): HTMLSpanElement {
    const group = document.createElement('span');
    group.className = COMPOSER_GROUP_CLASS;
    group.setAttribute('data-ha-ignore', 'true');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = RING_BTN_CLASS;
    btn.setAttribute('data-ha-ignore', 'true');
    btn.setAttribute('aria-expanded', 'false');

    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('class', 'ha-ctx-ring');
    svg.setAttribute('aria-hidden', 'true');

    const track = document.createElementNS(svgNS, 'circle');
    track.setAttribute('cx', '8');
    track.setAttribute('cy', '8');
    track.setAttribute('r', String(RING_RADIUS));
    track.setAttribute('stroke-width', '1.8');
    track.setAttribute('class', 'ha-ctx-track');

    const fill = document.createElementNS(svgNS, 'circle');
    fill.setAttribute('cx', '8');
    fill.setAttribute('cy', '8');
    fill.setAttribute('r', String(RING_RADIUS));
    fill.setAttribute('stroke-width', '1.8');
    fill.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
    fill.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE));
    fill.setAttribute('class', 'ha-ctx-fill');

    svg.append(track, fill);
    const pctText = document.createElement('span');
    pctText.className = 'ha-ctx-pct';
    btn.append(svg, pctText);

    btn.addEventListener('mouseenter', () => {
      this.scheduleOpenPopover(
        btn,
        () => {
          const usage = this.latestPayload?.contextUsage;
          return usage ? { kind: 'context', usage } : null;
        },
        this.popoverPinned && this.popoverAnchor === btn,
      );
    });
    btn.addEventListener('mouseleave', () => this.scheduleHidePopover());
    btn.addEventListener('click', (event) => {
      event.stopPropagation();
      const usage = this.latestPayload?.contextUsage;
      if (!usage) return;
      if (this.popoverEl && this.popoverAnchor === btn && this.popoverPinned) {
        this.closePopover(false);
      } else {
        this.openPopover(btn, { kind: 'context', usage }, true);
      }
    });

    const speedEl = document.createElement('span');
    speedEl.className = SPEED_BADGE_CLASS;
    speedEl.setAttribute('data-ha-ignore', 'true');

    const gaugeSvg = document.createElementNS(svgNS, 'svg');
    gaugeSvg.setAttribute('viewBox', '0 0 24 24');
    gaugeSvg.setAttribute('fill', 'none');
    gaugeSvg.setAttribute('stroke', 'currentColor');
    gaugeSvg.setAttribute('stroke-width', '2');
    gaugeSvg.setAttribute('stroke-linecap', 'round');
    gaugeSvg.setAttribute('stroke-linejoin', 'round');
    gaugeSvg.setAttribute('class', 'ha-speed-icon');
    gaugeSvg.setAttribute('aria-hidden', 'true');

    const needle = document.createElementNS(svgNS, 'path');
    needle.setAttribute('d', 'm12 14 4-4');
    const arc = document.createElementNS(svgNS, 'path');
    arc.setAttribute('d', 'M3.34 19a10 10 0 1 1 17.32 0');
    gaugeSvg.append(needle, arc);

    const speedText = document.createElement('span');
    speedText.className = 'ha-speed-text';
    speedEl.append(gaugeSvg, speedText);

    speedEl.addEventListener('mouseenter', () => {
      this.scheduleOpenPopover(
        speedEl,
        () => {
          const speed = this.latestPayload?.speed;
          return speed ? { kind: 'speed', speed } : null;
        },
        false,
      );
    });
    speedEl.addEventListener('mouseleave', () => this.scheduleHidePopover());

    group.append(btn, speedEl);
    return group;
  }

  private mirrorComposerTypography(group: HTMLSpanElement, trigger: HTMLElement): void {
    const cs = getComputedStyle(trigger);
    if (group.style.fontFamily !== cs.fontFamily) group.style.fontFamily = cs.fontFamily;
    if (group.style.fontSize !== cs.fontSize) group.style.fontSize = cs.fontSize;
    if (group.style.fontWeight !== cs.fontWeight) group.style.fontWeight = cs.fontWeight;
    if (group.style.lineHeight !== cs.lineHeight) group.style.lineHeight = cs.lineHeight;
  }

  private updateComposerGroup(
    group: HTMLSpanElement,
    trigger: HTMLElement,
    usage: ContextUsageSummary | null,
    speed: ThroughputSummary | null,
  ): void {
    this.mirrorComposerTypography(group, trigger);
    const btn = group.querySelector<HTMLButtonElement>(`.${RING_BTN_CLASS}`);
    const speedEl = group.querySelector<HTMLSpanElement>(`.${SPEED_BADGE_CLASS}`);

    if (btn) {
      if (!usage) {
        btn.style.display = 'none';
      } else {
        btn.style.display = 'inline-flex';
        const ratio = Math.max(0, Math.min(1, usage.usedTokens / usage.maxTokens));
        const pct = ratio * 100;
        btn.dataset.level = pct >= 90 ? 'danger' : pct >= 70 ? 'warn' : 'normal';
        const fill = btn.querySelector<SVGCircleElement>('.ha-ctx-fill');
        if (fill) {
          fill.setAttribute('stroke-dashoffset', (RING_CIRCUMFERENCE * (1 - ratio)).toFixed(2));
        }
        const pctText = btn.querySelector<HTMLSpanElement>('.ha-ctx-pct');
        const pctShort = pct >= 10 ? `${Math.round(pct)}%` : `${pct.toFixed(1)}%`;
        if (pctText && pctText.textContent !== pctShort) {
          pctText.textContent = pctShort;
        }
        const label = this.t('context.ariaLabel', { pct: pct.toFixed(1) });
        if (btn.getAttribute('aria-label') !== label) {
          btn.setAttribute('aria-label', label);
        }
        if (this.popoverEl && this.popoverAnchor === btn && this.popoverContent?.kind === 'context') {
          this.popoverContent = { kind: 'context', usage };
          this.renderPopoverBody(this.popoverEl, this.popoverContent);
        }
      }
    }

    if (speedEl) {
      if (!speed) {
        speedEl.style.display = 'none';
      } else {
        speedEl.style.display = 'inline-flex';
        const displayTps =
          speed.latestTps >= 100
            ? Math.round(speed.latestTps)
            : Number(speed.latestTps.toFixed(1));
        const text = `${displayTps} tok/s`;
        const speedText = speedEl.querySelector<HTMLSpanElement>('.ha-speed-text');
        if (speedText && speedText.textContent !== text) {
          speedText.textContent = text;
        }
        if (
          this.popoverEl &&
          this.popoverAnchor === speedEl &&
          this.popoverContent?.kind === 'speed'
        ) {
          this.popoverContent = { kind: 'speed', speed };
          this.renderPopoverBody(this.popoverEl, this.popoverContent);
        }
      }
    }
  }

  private findReplyFooters(): HTMLElement[] {
    const goodButtons = document.querySelectorAll<HTMLButtonElement>(FEEDBACK_GOOD_SELECTOR);
    const candidates: HTMLElement[] = [];
    const seen = new Set<HTMLElement>();

    for (const btn of goodButtons) {
      // Ignore hidden / detached duplicate buttons
      if (btn.offsetParent === null) continue;

      let container = btn.parentElement;
      for (let depth = 0; depth < 2 && container && container.parentElement; depth++) {
        if (container.children.length >= 3) break;
        container = container.parentElement;
      }
      if (container && container.parentElement) {
        let next = container.nextElementSibling as HTMLElement | null;
        while (next && next.classList.contains(REPLY_BADGE_CLASS)) {
          next = next.nextElementSibling as HTMLElement | null;
        }
        if (next && next.tagName !== 'BUTTON' && !next.querySelector('button')) {
          const text = next.textContent?.trim() ?? '';
          if (text.length > 0 && text.length <= 24 && TIMESTAMP_TEXT_RE.test(text)) {
            container = container.parentElement;
          }
        }
      }
      if (!container || seen.has(container)) continue;
      seen.add(container);
      candidates.push(container);
    }

    // Deduplicate any nested ancestor/descendant containers so each reply has at most one footer
    return candidates.filter(
      (el) => !candidates.some((other) => other !== el && other.contains(el)),
    );
  }

  private findTimestampChild(footer: HTMLElement): HTMLElement | null {
    const children = Array.from(footer.children) as HTMLElement[];
    for (let i = children.length - 1; i >= 0; i--) {
      const child = children[i]!;
      if (child.classList.contains(REPLY_BADGE_CLASS)) continue;
      if (child.tagName === 'BUTTON' || child.querySelector('button')) continue;
      const text = child.textContent?.trim() ?? '';
      if (text.length > 0 && text.length <= 32 && TIMESTAMP_TEXT_RE.test(text)) {
        return child;
      }
    }
    return null;
  }

  private createReplyBadge(): HTMLSpanElement {
    const el = document.createElement('span');
    el.className = REPLY_BADGE_CLASS;
    el.setAttribute('data-ha-ignore', 'true');
    el.addEventListener('mouseenter', () => {
      this.scheduleOpenPopover(
        el,
        () => {
          const summary = this.turnSummaryByEl.get(el);
          return summary ? { kind: 'turn', summary } : null;
        },
        false,
      );
    });
    el.addEventListener('mouseleave', () => this.scheduleHidePopover());
    return el;
  }

  private updateReplyBadge(el: HTMLSpanElement, summary: TurnTokenSummary): void {
    this.turnSummaryByEl.set(el, summary);
    const uncachedTotal = summary.inputTokens + summary.cacheWriteTokens + summary.outputTokens;
    const baseText = `${formatTokenCount(uncachedTotal)} Token`;
    const text =
      summary.ttftMs !== null && summary.ttftMs > 0
        ? `${baseText} · TTFT ${formatDurationMs(summary.ttftMs)}`
        : baseText;
    if (el.textContent !== text) {
      el.textContent = text;
    }

    if (this.popoverEl && this.popoverAnchor === el && this.popoverContent?.kind === 'turn') {
      this.popoverContent = { kind: 'turn', summary };
      this.renderPopoverBody(this.popoverEl, this.popoverContent);
    }
  }

  private syncReplyFooters(payload: SessionUsagePayload | null): void {
    const footers = this.findReplyFooters();
    const summaries = payload?.turnSummaries ?? [];
    const validBadges = new Set<HTMLElement>();

    if (footers.length > 0 && summaries.length > 0) {
      const convId = payload?.conversationId ?? '';
      // Only turns that actually produced at least one model call have a reply footer.
      // While the newest turn is actively streaming, its footer is not mounted yet.
      const nonEmptySummaries = summaries.filter((s) => s.llmCalls > 0);
      const lastRaw = summaries[summaries.length - 1];
      const streamingLastHasCalls = Boolean(!payload?.fullyIdle && lastRaw && lastRaw.llmCalls > 0);
      const completedSummaries = streamingLastHasCalls
        ? nonEmptySummaries.slice(0, -1)
        : nonEmptySummaries;

      if (completedSummaries.length > 0) {
        const indexByStep = new Map<number, number>();
        for (let idx = 0; idx < completedSummaries.length; idx++) {
          indexByStep.set(completedSummaries[idx]!.startStepIndex, idx);
        }

        // Reuse an already-pinned footer as anchor so virtualized scrolling or a newly started
        // streaming turn never shifts/swaps badges on already-finished messages.
        let anchorFooterIdx = -1;
        let anchorSummaryIdx = -1;
        for (let i = footers.length - 1; i >= 0; i--) {
          const pin = this.footerTurnPin.get(footers[i]!);
          if (!pin || pin.convId !== convId) continue;
          const mappedIdx = indexByStep.get(pin.startStepIndex);
          if (mappedIdx !== undefined) {
            anchorFooterIdx = i;
            anchorSummaryIdx = mappedIdx;
            break;
          }
        }

        const baseOffset =
          anchorFooterIdx >= 0
            ? anchorSummaryIdx - anchorFooterIdx
            : Math.max(0, completedSummaries.length - footers.length);

        for (let i = 0; i < footers.length; i++) {
          const footer = footers[i]!;
          const pin = this.footerTurnPin.get(footer);
          let summary: TurnTokenSummary | undefined;
          if (pin && pin.convId === convId) {
            const pinnedIdx = indexByStep.get(pin.startStepIndex);
            if (pinnedIdx !== undefined) {
              summary = completedSummaries[pinnedIdx];
            }
          }
          if (!summary) {
            const candidateIdx = baseOffset + i;
            if (candidateIdx >= 0 && candidateIdx < completedSummaries.length) {
              summary = completedSummaries[candidateIdx];
              if (summary) {
                this.footerTurnPin.set(footer, { convId, startStepIndex: summary.startStepIndex });
              }
            }
          }
          if (!summary) continue;

          let badge =
            footer.querySelector<HTMLSpanElement>(`:scope > .${REPLY_BADGE_CLASS}`) ??
            footer.querySelector<HTMLSpanElement>(`.${REPLY_BADGE_CLASS}`);

          if (!badge) {
            badge = this.createReplyBadge();
          }

          const timestampEl = this.findTimestampChild(footer);
          if (timestampEl) {
            if (badge.parentElement !== footer || badge.nextElementSibling !== timestampEl) {
              timestampEl.insertAdjacentElement('beforebegin', badge);
            }
          } else if (badge.parentElement !== footer) {
            footer.appendChild(badge);
          }

          badge.style.display = 'inline-flex';
          this.updateReplyBadge(badge, summary);
          validBadges.add(badge);
        }
      }
    }

    // Remove every duplicate or orphaned reply badge anywhere in the document
    for (const el of document.querySelectorAll<HTMLElement>(`.${REPLY_BADGE_CLASS}`)) {
      if (!validBadges.has(el)) {
        el.remove();
      }
    }
  }

  private syncDom(): void {
    const payload = this.latestPayload;
    const usage = payload?.contextUsage ?? null;
    const speed = payload?.speed ?? null;
    const hasComposerMetrics = Boolean(usage || speed);

    const triggers = document.querySelectorAll<HTMLElement>(MODEL_TRIGGER_SELECTOR);
    for (const trigger of triggers) {
      const target = this.findHorizontalToolbarSlot(trigger);
      if (!target) continue;

      let group = target.row.querySelector<HTMLSpanElement>(`:scope > .${COMPOSER_GROUP_CLASS}`);
      if (!hasComposerMetrics) {
        if (group) group.style.display = 'none';
        continue;
      }

      if (!group) {
        group = this.createComposerGroup();
        target.slot.insertAdjacentElement('afterend', group);
      }

      group.style.display = 'inline-flex';
      this.updateComposerGroup(group, trigger, usage, speed);
    }

    this.syncReplyFooters(payload);
  }
}
