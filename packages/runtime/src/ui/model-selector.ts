import { syncMainWorldPlannerTrigger } from '../bridge/main-world.ts';
import { ModelEffort, effortCss, effortEnabled, EFFORT_EVENT, EFFORT_KEY } from './model-effort.ts';
import type { RuntimeConfig } from '../types.ts';
import { EVENT_PLAN_SCRAPED } from './sidebar-footer.ts';

const STYLE_ID = 'ha-model-selector-style';
const MODEL_PANEL_SELECTOR = '[data-testid="model-selector-panel"]';
const MODEL_TRIGGER_SELECTOR = '[data-testid="model-selector-trigger"]';
const ORCH_ICON_CLASS = 'ha-orchestrator-icon';
const SYNC_DEBOUNCE_MS = 16;
const RELEVANT_SELECTOR = `${MODEL_PANEL_SELECTOR},${MODEL_TRIGGER_SELECTOR}`;
const FLAG = 'data-ha-effort-on';

const ORCHESTRATOR_RE = /\bOrchestrator\b|协调智能体|協調智能體|オーケストレーター|오케스트레이터/i;

let orchSvgSeq = 0;

function createOrchestratorIconSvg(): string {
  const seq = ++orchSvgSeq;
  const ringId = `ha-orch-ring-${seq}`;
  const coreId = `ha-orch-core-${seq}`;
  return (
    '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<defs>' +
    `<linearGradient id="${ringId}" x1="2" y1="2" x2="18" y2="18" gradientUnits="userSpaceOnUse">` +
    '<stop offset="0%" stop-color="#38BDF8"/>' +
    '<stop offset="52%" stop-color="#818CF8"/>' +
    '<stop offset="100%" stop-color="#E879F9"/>' +
    '</linearGradient>' +
    `<linearGradient id="${coreId}" x1="6" y1="6" x2="14" y2="14" gradientUnits="userSpaceOnUse">` +
    '<stop offset="0%" stop-color="#60A5FA"/>' +
    '<stop offset="50%" stop-color="#818CF8"/>' +
    '<stop offset="100%" stop-color="#F472B6"/>' +
    '</linearGradient>' +
    '</defs>' +
    `<circle cx="10" cy="10" r="6.1" stroke="url(#${ringId})" stroke-width="1.25" stroke-opacity="0.52"/>` +
    `<path d="M10 10L10 3.7M10 10L15.4 13.1M10 10L4.6 13.1" stroke="url(#${ringId})" stroke-width="1.35" stroke-linecap="round" stroke-opacity="0.78"/>` +
    '<circle cx="10" cy="3.6" r="2.05" fill="#38BDF8"/>' +
    '<circle cx="15.5" cy="13.2" r="2.05" fill="#A78BFA"/>' +
    '<circle cx="4.5" cy="13.2" r="2.05" fill="#F472B6"/>' +
    `<path d="M10 6.6L12.6 10L10 13.4L7.4 10Z" fill="url(#${coreId})"/>` +
    '</svg>'
  );
}

const VIEW_USAGE_RE = /^(?:View\s+Usage|查看用量|檢視用量|使用量を表示|사용량\s*보기)$/i;
const UPGRADE_ROW_RE =
  /^(?:Google\s+AI\s+(?:Pro|Ultra|Plus)|AI\s+(?:Pro|Ultra|Plus))?\s*(?:Upgrade|升级|升級|アップグレード|업그레이드)?$/i;
const UPGRADE_TARGET_RE =
  /(?:upgrade\s+to|升级到|升級至|升級到|にアップグレード|로\s*업그레이드)/i;
const PLAN_EXTRACT_RE = /\b(Google\s+AI\s+(?:Ultra|Pro|Plus)|AI\s+(?:Ultra|Pro|Plus))\b/i;
const MODEL_NAME_RE =
  /\b(?:Gemini|Claude|GPT-OSS|GPT-\d|Orchestrator)\b|协调智能体|協調智能體|オーケストレーター|오케스트레이터/i;

/**
 * Pure guard ensuring we NEVER hide a container holding model items!
 * Only short leaf footer items ("查看用量", "Google AI Pro 升级") may be hidden.
 */
