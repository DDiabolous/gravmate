import {
  applyMainWorldModelById, fetchMainWorldSnapshot,
  type MainWorldSnapshot, type MainWorldModelFamily as Family, type MainWorldModelVariant as Variant,
} from '../bridge/main-world.ts';
import { formatPluginText, PLUGIN_UI_LOCALES } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import { EffortSlider, sliderCss } from './effort-slider.ts';

const key = 'gravmate.modelEffort.';
const rows = '[data-testid="model-selector-effort-group-row"],[data-testid="model-selector-item"],[role="menuitem"]';
const info = '[data-testid*="info"],[aria-describedby],[data-slot="tooltip-trigger"],[data-popup-open],[aria-haspopup="dialog"],.lucide-info,.lucide-circle-info,[role="tooltip"],button,a';
const INFO_HOVER_EVENTS = new Set(['pointerenter', 'mouseenter', 'pointerover', 'mouseover', 'pointermove', 'mousemove']);

const NON_INFO_SVG = '.lucide-check,.lucide-chevron-right,[data-testid*="check"],[data-testid*="chevron"],svg:has(path[d="M20 6 9 17l-5-5"])';

function isRowInfoSvg(svg: Element, row: HTMLElement): boolean {
  if (svg.closest('.ha-orchestrator-icon') || svg.matches(NON_INFO_SVG) || svg.hasAttribute('data-ha-effort-hide')) {
    return false;
  }
  const rowRect = row.getBoundingClientRect();
  const r = svg.getBoundingClientRect();
  if (!rowRect.width || !r.width) return false;
  // Exclude leading brand icon at the left edge.
  if (r.left - rowRect.left <= 32) return false;
  // Exclude standalone trailing checkmark at the far right edge of a selected row.
  if (r.right >= rowRect.right - 22 && !svg.closest('button,[data-testid*="info"],[data-slot="tooltip-trigger"]')) {
    const parent = svg.parentElement;
    if (parent && parent !== row && !(parent.textContent || '').trim() && parent.childElementCount === 1
        && row.hasAttribute('data-ha-selected')) {
      return false;
    }
  }
  return true;
}

function pointerIsOverInfoIcon(svg: Element, event: Event): boolean {
  // The tooltip trigger often wraps both the "New" badge text and its info icon.
  // Treat only clicks on the icon as info clicks; badge text should behave like
  // the rest of the model row so it cannot fall through to the native menu item.
  if (!(event instanceof MouseEvent)) return true;
  if (event.detail === 0 && event.clientX === 0 && event.clientY === 0) return true;
  const rect = svg.getBoundingClientRect();
  const pad = 5;
  return event.clientX >= rect.left - pad && event.clientX <= rect.right + pad
    && event.clientY >= rect.top - pad && event.clientY <= rect.bottom + pad;
}

function isInfoTrigger(target: Element, row: HTMLElement, event: Event): boolean {
  const isHover = INFO_HOVER_EVENTS.has(event.type);
  const hit = target.closest(info);
  if (hit && hit !== row && row.contains(hit)) {
    if (isHover) return true;
    const icon = hit.matches('svg') && isRowInfoSvg(hit, row)
      ? hit
      : Array.from(hit.querySelectorAll('svg')).find(svg => isRowInfoSvg(svg, row));
    return !icon || pointerIsOverInfoIcon(icon, event);
  }
  for (let el: Element | null = target; el && el !== row; el = el.parentElement) {
    if (el.closest('.ha-orchestrator-icon')) return false;
    if (el.tagName.toLowerCase() === 'svg' && isRowInfoSvg(el, row)) {
      return isHover || pointerIsOverInfoIcon(el, event);
    }
    if (el.matches('span, div')) {
      const svgs = Array.from(el.querySelectorAll('svg'));
      const icon = svgs.find(svg => isRowInfoSvg(svg, row));
      if (icon && (isHover || pointerIsOverInfoIcon(icon, event))) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.width <= 96 && r.height > 0 && r.height <= 32) return true;
      }
    }
  }
  return false;
}
function read(name: string) {
  try { return localStorage.getItem(key + name); } catch { return null; }
}
function save(name: string, value: string) {
  try { localStorage.setItem(key + name, value); } catch { /* storage may be unavailable */ }
}
export const EFFORT_EVENT = 'gravmate:effort-setting';
export const EFFORT_KEY = key + 'enabled';

