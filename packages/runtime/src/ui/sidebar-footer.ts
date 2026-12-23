import { AccountPanel } from './account-panel.ts';
import { accountManager, EVENT_ACCOUNTS_CHANGED } from './account-switch.ts';
import { createSingleQuotaRing, isSharedQuotaGroup } from './quota-rings.ts';
import { bindNativeTooltip } from './native-tooltip.ts';
import {
  fetchMainWorldSnapshot,
  type MainWorldQuotaGroup,
} from '../bridge/main-world.ts';
import { formatPluginText, type PluginUiKey } from '../locales/plugin-ui.ts';
import { getLocaleBundle } from '../locales/index.ts';
import { nativeAnchors } from '../i18n/native-catalog.ts';
import type { RuntimeConfig } from '../types.ts';

const FOOTER_ID = 'ha-sidebar-footer';
const STYLE_ID = 'ha-sidebar-footer-style';
const HTML_ACTIVE_ATTR = 'data-ha-sidebar-footer';
const HTML_TAB_JUMP_ATTR = 'data-ha-tab-jumping';
const NATIVE_SETTINGS_SELECTOR = '[data-testid="settings-button"]';
const QUOTA_STORAGE_KEY = 'gravmate:quota-cache:v2';
const ACCOUNT_STORAGE_KEY = 'gravmate:account-cache:v2';
const SYNC_DEBOUNCE_MS = 150;
const POLL_INTERVAL_MS = 30_000;

export const EVENT_QUOTA_SCRAPED = 'gravmate:quota-scraped';
export const EVENT_PLAN_SCRAPED = 'gravmate:plan-scraped';

export interface QuotaLimitItem {
  pctLeft: number;
  resetText: string;
  resetAtMs?: number | null;
}

export interface QuotaGroupSnapshot {
  id: 'gemini' | 'claude-gpt' | 'argon' | 'other';
  displayName?: string;
  weekly: QuotaLimitItem | null;
  fiveHour: QuotaLimitItem | null;
}

export interface QuotaCacheSnapshot {
  groups: QuotaGroupSnapshot[];
  updatedAt: number;
}

export interface AccountCacheSnapshot {
  name: string;
  email: string;
  plan: string;
  avatarUrl: string;
  updatedAt: number;
}

const GEMINI_GROUP_RE = /^(?:Gemini\s+Models?|Gemini\s*模型|Gemini\s*モデル|Gemini\s*모델)$/i;
const CLAUDE_GPT_GROUP_RE =
  /^(?:Claude\s*(?:&|and|和|と|및)\s*GPT(?:\s*(?:Models?|模型|モデル|모델))?)$/i;
const WEEKLY_LABEL_RE =
  /^(?:Weekly\s+limit(?:\s+remaining)?|每周限额|每週限額|每周剩余配额|每週剩餘配額|週間上限|週間残り.*|주간\s*한도|주간\s*남은.*)$/i;
const FIVE_HOUR_LABEL_RE =
  /^(?:5h\s+limit|Five\s+Hour\s+Limit\s+Remaining|5-hour\s+limit(?:\s+remaining)?|5\s*小时限额|5\s*小時限額|5\s*小时剩余配额|5\s*小時剩餘配額|5時間上限|5時間残り.*|5시간\s*한도|5시간\s*남은.*)$/i;
const PCT_LEFT_RE =
  /(?:剩余|剩餘|残り)\s*(\d+(?:\.\d+)?)%|(\d+(?:\.\d+)?)%\s*(?:left|남음)|^(\d+(?:\.\d+)?)%$/i;
const RESET_LINE_RE =
  /(?:Resets?\s+in\s+.+|fully\s+refresh\s+in\s+.+|后重置|後重置|后完全恢复|後完全恢復|後にリセット|後に.*回復|후\s*초기화|후\s*복구)/i;
const NATIVE_SETTINGS_LABELS = new Set(['Settings', '设置', '設定', '설정']);

/** Parses a localized reset countdown string into milliseconds from now. */
export function parseResetDurationMs(text: string): number | null {
  if (!text) return null;
  let totalMs = 0;
  let matched = false;
  const dMatch = /(\d+)\s*(?:d\b|days?\b|天|日|일)/i.exec(text);
  if (dMatch) {
    totalMs += Number(dMatch[1]) * 86_400_000;
    matched = true;
  }
  const hMatch = /(\d+)\s*(?:h\b|hours?\b|小时|小時|時間|시간)/i.exec(text);
  if (hMatch) {
    totalMs += Number(hMatch[1]) * 3_600_000;
    matched = true;
  }
  const mMatch = /(\d+)\s*(?:m\b|mins?\b|minutes?\b|分钟|分鐘|分|분)/i.exec(text);
  if (mMatch) {
    totalMs += Number(mMatch[1]) * 60_000;
    matched = true;
  }
  return matched && totalMs > 0 ? totalMs : null;
}