export function isHideableModelFooterText(
  rawText: string,
  hasNestedMenuItems: boolean,
): boolean {
  if (hasNestedMenuItems) return false;
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (!text || text.length > 56) return false;
  if (MODEL_NAME_RE.test(text)) return false;
  if (VIEW_USAGE_RE.test(text)) return true;
  if (
    /(?:Google\s+AI\s+(?:Pro|Ultra|Plus)|\bUpgrade\b|升级|升級|アップグレード|업그레이드)/i.test(
      text,
    ) &&
    UPGRADE_ROW_RE.test(text)
  ) {
    return true;
  }
  return false;
}

const MODEL_SELECTOR_CSS = `
/* Keep React's native row and submenu intact, even across multiple model groups. */
html[data-ha-effort-on] ${MODEL_PANEL_SELECTOR} [data-testid="model-selector-scroll-container"] > div:has(> :is([data-testid="model-selector-orchestrator"], [data-ha-orch-item])) {
  display: contents;
}
html[data-ha-effort-on] ${MODEL_PANEL_SELECTOR} :is([data-testid="model-selector-orchestrator"], [data-ha-orch-item]) {
  order: 1;
}

/* Hide native "View Usage" and "Google AI Pro Upgrade" footer blocks and header quota refresh button while keeping native model & effort submenus intact */
[role="menu"]:has(${MODEL_PANEL_SELECTOR}) > :not(${MODEL_PANEL_SELECTOR}),
${MODEL_PANEL_SELECTOR} > [role="separator"],
${MODEL_PANEL_SELECTOR} > div:has([data-testid="model-selector-view-usage"]),
${MODEL_PANEL_SELECTOR} [data-testid="model-selector-view-usage"],
${MODEL_PANEL_SELECTOR} [data-ha-hide-footer="true"],
${MODEL_PANEL_SELECTOR} > div:not([data-testid="model-selector-scroll-container"]):not(.ha-effort) button:not([role="menuitem"]),
${MODEL_PANEL_SELECTOR} [data-testid*="refresh" i],
${MODEL_PANEL_SELECTOR} button[aria-label*="Refresh plan" i],
${MODEL_PANEL_SELECTOR} button[aria-label*="刷新套餐" i],
${MODEL_PANEL_SELECTOR} button[aria-label*="重新整理方案" i],
${MODEL_PANEL_SELECTOR} button[aria-label*="プランとクォータ" i],
${MODEL_PANEL_SELECTOR} button[aria-label*="플랜 및 할당량" i] {
  display: none !important;
}
.${ORCH_ICON_CLASS} {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  pointer-events: none;
  opacity: 1 !important;
  visibility: visible !important;
}
${MODEL_PANEL_SELECTOR} :has(> .${ORCH_ICON_CLASS}) {
  opacity: 1 !important;
  visibility: visible !important;
}
.${ORCH_ICON_CLASS} svg {
  width: 16px;
  height: 16px;
  display: block;
}
${MODEL_TRIGGER_SELECTOR} .${ORCH_ICON_CLASS} {
  width: 14px;
  height: 14px;
  margin-right: 4px;
}
${MODEL_TRIGGER_SELECTOR} .${ORCH_ICON_CLASS} svg {
  width: 14px;
  height: 14px;
}
`;

export class ModelSelectorEnhancer {
  private observer: MutationObserver | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  private effort = new ModelEffort();
  private mountedPanel: HTMLElement | null = null;

  private config: RuntimeConfig;

  constructor(config: RuntimeConfig) { this.config = config; }

  public start(): void {
    this.ensureStyle();
    this.syncFlag();
    window.addEventListener(EFFORT_EVENT, () => { this.syncFlag(); this.scheduleSync(); });
    window.addEventListener('storage', event => {
      if (event.key === EFFORT_KEY || event.key === null) { this.syncFlag(); this.scheduleSync(); }
    });
    // Ignore unrelated churn (e.g. streaming chat output) so an open menu is never re-laid-out needlessly.
    this.observer = new MutationObserver(records => {
      if (!records.some(r => this.relevant(r))) return;
      // Mount before the browser paints the native menu; defer geometry width-lock until layout settles.
      const panel = this.mountedPanel?.isConnected ? this.mountedPanel : this.addedPanel(records);
      if (panel !== this.mountedPanel) {
        if (this.syncTimer !== null) clearTimeout(this.syncTimer);
        this.syncTimer = null;
        this.runSafely(() => this.syncDom(panel));
      } else if (this.mountedPanel?.isConnected && records.some(r => this.mountedPanel!.contains(r.target))) {
        // Re-sync in-panel React updates (e.g., Orchestrator row re-render) before paint.
        this.runSafely(() => this.syncDom(panel));
      } else this.scheduleSync();
    });
    this.runSafely(() => this.syncDom());
  }

