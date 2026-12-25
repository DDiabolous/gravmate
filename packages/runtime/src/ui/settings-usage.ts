import { nativeAnchors } from '../i18n/native-catalog.ts';
import { SETTINGS_DIALOG_SELECTOR, touchesDialog } from './settings-dialog.ts';
import { getLocaleBundle } from '../locales/index.ts';
import { formatPluginText, resolvePluginLocale, type PluginUiKey } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import { isSettingsColumn } from './appearance-settings-dom.ts';
import { bindNativeTooltip } from './native-tooltip.ts';
import {
  formatTokenCount,
  formatUsd,
  type GlobalModelStats,
  type GlobalUsageDayBucket,
  type GlobalUsageHourBucket,
  type GlobalUsagePayload,
} from './context-usage-parser.ts';

const SECTION_ID = 'ha-settings-usage-section';
const STYLE_ID = 'ha-settings-usage-style';
const IPC_CHANNEL = 'gravmate:get-global-usage';

const MODELS_PAGE_SUBTITLES = [
  'Manage your model quota and credits.',
  'Manage your plan, model quota, and credits.',
  'Manage your plan, model quota, and AI credits.',
  '管理模型配额和积分。',
  '管理您的方案、模型配额和 AI 点数。',
  '管理方案、模型配額和點數。',
  '管理您的方案、模型配額和 AI 點數。',
  'プラン、モデルの割り当て、クレジットを管理します。',
  'プラン、モデルの利用枠、AI クレジットを管理します。',
  '요금제, 모델 할당량 및 크레딧을 관리하세요.',
  '요금제, 모델 할당량 및 AI 크레딧을 관리합니다.',
];

const QUOTA_HEADINGS = [
  'Model Quota', '模型配额', 'Gemini Models', 'Gemini 模型', 'Claude and GPT models', 'Claude 和 GPT 模型',
  'No quota information available.',
];
const QUOTA_SECTION_SELECTOR = '[data-testid="models-quota-section"]';
const MODELS_CONTENT_HEADINGS = ['Plan', 'Model Credits'];
const PAGE_BOUNDARY_SELECTOR = '[role="tabpanel"], [role="menu"], [role="tooltip"], [popover], [data-state][data-side]';
const TEXT_SELECTOR = 'h1, h2, h3, h4, [role="heading"], p, div, span';
const LAYOUT_ATTR = 'data-ha-usage-layout';
const ORDER_ATTR = 'data-ha-usage-order';
const LAYOUT_GAP_VAR = '--ha-usage-layout-gap';

/** Anchor texts for the current locale, so the panel mounts under any translated UI. */
function withLocaleTexts(config: RuntimeConfig, keys: readonly string[]): Set<string> {
  const texts = nativeAnchors(keys);
  const bundle = getLocaleBundle(config.locale);
  if (bundle) {
    for (const key of keys) {
      const translated = bundle.exact[key];
      if (translated) texts.add(translated);
    }
  }
  return texts;
}

const RANGES: Array<{ days: number; labelKey: PluginUiKey }> = [
  { days: 1, labelKey: 'usage.range.today' },
  { days: 7, labelKey: 'usage.range.7d' },
  { days: 30, labelKey: 'usage.range.30d' },
  { days: 0, labelKey: 'usage.range.all' },
];