export function effortEnabled() {
  return read('enabled') !== '0';
}

export function setEffortEnabled(enabled: boolean) {
  save('enabled', enabled ? '1' : '0');
  window.dispatchEvent(new Event(EFFORT_EVENT));
}

const plannerRow = '[data-testid="model-selector-orchestrator"]';

export const effortCss = `
[data-ha-orchestrator] > span:last-child:not(:first-child).shrink-0 { display:none!important }
[data-ha-orchestrator] > :nth-last-child(2):not(:first-child) { display:inline-flex!important }
[data-ha-orchestrator] [data-testid="model-selector-orchestrator-model"][data-ha-orch-label] {
  display:inline-flex!important; align-items:center; overflow:visible!important; flex-shrink:0!important; white-space:nowrap!important; font-size:0!important; line-height:0!important;
}
[data-ha-orchestrator] [data-testid="model-selector-orchestrator-model"][data-ha-orch-label]::after {
  content:attr(data-ha-orch-label);
  white-space:nowrap;
  font-size:var(--ha-orch-fs, 12px);
  line-height:var(--ha-orch-lh, 16px);
}
body:has([data-ha-orchestrator]) [role="menu"]:has([data-testid="orchestrator-picker-row"]):not(:has([data-testid="model-selector-panel"])) { display:none!important }
[data-ha-orchestrator]:hover,[data-ha-orch-item]:hover { background:color-mix(in srgb,currentColor 6%,transparent); }
[role="menu"]:has([data-ha-menu-sized]) { min-width:0!important; max-width:calc(100vw - 16px)!important; width:max-content!important; }
[data-ha-menu-sized]:not([hidden]) {
  display:flex; flex-direction:column; box-sizing:border-box;
  min-width:0!important; width:var(--ha-menu-width); height:auto;
  max-width:100%; max-height:min(100dvh - 16px,var(--available-height,100dvh));
}
[data-ha-menu-sized] > div,
[data-ha-menu-sized] [data-testid="model-selector-scroll-container"] {
  min-width:0!important; width:100%!important;
}
[data-ha-menu-sized] [data-testid="model-selector-scroll-container"] {
  min-height:0; overflow-y:auto; overscroll-behavior:contain; scrollbar-width:none;
}
[data-ha-menu-sized] [data-testid="model-selector-scroll-container"] > * { flex-shrink:0 }

[data-ha-effort-hide] { display:none!important }
/* The desktop trigger swaps its checkmark for a trailing chevron on hover. */
[data-ha-family][data-testid="model-selector-effort-group-row"] > span:last-child:not(:first-child).shrink-0 {
  display:none!important;
}
[data-ha-family][data-testid="model-selector-effort-group-row"] > :nth-last-child(2):not(:first-child) {
  display:inline-flex!important;
}
/* Base UI mounts the nested menu in a separate portal outside the panel. */
body:has([data-ha-family][data-testid="model-selector-effort-group-row"]:is(:hover,:focus-within,[aria-expanded="true"],[data-popup-open]))
  [role="menu"]:has([data-testid="model-selector-effort-header"]):not(:has([data-testid="model-selector-panel"])) {
  display:none!important;
}
[data-ha-family]:hover { background:color-mix(in srgb,currentColor 6%,transparent); }
[data-ha-selected] :is(.lucide-check,[data-testid*="check"],svg:has(path[d="M20 6 9 17l-5-5"])),
[data-ha-selected][data-testid="model-selector-effort-group-row"] > :nth-last-child(2):not(:first-child),
[data-ha-selected][data-testid="model-selector-orchestrator"] > :nth-last-child(2):not(:first-child) {
  color:var(--ha-accent,#4381da)!important;
}
${sliderCss}`;

// Last good snapshot: lets the next open render the final layout on its very first frame.
let cachedSnapshot: MainWorldSnapshot | null = null;

const effortTokens = new Map<Variant['effort'], Set<string>>();
for (const level of ['minimal', 'low', 'medium', 'high', 'max'] as const) {
  const tokens = new Set<string>([level]);
  for (const dict of Object.values(PLUGIN_UI_LOCALES)) {
    const label = dict['effort.' + level];
    if (label) tokens.add(label.toLowerCase());
  }
  if (level === 'max') {
    for (const alias of ['xhigh', 'maximum', '极高', '超高', '超高い']) tokens.add(alias);
  }
  effortTokens.set(level, tokens);
}
const EFFORT_WORDS = Array.from(effortTokens.values()).flatMap(tokens => [...tokens])
  .sort((a, b) => b.length - a.length)
  .map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