/** Formats remaining milliseconds into a compact countdown like "5d 21h" or "4h 43m". */
export function formatCompactCountdown(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return '';
  const totalMins = Math.max(1, Math.ceil(remainingMs / 60_000));
  const days = Math.floor(totalMins / 1440);
  const hours = Math.floor((totalMins % 1440) / 60);
  const mins = totalMins % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}m`;
}

/**
 * Parses model quota groups (Gemini & Claude/GPT, Weekly & 5h limits) from
 * visible lines of either Settings -> Models or the native Usage popover.
 */
export function parseQuotaLines(
  lines: readonly string[],
  nowMs = Date.now(),
): QuotaGroupSnapshot[] {
  const cleaned = lines.map((l) => l.trim()).filter(Boolean);
  const groups: QuotaGroupSnapshot[] = [];
  let currentGroup: QuotaGroupSnapshot | null = null;
  let activeSlot: 'weekly' | 'fiveHour' | null = null;

  const ensureGroup = (id: 'gemini' | 'claude-gpt'): QuotaGroupSnapshot => {
    const existing = groups.find((g) => g.id === id);
    if (existing) return existing;
    const created: QuotaGroupSnapshot = { id, weekly: null, fiveHour: null };
    groups.push(created);
    return created;
  };

  for (const line of cleaned) {
    if (GEMINI_GROUP_RE.test(line)) {
      currentGroup = ensureGroup('gemini');
      activeSlot = null;
      continue;
    }
    if (CLAUDE_GPT_GROUP_RE.test(line)) {
      currentGroup = ensureGroup('claude-gpt');
      activeSlot = null;
      continue;
    }
    if (!currentGroup) continue;

    if (WEEKLY_LABEL_RE.test(line)) {
      activeSlot = 'weekly';
      if (!currentGroup.weekly) currentGroup.weekly = { pctLeft: 100, resetText: '', resetAtMs: null };
      continue;
    }
    if (FIVE_HOUR_LABEL_RE.test(line)) {
      activeSlot = 'fiveHour';
      if (!currentGroup.fiveHour) currentGroup.fiveHour = { pctLeft: 100, resetText: '', resetAtMs: null };
      continue;
    }

    const hasWeekly =
      /Weekly\s+limit|每周限额|每週限額|每周剩余配额|每週剩餘配額|週間上限|週間残り|주간\s*한도|주간\s*남은/i.test(
        line,
      );
    const hasFiveHour =
      /5h\s+limit|Five\s+Hour\s+Limit|5-hour\s+limit|5\s*小时限额|5\s*小時限額|5\s*小时剩余配额|5\s*小時剩餘配額|5時間上限|5時間残り|5시간\s*한도|5시간\s*남은/i.test(
        line,
      );
    if (hasWeekly) {
      activeSlot = 'weekly';
      if (!currentGroup.weekly) currentGroup.weekly = { pctLeft: 100, resetText: '', resetAtMs: null };
    } else if (hasFiveHour) {
      activeSlot = 'fiveHour';
      if (!currentGroup.fiveHour) currentGroup.fiveHour = { pctLeft: 100, resetText: '', resetAtMs: null };
    }

    if (!activeSlot) continue;
    const target = activeSlot === 'weekly' ? currentGroup.weekly : currentGroup.fiveHour;
    if (!target) continue;

    const pctMatch = PCT_LEFT_RE.exec(line);
    if (pctMatch) {
      const raw = Number(pctMatch[1] ?? pctMatch[2] ?? pctMatch[3]);
      if (Number.isFinite(raw)) {
        target.pctLeft = Math.max(0, Math.min(100, Math.round(raw)));
      }
    }
    if (RESET_LINE_RE.test(line)) {
      target.resetText = line;
      const dur = parseResetDurationMs(line);
      target.resetAtMs = dur ? nowMs + dur : null;
    }
  }

  return groups.filter((g) => g.weekly !== null || g.fiveHour !== null);
}

const FOOTER_CSS = `
html[${HTML_ACTIVE_ATTR}="true"] ${NATIVE_SETTINGS_SELECTOR} {
  display: none !important;
}
html[${HTML_TAB_JUMP_ATTR}="true"] [role="dialog"],
html[${HTML_TAB_JUMP_ATTR}="true"] [aria-modal="true"] {
  opacity: 0 !important;
  transition: none !important;
}
#${FOOTER_ID} {
  width: 100%;
  margin-top: auto;
  flex-shrink: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  font-family: inherit;
  color: inherit;
  font-variant-numeric: tabular-nums;
  box-sizing: border-box;
  user-select: none;
}
#${FOOTER_ID} .ha-sb-quota-card {
  margin: 4px var(--ha-sb-inset-x, 2px);
  padding: 6px 8px;
  border-radius: 10px;
  background: transparent;
  display: flex;
  flex-direction: column;
  cursor: pointer;
  transition: background 0.15s ease;
}
#${FOOTER_ID} .ha-sb-quota-card:hover {
  background: color-mix(in srgb, currentColor 3.5%, transparent);
}
#${FOOTER_ID} .ha-sb-quota-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
#${FOOTER_ID} .ha-sb-quota-title {
  font-size: 11.5px;
  font-weight: 500;
  opacity: 0.56;
  letter-spacing: 0.01em;
}
#${FOOTER_ID} .ha-sb-refresh-btn {
  appearance: none;
  border: 0;
  outline: none;
  width: 20px;
  height: 20px;
  padding: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  opacity: 0.42;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: opacity 0.15s ease, background 0.15s ease;
}
#${FOOTER_ID} .ha-sb-refresh-btn:hover {
  opacity: 0.9;
  background: color-mix(in srgb, currentColor 8%, transparent);
}
@keyframes ha-sb-spin {
  to { transform: rotate(360deg); }
}
#${FOOTER_ID} .ha-sb-refresh-btn[data-spinning="true"] svg {
  animation: ha-sb-spin 0.7s linear infinite;
}
#${FOOTER_ID} .ha-sb-quota-groups {
  display: flex;
  flex-direction: column;
  gap: 9px;
}
#${FOOTER_ID} .ha-sb-quota-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${FOOTER_ID} .ha-sb-group-name {
  font-size: 11.5px;
  font-weight: 600;
  opacity: 0.85;
  line-height: 1.2;
}
#${FOOTER_ID} .ha-sb-limit-row {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
#${FOOTER_ID} .ha-sb-limit-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
#${FOOTER_ID} .ha-sb-limit-label {
  font-size: 11px;
  opacity: 0.56;
  white-space: nowrap;
}
#${FOOTER_ID} .ha-sb-bar-track {
  height: 4px;
  width: 100%;
  border-radius: 9999px;
  background: color-mix(in srgb, currentColor 9%, transparent);
  overflow: hidden;
}
#${FOOTER_ID} .ha-sb-bar-fill {
  height: 100%;
  border-radius: 9999px;
  transition: width 0.25s ease;
}
#${FOOTER_ID} .ha-sb-bar-fill[data-level="ok"] {
  background: linear-gradient(90deg, #10b981, #34d399);
}
#${FOOTER_ID} .ha-sb-bar-fill[data-level="warn"] {
  background: linear-gradient(90deg, #f59e0b, #fbbf24);
}
#${FOOTER_ID} .ha-sb-bar-fill[data-level="danger"] {
  background: linear-gradient(90deg, #ef4444, #f87171);
}
#${FOOTER_ID} .ha-sb-limit-val {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  white-space: nowrap;
}
#${FOOTER_ID} .ha-sb-limit-pct {
  font-size: 11px;
  font-weight: 600;
  opacity: 0.88;
}
#${FOOTER_ID} .ha-sb-limit-reset {
  font-size: 10px;
  opacity: 0.46;
}
#${FOOTER_ID} .ha-sb-quota-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
#${FOOTER_ID} .ha-sb-quota-cell {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 2px 0;
  min-width: 0;
  background: transparent;
}
#${FOOTER_ID} .ha-sb-quota-nums {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
#${FOOTER_ID} .ha-sb-quota-num-row {
  display: flex;
  align-items: baseline;
  justify-content: flex-start;
  gap: 6px;
  font-size: 10.5px;
  line-height: 1.25;
}
#${FOOTER_ID} .ha-sb-quota-num-lbl {
  opacity: 0.48;
  min-width: 16px;
  white-space: nowrap;
}
#${FOOTER_ID} .ha-sb-quota-num-pct {
  font-weight: 600;
  opacity: 0.86;
  min-width: 30px;
  text-align: right;
  white-space: nowrap;
}
#${FOOTER_ID} .ha-sb-quota-num-pct[data-level="warn"] {
  color: #d97706;
  opacity: 1;
}
html[data-ha-color-scheme="dark"] #${FOOTER_ID} .ha-sb-quota-num-pct[data-level="warn"] {
  color: #fbbf24;
}
#${FOOTER_ID} .ha-sb-quota-num-pct[data-level="danger"] {
  color: #dc2626;
  opacity: 1;
}
html[data-ha-color-scheme="dark"] #${FOOTER_ID} .ha-sb-quota-num-pct[data-level="danger"] {
  color: #f87171;
}
#${FOOTER_ID} .ha-sb-quota-empty {
  font-size: 11.5px;
  opacity: 0.55;
  padding: 2px 0;
}
#${FOOTER_ID} .ha-sb-account-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  padding: 6px var(--ha-sb-inset-x, 2px);
}
#${FOOTER_ID} .ha-sb-account-btn {
  appearance: none;
  border: 0;
  outline: none;
  background: transparent;
  color: inherit;
  font-family: inherit;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 9px;
  border-radius: 10px;
  min-width: 0;
  flex: 1;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s ease;
}
#${FOOTER_ID} .ha-sb-account-btn:hover {
  background: color-mix(in srgb, currentColor 5.5%, transparent);
}
#${FOOTER_ID} .ha-sb-avatar {
  width: 28px;
  height: 28px;
  border-radius: 9999px;
  background: linear-gradient(
    135deg,
    color-mix(in srgb, #3b82f6 20%, color-mix(in srgb, currentColor 9%, transparent)),
    color-mix(in srgb, #8b5cf6 20%, color-mix(in srgb, currentColor 9%, transparent))
  );
  box-shadow: inset 0 0 0 1px color-mix(in srgb, currentColor 12%, transparent);
  color: inherit;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11.5px;
  font-weight: 600;
  flex-shrink: 0;
  overflow: hidden;
}
#${FOOTER_ID} .ha-sb-avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}
#${FOOTER_ID} .ha-sb-account-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
  gap: 3px;
}
#${FOOTER_ID} .ha-sb-account-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
#${FOOTER_ID} .ha-sb-account-name {
  font-size: 12.5px;
  font-weight: 500;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${FOOTER_ID} .ha-sb-plan-pill {
  position: relative;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 15px;
  box-sizing: border-box;
  font-size: 8.5px;
  font-weight: 600;
  line-height: 1;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  padding: 0 5px;
  border-radius: 4px;
  border: 1px solid rgba(24, 24, 27, 0.12);
  background: linear-gradient(180deg, #2c2c30 0%, #18181b 100%);
  color: #f4f4f5;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.14),
    0 1px 2px rgba(0, 0, 0, 0.12);
  flex-shrink: 0;
}
html[data-ha-color-scheme="dark"] #${FOOTER_ID} .ha-sb-plan-pill {
  border-color: rgba(255, 255, 255, 0.18);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.07) 100%);
  color: #e4e4e7;
  box-shadow:
    inset 0 1px 0 rgba(255, 255, 255, 0.16),
    0 1px 2px rgba(0, 0, 0, 0.25);
}
#${FOOTER_ID} .ha-sb-plan-pill[data-plan="ultra"] {
  border-color: rgba(232, 195, 114, 0.52);
  background: linear-gradient(145deg, #1d1a16 0%, #2d2417 55%, #141210 100%);
  color: #edd08a;
  letter-spacing: 0.10em;
  padding: 0 5.5px;
  text-shadow: 0 0.5px 1px rgba(0, 0, 0, 0.55);
  box-shadow:
    inset 0 1px 0 rgba(254, 240, 188, 0.22),
    0 1px 2.5px rgba(0, 0, 0, 0.22);
}
html[data-ha-color-scheme="dark"] #${FOOTER_ID} .ha-sb-plan-pill[data-plan="ultra"] {
  border-color: rgba(242, 204, 118, 0.60);
  box-shadow:
    inset 0 1px 0 rgba(254, 240, 188, 0.24),
    0 0 8px rgba(245, 158, 11, 0.18),
    0 1px 3px rgba(0, 0, 0, 0.35);
}
#${FOOTER_ID} .ha-sb-plan-pill[data-plan="ultra"]::after {
  content: '';
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: linear-gradient(
    112deg,
    transparent 22%,
    rgba(254, 243, 199, 0.34) 48%,
    rgba(255, 255, 255, 0.48) 52%,
    transparent 74%
  );
  transform: translateX(-140%);
  animation: ha-sb-ultra-shimmer 6s ease-in-out infinite;
}
@keyframes ha-sb-ultra-shimmer {
  0%, 72% { transform: translateX(-140%); }
  100% { transform: translateX(150%); }
}
@media (prefers-reduced-motion: reduce) {
  #${FOOTER_ID} .ha-sb-plan-pill[data-plan="ultra"]::after {
    animation: none;
    display: none;
  }
}
#${FOOTER_ID} .ha-sb-account-email {
  font-size: 10.5px;
  line-height: 1.2;
  opacity: 0.5;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${FOOTER_ID} .ha-sb-settings-btn {
  appearance: none;
  border: 0;
  outline: none;
  width: 31px;
  height: 30px;
  border-radius: 8px;
  background: transparent;
  color: color-mix(in srgb, currentColor 62%, transparent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
#${FOOTER_ID} .ha-sb-settings-btn svg {
  transition: transform 0.25s ease;
}
#${FOOTER_ID} .ha-sb-settings-btn:hover {
  background: color-mix(in srgb, currentColor 6.5%, transparent);
  color: inherit;
}
#${FOOTER_ID} .ha-sb-settings-btn:hover svg {
  transform: rotate(30deg);
}
`;

function loadJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage errors
  }
}

export function shortenPlanName(plan: string): string {
  const cleaned = plan.trim();
  if (!cleaned) return '';
  if (/ultra/i.test(cleaned)) return 'Ultra';
  if (/pro/i.test(cleaned)) return 'Pro';
  if (/plus/i.test(cleaned)) return 'Plus';
  if (/enterprise/i.test(cleaned)) return 'Enterprise';
  if (/business/i.test(cleaned)) return 'Business';
  if (/free|standard|starter/i.test(cleaned)) return '';
  return cleaned;
}

function convertMainWorldGroups(groups: readonly MainWorldQuotaGroup[]): QuotaGroupSnapshot[] {
  return groups.map((g) => ({
    id: g.id,
    displayName: g.displayName,
    fiveHour: g.fiveHour
      ? { pctLeft: g.fiveHour.pctLeft, resetText: '', resetAtMs: g.fiveHour.resetAtMs }
      : null,
    weekly: g.weekly
      ? { pctLeft: g.weekly.pctLeft, resetText: '', resetAtMs: g.weekly.resetAtMs }
      : null,
  }));
}

export class SidebarFooterInjector {
  private config: RuntimeConfig;
  private observer: MutationObserver | null = null;
  private throttleTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingSync = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private refreshing = false;
  private refreshGeneration = 0;
  private quotaCache: QuotaCacheSnapshot | null = null;
  private accountCache: AccountCacheSnapshot | null = null;
  private hasAuthoritativePlan = false;

  private readonly accountPanel = new AccountPanel(
    (key, params) => this.t(key, params),
    () => this.openSettings('account'),
    () => {
      this.quotaCache = null;
      this.hasAuthoritativePlan = false;
      saveJson(QUOTA_STORAGE_KEY, null);
      void this.refreshFromMainWorld(true);
    },
  );

  private readonly handleAccountsChanged = (event: Event): void => {
    const detail = (event as CustomEvent<Record<string, unknown>>).detail;
    if (detail?.switchedAccount) {
      this.quotaCache = null;
      this.hasAuthoritativePlan = false;
      saveJson(QUOTA_STORAGE_KEY, null);
      void this.refreshFromMainWorld(true);
    }
    this.rerenderIfMounted();
  };

  constructor(initialConfig: RuntimeConfig) {
    this.config = { ...initialConfig };
    this.quotaCache = loadJson<QuotaCacheSnapshot>(QUOTA_STORAGE_KEY);
    this.accountCache = loadJson<AccountCacheSnapshot>(ACCOUNT_STORAGE_KEY);
  }

  public start(): void {
    this.ensureStyle();
    window.addEventListener(EVENT_ACCOUNTS_CHANGED, this.handleAccountsChanged);
    window.addEventListener(EVENT_QUOTA_SCRAPED, this.handleExternalQuota as EventListener);
    window.addEventListener(EVENT_PLAN_SCRAPED, this.handleExternalPlan as EventListener);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    this.observer = new MutationObserver(records => {
      const footer = document.getElementById(FOOTER_ID);
      const anchors = `${NATIVE_SETTINGS_SELECTOR},[data-testid^="conversation-row-"]`;
      const changed = (node: Node) => node instanceof Element &&
        (node.matches(anchors) || !!node.querySelector(anchors));
      for (const record of records) {
        if (record.target === footer?.parentElement ||
            Array.from(record.addedNodes).some(changed) ||
            Array.from(record.removedNodes).some(node => (node instanceof Element && node.id === FOOTER_ID) || changed(node))) {
          this.scheduleSync();
          break;
        }
      }
    });
    this.observeBody();

    // Warmup fetches right as Antigravity's React tree & Redux store finish mounting,
    // and keep fast-retrying every 1.5s (up to 15s) while account profile is still empty.
    setTimeout(() => void this.refreshFromMainWorld(false), 200);
    setTimeout(() => void this.refreshFromMainWorld(false), 1200);
    let fastRetries = 0;
    const fastRetryTimer = setInterval(() => {
      fastRetries += 1;
      if ((this.accountCache?.name || this.accountCache?.email) || fastRetries >= 10) {
        clearInterval(fastRetryTimer);
        return;
      }
      if (document.visibilityState !== 'hidden') {
        void this.refreshFromMainWorld(false);
      }
    }, 1500);

    this.pollTimer = setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void this.refreshFromMainWorld(false);
      }
    }, POLL_INTERVAL_MS);

    this.scheduleSync();
  }

  public syncConfig(config: RuntimeConfig): void {
    this.config = { ...config };
    const existing = document.getElementById(FOOTER_ID);
    if (existing) {
      this.runSafely(() => this.renderFooterContents(existing));
    }
  }

  private readonly handleVisibilityChange = (): void => {
    if (document.visibilityState !== 'hidden') {
      void this.refreshFromMainWorld(false);
    }
  };

  private readonly handleExternalQuota = (event: CustomEvent<QuotaGroupSnapshot[]>): void => {
    if (accountManager.switching) return;
    const groups = event.detail;
    if (!Array.isArray(groups) || groups.length === 0) return;
    this.applyQuotaGroups(groups);
  };

  private readonly handleExternalPlan = (event: CustomEvent<string>): void => {
    if (accountManager.switching) return;
    if (this.hasAuthoritativePlan || this.accountCache?.plan) return;
    const plan = typeof event.detail === 'string' ? shortenPlanName(event.detail) : '';
    if (!plan) return;
    this.accountCache = {
      name: this.accountCache?.name ?? '',
      email: this.accountCache?.email ?? '',
      plan,
      avatarUrl: this.accountCache?.avatarUrl ?? '',
      updatedAt: Date.now(),
    };
    saveJson(ACCOUNT_STORAGE_KEY, this.accountCache);
    this.rerenderIfMounted();
  };

  private async refreshFromMainWorld(forceQuota: boolean): Promise<void> {
    if ((this.refreshing && !forceQuota) || accountManager.switching) return;
    const generation = ++this.refreshGeneration;
    this.refreshing = true;
    this.setSpinning(forceQuota);
    try {
      const snap = await fetchMainWorldSnapshot(forceQuota);
      if (!snap || accountManager.switching || generation !== this.refreshGeneration) return;

      let changed = false;
      if (snap.user && (snap.user.email || snap.user.name)) {
        const emailChanged = Boolean(snap.user.email && snap.user.email.toLowerCase() !== this.accountCache?.email?.toLowerCase());
        if (emailChanged) {
          this.quotaCache = null;
          this.accountCache = null;
          this.hasAuthoritativePlan = false;
          saveJson(QUOTA_STORAGE_KEY, null);
          changed = true;
        }
        const authoritativePlan = shortenPlanName(snap.user.plan);
        if (authoritativePlan) {
          this.hasAuthoritativePlan = true;
        }
        const nextAcc: AccountCacheSnapshot = {
          name: snap.user.name || snap.user.email.split('@')[0] || '',
          email: snap.user.email,
          plan: authoritativePlan || this.accountCache?.plan || '',
          avatarUrl: snap.user.avatarUrl || this.accountCache?.avatarUrl || '',
          updatedAt: Date.now(),
        };
        if (nextAcc.email) {
          void accountManager.autoEnrollCurrent({
            email: nextAcc.email,
            name: nextAcc.name,
            avatarUrl: nextAcc.avatarUrl,
            plan: nextAcc.plan,
            planId: snap.user.planId,
          });
        }
        const prevKey = `${this.accountCache?.name}|${this.accountCache?.email}|${this.accountCache?.plan}|${this.accountCache?.avatarUrl}`;
        const nextKey = `${nextAcc.name}|${nextAcc.email}|${nextAcc.plan}|${nextAcc.avatarUrl}`;
        if (prevKey !== nextKey) {
          this.accountCache = nextAcc;
          saveJson(ACCOUNT_STORAGE_KEY, nextAcc);
          changed = true;
        }
      }

      if (snap.quotaGroups.length > 0) {
        const nextGroups = convertMainWorldGroups(snap.quotaGroups);
        const prevJson = JSON.stringify(this.quotaCache?.groups ?? []);
        const nextJson = JSON.stringify(nextGroups);
        if (prevJson !== nextJson) {
          this.quotaCache = { groups: nextGroups, updatedAt: Date.now() };
          saveJson(QUOTA_STORAGE_KEY, this.quotaCache);
          changed = true;
        }
      }

      if (changed) {
        this.rerenderIfMounted();
      }
    } finally {
      if (generation === this.refreshGeneration) {
        this.refreshing = false;
        this.setSpinning(false);
      }
    }
  }

  private setSpinning(spinning: boolean): void {
    const btn = document.querySelector<HTMLButtonElement>(`#${FOOTER_ID} .ha-sb-refresh-btn`);
    if (btn) btn.dataset.spinning = spinning ? 'true' : 'false';
  }

  private applyQuotaGroups(groups: QuotaGroupSnapshot[]): void {
    const prevJson = JSON.stringify(this.quotaCache?.groups ?? []);
    const nextJson = JSON.stringify(groups);
    if (prevJson === nextJson) return;
    this.quotaCache = { groups, updatedAt: Date.now() };
    saveJson(QUOTA_STORAGE_KEY, this.quotaCache);
    this.rerenderIfMounted();
  }

  private rerenderIfMounted(): void {
    const footer = document.getElementById(FOOTER_ID);
    if (footer) this.runSafely(() => this.renderFooterContents(footer));
  }

  private t(key: PluginUiKey, params?: Record<string, string | number>): string {
    return formatPluginText(this.config, key, params);
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = FOOTER_CSS;
    (document.head ?? document.documentElement).appendChild(style);
  }

  private observeBody(): void {
    if (!this.observer || !document.body) return;
    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  private scheduleSync(): void {
    if (this.throttleTimer === null) {
      this.runSafely(() => this.syncDom());
      this.throttleTimer = setTimeout(() => {
        this.throttleTimer = null;
        if (this.pendingSync) {
          this.pendingSync = false;
          this.scheduleSync();
        }
      }, SYNC_DEBOUNCE_MS);
    } else {
      this.pendingSync = true;
    }
  }

  private runSafely(fn: () => void): void {
    this.observer?.disconnect();
    try {
      fn();
    } catch {
      // Never break host app
    } finally {
      this.observeBody();
    }
  }

  private findMountParent(): HTMLElement | null {
    // Primary anchor: exact native `[data-testid="settings-button"]` parent!
    const settingsBtn = document.querySelector<HTMLElement>(NATIVE_SETTINGS_SELECTOR);
    if (settingsBtn?.parentElement) {
      return settingsBtn.parentElement;
    }

    // Fallback: left sidebar vertical flex column
    const rowAnchor = document.querySelector<HTMLElement>('[data-testid^="conversation-row-"]');
    if (!rowAnchor) return null;
    let best: HTMLElement | null = null;
    let node: HTMLElement | null = rowAnchor.parentElement;
    while (node && node !== document.body) {
      const rect = node.getBoundingClientRect();
      const cs = getComputedStyle(node);
      if (
        rect.left < 40 &&
        rect.width >= 170 &&
        rect.width <= 380 &&
        rect.height >= Math.min(360, window.innerHeight * 0.5) &&
        cs.display.includes('flex') &&
        cs.flexDirection === 'column'
      ) {
        best = node;
      }
      node = node.parentElement;
    }
    return best;
  }

  private syncDom(): void {
    const mountParent = this.findMountParent();
    if (!mountParent) {
      document.documentElement.removeAttribute(HTML_ACTIVE_ATTR);
      return;
    }

    document.documentElement.setAttribute(HTML_ACTIVE_ATTR, 'true');

    let footer = document.getElementById(FOOTER_ID);
    if (!footer) {
      footer = document.createElement('div');
      footer.id = FOOTER_ID;
      footer.setAttribute('data-ha-ignore', 'true');
      this.renderFooterContents(footer);
    }
    if (footer.parentElement !== mountParent || mountParent.lastElementChild !== footer) {
      mountParent.appendChild(footer);
    }
    this.syncSidebarHorizontalInset(footer);
  }

  private syncSidebarHorizontalInset(footer: HTMLElement): void {
    const footerRect = footer.getBoundingClientRect();
    if (footerRect.width < 120) return;
    const convRow = document.querySelector<HTMLElement>('[data-testid^="conversation-row-"]');
    if (!convRow) return;
    const rowRect = convRow.getBoundingClientRect();
    if (rowRect.width < 80 || rowRect.right > footerRect.right + 4) return;
    const rightInset = Math.max(0, Math.min(16, Math.round(footerRect.right - rowRect.right)));
    footer.style.setProperty('--ha-sb-inset-x', `${rightInset}px`);
  }

  private openSettings(section?: 'models' | 'account'): void {
    // Directly trigger Antigravity's native `[data-testid="settings-button"]`!
    const nativeBtn =
      document.querySelector<HTMLElement>(NATIVE_SETTINGS_SELECTOR) ??
      Array.from(document.querySelectorAll<HTMLElement>('button, a, [role="button"]')).find((el) => {
        if (el.closest(`#${FOOTER_ID}`)) return false;
        return NATIVE_SETTINGS_LABELS.has(el.textContent?.trim() ?? '');
      }) ??
      null;

    if (!section) {
      nativeBtn?.click();
      return;
    }

    const targetGroups =
      section === 'models'
        ? [
            nativeAnchors(['Usage', '用量', '使用量', '사용량']),
            nativeAnchors(['Models & Usage']),
            nativeAnchors(['Models', '模型', 'モデル', '모델']),
          ]
        : [new Set(['Account', '账号', '帳號', 'アカウント', '계정'])];
    if (section === 'models') {
      const bundle = getLocaleBundle(this.config.locale);
      for (const [index, label] of ['Usage', 'Models & Usage', 'Models'].entries()) {
        const translated = bundle?.exact[label];
        if (translated) targetGroups[index]?.add(translated);
      }
    }
    const accountEmail = this.accountCache?.email?.toLowerCase() ?? '';
    const accountPrefix = accountEmail ? accountEmail.split('@')[0] ?? '' : '';
    const accountName = this.accountCache?.name?.toLowerCase() ?? '';

    const findTab = (): HTMLElement | null => {
      const dialogs = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open], [aria-modal="true"]'),
      ).filter((d) => !d.closest('[data-ha-ignore]') && !d.hasAttribute('data-ha-ignore'));
      if (dialogs.length === 0) return null;

      const candidates: HTMLElement[] = [];
      for (const dialog of dialogs) {
        candidates.push(
          ...Array.from(
            dialog.querySelectorAll<HTMLElement>('button, a, [role="button"], [role="tab"]'),
          ).filter((el) => !el.closest('[data-ha-ignore]')),
        );
      }

      for (const targets of targetGroups) {
        const tab = candidates.find((el) => {
          const text = el.textContent?.trim() ?? '';
          if (targets.has(text)) return true;
          if (section === 'account') {
            const lower = text.toLowerCase();
            if (accountEmail && lower.includes(accountEmail)) return true;
            if (accountPrefix && lower.includes(accountPrefix) && lower.includes('@')) return true;
            if (accountName && lower.includes(accountName) && el.querySelector('img')) return true;
            if (lower.includes('@') && el.querySelector('img, svg, span')) {
              return true;
            }
          }
          return false;
        });
        if (tab) return tab;
      }
      return null;
    };

    // If Settings is already open, jump directly without hiding anything
    const existingTab = findTab();
    if (existingTab) {
      existingTab.click();
      return;
    }

    // Shield the brief 1-frame General -> target tab switch so the default tab never flashes
    document.documentElement.setAttribute(HTML_TAB_JUMP_ATTR, 'true');
    let settled = false;
    let jumpObserver: MutationObserver | null = null;
    const cleanup = () => {
      if (settled) return;
      settled = true;
      jumpObserver?.disconnect();
      jumpObserver = null;
      document.documentElement.removeAttribute(HTML_TAB_JUMP_ATTR);
    };

    const safetyTimer = setTimeout(cleanup, 260);
    const trySelectTab = (): boolean => {
      const tab = findTab();
      if (!tab) return false;
      tab.click();
      jumpObserver?.disconnect();
      jumpObserver = null;
      if (section === 'models' || section === 'account') {
        const waitId = section === 'models' ? 'ha-settings-usage-section' : 'ha-settings-accounts-section';
        let frames = 0;
        const waitSectionMount = () => {
          frames += 1;
          if (document.getElementById(waitId) || frames >= 10) {
            clearTimeout(safetyTimer);
            cleanup();
            return;
          }
          requestAnimationFrame(waitSectionMount);
        };
        requestAnimationFrame(waitSectionMount);
      } else {
        // Reveal right after React commits the target tab on the next animation frame
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            clearTimeout(safetyTimer);
            cleanup();
          });
        });
      }
      return true;
    };

    if (document.body) {
      jumpObserver = new MutationObserver(() => {
        trySelectTab();
      });
      jumpObserver.observe(document.body, { childList: true, subtree: true });
    }

    nativeBtn?.click();
    trySelectTab();
  }

  private resolveGroupTitle(g: QuotaGroupSnapshot): string {
    if (g.id === 'gemini') return this.t('sidebar.quota.groupGemini');
    if (g.id === 'claude-gpt') return this.t('sidebar.quota.groupClaudeGpt');
    if (g.id === 'argon') return 'Argon';
    return g.displayName || 'Models';
  }

  private createLimitRow(label: string, item: QuotaLimitItem): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ha-sb-limit-row';

    const compactReset = item.resetAtMs
      ? formatCompactCountdown(item.resetAtMs - Date.now())
      : item.resetText
        ? formatCompactCountdown(parseResetDurationMs(item.resetText) ?? 0)
        : '';

    const meta = document.createElement('div');
    meta.className = 'ha-sb-limit-meta';

    const lbl = document.createElement('span');
    lbl.className = 'ha-sb-limit-label';
    lbl.textContent = label;

    const val = document.createElement('span');
    val.className = 'ha-sb-limit-val';
    const pct = document.createElement('span');
    pct.className = 'ha-sb-limit-pct';
    pct.textContent = `${item.pctLeft}%`;
    val.appendChild(pct);

    if (compactReset) {
      const reset = document.createElement('span');
      reset.className = 'ha-sb-limit-reset';
      reset.textContent = `· ${compactReset}`;
      val.appendChild(reset);
    }

    meta.append(lbl, val);

    const track = document.createElement('div');
    track.className = 'ha-sb-bar-track';
    const fill = document.createElement('div');
    fill.className = 'ha-sb-bar-fill';
    fill.style.width = `${Math.max(2, Math.min(100, item.pctLeft))}%`;
    fill.dataset.level = item.pctLeft < 20 ? 'danger' : item.pctLeft < 50 ? 'warn' : 'ok';
    track.appendChild(fill);

    row.append(meta, track);
    return row;
  }

  private renderFooterContents(container: HTMLElement): void {
    container.textContent = '';
    const svgNS = 'http://www.w3.org/2000/svg';

    // 1. Full-block real-time Model Quota Card
    const quotaCard = document.createElement('div');
    quotaCard.className = 'ha-sb-quota-card';
    quotaCard.setAttribute('role', 'button');
    quotaCard.setAttribute('tabindex', '0');
    quotaCard.setAttribute('aria-label', this.t('sidebar.quota.openSettings'));
    bindNativeTooltip(quotaCard);
    quotaCard.addEventListener('click', () => this.openSettings('models'));
    quotaCard.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        quotaCard.click();
      }
    });

    const groups = this.quotaCache?.groups ?? [];
    if (groups.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'ha-sb-quota-empty';
      empty.textContent = this.t('sidebar.quota.syncHint');
      quotaCard.appendChild(empty);
    } else {
      const grid = document.createElement('div');
      grid.className = 'ha-sb-quota-grid';
      const weekShort =
        this.config.locale === 'zh-CN'
          ? '周'
          : this.config.locale === 'zh-TW'
            ? '週'
            : this.config.locale === 'ja-JP'
              ? '週'
              : this.config.locale === 'ko-KR'
                ? '주'
                : '7d';

      const shared = groups.find((g) => isSharedQuotaGroup(g.displayName));
      const buildCell = (kind: 'gemini' | 'claude-gpt' | 'shared') => {
        const snapGroup = (kind === 'shared' ? shared : groups.find((g) => g.id === kind)) ?? null;
        const mwGroup = snapGroup
          ? {
              id: snapGroup.id,
              displayName: snapGroup.displayName || '',
              fiveHour: snapGroup.fiveHour
                ? { pctLeft: snapGroup.fiveHour.pctLeft, resetAtMs: snapGroup.fiveHour.resetAtMs ?? null }
                : null,
              weekly: snapGroup.weekly
                ? { pctLeft: snapGroup.weekly.pctLeft, resetAtMs: snapGroup.weekly.resetAtMs ?? null }
                : null,
            }
          : null;

        const cell = document.createElement('div');
        cell.className = 'ha-sb-quota-cell';

        const ring = createSingleQuotaRing(kind, mwGroup, {
          size: 26,
          locale: this.config.locale,
        });
        cell.appendChild(ring);

        const nums = document.createElement('div');
        nums.className = 'ha-sb-quota-nums';

        const addNumRow = (lblText: string, limit: QuotaLimitItem | null) => {
          const r = document.createElement('div');
          r.className = 'ha-sb-quota-num-row';
          const lbl = document.createElement('span');
          lbl.className = 'ha-sb-quota-num-lbl';
          lbl.textContent = lblText;
          const pct = document.createElement('span');
          pct.className = 'ha-sb-quota-num-pct';
          if (limit) {
            pct.dataset.level = limit.pctLeft > 40 ? 'ok' : limit.pctLeft > 15 ? 'warn' : 'danger';
            pct.textContent = `${limit.pctLeft}%`;
          } else {
            pct.style.opacity = '0.36';
            pct.textContent = '—';
          }
          r.append(lbl, pct);
          nums.appendChild(r);
        };

        addNumRow('5h', snapGroup?.fiveHour ?? null);
        addNumRow(weekShort, snapGroup?.weekly ?? null);

        cell.appendChild(nums);
        return cell;
      };

      if (shared) {
        grid.style.gridTemplateColumns = '1fr';
        grid.append(buildCell('shared'));
      } else {
        grid.append(buildCell('gemini'), buildCell('claude-gpt'));
      }
      quotaCard.appendChild(grid);
    }

    // 2. Real-time Account Info + Native Settings Proxy Bar
    const accountBar = document.createElement('div');
    accountBar.className = 'ha-sb-account-bar';

    const accountBtn = document.createElement('button');
    accountBtn.type = 'button';
    accountBtn.className = 'ha-sb-account-btn';
    bindNativeTooltip(accountBtn, this.t('sidebar.account.manage'));
    accountBtn.addEventListener('click', () => {
      const liveGroups = (this.quotaCache?.groups ?? []).map((g) => ({
        id: g.id,
        displayName: g.displayName || '',
        fiveHour: g.fiveHour ? { pctLeft: g.fiveHour.pctLeft, resetAtMs: g.fiveHour.resetAtMs ?? null } : null,
        weekly: g.weekly ? { pctLeft: g.weekly.pctLeft, resetAtMs: g.weekly.resetAtMs ?? null } : null,
      }));
      this.accountPanel.toggle(
        accountBtn,
        this.accountCache
          ? { ...this.accountCache, quotaGroups: liveGroups, locale: this.config.locale }
          : null,
      );
    });

    const avatar = document.createElement('span');
    avatar.className = 'ha-sb-avatar';
    const displayName =
      this.accountCache?.name ||
      this.accountCache?.email?.split('@')[0] ||
      this.t('sidebar.account.defaultName');

    if (this.accountCache?.avatarUrl) {
      const img = document.createElement('img');
      img.src = this.accountCache.avatarUrl;
      img.alt = displayName;
      img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => {
        avatar.textContent = displayName.slice(0, 1).toUpperCase();
      });
      avatar.appendChild(img);
    } else {
      avatar.textContent = displayName.slice(0, 1).toUpperCase();
    }

    const meta = document.createElement('span');
    meta.className = 'ha-sb-account-meta';

    const nameRow = document.createElement('span');
    nameRow.className = 'ha-sb-account-name-row';
    const nameSpan = document.createElement('span');
    nameSpan.className = 'ha-sb-account-name';
    nameSpan.textContent = displayName;
    nameRow.appendChild(nameSpan);

    if (this.accountCache?.plan) {
      const planPill = document.createElement('span');
      planPill.className = 'ha-sb-plan-pill';
      planPill.dataset.plan = this.accountCache.plan.trim().toLowerCase();
      planPill.textContent = this.accountCache.plan;
      nameRow.appendChild(planPill);
    }
    meta.appendChild(nameRow);

    if (this.accountCache?.email && this.accountCache.email !== displayName) {
      const emailSpan = document.createElement('span');
      emailSpan.className = 'ha-sb-account-email';
      emailSpan.textContent = this.accountCache.email;
      meta.appendChild(emailSpan);
    }

    accountBtn.append(avatar, meta);

    const settingsBtn = document.createElement('button');
    settingsBtn.type = 'button';
    settingsBtn.className = 'ha-sb-settings-btn';
    settingsBtn.setAttribute('aria-label', this.t('sidebar.account.settings'));
    bindNativeTooltip(settingsBtn);
    settingsBtn.addEventListener('click', () => this.openSettings());

    const gearSvg = document.createElementNS(svgNS, 'svg');
    gearSvg.setAttribute('width', '15');
    gearSvg.setAttribute('height', '15');
    gearSvg.setAttribute('viewBox', '0 0 24 24');
    gearSvg.setAttribute('fill', 'none');
    gearSvg.setAttribute('stroke', 'currentColor');
    gearSvg.setAttribute('stroke-width', '1.9');
    gearSvg.setAttribute('stroke-linecap', 'round');
    gearSvg.setAttribute('stroke-linejoin', 'round');
    gearSvg.setAttribute('aria-hidden', 'true');
    const gearPath = document.createElementNS(svgNS, 'path');
    gearPath.setAttribute(
      'd',
      'M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z',
    );
    const gearCircle = document.createElementNS(svgNS, 'circle');
    gearCircle.setAttribute('cx', '12');
    gearCircle.setAttribute('cy', '12');
    gearCircle.setAttribute('r', '3');
    gearSvg.append(gearPath, gearCircle);
    settingsBtn.appendChild(gearSvg);

    accountBar.append(accountBtn, settingsBtn);
    container.append(quotaCard, accountBar);
    this.accountPanel.sync(accountBtn);
  }
}