const SECTION_CSS = `
[${LAYOUT_ATTR}="block"] {
  display: flex !important;
  flex-direction: column !important;
  row-gap: var(${LAYOUT_GAP_VAR}, 24px) !important;
}
[${LAYOUT_ATTR}="block"] > * {
  margin-top: 0 !important;
  margin-bottom: 0 !important;
}
[${LAYOUT_ATTR}] > [${ORDER_ATTR}="header"] { order: -3 !important; }
[${LAYOUT_ATTR}] > #${SECTION_ID} { order: -2 !important; }
[${LAYOUT_ATTR}] > [${ORDER_ATTR}="quota"] { order: -1 !important; }
#${SECTION_ID} {
  margin-top: 0;
  margin-bottom: 0;
  font-family: inherit;
  color: inherit;
  box-sizing: border-box;
  font-variant-numeric: tabular-nums;
}
#${SECTION_ID} .ha-usage-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}
#${SECTION_ID} .ha-usage-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
  margin: 0;
}
#${SECTION_ID} .ha-usage-controls {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
#${SECTION_ID} .ha-usage-seg {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  border-radius: 9999px;
  background: color-mix(in srgb, currentColor 6%, transparent);
}
#${SECTION_ID} .ha-usage-seg-btn {
  appearance: none;
  border: 0;
  outline: none;
  padding: 3px 9px;
  border-radius: 9999px;
  background: transparent;
  color: color-mix(in srgb, currentColor 65%, transparent);
  font-family: inherit;
  font-size: 12px;
  font-weight: 400;
  line-height: 1.3;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
#${SECTION_ID} .ha-usage-seg-btn:hover {
  color: inherit;
}
#${SECTION_ID} .ha-usage-seg-btn[aria-pressed="true"] {
  background: color-mix(in srgb, currentColor 11%, transparent);
  color: inherit;
  font-weight: 500;
}
#${SECTION_ID} .ha-usage-refresh {
  appearance: none;
  border: 0;
  outline: none;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 9999px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: color-mix(in srgb, currentColor 60%, transparent);
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease;
}
#${SECTION_ID} .ha-usage-refresh:hover {
  background: color-mix(in srgb, currentColor 8%, transparent);
  color: inherit;
}
#${SECTION_ID} .ha-usage-card {
  border: 1px solid color-mix(in srgb, currentColor 10%, transparent);
  border-radius: 12px;
  overflow: visible;
  box-sizing: border-box;
}
#${SECTION_ID} .ha-usage-kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  padding: 14px 16px;
}
@media (max-width: 640px) {
  #${SECTION_ID} .ha-usage-kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
#${SECTION_ID} .ha-usage-kpi {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
#${SECTION_ID} .ha-usage-kpi-label {
  font-size: 12px;
  opacity: 0.58;
}
#${SECTION_ID} .ha-usage-kpi-val {
  font-size: 18px;
  font-weight: 600;
  line-height: 1.25;
  letter-spacing: -0.01em;
}
#${SECTION_ID} .ha-usage-kpi-sub {
  font-size: 11.5px;
  opacity: 0.56;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${SECTION_ID} .ha-usage-kpi-sub[data-warn="true"] {
  color: #d97706;
  opacity: 0.95;
}
#${SECTION_ID} .ha-usage-heatmap {
  position: relative;
  border-top: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  padding: 13px 16px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
#${SECTION_ID} .ha-hm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}
#${SECTION_ID} .ha-hm-meta {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
#${SECTION_ID} .ha-hm-title {
  font-size: 12.5px;
  font-weight: 500;
  opacity: 0.86;
}
#${SECTION_ID} .ha-hm-pill {
  font-size: 11px;
  line-height: 1.3;
  padding: 2px 7px;
  border-radius: 9999px;
  background: color-mix(in srgb, currentColor 6%, transparent);
  opacity: 0.75;
}
#${SECTION_ID} .ha-hm-legend {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  opacity: 0.6;
}
#${SECTION_ID} .ha-hm-swatch {
  width: 10px;
  height: 10px;
  border-radius: 2.5px;
  display: inline-block;
}
#${SECTION_ID} .ha-hm-body {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  column-gap: 6px;
  row-gap: 4px;
  align-items: center;
}
#${SECTION_ID} .ha-hm-months {
  grid-column: 2;
  display: grid;
  grid-template-columns: repeat(26, minmax(0, 1fr));
  gap: 3px;
  font-size: 10.5px;
  line-height: 1.2;
  opacity: 0.54;
  min-height: 13px;
}
#${SECTION_ID} .ha-hm-month-label {
  white-space: nowrap;
  overflow: visible;
}
#${SECTION_ID} .ha-hm-weekdays {
  grid-column: 1;
  display: grid;
  grid-template-rows: repeat(7, minmax(0, 1fr));
  gap: 3px;
  align-self: stretch;
  font-size: 10px;
  line-height: 1;
  opacity: 0.5;
  text-align: right;
}
#${SECTION_ID} .ha-hm-weekday {
  display: flex;
  align-items: center;
  justify-content: flex-end;
}
#${SECTION_ID} .ha-hm-grid {
  grid-column: 2;
  display: grid;
  grid-template-columns: repeat(26, minmax(0, 1fr));
  grid-template-rows: repeat(7, minmax(0, 1fr));
  grid-auto-flow: column;
  gap: 3px;
}
#${SECTION_ID} .ha-hm-cell {
  aspect-ratio: 1 / 1;
  border-radius: 3px;
  background: color-mix(in srgb, currentColor 6%, transparent);
  transition: transform 0.12s ease, opacity 0.15s ease, box-shadow 0.12s ease;
  cursor: pointer;
  position: relative;
}
#${SECTION_ID} .ha-hm-cell[data-future="true"] {
  visibility: hidden;
  pointer-events: none;
}
#${SECTION_ID} .ha-hm-cell[data-outside="true"] {
  opacity: 0.42;
}
#${SECTION_ID} .ha-hm-cell[data-today="true"],
#${SECTION_ID} .ha-hm-hour[data-now="true"] {
  box-shadow: inset 0 0 0 1.25px color-mix(in srgb, currentColor 42%, transparent);
}
#${SECTION_ID} .ha-hm-cell:hover,
#${SECTION_ID} .ha-hm-hour:hover {
  opacity: 1 !important;
  transform: scale(1.16);
  z-index: 3;
}
#${SECTION_ID} .ha-hm-swatch[data-level="0"],
#${SECTION_ID} .ha-hm-cell[data-level="0"],
#${SECTION_ID} .ha-hm-hour[data-level="0"] {
  background: color-mix(in srgb, currentColor 6%, transparent);
}
#${SECTION_ID} .ha-hm-swatch[data-level="1"],
#${SECTION_ID} .ha-hm-cell[data-level="1"],
#${SECTION_ID} .ha-hm-hour[data-level="1"] {
  background: rgba(16, 185, 129, 0.24);
}
#${SECTION_ID} .ha-hm-swatch[data-level="2"],
#${SECTION_ID} .ha-hm-cell[data-level="2"],
#${SECTION_ID} .ha-hm-hour[data-level="2"] {
  background: rgba(16, 185, 129, 0.48);
}
#${SECTION_ID} .ha-hm-swatch[data-level="3"],
#${SECTION_ID} .ha-hm-cell[data-level="3"],
#${SECTION_ID} .ha-hm-hour[data-level="3"] {
  background: rgba(16, 185, 129, 0.74);
}
#${SECTION_ID} .ha-hm-swatch[data-level="4"],
#${SECTION_ID} .ha-hm-cell[data-level="4"],
#${SECTION_ID} .ha-hm-hour[data-level="4"] {
  background: #059669;
}
#${SECTION_ID} .ha-hm-hourly {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
#${SECTION_ID} .ha-hm-hour-strip {
  display: grid;
  grid-template-columns: repeat(24, minmax(0, 1fr));
  gap: 3px;
}
#${SECTION_ID} .ha-hm-hour {
  height: 24px;
  border-radius: 4px;
  background: color-mix(in srgb, currentColor 6%, transparent);
  transition: transform 0.12s ease, opacity 0.15s ease;
  cursor: pointer;
}
#${SECTION_ID} .ha-hm-hour-axis {
  display: flex;
  justify-content: space-between;
  font-size: 10.5px;
  opacity: 0.5;
  padding: 0 1px;
}
#${SECTION_ID} .ha-hm-tip {
  position: absolute;
  pointer-events: none;
  z-index: 20;
  padding: 6px 9px;
  border-radius: 8px;
  font-size: 11.5px;
  line-height: 1.35;
  white-space: nowrap;
  background: rgba(24, 24, 27, 0.94);
  color: #f4f4f5;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.22);
  opacity: 0;
  transform: translateY(2px);
  transition: opacity 0.12s ease, transform 0.12s ease;
}
#${SECTION_ID} .ha-hm-tip[data-visible="true"] {
  opacity: 1;
  transform: translateY(0);
}
#${SECTION_ID} .ha-hm-tip-date {
  font-weight: 600;
  margin-bottom: 1px;
}
#${SECTION_ID} .ha-hm-tip-stat {
  opacity: 0.85;
}
#${SECTION_ID} .ha-usage-models {
  border-top: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  display: flex;
  flex-direction: column;
}
#${SECTION_ID} .ha-models-head {
  padding: 13px 16px 12px;
  display: flex;
  flex-direction: column;
  gap: 9px;
}
#${SECTION_ID} .ha-models-head-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
#${SECTION_ID} .ha-models-stack {
  display: flex;
  align-items: stretch;
  gap: 2px;
  width: 100%;
  height: 9px;
  border-radius: 9999px;
  overflow: hidden;
  background: color-mix(in srgb, currentColor 6%, transparent);
}
#${SECTION_ID} .ha-models-seg {
  height: 100%;
  min-width: 4px;
  border-radius: 2px;
  cursor: pointer;
  transition: opacity 0.16s ease, filter 0.16s ease;
}
#${SECTION_ID} .ha-models-seg:first-child {
  border-top-left-radius: 9999px;
  border-bottom-left-radius: 9999px;
}
#${SECTION_ID} .ha-models-seg:last-child {
  border-top-right-radius: 9999px;
  border-bottom-right-radius: 9999px;
}
#${SECTION_ID} .ha-usage-models[data-hover-idx] .ha-models-seg {
  opacity: 0.34;
}
#${SECTION_ID} .ha-usage-models[data-hover-idx] .ha-models-seg[data-active="true"] {
  opacity: 1;
  filter: brightness(1.08);
}
#${SECTION_ID} .ha-models-list {
  display: flex;
  flex-direction: column;
  padding: 0 8px 8px;
  gap: 2px;
}
#${SECTION_ID} .ha-usage-model-row {
  position: relative;
  overflow: hidden;
  border-radius: 8px;
  padding: 8px 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  transition: background 0.15s ease, opacity 0.15s ease;
  cursor: default;
}
#${SECTION_ID} .ha-usage-models[data-hover-idx] .ha-usage-model-row {
  opacity: 0.56;
}
#${SECTION_ID} .ha-usage-models[data-hover-idx] .ha-usage-model-row[data-active="true"] {
  opacity: 1;
}
#${SECTION_ID} .ha-model-wash {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: 8px;
  pointer-events: none;
  opacity: 0.08;
  transition: opacity 0.16s ease;
}
#${SECTION_ID} .ha-usage-model-row[data-active="true"] .ha-model-wash {
  opacity: 0.15;
}
#${SECTION_ID} .ha-usage-model-left {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
}
#${SECTION_ID} .ha-usage-model-dot {
  width: 8px;
  height: 8px;
  border-radius: 9999px;
  flex-shrink: 0;
}
#${SECTION_ID} .ha-usage-model-name {
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
#${SECTION_ID} .ha-usage-model-share {
  font-size: 11px;
  line-height: 1.25;
  padding: 1.5px 6px;
  border-radius: 9999px;
  background: color-mix(in srgb, currentColor 6%, transparent);
  opacity: 0.72;
  flex-shrink: 0;
}
#${SECTION_ID} .ha-usage-model-right {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  font-size: 12px;
}
#${SECTION_ID} .ha-usage-model-meta {
  opacity: 0.62;
  white-space: nowrap;
}
#${SECTION_ID} .ha-usage-model-cache {
  font-size: 11px;
  line-height: 1.25;
  padding: 1.5px 6px;
  border-radius: 9999px;
  white-space: nowrap;
  background: color-mix(in srgb, currentColor 6%, transparent);
  opacity: 0.78;
}
#${SECTION_ID} .ha-usage-model-cache[data-tier="high"] {
  background: rgba(16, 185, 129, 0.13);
  color: #059669;
  opacity: 1;
}
#${SECTION_ID} .ha-usage-model-cache[data-tier="low"] {
  background: rgba(217, 119, 6, 0.13);
  color: #d97706;
  opacity: 1;
}
#${SECTION_ID} .ha-usage-model-cost {
  font-weight: 600;
  min-width: 48px;
  text-align: right;
  white-space: nowrap;
}
@media (max-width: 640px) {
  #${SECTION_ID} .ha-usage-model-row {
    flex-direction: column;
    align-items: flex-start;
    gap: 5px;
  }
  #${SECTION_ID} .ha-usage-model-right {
    width: 100%;
    justify-content: space-between;
  }
}
#${SECTION_ID} .ha-usage-empty {
  padding: 20px 16px;
  text-align: center;
  font-size: 13px;
  opacity: 0.56;
}
`;