const TRAILING_EFFORT_RE = new RegExp(`(?:\\s*\\((?:${EFFORT_WORDS})\\)|\\s+(?:${EFFORT_WORDS}))$`, 'i');

function matchesEffort(text: string, v: Variant) {
  const token = text.trim().replace(/^\((.*)\)$/, '$1').toLowerCase();
  return effortTokens.get(v.effort)?.has(token) ?? false;
}

export class ModelEffort {
  private panel: HTMLElement | null = null;
  private controller = new AbortController();
  private families: Family[] = [];
  private flatModels: Array<{ label: string; modelId: string }> = [];
  private selected = '';
  private slider?: EffortSlider;
  private themed = false;
  private locale = '';
  private failed = false;
  private sizingFrame = 0;
  private lastWidth?: { key: string; width: number };
  private revision = 0;
  private planners?: MainWorldSnapshot['planners'];
  private optimisticPlannerId = '';

  constructor() {
    window.addEventListener('gravmate:planner-preference', () => {
      // A closed menu cannot refresh yet. Do not paint the previous planner
      // or allow a slider commit against the old family when it reopens.
      if (!this.panel?.isConnected && cachedSnapshot?.planners) cachedSnapshot = null;
    });
  }

  private matchTriggerEffort(f: Family): Variant | undefined {
    if (!this.planners?.active) return undefined;
    const text = (document.querySelector<HTMLElement>('[data-testid="model-selector-trigger"]')?.textContent || '').trim();
    if (!text) return undefined;
    const m = TRAILING_EFFORT_RE.exec(text);
    return m ? f.variants.find(v => matchesEffort(m[0], v)) : undefined;
  }

  private plannerChoice(f: Family) {
    const saved = read('planner.' + f.familyKey);
    if (this.planners?.followsSettings) return f.variants.find(v => v.modelId === this.planners?.selected);
    return (this.optimisticPlannerId ? f.variants.find(v => v.modelId === this.optimisticPlannerId) : undefined)
      ?? this.matchTriggerEffort(f)
      ?? f.variants.find(v => v.modelId === this.planners?.selected)
      ?? f.variants.find(v => v.modelId === saved)
      ?? f.variants.find(v => v.effort === 'medium') ?? f.variants[0]!;
  }

  private currentPlanner(panel?: HTMLElement | null) {
    const planners = this.planners;
    if (!planners) return undefined;
    if (planners.followsSettings) return planners.families.find(f => f.variants.some(v => v.modelId === planners.selected));
    const orchText = panel?.querySelector<HTMLElement>('[data-testid="model-selector-orchestrator-model"]')?.textContent;
    const triggerText = planners.active
      ? document.querySelector<HTMLElement>('[data-testid="model-selector-trigger"]')?.textContent
      : undefined;
    for (const raw of [orchText, triggerText]) {
      const clean = (raw || '').trim().replace(TRAILING_EFFORT_RE, '').trim().toLowerCase();
      if (!clean) continue;
      const exact = planners.families.find(f => f.familyKey === clean);
      if (exact) return exact;
      // Match longest familyKey contained in trigger/row text (e.g. "协调智能体 Gemini 4 Carbon")
      let best: Family | undefined;
      for (const f of planners.families) {
        if (clean.includes(f.familyKey) && (!best || f.familyKey.length > best.familyKey.length)) {
          best = f;
        }
      }
      if (best) return best;
    }
    return planners.families.find(f => f.variants.some(v => v.modelId === planners.selected))
      ?? planners.families[0];
  }

  /** Native element whose typography the injected UI should mirror. */
  private rowSample(panel: HTMLElement, row?: HTMLElement | null): HTMLElement {
    return panel.querySelector<HTMLElement>('[data-testid="model-selector-effort-group"],[data-testid="model-selector-row-label-text"]')
      ?? row?.querySelector<HTMLElement>('[data-testid="model-selector-orchestrator-model"]')
      ?? row ?? panel.querySelector<HTMLElement>('[role="menuitem"]') ?? panel;
  }