  public syncConfig(config: RuntimeConfig): void {
    this.config = config;
    this.scheduleSync();
  }

  /** Root flag lets the layout CSS apply on the very frame the menu mounts. */
  private syncFlag(): void {
    document.documentElement.toggleAttribute(FLAG, effortEnabled());
  }

  private addedPanel(records: MutationRecord[]): HTMLElement | null {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement) || !node.isConnected) continue;
        if (node.matches(MODEL_PANEL_SELECTOR)) return node;
        const panel = node.querySelector<HTMLElement>(MODEL_PANEL_SELECTOR);
        if (panel) return panel;
      }
    }
    return null;
  }

  private relevant(record: MutationRecord): boolean {
    // A portal added to body must not cause a search through all existing chats.
    if (record.target instanceof Element) {
      if (record.target.closest('.ha-effort,.ha-orchestrator-icon')) return false;
      if (record.target.closest(RELEVANT_SELECTOR)) return true;
      // Plan text may arrive in a sibling of the panel.
      const menu = this.mountedPanel?.closest('[role="menu"]');
      if (menu?.contains(record.target)) return true;
    }
    const hit = (n: Node) => n instanceof Element
      && (n.matches(RELEVANT_SELECTOR) || !!n.querySelector(RELEVANT_SELECTOR));
    for (const n of record.addedNodes) if (hit(n)) return true;
    for (const n of record.removedNodes) if (hit(n)) return true;
    return false;
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = MODEL_SELECTOR_CSS + effortCss;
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
    if (this.syncTimer !== null) return;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      // Mount/removal is handled synchronously by the observer. A toolbar
      // update must not search the entire conversation for a closed panel.
      this.runSafely(() => this.syncDom(this.mountedPanel?.isConnected ? this.mountedPanel : null));
    }, SYNC_DEBOUNCE_MS);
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

  private createOrchestratorIcon(): HTMLSpanElement {
    const span = document.createElement('span');
    span.className = ORCH_ICON_CLASS;
    span.setAttribute('data-ha-ignore', 'true');
    span.innerHTML = createOrchestratorIconSvg();
    return span;
  }

  private hasNativeLeadingIcon(container: HTMLElement, maxOffset: number): boolean {
    const rect = container.getBoundingClientRect();
    if (!rect.width) return false;
    return Array.from(container.querySelectorAll('svg, img')).some((el) => {
      if (el.closest(`.${ORCH_ICON_CLASS}`)) return false;
      for (let cur: Element | null = el; cur && cur !== container; cur = cur.parentElement) {
        const cs = getComputedStyle(cur);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.05) {
          return false;
        }
      }
      const r = el.getBoundingClientRect();
      if (r.width < 6 || r.height < 6 || r.left - rect.left > maxOffset) return false;
      if (el.tagName.toLowerCase() === 'svg') {
        return el.querySelector('path, circle, rect, polygon, line, polyline, ellipse') !== null;
      }
      return true;
    });
  }

  private injectOrchestratorIcons(modelPanel: HTMLElement): void {
    const items = modelPanel.querySelectorAll<HTMLElement>('[data-testid="model-selector-orchestrator"], [role="menuitem"]');
    for (const item of items) {
      const text = item.textContent ?? '';
      const isNativeOrch = item.matches('[data-testid="model-selector-orchestrator"]');
      if (!isNativeOrch && !ORCHESTRATOR_RE.test(text)) continue;
      if (!isNativeOrch && effortEnabled()) item.setAttribute('data-ha-orch-item', '');

      const existing = item.querySelector<HTMLElement>(`.${ORCH_ICON_CLASS}`);
      if (this.hasNativeLeadingIcon(item, 36)) {
        existing?.remove();
        continue;
      }
      if (existing) continue;

      const itemRect = item.getBoundingClientRect();
      // Check if Antigravity already renders a leading empty spacer box (12-28px wide) for alignment.
      let emptySpacer: HTMLElement | null = null;
      for (const el of item.querySelectorAll<HTMLElement>('span, div')) {
        if (el.childElementCount > 0 || (el.textContent || '').trim().length > 0) continue;
        const r = el.getBoundingClientRect();
        if (r.width >= 12 && r.width <= 28 && r.height >= 12 && r.height <= 28 && r.left - itemRect.left <= 28) {
          emptySpacer = el;
          break;
        }
      }

      const icon = this.createOrchestratorIcon();
      if (emptySpacer) {
        emptySpacer.style.display = 'inline-flex';
        emptySpacer.style.alignItems = 'center';
        emptySpacer.style.justifyContent = 'center';
        emptySpacer.appendChild(icon);
      } else {
        const firstChild = item.firstElementChild;
        if (firstChild && getComputedStyle(firstChild).display.includes('flex')) {
          firstChild.insertBefore(icon, firstChild.firstChild);
        } else {
          item.insertBefore(icon, item.firstChild);
        }
      }
    }
  }

  private trigger: HTMLElement | null = null;
  private plannerTrigger: HTMLElement | null = null;

  private syncTriggerOrchestratorIcon(): void {
    if (!this.trigger?.isConnected) this.trigger = document.querySelector<HTMLElement>(MODEL_TRIGGER_SELECTOR);
    const trigger = this.trigger;
    const active = trigger && effortEnabled() && ORCHESTRATOR_RE.test(trigger.textContent ?? '') ? trigger : null;
    if (active !== this.plannerTrigger) {
      this.plannerTrigger = active;
      if (active) void syncMainWorldPlannerTrigger();
    }
    if (!trigger) return;
    const text = trigger.textContent ?? '';
    const existing = trigger.querySelector<HTMLElement>(`.${ORCH_ICON_CLASS}`);
    if (!ORCHESTRATOR_RE.test(text)) {
      existing?.remove();
      return;
    }
    if (this.hasNativeLeadingIcon(trigger, trigger.getBoundingClientRect().width * 0.45)) {
      existing?.remove();
      return;
    }
    if (existing) return;

    trigger.insertBefore(this.createOrchestratorIcon(), trigger.firstChild);
  }

  private syncDom(modelPanel = document.querySelector<HTMLElement>(MODEL_PANEL_SELECTOR)): void {
    this.syncTriggerOrchestratorIcon();
    this.mountedPanel = modelPanel;
    const enabled = !!modelPanel && effortEnabled();
    modelPanel?.toggleAttribute('data-ha-effort-enabled', enabled);
    if (!modelPanel) {
      this.effort.sync(null, this.config);
      return;
    }

    this.injectOrchestratorIcons(modelPanel);

    for (const child of Array.from(modelPanel.children) as HTMLElement[]) {
      const hasModelItems =
        child.querySelector('[role="menuitem"]') !== null &&
        MODEL_NAME_RE.test(child.textContent ?? '');
      if (hasModelItems) continue;
      const text = child.textContent?.trim() ?? '';
      const planMatch = !UPGRADE_TARGET_RE.test(text) ? PLAN_EXTRACT_RE.exec(text) : null;
      if (planMatch?.[1]) {
        window.dispatchEvent(new CustomEvent(EVENT_PLAN_SCRAPED, { detail: planMatch[1] }));
      }
      if (isHideableModelFooterText(text, false)) {
        child.setAttribute('data-ha-hide-footer', 'true');
      }
    }

    this.effort.sync(enabled ? modelPanel : null, this.config);

    const menu = modelPanel.closest<HTMLElement>('[role="menu"]');
    if (menu) {
      for (const sibling of Array.from(menu.children) as HTMLElement[]) {
        if (sibling === modelPanel) continue;
        const sibText = sibling.textContent ?? '';
        const planMatch = !UPGRADE_TARGET_RE.test(sibText) ? PLAN_EXTRACT_RE.exec(sibText) : null;
        if (planMatch?.[1]) {
          window.dispatchEvent(new CustomEvent(EVENT_PLAN_SCRAPED, { detail: planMatch[1] }));
        }
      }
    }
  }
}