type IpcInvokeFn = (channel: string, ...args: unknown[]) => Promise<unknown>;

function getIpcInvoke(): IpcInvokeFn | null {
  const fn = (globalThis as unknown as { __GRAVMATE_IPC_INVOKE__?: unknown }).__GRAVMATE_IPC_INVOKE__;
  return typeof fn === 'function' ? (fn as IpcInvokeFn) : null;
}

export class SettingsUsageInjector {
  private config: RuntimeConfig;
  private observer: MutationObserver | null = null;
  private rafScheduled = false;
  private section: HTMLElement | null = null;
  private layoutContainer: HTMLElement | null = null;
  private refreshScope: HTMLElement | null = null;
  private orderedChildren = new Map<HTMLElement, 'header' | 'quota'>();
  private rangeDays = 7;
  private payload: GlobalUsagePayload | null = null;
  private loading = false;
  private lastLoadedRange = -1;
  private lastLoadedAt = 0;

  constructor(initialConfig: RuntimeConfig) {
    this.config = { ...initialConfig };
  }

  public start(): void {
    this.ensureStyle();
    this.observer = new MutationObserver(records => {
      if (records.some(touchesDialog)) this.scheduleSync();
    });
    this.observeBody();
    document.addEventListener('click', this.handleUnifiedRefreshClick, { passive: true, capture: true });
    this.scheduleSync();
    // Pre-warm default 7-day usage payload in the background so opening Models & Usage renders full data on frame 0
    setTimeout(() => {
      if (!this.payload && !this.loading) {
        void this.loadUsage(false);
      }
    }, 1200);
  }

  public syncConfig(config: RuntimeConfig): void {
    this.config = { ...config };
    if (this.section?.isConnected) {
      this.renderSection(this.section);
    }
  }

