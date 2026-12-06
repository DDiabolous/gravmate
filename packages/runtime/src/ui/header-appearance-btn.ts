import { formatPluginText, type PluginUiKey } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import { bindNativeTooltip } from './native-tooltip.ts';

const BUTTON_ID = 'ha-header-appearance-btn';
const STYLE_ID = 'ha-header-appearance-btn-style';
const NATIVE_SETTINGS_SELECTOR = '[data-testid="settings-button"]';
const NATIVE_SETTINGS_LABELS = new Set(['Settings', '设置', '設定', '설정']);
const GENERAL_TAB_LABELS = new Set(['General', '通用', '常规', '常規', '一般', '일반']);
const APPEARANCE_TAB_LABELS = new Set(['Appearance', '外观', '外觀', '外観', '외관']);

const BUTTON_CSS = `
#${BUTTON_ID} {
  appearance: none;
  border: 0;
  outline: none;
  margin: 0;
  padding: 0;
  width: 28px;
  height: 28px;
  border-radius: var(--nux-radius-pill, 9999px);
  background: transparent;
  color: inherit;
  opacity: 0.72;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  cursor: pointer;
  -webkit-app-region: no-drag;
  transition: opacity 140ms ease, background-color 140ms ease, transform 120ms ease;
}
#${BUTTON_ID}:hover {
  opacity: 1;
  background-color: color-mix(in srgb, currentColor 8%, transparent);
}
#${BUTTON_ID}:active {
  transform: scale(0.93);
}
#${BUTTON_ID}:focus-visible {
  opacity: 1;
  box-shadow: 0 0 0 2px var(--ha-accent, color-mix(in srgb, currentColor 28%, transparent));
}
#${BUTTON_ID} svg {
  width: 16px;
  height: 16px;
  display: block;
  pointer-events: none;
}
`;

const PALETTE_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/>' +
  '<circle cx="13.5" cy="6.5" r="0.7" fill="currentColor"/>' +
  '<circle cx="17.5" cy="10.5" r="0.7" fill="currentColor"/>' +
  '<circle cx="6.5" cy="12.5" r="0.7" fill="currentColor"/>' +
  '<circle cx="8.5" cy="7.5" r="0.7" fill="currentColor"/>' +
  '</svg>';

export class HeaderAppearanceButton {
  private config: RuntimeConfig;
  private observer: MutationObserver | null = null;
  private rafId: number | null = null;
  private buttonEl: HTMLButtonElement | null = null;
  private resizeHandler: (() => void) | null = null;

  constructor(config: RuntimeConfig) {
    this.config = config;
  }

  start(): void {
    if (typeof document === 'undefined' || !document.body) return;
    this.ensureStyle();
    this.scheduleSync();

    if (typeof MutationObserver === 'function') {
      this.observer = new MutationObserver(() => {
        this.scheduleSync();
      });
      this.observer.observe(document.body, { childList: true, subtree: true });
    }
    this.resizeHandler = () => this.scheduleSync();
    window.addEventListener('resize', this.resizeHandler, { passive: true });
  }

  syncConfig(config: RuntimeConfig): void {
    this.config = config;
    if (this.buttonEl) {
      const label = this.t('appearance.quickEntry');
      this.buttonEl.setAttribute('aria-label', label);
    }
  }

  private t(key: PluginUiKey): string {
    return formatPluginText(this.config, key);
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = BUTTON_CSS;
    (document.head ?? document.documentElement).appendChild(style);
  }

