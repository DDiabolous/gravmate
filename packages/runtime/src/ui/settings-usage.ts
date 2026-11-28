import { getLocaleBundle } from '../locales/index.ts';
import { formatPluginText, type PluginUiKey } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import {
  formatTokenCount,
  formatUsd,
  type GlobalModelStats,
  type GlobalUsagePayload,
} from './context-usage-parser.ts';

const SECTION_ID = 'ha-settings-usage-section';
const STYLE_ID = 'ha-settings-usage-style';
const IPC_CHANNEL = 'ha:get-global-usage';
const SYNC_DEBOUNCE_MS = 150;

const MODELS_PAGE_SUBTITLES = [
  'Manage your model quota and credits.',
  '管理模型配额和积分。',
];

const MODEL_QUOTA_HEADINGS = ['Model Quota', '模型配额'];

/** Anchor texts for the current locale, so the panel mounts under any translated UI. */
function withLocaleTexts(config: RuntimeConfig, keys: readonly string[]): Set<string> {
  const texts = new Set(keys);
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
#${SECTION_ID} {
  margin-top: 28px;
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
  overflow: hidden;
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
#${SECTION_ID} .ha-usage-models {
  border-top: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  display: flex;
  flex-direction: column;
}
#${SECTION_ID} .ha-usage-model-row {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 11px 16px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 6%, transparent);
}
#${SECTION_ID} .ha-usage-model-row:last-child {
  border-bottom: 0;
}
#${SECTION_ID} .ha-usage-model-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
#${SECTION_ID} .ha-usage-model-name {
  font-size: 13px;
  font-weight: 500;
}
#${SECTION_ID} .ha-usage-model-meta {
  font-size: 12px;
  opacity: 0.65;
  white-space: nowrap;
}
#${SECTION_ID} .ha-usage-model-bar {
  width: 100%;
  height: 4px;
  border-radius: 9999px;
  background: color-mix(in srgb, currentColor 8%, transparent);
  overflow: hidden;
}
#${SECTION_ID} .ha-usage-model-bar-fill {
  height: 100%;
  border-radius: 9999px;
  background: #3b82f6;
  opacity: 0.78;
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
  const fn = (globalThis as unknown as { __HA_IPC_INVOKE__?: unknown }).__HA_IPC_INVOKE__;
  return typeof fn === 'function' ? (fn as IpcInvokeFn) : null;
}

export class SettingsUsageInjector {
  private config: RuntimeConfig;
  private observer: MutationObserver | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private rangeDays = 7;
  private payload: GlobalUsagePayload | null = null;
  private loading = false;
  private lastLoadedRange = -1;

  constructor(initialConfig: RuntimeConfig) {
    this.config = { ...initialConfig };
  }

  public start(): void {
    this.ensureStyle();
    this.observer = new MutationObserver(() => this.scheduleSync());
    this.observeBody();
    this.scheduleSync();
  }

  public syncConfig(config: RuntimeConfig): void {
    this.config = { ...config };
    const section = document.getElementById(SECTION_ID);
    if (section) {
      this.renderSection(section);
    }
  }