  private observeBody(): void {
    if (!this.observer || !document.body) return;
    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributeOldValue: true,
      attributeFilter: ['hidden', 'aria-hidden', 'open', 'role', 'aria-modal'],
    });
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = SECTION_CSS;
    (document.head ?? document.documentElement).appendChild(style);
  }

  private scheduleSync(): void {
    // Coalesce all DOM mutations within the current frame into a single pre-paint rAF pass.
    // Unlike a fixed 150ms throttle, this never misses a fast General -> Models tab jump.
    if (this.rafScheduled) return;
    this.rafScheduled = true;
    const run = () => {
      this.rafScheduled = false;
      this.syncSafely();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      queueMicrotask(run);
    }
  }

  private syncSafely(): void {
    this.observer?.disconnect();
    try {
      this.ensureMounted();
    } catch {
      // Never disturb host Settings UI
    } finally {
      this.observeBody();
    }
  }

  private findModelsPageAnchors(): {
    container: HTMLElement;
    refreshScope: HTMLElement;
    headerChild: HTMLElement | null;
    quotaChildren: Set<HTMLElement>;
  } | null {
    const subtitles = withLocaleTexts(this.config, MODELS_PAGE_SUBTITLES);
    const quotaHeadings = withLocaleTexts(this.config, QUOTA_HEADINGS);
    const contentHeadings = withLocaleTexts(this.config, MODELS_CONTENT_HEADINGS);

    for (const dialog of document.querySelectorAll<HTMLElement>(SETTINGS_DIALOG_SELECTOR)) {
      const matches = (el: HTMLElement, texts: Set<string>): boolean =>
        el.childElementCount === 0 &&
        texts.has(el.textContent?.trim() ?? '') &&
        el.closest(SETTINGS_DIALOG_SELECTOR) === dialog &&
        !el.closest('[hidden], [aria-hidden="true"], [data-ha-ignore]') &&
        el.checkVisibility({ visibilityProperty: true });

      for (const subtitle of dialog.querySelectorAll<HTMLElement>(TEXT_SELECTOR)) {
        // The subtitle identifies the actual settings page. Quota headings also appear in the composer.
        if (!matches(subtitle, subtitles)) continue;
        const page = subtitle.closest(PAGE_BOUNDARY_SELECTOR);
        if (page && (!page.matches('[role="tabpanel"]') || !dialog.contains(page))) continue;

        for (
          let headerChild = subtitle;
          headerChild.parentElement && headerChild.parentElement !== dialog;
          headerChild = headerChild.parentElement
        ) {
          const container = headerChild.parentElement;
          if (page && !page.contains(container)) break;
          if (!isSettingsColumn(container)) continue;

          // The native content column has its own spacing, separate from the page header.
          const nativeQuota = Array.from(container.querySelectorAll<HTMLElement>(QUOTA_SECTION_SELECTOR)).find((el) =>
            el.closest(PAGE_BOUNDARY_SELECTOR) === page &&
            el.closest(SETTINGS_DIALOG_SELECTOR) === dialog &&
            !el.closest('[hidden], [aria-hidden="true"], [data-ha-ignore]') &&
            el.checkVisibility({ visibilityProperty: true }),
          );
          if (nativeQuota) {
            // Antigravity 2.39+ wraps [data-testid="models-quota-section"] in a single-child
            // `<div class="w-full">` wrapper inside the content column. Walk up past any
            // single-child wrappers so Usage Stats & Model Quota pin to the top of the column.
            let quotaChild: HTMLElement = nativeQuota;
            while (quotaChild.parentElement && quotaChild.parentElement !== container) {
              const parent = quotaChild.parentElement;
              const nativeChildCount = Array.from(parent.children).filter(
                (child) => child instanceof HTMLElement && child.id !== SECTION_ID,
              ).length;
              if (nativeChildCount > 1 && isSettingsColumn(parent)) break;
              quotaChild = parent;
            }
            const nativeContent = quotaChild.parentElement;
            if (nativeContent && isSettingsColumn(nativeContent)) {
              return {
                container: nativeContent,
                refreshScope: container,
                headerChild: nativeContent === container ? headerChild : null,
                quotaChildren: new Set([quotaChild]),
              };
            }
          }

          const findQuotaChildren = (column: HTMLElement, excluded: HTMLElement | null): Set<HTMLElement> => {
            const quotaChildren = new Set<HTMLElement>();
            for (const child of column.children) {
              if (!(child instanceof HTMLElement) || child === excluded) continue;
              const labels = [child, ...child.querySelectorAll<HTMLElement>(TEXT_SELECTOR)];
              const hasQuotaHeading = labels.some((el) =>
                el.closest(PAGE_BOUNDARY_SELECTOR) === page && matches(el, quotaHeadings),
              );
              if (hasQuotaHeading) quotaChildren.add(child);
            }
            return quotaChildren;
          };
          const quotaChildren = findQuotaChildren(container, headerChild);
          // Older layouts and accounts with a single quota section may lack the native marker.
          const [column, otherQuotaChild] = quotaChildren;
          if (column && !otherQuotaChild) {
            const hasOtherSection = Array.from(column.querySelectorAll<HTMLElement>(TEXT_SELECTOR)).some((el) =>
              el.closest(PAGE_BOUNDARY_SELECTOR) === page && matches(el, contentHeadings),
            );
            if (hasOtherSection && isSettingsColumn(column)) {
              const nested = findQuotaChildren(column, null);
              if (nested.size > 0) {
                return { container: column, refreshScope: container, headerChild: null, quotaChildren: nested };
              }
            }
          }
          if (quotaChildren.size > 0) return { container, refreshScope: container, headerChild, quotaChildren };
        }
      }

      // Language-agnostic fallback for Antigravity 2.43+ when localized subtitles
      // don't match known hardcoded strings.
      const nativeQuota = Array.from(dialog.querySelectorAll<HTMLElement>(QUOTA_SECTION_SELECTOR)).find((el) =>
        el.closest(SETTINGS_DIALOG_SELECTOR) === dialog &&
        !el.closest('[hidden], [aria-hidden="true"], [data-ha-ignore]') &&
        el.checkVisibility({ visibilityProperty: true }),
      );
      if (nativeQuota) {
        const page = nativeQuota.closest(PAGE_BOUNDARY_SELECTOR);
        if (page && (!page.matches('[role="tabpanel"]') || !dialog.contains(page))) continue;
        let quotaChild: HTMLElement = nativeQuota;
        while (
          quotaChild.parentElement &&
          quotaChild.parentElement !== dialog &&
          (!page || page.contains(quotaChild.parentElement))
        ) {
          const parent = quotaChild.parentElement;
          const nativeChildCount = Array.from(parent.children).filter(
            (child) => child instanceof HTMLElement && child.id !== SECTION_ID,
          ).length;
          if (nativeChildCount > 1 && isSettingsColumn(parent)) break;
          quotaChild = parent;
        }
        const nativeContent = quotaChild.parentElement;
        if (nativeContent && isSettingsColumn(nativeContent)) {
          const refreshScope =
            nativeContent.parentElement &&
            nativeContent.parentElement !== dialog &&
            (!page || page.contains(nativeContent.parentElement)) &&
            isSettingsColumn(nativeContent.parentElement)
              ? nativeContent.parentElement
              : nativeContent;
          return {
            container: nativeContent,
            refreshScope,
            headerChild: null,
            quotaChildren: new Set([quotaChild]),
          };
        }
      }
    }
    return null;
  }

  private applyModelsPageOrder(
    container: HTMLElement,
    headerChild: HTMLElement | null,
    quotaChildren: Set<HTMLElement>,
  ): void {
    if (this.layoutContainer !== container) {
      const cs = getComputedStyle(container);
      const isBlock = !cs.display.includes('flex') && !cs.display.includes('grid');
      if (isBlock) {
        const margins = Array.from(container.children).slice(1);
        const gapPx = margins
          .map((child) => Number.parseFloat(getComputedStyle(child).marginTop))
          .find((margin) => Number.isFinite(margin) && margin >= 8) ?? 24;
        container.style.setProperty(LAYOUT_GAP_VAR, `${gapPx}px`);
      }
      container.setAttribute(LAYOUT_ATTR, isBlock ? 'block' : 'native');
      this.layoutContainer = container;
    }

    const order = new Map<HTMLElement, 'header' | 'quota'>();
    if (headerChild) order.set(headerChild, 'header');
    for (const child of quotaChildren) order.set(child, 'quota');
    for (const child of this.orderedChildren.keys()) {
      if (!order.has(child)) child.removeAttribute(ORDER_ATTR);
    }
    for (const [child, position] of order) {
      if (this.orderedChildren.get(child) !== position) child.setAttribute(ORDER_ATTR, position);
    }
    this.orderedChildren = order;
  }

  private clearModelsPageOrder(): void {
    this.layoutContainer?.removeAttribute(LAYOUT_ATTR);
    this.layoutContainer?.style.removeProperty(LAYOUT_GAP_VAR);
    this.layoutContainer = null;
    for (const child of this.orderedChildren.keys()) child.removeAttribute(ORDER_ATTR);
    this.orderedChildren.clear();
  }

  private ensureMounted(): void {
    const found = this.findModelsPageAnchors();

    if (!found || found.container !== this.layoutContainer) {
      this.clearModelsPageOrder();
    }
    if (!found) {
      this.refreshScope = null;
      this.section?.remove();
      this.section = null;
      return;
    }

    const { container, headerChild, quotaChildren } = found;
    this.refreshScope = found.refreshScope;
    this.applyModelsPageOrder(container, headerChild, quotaChildren);
    if (this.section?.parentElement === container) return;

    this.section?.remove();
    const section = document.createElement('section');
    section.id = SECTION_ID;
    section.setAttribute('data-ha-ignore', 'true');
    container.appendChild(section);
    this.section = section;

    this.renderSection(section);
    if (!this.payload || this.lastLoadedRange !== this.rangeDays) {
      void this.loadUsage(false);
    } else if (Date.now() - this.lastLoadedAt > 30_000) {
      void this.loadUsage(true);
    }
  }

  private async loadUsage(force: boolean): Promise<void> {
    if (this.loading) return;
    if (!force && this.payload && this.lastLoadedRange === this.rangeDays) return;

    const ipcInvoke = getIpcInvoke();
    if (!ipcInvoke) return;

    this.loading = true;
    const requestedRange = this.rangeDays;
    const section = this.section;
    if (section?.isConnected && !this.payload) {
      this.renderSection(section);
    }

    try {
      const res = (await ipcInvoke(IPC_CHANNEL, requestedRange)) as GlobalUsagePayload | null;
      if (this.rangeDays !== requestedRange) return;
      this.payload = res;
      this.lastLoadedRange = requestedRange;
      this.lastLoadedAt = Date.now();
    } catch {
      // Ignore IPC errors
    } finally {
      this.loading = false;
      const currentSection = this.section;
      if (currentSection?.isConnected) {
        this.observer?.disconnect();
        try {
          this.renderSection(currentSection);
        } finally {
          this.observeBody();
        }
      }
    }
  }

  private readonly handleUnifiedRefreshClick = (event: MouseEvent): void => {
    const section = this.section;
    if (!section || !section.isConnected) return;
    const target = event.target instanceof Element ? event.target : null;
    const btn = target?.closest('button');
    if (!btn || section.contains(btn)) return;
    if (!this.refreshScope?.contains(btn)) return;
    const label = `${btn.getAttribute('aria-label') ?? ''} ${btn.getAttribute('title') ?? ''} ${btn.textContent ?? ''}`;
    const isRefresh =
      /refresh|reload|刷新|重新加載|重新加载|更新|새로고침/i.test(label) ||
      (Boolean(btn.querySelector('svg')) && (btn.textContent?.trim() ?? '').length === 0);
    if (isRefresh) {
      void this.loadUsage(true);
    }
  };

  private t(key: PluginUiKey, params?: Record<string, string | number>): string {
    return formatPluginText(this.config, key, params);
  }

  private renderSection(section: HTMLElement): void {
    section.replaceChildren();

    const header = document.createElement('div');
    header.className = 'ha-usage-header';

    const title = document.createElement('h3');
    title.className = 'ha-usage-title';
    title.textContent = this.t('usage.title');

    const controls = document.createElement('div');
    controls.className = 'ha-usage-controls';

    const seg = document.createElement('div');
    seg.className = 'ha-usage-seg';
    for (const r of RANGES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ha-usage-seg-btn';
      btn.setAttribute('aria-pressed', String(this.rangeDays === r.days));
      btn.textContent = this.t(r.labelKey);
      btn.addEventListener('click', () => {
        if (this.rangeDays === r.days) return;
        this.rangeDays = r.days;
        this.renderSection(section);
        void this.loadUsage(true);
      });
      seg.appendChild(btn);
    }

    controls.append(seg);
    header.append(title, controls);

    const card = document.createElement('div');
    card.className = 'ha-usage-card';

    const data = this.payload;
    if (!data) {
      const empty = document.createElement('div');
      empty.className = 'ha-usage-empty';
      empty.textContent = this.loading ? this.t('usage.loading') : this.t('usage.noData');
      card.appendChild(empty);
      section.append(header, card);
      return;
    }

    const hasDaily = Array.isArray(data.daily) && data.daily.length > 0;
    const hasHourly = Array.isArray(data.hourly) && data.hourly.some((h) => h.requests > 0);

    if (data.totalRequests === 0 && !hasDaily && !hasHourly) {
      const empty = document.createElement('div');
      empty.className = 'ha-usage-empty';
      empty.textContent = this.t('usage.emptyPeriod');
      card.appendChild(empty);
      section.append(header, card);
      return;
    }

    const kpis = document.createElement('div');
    kpis.className = 'ha-usage-kpis';
    kpis.append(
      this.createKpi(
        this.t('usage.kpi.uncached'),
        `${formatTokenCount(data.uncachedTokens)}`,
        this.t('usage.kpi.totalTokens', { amount: formatTokenCount(data.totalTokens) }),
      ),
      this.createKpi(
        this.t('usage.kpi.requests'),
        data.totalRequests.toLocaleString('en-US'),
        this.t('usage.kpi.conversations', { count: data.conversationCount }),
      ),
      this.createKpi(
        this.t('usage.kpi.cacheHit'),
        `${data.cacheHitRate.toFixed(1)}%`,
        data.cacheDropCount > 0
          ? this.t('usage.kpi.cacheDrops', { count: data.cacheDropCount })
          : this.t('usage.kpi.reused', { amount: formatTokenCount(data.cacheReadTokens) }),
        data.cacheDropCount > 0,
      ),
      this.createKpi(
        this.t('usage.kpi.estCost'),
        formatUsd(data.totalCostUsd),
        data.avgTps !== null
          ? this.t('usage.kpi.avgSpeed', { tps: data.avgTps.toFixed(1) })
          : this.t('usage.kpi.apiEstimate'),
      ),
    );
    card.appendChild(kpis);

    const heatmap = this.createHeatmapSection(data);
    if (heatmap) {
      card.appendChild(heatmap);
    }

    if (data.models.length > 0) {
      card.appendChild(this.createModelsSection(data.models));
    } else if (data.totalRequests === 0) {
      const empty = document.createElement('div');
      empty.className = 'ha-usage-empty';
      empty.textContent = this.t('usage.emptyPeriod');
      card.appendChild(empty);
    }

    section.append(header, card);
  }

  private createHeatmapSection(data: GlobalUsagePayload): HTMLDivElement | null {
    const isToday = this.rangeDays === 1;
    if (isToday && Array.isArray(data.hourly) && data.hourly.length === 24) {
      return this.createHourlyHeatmap(data.hourly);
    }
    if (Array.isArray(data.daily)) {
      return this.createDailyHeatmap(data.daily, data.updatedAt || Date.now());
    }
    return null;
  }

  private computeThresholds(values: number[]): [number, number, number] {
    const nonZero = values.filter((v) => v > 0).sort((a, b) => a - b);
    if (nonZero.length === 0) return [1, 2, 3];
    if (nonZero.length >= 4) {
      return [
        nonZero[Math.floor(nonZero.length * 0.25)]!,
        nonZero[Math.floor(nonZero.length * 0.5)]!,
        nonZero[Math.floor(nonZero.length * 0.75)]!,
      ];
    }
    const max = nonZero[nonZero.length - 1]!;
    return [max * 0.25, max * 0.5, max * 0.75];
  }

  private heatLevel(value: number, thresholds: [number, number, number]): 0 | 1 | 2 | 3 | 4 {
    if (value <= 0) return 0;
    if (value <= thresholds[0]) return 1;
    if (value <= thresholds[1]) return 2;
    if (value <= thresholds[2]) return 3;
    return 4;
  }

  private createLegend(): HTMLDivElement {
    const legend = document.createElement('div');
    legend.className = 'ha-hm-legend';
    const less = document.createElement('span');
    less.textContent = this.t('usage.heatmap.less');
    legend.appendChild(less);
    for (let lv = 0; lv <= 4; lv++) {
      const sw = document.createElement('span');
      sw.className = 'ha-hm-swatch';
      sw.dataset.level = String(lv);
      legend.appendChild(sw);
    }
    const more = document.createElement('span');
    more.textContent = this.t('usage.heatmap.more');
    legend.appendChild(more);
    return legend;
  }

  private createTooltipHelper(wrap: HTMLDivElement): {
    show: (anchor: HTMLElement, title: string, detail: string) => void;
    hide: () => void;
  } {
    const tip = document.createElement('div');
    tip.className = 'ha-hm-tip';
    const tipDate = document.createElement('div');
    tipDate.className = 'ha-hm-tip-date';
    const tipStat = document.createElement('div');
    tipStat.className = 'ha-hm-tip-stat';
    tip.append(tipDate, tipStat);
    wrap.appendChild(tip);

    return {
      show: (anchor, title, detail) => {
        tipDate.textContent = title;
        tipStat.textContent = detail;
        tip.dataset.visible = 'true';
        const wrapRect = wrap.getBoundingClientRect();
        const cellRect = anchor.getBoundingClientRect();
        const tipW = tip.offsetWidth || 140;
        const tipH = tip.offsetHeight || 40;
        let left = cellRect.left - wrapRect.left + cellRect.width / 2 - tipW / 2;
        left = Math.max(8, Math.min(wrapRect.width - tipW - 8, left));
        let top = cellRect.top - wrapRect.top - tipH - 8;
        if (top < 4) {
          top = cellRect.bottom - wrapRect.top + 8;
        }
        tip.style.left = `${Math.round(left)}px`;
        tip.style.top = `${Math.round(top)}px`;
      },
      hide: () => {
        tip.dataset.visible = 'false';
      },
    };
  }

  private formatBucketDetail(
    requests: number,
    uncachedTokens: number,
    costUsd: number,
  ): string {
    if (requests <= 0) return this.t('usage.heatmap.emptyDay');
    const parts: string[] = [
      this.t('usage.model.reqs', { count: requests }),
      `${formatTokenCount(uncachedTokens)} token`,
    ];
    if (costUsd > 0) parts.push(formatUsd(costUsd));
    return parts.join(' · ');
  }

  private createDailyHeatmap(daily: GlobalUsageDayBucket[], nowMs: number): HTMLDivElement {
    const WEEKS = 26;
    const wrap = document.createElement('div');
    wrap.className = 'ha-usage-heatmap';

    const byDate = new Map<string, GlobalUsageDayBucket>();
    for (const d of daily) byDate.set(d.date, d);

    const today = new Date(nowMs);
    today.setHours(0, 0, 0, 0);
    const todayKey = this.toDateKey(today);
    const todayDow = (today.getDay() + 6) % 7; // Mon=0 .. Sun=6
    const start = new Date(today);
    start.setDate(start.getDate() - todayDow - (WEEKS - 1) * 7);

    const cells: Array<{
      date: Date;
      key: string;
      bucket: GlobalUsageDayBucket | null;
      isFuture: boolean;
      isToday: boolean;
      inRange: boolean;
      col: number;
    }> = [];

    for (let col = 0; col < WEEKS; col++) {
      for (let row = 0; row < 7; row++) {
        const d = new Date(start);
        d.setDate(start.getDate() + col * 7 + row);
        const key = this.toDateKey(d);
        const diffDays = Math.round((today.getTime() - d.getTime()) / 86_400_000);
        const isFuture = diffDays < 0;
        const inRange = this.rangeDays <= 0 || (diffDays >= 0 && diffDays < this.rangeDays);
        cells.push({
          date: d,
          key,
          bucket: byDate.get(key) ?? null,
          isFuture,
          isToday: key === todayKey,
          inRange,
          col,
        });
      }
    }

    const activeDays = cells.filter((c) => !c.isFuture && c.bucket && c.bucket.requests > 0).length;
    let streak = 0;
    const cursor = new Date(today);
    if (!byDate.get(todayKey)?.requests) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (byDate.get(this.toDateKey(cursor))?.requests) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }

    const header = document.createElement('div');
    header.className = 'ha-hm-header';
    const meta = document.createElement('div');
    meta.className = 'ha-hm-meta';
    const title = document.createElement('span');
    title.className = 'ha-hm-title';
    title.textContent = this.t('usage.heatmap.title');
    meta.appendChild(title);
    if (activeDays > 0) {
      const p1 = document.createElement('span');
      p1.className = 'ha-hm-pill';
      p1.textContent = this.t('usage.heatmap.activeDays', { count: activeDays });
      meta.appendChild(p1);
    }
    if (streak > 1) {
      const p2 = document.createElement('span');
      p2.className = 'ha-hm-pill';
      p2.textContent = this.t('usage.heatmap.streak', { count: streak });
      meta.appendChild(p2);
    }
    header.append(meta, this.createLegend());
    wrap.appendChild(header);

    const body = document.createElement('div');
    body.className = 'ha-hm-body';

    const locale = resolvePluginLocale(this.config);
    const monthFmt = new Intl.DateTimeFormat(locale, { month: 'short' });
    const monthsRow = document.createElement('div');
    monthsRow.className = 'ha-hm-months';
    let lastMonth = -1;
    let lastLabeledCol = -99;
    for (let col = 0; col < WEEKS; col++) {
      const colDate = cells[col * 7]!.date;
      const month = colDate.getMonth();
      const span = document.createElement('span');
      span.className = 'ha-hm-month-label';
      if (month !== lastMonth && col - lastLabeledCol >= 3) {
        span.textContent = monthFmt.format(colDate);
        lastLabeledCol = col;
      }
      lastMonth = month;
      monthsRow.appendChild(span);
    }

    const weekdaysCol = document.createElement('div');
    weekdaysCol.className = 'ha-hm-weekdays';
    const wdLabels = [
      this.t('usage.heatmap.mon'),
      '',
      this.t('usage.heatmap.wed'),
      '',
      this.t('usage.heatmap.fri'),
      '',
      '',
    ];
    for (const label of wdLabels) {
      const wd = document.createElement('span');
      wd.className = 'ha-hm-weekday';
      wd.textContent = label;
      weekdaysCol.appendChild(wd);
    }

    const thresholds = this.computeThresholds(
      cells.map((c) => (c.bucket ? c.bucket.uncachedTokens || c.bucket.requests : 0)),
    );
    const tooltip = this.createTooltipHelper(wrap);

    const grid = document.createElement('div');
    grid.className = 'ha-hm-grid';
    grid.addEventListener('mouseleave', () => tooltip.hide());

    for (const c of cells) {
      const cell = document.createElement('div');
      cell.className = 'ha-hm-cell';
      if (c.isFuture) {
        cell.dataset.future = 'true';
      } else {
        const val = c.bucket ? c.bucket.uncachedTokens || c.bucket.requests : 0;
        cell.dataset.level = String(this.heatLevel(val, thresholds));
        if (c.isToday) cell.dataset.today = 'true';
        if (!c.inRange) cell.dataset.outside = 'true';
        const detail = this.formatBucketDetail(
          c.bucket?.requests ?? 0,
          c.bucket?.uncachedTokens ?? 0,
          c.bucket?.costUsd ?? 0,
        );
        cell.addEventListener('mouseenter', () => tooltip.show(cell, c.key, detail));
      }
      grid.appendChild(cell);
    }

    body.append(monthsRow, weekdaysCol, grid);
    wrap.appendChild(body);
    return wrap;
  }

  private createHourlyHeatmap(hourly: GlobalUsageHourBucket[]): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'ha-usage-heatmap';

    let peak: GlobalUsageHourBucket | null = null;
    for (const h of hourly) {
      if (h.requests > 0 && (!peak || h.uncachedTokens > peak.uncachedTokens)) {
        peak = h;
      }
    }

    const header = document.createElement('div');
    header.className = 'ha-hm-header';
    const meta = document.createElement('div');
    meta.className = 'ha-hm-meta';
    const title = document.createElement('span');
    title.className = 'ha-hm-title';
    title.textContent = this.t('usage.heatmap.hourlyTitle');
    meta.appendChild(title);
    if (peak) {
      const pill = document.createElement('span');
      pill.className = 'ha-hm-pill';
      pill.textContent = this.t('usage.heatmap.peakHour', {
        hour: String(peak.hour).padStart(2, '0'),
      });
      meta.appendChild(pill);
    }
    header.append(meta, this.createLegend());
    wrap.appendChild(header);

    const thresholds = this.computeThresholds(
      hourly.map((h) => h.uncachedTokens || h.requests),
    );
    const tooltip = this.createTooltipHelper(wrap);
    const currentHour = new Date().getHours();

    const hourlyWrap = document.createElement('div');
    hourlyWrap.className = 'ha-hm-hourly';
    const strip = document.createElement('div');
    strip.className = 'ha-hm-hour-strip';
    strip.addEventListener('mouseleave', () => tooltip.hide());

    for (const h of hourly) {
      const tile = document.createElement('div');
      tile.className = 'ha-hm-hour';
      tile.dataset.level = String(this.heatLevel(h.uncachedTokens || h.requests, thresholds));
      if (h.hour === currentHour) tile.dataset.now = 'true';
      const hh = String(h.hour).padStart(2, '0');
      const label = `${hh}:00 – ${hh}:59`;
      const detail = this.formatBucketDetail(h.requests, h.uncachedTokens, h.costUsd);
      tile.addEventListener('mouseenter', () => tooltip.show(tile, label, detail));
      strip.appendChild(tile);
    }

    const axis = document.createElement('div');
    axis.className = 'ha-hm-hour-axis';
    for (const tick of ['00:00', '06:00', '12:00', '18:00', '23:00']) {
      const span = document.createElement('span');
      span.textContent = tick;
      axis.appendChild(span);
    }

    hourlyWrap.append(strip, axis);
    wrap.appendChild(hourlyWrap);
    return wrap;
  }

  private toDateKey(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  private assignModelColors(models: GlobalModelStats[]): string[] {
    const palettes: Record<string, string[]> = {
      gemini: ['#3b82f6', '#6366f1', '#0ea5e9', '#06b6d4', '#2563eb', '#38bdf8'],
      claude: ['#f59e0b', '#ea580c', '#d97706', '#fb923c'],
      gpt: ['#10b981', '#14b8a6', '#059669', '#34d399'],
      other: ['#8b5cf6', '#a855f7', '#ec4899', '#64748b'],
    };
    const counts: Record<string, number> = { gemini: 0, claude: 0, gpt: 0, other: 0 };
    return models.map((m) => {
      const family = /claude/i.test(m.modelName)
        ? 'claude'
        : /gpt|openai|\bo[134]\b/i.test(m.modelName)
          ? 'gpt'
          : /gemini/i.test(m.modelName)
            ? 'gemini'
            : 'other';
      const list = palettes[family]!;
      const idx = counts[family]!;
      counts[family] = idx + 1;
      return list[idx % list.length]!;
    });
  }

  private createModelsSection(allModels: GlobalModelStats[]): HTMLDivElement {
    const models = allModels.slice(0, 8);
    const totalWeight = Math.max(
      models.reduce((sum, m) => sum + (m.uncachedTokens || m.requests), 0),
      1,
    );
    const maxWeight = Math.max(...models.map((m) => m.uncachedTokens || m.requests), 1);
    const colors = this.assignModelColors(models);

    const wrap = document.createElement('div');
    wrap.className = 'ha-usage-models';

    const head = document.createElement('div');
    head.className = 'ha-models-head';

    const headTop = document.createElement('div');
    headTop.className = 'ha-models-head-top';
    const meta = document.createElement('div');
    meta.className = 'ha-hm-meta';
    const title = document.createElement('span');
    title.className = 'ha-hm-title';
    title.textContent = this.t('usage.models.title');
    const countPill = document.createElement('span');
    countPill.className = 'ha-hm-pill';
    countPill.textContent = this.t('usage.models.count', { count: allModels.length });
    meta.append(title, countPill);
    headTop.appendChild(meta);

    const stack = document.createElement('div');
    stack.className = 'ha-models-stack';

    const list = document.createElement('div');
    list.className = 'ha-models-list';

    const segs: HTMLDivElement[] = [];
    const rows: HTMLDivElement[] = [];

    const setActive = (idx: number | null) => {
      if (idx === null) {
        delete wrap.dataset.hoverIdx;
      } else {
        wrap.dataset.hoverIdx = String(idx);
      }
      for (let i = 0; i < segs.length; i++) {
        segs[i]!.dataset.active = String(idx === i);
        rows[i]!.dataset.active = String(idx === i);
      }
    };

    models.forEach((m, idx) => {
      const color = colors[idx]!;
      const weight = m.uncachedTokens || m.requests;
      const sharePct = (weight / totalWeight) * 100;
      const relPct = (weight / maxWeight) * 100;

      const seg = document.createElement('div');
      seg.className = 'ha-models-seg';
      seg.style.flex = `${Math.max(weight, totalWeight * 0.012)} 1 0%`;
      seg.style.background = color;
      bindNativeTooltip(seg, `${m.modelName} · ${sharePct.toFixed(1)}%`);
      seg.addEventListener('mouseenter', () => setActive(idx));
      seg.addEventListener('mouseleave', () => setActive(null));
      stack.appendChild(seg);
      segs.push(seg);

      const row = this.createModelRow(m, color, sharePct, relPct);
      row.addEventListener('mouseenter', () => setActive(idx));
      row.addEventListener('mouseleave', () => setActive(null));
      list.appendChild(row);
      rows.push(row);
    });

    head.append(headTop, stack);
    wrap.append(head, list);
    return wrap;
  }

  private createKpi(label: string, val: string, sub: string, warn = false): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'ha-usage-kpi';
    const l = document.createElement('div');
    l.className = 'ha-usage-kpi-label';
    l.textContent = label;
    const v = document.createElement('div');
    v.className = 'ha-usage-kpi-val';
    v.textContent = val;
    const s = document.createElement('div');
    s.className = 'ha-usage-kpi-sub';
    if (warn) s.dataset.warn = 'true';
    s.textContent = sub;
    el.append(l, v, s);
    return el;
  }

  private createModelRow(
    m: GlobalModelStats,
    accent: string,
    sharePct: number,
    relPct: number,
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ha-usage-model-row';

    const wash = document.createElement('div');
    wash.className = 'ha-model-wash';
    wash.style.background = accent;
    wash.style.width = `${Math.max(4, Math.min(100, relPct)).toFixed(1)}%`;

    const left = document.createElement('div');
    left.className = 'ha-usage-model-left';
    const dot = document.createElement('span');
    dot.className = 'ha-usage-model-dot';
    dot.style.background = accent;
    const name = document.createElement('span');
    name.className = 'ha-usage-model-name';
    name.textContent = m.modelName;
    const share = document.createElement('span');
    share.className = 'ha-usage-model-share';
    share.textContent = sharePct < 0.1 ? '<0.1%' : `${sharePct.toFixed(sharePct >= 10 ? 0 : 1)}%`;
    left.append(dot, name, share);

    const right = document.createElement('div');
    right.className = 'ha-usage-model-right';

    const metaParts: string[] = [
      this.t('usage.model.reqs', { count: m.requests }),
      `${formatTokenCount(m.uncachedTokens)}`,
    ];
    if (m.avgTps !== null) {
      metaParts.push(`${m.avgTps.toFixed(0)} tok/s`);
    }
    const meta = document.createElement('span');
    meta.className = 'ha-usage-model-meta';
    meta.textContent = metaParts.join(' · ');

    const cache = document.createElement('span');
    cache.className = 'ha-usage-model-cache';
    if (m.cacheHitRate >= 80) cache.dataset.tier = 'high';
    else if (m.cacheHitRate < 50 && m.requests > 0) cache.dataset.tier = 'low';
    cache.textContent = this.t('usage.model.cache', { pct: m.cacheHitRate.toFixed(0) });

    right.append(meta, cache);

    if (m.costUsd > 0) {
      const cost = document.createElement('span');
      cost.className = 'ha-usage-model-cost';
      cost.textContent = formatUsd(m.costUsd);
      right.appendChild(cost);
    }

    row.append(wash, left, right);
    return row;
  }
}