  private hideOrchestratorEffort(row: HTMLElement, panel?: HTMLElement | null) {
    const variants = this.planners?.families.flatMap(f => f.variants) ?? [];
    for (const el of row.querySelectorAll('span,div')) {
      el.toggleAttribute('data-ha-effort-hide', !el.childElementCount && variants.some(v => matchesEffort(el.textContent || '', v)));
    }
    const modelEl = row.querySelector<HTMLElement>('[data-testid="model-selector-orchestrator-model"]');
    if (!modelEl) return;
    const domClean = (modelEl.textContent || '').trim().replace(TRAILING_EFFORT_RE, '').trim();
    const planner = this.currentPlanner(panel);
    const plannerLabel = planner?.variants[0]?.label.slice(0, planner.familyKey.length).trim() || '';
    const cleanLabel = this.planners?.followsSettings && plannerLabel ? plannerLabel : domClean || plannerLabel;
    const prevLabel = modelEl.getAttribute('data-ha-orch-label');
    if (!prevLabel) {
      const cs = getComputedStyle(modelEl);
      modelEl.style.setProperty('--ha-orch-fs', cs.fontSize);
      modelEl.style.setProperty('--ha-orch-lh', cs.lineHeight);
    }
    if (cleanLabel && prevLabel !== cleanLabel) {
      modelEl.setAttribute('data-ha-orch-label', cleanLabel);
      if (prevLabel) panel?.removeAttribute('data-ha-menu-sized');
    }
  }

  private clear() {
    if (this.sizingFrame) cancelAnimationFrame(this.sizingFrame);
    this.sizingFrame = 0;
    this.panel?.querySelectorAll<HTMLElement>('[data-ha-orch-label]').forEach(el => {
      el.removeAttribute('data-ha-orch-label');
      el.style.removeProperty('--ha-orch-fs');
      el.style.removeProperty('--ha-orch-lh');
    });
    this.panel?.removeAttribute('data-ha-menu-sized');
    this.panel?.style.removeProperty('--ha-menu-width');
    this.panel?.querySelector(plannerRow)?.removeAttribute('data-ha-orchestrator');
    this.planners = undefined;
    this.optimisticPlannerId = '';
    this.flatModels = [];
    this.panel?.querySelectorAll('[data-ha-family],[data-ha-effort-hide],[data-ha-selected],[data-ha-orch-item],[data-ha-orch-model]').forEach(el => {
      el.removeAttribute('data-ha-family');
      el.removeAttribute('data-ha-effort-hide');
      el.removeAttribute('data-ha-selected');
      el.removeAttribute('data-ha-orch-item');
      el.removeAttribute('data-ha-orch-model');
    });
    this.slider?.destroy();
    this.slider = undefined;
    this.themed = false;
  }

  sync(panel: HTMLElement | null, config: RuntimeConfig) {
    if (panel === this.panel && this.locale === config.locale) {
      if (panel && !this.failed && this.families.length) this.render(panel, config);
      return;
    }
    this.controller.abort();
    this.clear();
    this.panel = panel;
    this.locale = config.locale;
    this.families = [];
    this.failed = false;
    if (!panel) return;
    this.controller = new AbortController();
    const { signal } = this.controller;
    let listening = false;
    const hydrate = (snapshot: MainWorldSnapshot | null): boolean => {
      if (!snapshot?.canSelectModel || signal.aborted || !panel.isConnected) return false;
      this.planners = snapshot.planners;
      this.families = snapshot.modelFamilies.filter(f => f.variants.every(v => v.modelId));
      this.flatModels = (snapshot.rawModels ?? []).filter(m => m.modelId && m.label);
      const variants = this.families.flatMap(f => f.variants);
      this.selected = variants.find(v => v.modelId === snapshot.selectedModelId)?.modelId
        ?? variants.find(v => v.label === snapshot.selectedModelLabel)?.modelId
        ?? this.flatModels.find(m => m.modelId === snapshot.selectedModelId)?.modelId
        ?? this.flatModels.find(m => m.label === snapshot.selectedModelLabel)?.modelId ?? '';
      this.render(panel, config);
      if (!listening) {
        listening = true;
        this.listen(panel, config, signal);
      }
      return true;
    };
    // Paint the final layout immediately from the previous snapshot, then refresh quietly.
    if (!hydrate(cachedSnapshot)) {
      // Reserve the real track and badge before the first asynchronous bridge reply.
      const slider = this.slider = new EffortSlider();
      slider.el.setAttribute('aria-busy', 'true');
      panel.append(slider.el);
      slider.update(config, { labels: [], index: 0, disabled: true }, () => {});
    }
    let latestRequest = 0;
    const refresh = async () => {
      const request = ++latestRequest;
      const revision = this.revision;
      const previous = cachedSnapshot;
      const snapshot = await fetchMainWorldSnapshot(false, false, true);
      // A user choice made meanwhile is fresher than this snapshot.
      if (signal.aborted || revision !== this.revision || request !== latestRequest) return;
      // Families are derived from rawModels. Keep the mounted rows and slider
      // when the fresh bridge reply confirms the optimistic render.
      if (previous && snapshot?.canSelectModel &&
          previous.selectedModelId === snapshot.selectedModelId &&
          previous.selectedModelLabel === snapshot.selectedModelLabel &&
          JSON.stringify(previous.rawModels) === JSON.stringify(snapshot.rawModels) &&
          JSON.stringify(previous.planners) === JSON.stringify(snapshot.planners)) return;
      if (snapshot?.canSelectModel) cachedSnapshot = snapshot;
      if (!hydrate(snapshot)) {
        cachedSnapshot = null;
        this.failed = true;
        this.families = [];
        this.controller.abort();
        this.clear();
      }
    };
    window.addEventListener('gravmate:planner-preference', refresh, { signal });
    void refresh();
  }