  private scheduleSync(): void {
    if (this.rafId !== null) return;
    const run = () => {
      this.rafId = null;
      this.mountOrUpdate();
    };
    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame(run);
    } else {
      run();
    }
  }

  private findTopRightAnchor(): HTMLButtonElement | null {
    const winW = window.innerWidth;
    if (winW < 360) return null;

    const candidates: Array<{ btn: HTMLButtonElement; left: number }> = [];
    for (const btn of document.querySelectorAll<HTMLButtonElement>('button')) {
      if (btn.id === BUTTON_ID) continue;
      if (btn.closest('[data-ha-ignore="true"], [role="dialog"], dialog, [aria-modal="true"]')) continue;
      const rect = btn.getBoundingClientRect();
      if (rect.top < 0 || rect.top > 44) continue;
      if (rect.width < 18 || rect.width > 44 || rect.height < 18 || rect.height > 44) continue;
      if (rect.right < winW - 180) continue;
      if (!btn.querySelector('svg')) continue;
      if ((btn.textContent || '').trim().length > 0) continue;

      const parent = btn.parentElement;
      if (!parent || parent === document.body) continue;
      const pcs = getComputedStyle(parent);
      if (pcs.display !== 'flex' && pcs.display !== 'inline-flex') continue;
      if (pcs.flexDirection === 'column' || pcs.flexDirection === 'column-reverse') continue;

      candidates.push({ btn, left: rect.left });
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.left - b.left);
    return candidates[0]!.btn;
  }

  private ensureButton(): HTMLButtonElement {
    let btn = this.buttonEl ?? (document.getElementById(BUTTON_ID) as HTMLButtonElement | null);
    if (!btn) {
      btn = document.createElement('button');
      btn.id = BUTTON_ID;
      btn.type = 'button';
      btn.setAttribute('data-ha-ignore', 'true');
      btn.innerHTML = PALETTE_SVG;
      bindNativeTooltip(btn);
      btn.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.openAppearanceSettings();
      });
    }
    const label = this.t('appearance.quickEntry');
    if (btn.getAttribute('aria-label') !== label) {
      btn.setAttribute('aria-label', label);
    }
    this.buttonEl = btn;
    return btn;
  }

  private mountOrUpdate(): void {
    const anchor = this.findTopRightAnchor();
    if (!anchor?.parentElement) return;
    const btn = this.ensureButton();
    const parent = anchor.parentElement;
    if (btn.parentElement !== parent || btn.nextElementSibling !== anchor) {
      parent.insertBefore(btn, anchor);
    }
  }

  private findSettingsDialog(): HTMLElement | null {
    const dialogs = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open], [aria-modal="true"]'),
    ).filter((d) => !d.closest('[data-ha-ignore]') && !d.hasAttribute('data-ha-ignore'));
    return dialogs[dialogs.length - 1] ?? null;
  }

  private selectAppearanceOrGeneralTab(dialog: HTMLElement): boolean {
    const controls = Array.from(
      dialog.querySelectorAll<HTMLElement>('button, a, [role="button"], [role="tab"]'),
    ).filter((el) => !el.closest('[data-ha-ignore]'));

    const appearanceTab = controls.find((el) => APPEARANCE_TAB_LABELS.has(el.textContent?.trim() ?? ''));
    if (appearanceTab) {
      appearanceTab.click();
      return true;
    }
    const generalTab = controls.find((el) => GENERAL_TAB_LABELS.has(el.textContent?.trim() ?? ''));
    if (generalTab) {
      generalTab.click();
      return true;
    }
    return false;
  }

  private openAppearanceSettings(): void {
    if (!this.findSettingsDialog()) {
      const nativeBtn =
        document.querySelector<HTMLElement>(NATIVE_SETTINGS_SELECTOR) ??
        Array.from(document.querySelectorAll<HTMLElement>('button, a, [role="button"]')).find((el) => {
          if (el.closest('[data-ha-ignore="true"]')) return false;
          return NATIVE_SETTINGS_LABELS.has(el.textContent?.trim() ?? '');
        }) ??
        null;
      if (!nativeBtn) return;
      nativeBtn.click();
    }

    const selectTab = (): boolean => {
      const dialog = this.findSettingsDialog();
      return dialog !== null && this.selectAppearanceOrGeneralTab(dialog);
    };
    if (selectTab() || typeof MutationObserver !== 'function') return;

    const waitObserver = new MutationObserver(() => {
      if (!selectTab()) return;
      waitObserver.disconnect();
      clearTimeout(timer);
    });
    const timer = setTimeout(() => waitObserver.disconnect(), 1200);
    waitObserver.observe(document.body, { childList: true, subtree: true });
  }
}