  private observeBody(): void {
    if (!this.observer || !document.body) return;
    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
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
    if (this.syncTimer !== null) return;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      this.syncSafely();
    }, SYNC_DEBOUNCE_MS);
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

  private includesAnyText(text: string, keys: readonly string[]): boolean {
    for (const candidate of withLocaleTexts(this.config, keys)) {
      if (candidate && text.includes(candidate)) return true;
    }
    return false;
  }

  private findModelsPageContainer(): HTMLElement | null {
    // Prefer the top-level page subtitle, fall back to the Model Quota heading
    let subtitleEl: HTMLElement | null = null;
    let quotaEl: HTMLElement | null = null;
    const subtitles = withLocaleTexts(this.config, MODELS_PAGE_SUBTITLES);
    const quotaHeadings = withLocaleTexts(this.config, MODEL_QUOTA_HEADINGS);
    for (const el of document.querySelectorAll<HTMLElement>('h1, h2, h3, p, div, span')) {
      if (el.childElementCount > 0 || el.offsetParent === null) continue;
      const text = el.textContent?.trim() ?? '';
      if (!subtitleEl && subtitles.has(text)) {
        subtitleEl = el;
      } else if (!quotaEl && quotaHeadings.has(text)) {
        quotaEl = el;
      }
      if (subtitleEl && quotaEl) break;
    }

    const anchor = subtitleEl ?? quotaEl;
    if (!anchor) return null;

    // Walk up to the outermost single-page vertical container for Settings -> Models
    // (contains both Model Quota & Model Credits / page subtitle, without swallowing the settings sidebar)
    let node: HTMLElement | null = anchor.parentElement;
    let best: HTMLElement | null = null;
    for (let depth = 0; depth < 8 && node && node !== document.body; depth++) {
      const txt = node.textContent ?? '';
      // Stop if we reached the whole Settings shell containing sidebar navigation items
      const looksLikeSettingsShell =
        this.includesAnyText(txt, ['Appearance', '外观']) &&
        this.includesAnyText(txt, ['Shortcuts', 'Keybindings', '快捷键']);
      if (looksLikeSettingsShell) break;

      const cs = getComputedStyle(node);
      const isVertical =
        cs.display === 'block' ||
        (cs.display.includes('flex') && cs.flexDirection.startsWith('column')) ||
        cs.display.includes('grid');
      if (isVertical && node.children.length >= 2) {
        const hasQuota = this.includesAnyText(txt, ['Model Quota', '模型配额']);
        const hasCreditsOrHeader = this.includesAnyText(txt, [
          'Model Credits',
          '模型积分',
          'AI credits',
          'AI 积分',
          'Manage your model quota and credits.',
          '管理模型配额和积分。',
        ]);
        if (hasQuota && hasCreditsOrHeader) {
          best = node;
          // Prefer the first container that holds all sections of the Models page
          if (node.children.length >= 3) {
            return node;
          }
        } else if (!best) {
          best = node;
        }
      }
      node = node.parentElement;
    }

    return best;
  }

  private ensureMounted(): void {
    const container = this.findModelsPageContainer();
    const existing = document.getElementById(SECTION_ID);

    if (!container) {
      if (existing) existing.remove();
      return;
    }

    if (existing && existing.parentElement === container) {
      if (existing.nextElementSibling !== null) {
        container.appendChild(existing);
      }
      return;
    }

    if (existing) existing.remove();

    const section = document.createElement('section');
    section.id = SECTION_ID;
    section.setAttribute('data-ha-ignore', 'true');
    container.appendChild(section);

    this.renderSection(section);
    if (!this.payload || this.lastLoadedRange !== this.rangeDays) {
      void this.loadUsage(false);
    }
  }

  private async loadUsage(force: boolean): Promise<void> {
    if (this.loading) return;
    if (!force && this.payload && this.lastLoadedRange === this.rangeDays) return;

    const ipcInvoke = getIpcInvoke();
    if (!ipcInvoke) return;

    this.loading = true;
    const requestedRange = this.rangeDays;
    const section = document.getElementById(SECTION_ID);
    if (section && !this.payload) {
      this.renderSection(section);
    }

    try {
      const res = (await ipcInvoke(IPC_CHANNEL, requestedRange)) as GlobalUsagePayload | null;
      if (this.rangeDays !== requestedRange) return;
      this.payload = res;
      this.lastLoadedRange = requestedRange;
    } catch {
      // Ignore IPC errors
    } finally {
      this.loading = false;
      const currentSection = document.getElementById(SECTION_ID);
      if (currentSection) {
        this.observer?.disconnect();
        try {
          this.renderSection(currentSection);
        } finally {
          this.observeBody();
        }
      }
    }
  }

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

    const refreshBtn = document.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.className = 'ha-usage-refresh';
    refreshBtn.title = this.t('usage.refresh');
    refreshBtn.setAttribute('aria-label', refreshBtn.title);
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const p1 = document.createElementNS(svgNS, 'path');
    p1.setAttribute('d', 'M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8');
    const p2 = document.createElementNS(svgNS, 'path');
    p2.setAttribute('d', 'M21 3v5h-5');
    svg.append(p1, p2);
    refreshBtn.appendChild(svg);
    refreshBtn.addEventListener('click', () => {
      void this.loadUsage(true);
    });

    controls.append(seg, refreshBtn);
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

    if (data.totalRequests === 0) {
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

    if (data.models.length > 0) {
      const modelsEl = document.createElement('div');
      modelsEl.className = 'ha-usage-models';
      const maxUncached = Math.max(...data.models.map((m) => m.uncachedTokens), 1);

      for (const m of data.models.slice(0, 8)) {
        modelsEl.appendChild(this.createModelRow(m, maxUncached));
      }
      card.appendChild(modelsEl);
    }

    section.append(header, card);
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

  private createModelRow(m: GlobalModelStats, maxUncached: number): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ha-usage-model-row';

    const top = document.createElement('div');
    top.className = 'ha-usage-model-top';

    const name = document.createElement('span');
    name.className = 'ha-usage-model-name';
    name.textContent = m.modelName;

    const parts: string[] = [
      this.t('usage.model.reqs', { count: m.requests }),
      `${formatTokenCount(m.uncachedTokens)} token`,
      this.t('usage.model.cache', { pct: m.cacheHitRate.toFixed(0) }),
    ];
    if (m.avgTps !== null) {
      parts.push(`${m.avgTps.toFixed(0)} tok/s`);
    }
    if (m.costUsd > 0) {
      parts.push(formatUsd(m.costUsd));
    }

    const meta = document.createElement('span');
    meta.className = 'ha-usage-model-meta';
    meta.textContent = parts.join(' · ');

    top.append(name, meta);

    const bar = document.createElement('div');
    bar.className = 'ha-usage-model-bar';
    const fill = document.createElement('div');
    fill.className = 'ha-usage-model-bar-fill';
    fill.style.width = `${Math.max(2, Math.min(100, (m.uncachedTokens / maxUncached) * 100)).toFixed(1)}%`;
    bar.appendChild(fill);

    row.append(top, bar);
    return row;
  }
}