  private listen(panel: HTMLElement, config: RuntimeConfig, signal: AbortSignal) {
    const intercept = (e: Event) => {
      if (!(e.target instanceof Element) || !panel.contains(e.target)) return;
      const row = e.target.closest<HTMLElement>('[data-ha-family],[data-ha-orchestrator],[data-ha-orch-item]');
      const family = this.families.find(f => f.familyKey === row?.dataset.haFamily);
      const flatOrchId = row?.dataset.haOrchModel;
      if (!row || (!family && !row.hasAttribute('data-ha-orchestrator') && !flatOrchId)) return;
      const infoTarget = isInfoTrigger(e.target, row, e);
      if (infoTarget) {
        // Keep the tooltip affordance from selecting its parent menu item. Hover
        // events still reach the tooltip; activation events must not close the menu.
        if (e.type === 'pointerdown' || e.type === 'mousedown' || e.type === 'pointerup' || e.type === 'mouseup') {
          e.stopImmediatePropagation();
          return;
        }
        if (e.type === 'click' || (e instanceof KeyboardEvent && ['Enter', ' '].includes(e.key))) {
          e.stopImmediatePropagation();
          e.preventDefault();
          return;
        }
        return;
      }
      if (e instanceof KeyboardEvent && !['Enter',' ','ArrowRight'].includes(e.key)) return;
      // Block delegated capture handlers before they select/close the menu.
      e.stopImmediatePropagation();
      if (e.type === 'mousedown' || e.type === 'pointerdown') e.preventDefault();
      if (e.type !== 'click' && e.type !== 'keydown') return;
      e.preventDefault();
      if (!family) {
        if (e instanceof KeyboardEvent && e.key === 'ArrowRight') return;
        if (flatOrchId) this.chooseFlatModel(flatOrchId, panel, config);
        else this.selectOrchestrator(panel, config);
        if (e instanceof KeyboardEvent) this.slider?.focus();
        return;
      }
      const native = row.querySelector('span[data-ha-effort-hide],div[data-ha-effort-hide]')?.textContent || '';
      const saved = read(family.familyKey);
      const target = family.variants.find(v => matchesEffort(native, v))
        ?? family.variants.find(v => v.modelId === saved)
        ?? family.variants.find(v => v.effort === 'medium') ?? family.variants[0]!;
      if (this.planners?.active || !family.variants.some(v => v.modelId === this.selected)) this.choose(target, panel, config);
      if (e instanceof KeyboardEvent) this.slider?.focus();
    };
    for (const type of ['pointerenter','mouseenter','pointerover','mouseover','pointermove','mousemove','pointerdown','mousedown','pointerup','mouseup','click','keydown']) {
      window.addEventListener(type, intercept, { capture:true, signal });
    }
  }

