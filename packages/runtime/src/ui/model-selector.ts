import type { RuntimeConfig } from '../types.ts';
import { EVENT_PLAN_SCRAPED } from './sidebar-footer.ts';

const STYLE_ID = 'ha-model-selector-style';
const MODEL_PANEL_SELECTOR = '[data-testid="model-selector-panel"]';
const SYNC_DEBOUNCE_MS = 60;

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
/* Hide native "View Usage" and "Google AI Pro Upgrade" footer blocks while keeping native model & effort submenus intact */
[role="menu"]:has(${MODEL_PANEL_SELECTOR}) > :not(${MODEL_PANEL_SELECTOR}),
${MODEL_PANEL_SELECTOR} > [role="separator"],
${MODEL_PANEL_SELECTOR} > div:has([data-testid="model-selector-view-usage"]),
${MODEL_PANEL_SELECTOR} [data-testid="model-selector-view-usage"],
${MODEL_PANEL_SELECTOR} [data-ha-hide-footer="true"] {
  display: none !important;
}
`;

export class ModelSelectorEnhancer {
  private observer: MutationObserver | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(_initialConfig: RuntimeConfig) {}

  public start(): void {
    this.ensureStyle();
    this.observer = new MutationObserver(() => this.scheduleSync());
    this.observeBody();
    this.scheduleSync();
  }

  public syncConfig(_config: RuntimeConfig): void {
    this.scheduleSync();
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = MODEL_SELECTOR_CSS;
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
      this.runSafely(() => this.syncDom());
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

  private syncDom(): void {
    const modelPanel = document.querySelector<HTMLElement>(MODEL_PANEL_SELECTOR);
    if (!modelPanel) return;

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