  private chooseFlatModel(modelId: string, panel: HTMLElement, config: RuntimeConfig) {
    if (this.planners) this.planners.active = false;
    if (this.selected === modelId) return;
    const revision = ++this.revision;
    const { signal } = this.controller;
    this.selected = modelId;
    if (cachedSnapshot) {
      cachedSnapshot.selectedModelId = modelId;
      if (cachedSnapshot.planners) cachedSnapshot.planners.active = false;
    }
    this.render(panel, config);
    void applyMainWorldModelById(modelId).then(result => {
      if (signal.aborted || revision !== this.revision) return;
      if (!result.ok) {
        this.failed = true;
        this.controller.abort();
        this.clear();
      }
    });
  }

  private matchFlatOrchestrator(rawText: string) {
    const normalized = rawText.replace(/（/g, '(').replace(/）/g, ')');
    const orchModels = this.flatModels.filter(m => /^orchestrator\b/i.test(m.label));
    if (!orchModels.length) return undefined;
    const m = /(?:orchestrator|协调智能体|協調智能體|オーケストレーター|오케스트레이터)\s*\(([^)]+)\)/i.exec(normalized);
    if (m?.[1]) {
      const sub = m[1].trim().toLowerCase();
      return orchModels.find(model => /\(([^)]+)\)/.exec(model.label)?.[1]?.trim().toLowerCase() === sub);
    }
    return undefined;
  }

  private selectOrchestrator(panel: HTMLElement, config: RuntimeConfig) {
    if (this.planners) {
      if (this.planners.active) return;
      this.planners.active = true;
    }
    const revision = ++this.revision;
    const { signal } = this.controller;
    this.selected = '';
    if (cachedSnapshot?.planners) cachedSnapshot.planners.active = true;
    this.render(panel, config);
    void applyMainWorldModelById('', true).then(result => {
      if (signal.aborted || revision !== this.revision) return;
      if (!result.ok) {
        this.failed = true;
        this.controller.abort();
        this.clear();
      }
    });
  }

  private choosePlannerEffort(v: Variant, panel: HTMLElement, config: RuntimeConfig) {
    this.optimisticPlannerId = v.modelId;
    if (this.planners) {
      if (this.planners.active && this.planners.selected === v.modelId) return;
      this.planners.selected = v.modelId;
      this.planners.active = true;
    }
    const revision = ++this.revision;
    const { signal } = this.controller;
    this.selected = '';
    if (cachedSnapshot?.planners) {
      cachedSnapshot.planners.selected = v.modelId;
      cachedSnapshot.planners.active = true;
    }
    this.render(panel, config);
    void applyMainWorldModelById(v.modelId, true).then(result => {
      if (revision !== this.revision) return;
      if (!result.ok) cachedSnapshot = null;
      if (signal.aborted) return;
      if (!result.ok) {
        this.failed = true;
        this.controller.abort();
        this.clear();
      } else {
        const family = this.planners?.families.find(f => f.variants.includes(v));
        if (family) save('planner.' + family.familyKey, v.modelId);
      }
    });
  }

  private choose(v: Variant, panel: HTMLElement, config: RuntimeConfig) {
    this.optimisticPlannerId = '';
    if (this.planners) this.planners.active = false;
    const revision = ++this.revision;
    const { signal } = this.controller;
    this.selected = v.modelId;
    if (cachedSnapshot) {
      cachedSnapshot.selectedModelId = v.modelId;
      if (cachedSnapshot.planners) cachedSnapshot.planners.active = false;
    }
    this.render(panel, config);
    void applyMainWorldModelById(v.modelId).then(result => {
      if (signal.aborted || revision !== this.revision) return;
      if (!result.ok) {
        this.failed = true;
        this.controller.abort();
        this.clear();
      } else {
        const family = this.families.find(f => f.variants.includes(v));
        if (family) save(family.familyKey, v.modelId);
      }
    });
  }

  /**
   * Measures the rightmost non-checkmark content edge across rows and reserves a
   * compact fixed slot for the trailing checkmark, ignoring native min-w/w-80 slack.
   */
  private computeMenuWidth(panel: HTMLElement): number {
    const panelRect = panel.getBoundingClientRect();
    let maxNeeded = 236;
    const isCheckSvg = (el: Element, row: HTMLElement, rowRect: DOMRect): boolean => {
      if (el.tagName.toLowerCase() !== 'svg') return false;
      if (el.matches('.lucide-check,[data-testid*="check"],svg:has(path[d="M20 6 9 17l-5-5"])')) return true;
      if (!el.closest('.ha-orchestrator-icon') && !isRowInfoSvg(el, row)) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.left > rowRect.left + rowRect.width * 0.55) return true;
      }
      return false;
    };
    const isCheckWrapper = (el: Element, row: HTMLElement, rowRect: DOMRect): boolean => {
      if (el.tagName.toLowerCase() !== 'span' || (el.textContent || '').trim()) return false;
      const svg = el.querySelector('svg');
      return Boolean(svg && isCheckSvg(svg, row, rowRect));
    };
    const range = document.createRange();
    for (const item of panel.querySelectorAll<HTMLElement>('[role="menuitem"]')) {
      if (item.querySelector('[role="menuitem"]')) continue;
      const rowRect = item.getBoundingClientRect();
      if (!rowRect.width) continue;
      const panelChrome = Math.max(0, panelRect.width - rowRect.width);
      const rowPadRight = parseFloat(getComputedStyle(item).paddingRight) || 8;
      let contentRight = rowRect.left;

      const scan = (el: Element) => {
        if (el.hasAttribute('data-ha-effort-hide')) return;
        if (el instanceof HTMLElement && el.offsetWidth === 0 && el.offsetHeight === 0) return;
        if (isCheckSvg(el, item, rowRect) || isCheckWrapper(el, item, rowRect)) return;
        if (el.hasAttribute('data-ha-orch-label')) {
          const r = el.getBoundingClientRect();
          if (r.width > 0) contentRight = Math.max(contentRight, r.right);
          return;
        }
        const tag = el.tagName.toLowerCase();
        if (tag === 'svg' || tag === 'img') {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) contentRight = Math.max(contentRight, r.right);
          return;
        }
        // Check direct non-empty text nodes (handles bare text in flex rows).
        for (const child of el.childNodes) {
          if (child.nodeType === Node.TEXT_NODE && child.nodeValue?.trim()) {
            range.selectNodeContents(child);
            const r = range.getBoundingClientRect();
            if (r.width > 0) contentRight = Math.max(contentRight, r.right);
          }
        }
        // Include compact pill/badge padding (e.g., "最新 (i)") without letting flex-1 containers inflate width.
        if (el !== item && tag === 'span') {
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.width < rowRect.width * 0.45 && (parseFloat(getComputedStyle(el).paddingRight) || 0) > 0) {
            contentRight = Math.max(contentRight, r.right);
          }
        }
        for (const child of el.children) scan(child);
      };
      scan(item);

      if (contentRight > rowRect.left) {
        // Reserve 10px breathing gap + 16px checkmark slot consistently across all rows.
        const needed = Math.ceil((contentRight - rowRect.left) + 26 + rowPadRight + panelChrome);
        maxNeeded = Math.max(maxNeeded, needed);
      }
    }
    const maxCap = Math.min(340, Math.max(236, window.innerWidth - 16));
    return Math.min(maxNeeded, maxCap);
  }

  private render(panel: HTMLElement, config: RuntimeConfig) {
    let active: Family | undefined;
    const planning = Boolean(this.planners?.active);
    for (const row of panel.querySelectorAll<HTMLElement>(rows)) {
      if (row.querySelector(rows)) continue;
      // A host re-render may reuse a row for another model.
      const reset = () => {
        delete row.dataset.haFamily;
        delete row.dataset.haOrchModel;
        row.removeAttribute('data-ha-orch-item');
        row.removeAttribute('data-ha-selected');
        row.querySelectorAll('[data-ha-effort-hide]').forEach(el => el.removeAttribute('data-ha-effort-hide'));
      };
      const text = row.textContent?.trim().toLowerCase() || '';
      if (row.matches('[aria-disabled=true],:disabled')) { reset(); continue; }
      if (/orchestrator|协调智能体|協調智能體|オーケストレーター|오케스트레이터/i.test(text)) {
        reset();
        if (!row.matches(plannerRow)) {
          row.setAttribute('data-ha-orch-item', '');
          const flat = this.matchFlatOrchestrator(row.textContent || '');
          if (flat) {
            row.dataset.haOrchModel = flat.modelId;
            row.toggleAttribute('data-ha-selected', !planning && this.selected === flat.modelId);
          }
        }
        continue;
      }
      const labels = new Set(Array.from(row.querySelectorAll('span,div'), el => el.textContent?.trim().toLowerCase()));
      for (const child of row.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) labels.add(child.textContent?.trim().toLowerCase() || '');
      }
      labels.add(text);
      const family = this.families.find(f => labels.has(f.familyKey));
      if (!family) { reset(); continue; }
      if (row.dataset.haFamily !== family.familyKey) {
        reset();
        row.dataset.haFamily = family.familyKey;
      }
      for (const el of row.querySelectorAll('span,div')) {
        el.toggleAttribute('data-ha-effort-hide', !el.childElementCount && family.variants.some(v => matchesEffort(el.textContent || '',v)));
      }
      row.querySelectorAll('.lucide-chevron-right,[data-testid*="chevron"],svg:has(path[d="m9 18 6-6-6-6"])')
        .forEach(el => el.toggleAttribute('data-ha-effort-hide',true));
      const rowSelected = family.variants.some(v => v.modelId === this.selected);
      if (rowSelected) active = family;
      row.toggleAttribute('data-ha-selected', !planning && rowSelected);
    }
    const row = panel.querySelector<HTMLElement>(plannerRow);
    if (this.planners && row) {
      row.setAttribute('data-ha-orchestrator', '');
      row.toggleAttribute('data-ha-selected', planning);
      this.hideOrchestratorEffort(row, panel);
    } else if (row) {
      row.removeAttribute('data-ha-orchestrator');
      row.removeAttribute('data-ha-selected');
    }
    this.renderSlider(panel, config, active);
    if (this.sizingFrame || panel.hasAttribute('data-ha-menu-sized')) return;
    // Batch geometry reads after row writes. Closing the menu cancels this work.
    this.sizingFrame = requestAnimationFrame(() => {
      this.sizingFrame = 0;
      if (!panel.isConnected || !panel.offsetWidth || !panel.offsetHeight) return;
      const items = panel.querySelectorAll<HTMLElement>('[role="menuitem"]');
      if (!items.length) return;
      const style = getComputedStyle(this.rowSample(panel));
      const key = JSON.stringify([
        config.locale, window.innerWidth, window.devicePixelRatio, panel.offsetWidth,
        style.font, style.letterSpacing, getComputedStyle(items[0]!).padding,
        Array.from(items, item => item.textContent),
      ]);
      if (this.lastWidth?.key !== key) this.lastWidth = { key, width: this.computeMenuWidth(panel) };
      panel.style.setProperty('--ha-menu-width', this.lastWidth.width + 'px');
      panel.setAttribute('data-ha-menu-sized', '');
    });
  }

  private renderSlider(panel: HTMLElement, config: RuntimeConfig, active?: Family) {
    const planning = Boolean(this.planners?.active);
    const targetFamily = planning ? this.currentPlanner(panel) : active;
    const choice = targetFamily && (planning ? this.plannerChoice(targetFamily)
      : targetFamily.variants.find(v => v.modelId === this.selected));
    const supported = Boolean(targetFamily && choice && targetFamily.variants.length >= 2);
    // One reusable slider: models without effort levels show a greyed state, so the menu height never jumps.
    const slider = this.slider ??= new EffortSlider();
    slider.el.removeAttribute('aria-busy');
    if (!this.themed) {
      const row = panel.querySelector<HTMLElement>(plannerRow);
      const header = panel.querySelector<HTMLElement>('[data-testid="model-selector-header"]');
      slider.theme({
        row: getComputedStyle(this.rowSample(panel, row)),
        header: header ? getComputedStyle(header) : null,
      });
      this.themed = true;
    }
    slider.update(config, supported
      ? { labels: targetFamily!.variants.map(v => formatPluginText(config, `effort.${v.effort}`)), index: targetFamily!.variants.indexOf(choice!), disabled: false }
      : { labels: [], index: 0, disabled: true },
    i => {
      if (!targetFamily) return;
      if (planning) this.choosePlannerEffort(targetFamily.variants[i]!, panel, config);
      else this.choose(targetFamily.variants[i]!, panel, config);
    });
    slider.el.dataset.planner = String(planning);
    slider.el.dataset.selected = choice?.modelId ?? '';
    if (slider.el.parentElement !== panel) panel.append(slider.el);
  }
}
