import { formatPluginText, type PluginUiKey } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import {
  findAppearanceGroupCard,
  findAppearancePlacement,
  getDropdownTextStyle,
  isSettingsColumn,
} from './appearance-settings-dom.ts';
import {
  BUILTIN_THEME_IDS,
  sanitizePetUserTitle,
  type AppearanceManager,
  type AppearancePreferences,
} from './appearance-manager.ts';
import { nativeStyleSampler } from './native-style-sampler.ts';
import { bindNativeTooltip } from './native-tooltip.ts';
import {
  closeNativeDropdownMenu,
  createNativeDropdownTrigger,
  syncNativeDropdownTrigger,
  toggleNativeDropdownMenu,
} from './native-dropdown.ts';

const SECTION_ID = 'ha-settings-appearance-section';
const THEME_ROW_ID = 'ha-appearance-theme-row';
const STYLE_ID = 'ha-settings-appearance-style';
const SYNC_ICON_SVG =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 8a5.5 5.5 0 0 1-9.39 3.89M2.5 8a5.5 5.5 0 0 1 9.39-3.89"/><path d="M11.9 2.5v2.2h-2.2M4.1 13.5v-2.2h2.2"/></svg>';
const CHECK_ICON_SVG =
  '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.4l3 3 6-6.4"/></svg>';

const SECTION_CSS = `
#${SECTION_ID} {
  display: flex;
  flex-direction: column;
  gap: var(--ha-ap-section-gap, 28px);
  margin-block-end: 0;
  inline-size: 100%;
  min-inline-size: 0;
  font-family: var(--ha-ap-label-family, inherit);
  font-size: var(--ha-ap-label-size, 14px);
  font-weight: var(--ha-ap-label-weight, 400);
  line-height: var(--ha-ap-label-line, 1.4);
  color: inherit;
  box-sizing: border-box;
}
#${SECTION_ID} .ha-ap-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
#${SECTION_ID} .ha-ap-heading {
  font-family: var(--ha-ap-heading-family, inherit);
  font-size: var(--ha-ap-heading-size, inherit);
  font-weight: var(--ha-ap-heading-weight, 600);
  font-style: var(--ha-ap-heading-style, normal);
  font-variation-settings: var(--ha-ap-heading-variation, normal);
  line-height: var(--ha-ap-heading-line, 1.4);
  letter-spacing: var(--ha-ap-heading-spacing, normal);
  color: var(--ha-ap-heading-color, inherit);
  margin: 0;
}
#${SECTION_ID} .ha-ap-card {
  border: var(--ha-ap-card-border, 1px solid color-mix(in srgb, currentColor 8%, transparent));
  border-radius: var(--ha-ap-card-radius, 16px);
  overflow: hidden;
  background-color: var(--ha-ap-card-bg, transparent);
}
#${SECTION_ID} .ha-ap-row,
#${THEME_ROW_ID} {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px 16px;
  padding: var(--ha-ap-row-y, 9px) var(--ha-ap-row-x, 14px);
  border-bottom: var(--ha-ap-row-divider, 1px solid color-mix(in srgb, currentColor 8%, transparent));
  box-sizing: border-box;
  transition: border-color 180ms ease;
}
#${SECTION_ID} .ha-ap-row:last-child {
  border-bottom: 0;
}
#${SECTION_ID} .ha-ap-row:has(+ .ha-ap-collapse[data-open="false"]) {
  border-bottom-color: transparent;
}
#${SECTION_ID} .ha-ap-collapse {
  display: grid;
  grid-template-rows: 1fr;
  opacity: 1;
  transition: grid-template-rows 240ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease;
}
#${SECTION_ID} .ha-ap-collapse[data-open="false"] {
  grid-template-rows: 0fr;
  opacity: 0;
  pointer-events: none;
}
#${SECTION_ID} .ha-ap-collapse-inner {
  overflow: hidden;
  min-height: 0;
}
#${SECTION_ID} .ha-ap-collapse-inner > .ha-ap-row:last-child {
  border-bottom: 0;
}
#${SECTION_ID} .ha-ap-label,
#${THEME_ROW_ID} .ha-ap-label {
  color: var(--ha-ap-label-color, inherit);
  font-family: var(--ha-ap-label-family, inherit);
  font-size: var(--ha-ap-label-size, 14px);
  font-weight: var(--ha-ap-label-weight, 400);
  line-height: var(--ha-ap-label-line, 1.4);
}
#${SECTION_ID} .ha-ap-controls,
#${THEME_ROW_ID} .ha-ap-controls {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
#${SECTION_ID} .ha-ap-input-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
  width: calc(var(--ha-ap-control-width, 120px) - 12px);
  min-width: 96px;
  max-width: 100%;
  height: var(--ha-ap-control-height, 32px);
  border-radius: 9999px;
  background: rgba(10, 10, 12, 0.03);
  border: 1px solid rgba(10, 10, 12, 0.09);
  box-sizing: border-box;
  transition: border-color 140ms ease, box-shadow 140ms ease, background 140ms ease;
}
html[data-ha-color-scheme="dark"] #${SECTION_ID} .ha-ap-input-wrap {
  background: rgba(255, 255, 255, 0.035);
  border-color: rgba(255, 255, 255, 0.08);
}
#${SECTION_ID} .ha-ap-input-wrap:hover {
  background: rgba(10, 10, 12, 0.045);
  border-color: rgba(10, 10, 12, 0.16);
}
html[data-ha-color-scheme="dark"] #${SECTION_ID} .ha-ap-input-wrap:hover {
  background: rgba(255, 255, 255, 0.055);
  border-color: rgba(255, 255, 255, 0.16);
}
#${SECTION_ID} .ha-ap-input-wrap:focus-within {
  border-color: color-mix(in srgb, var(--ha-accent, #2f71e3) 65%, transparent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ha-accent, #2f71e3) 18%, transparent);
}
#${SECTION_ID} .ha-ap-input {
  width: 100%;
  height: 100%;
  padding: 0 24px 0 11px;
  border: 0;
  border-radius: 9999px;
  outline: none !important;
  box-shadow: none !important;
  background: transparent;
  color: var(--foreground, inherit);
  font-family: var(--ha-ap-control-family, var(--ha-ap-label-family, inherit));
  font-size: 13px;
  font-weight: var(--ha-ap-control-weight, 400);
  line-height: var(--ha-ap-control-line, 20px);
  letter-spacing: var(--ha-ns-btn-spacing, normal);
  box-sizing: border-box;
}
#${SECTION_ID} .ha-ap-input:focus,
#${SECTION_ID} .ha-ap-input:focus-visible {
  outline: none !important;
  box-shadow: none !important;
}
#${SECTION_ID} .ha-ap-input::placeholder {
  color: currentColor;
  opacity: 0.45;
}
#${SECTION_ID} .ha-ap-input-clear {
  position: absolute;
  right: 7px;
  top: 50%;
  transform: translateY(-50%);
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: currentColor;
  opacity: 0.45;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: opacity 120ms ease, background 120ms ease;
}
#${SECTION_ID} .ha-ap-input-clear:hover {
  opacity: 0.9;
  background: color-mix(in srgb, currentColor 10%, transparent);
}
#${SECTION_ID} .ha-ap-input-clear[hidden] {
  display: none;
}
/* Native-matched Segmented Control */
#${SECTION_ID} .ha-ap-segmented {
  display: inline-flex;
  align-items: center;
  height: var(--ha-ns-track-h, 32px);
  padding: var(--ha-ns-track-pad, 2px);
  gap: var(--ha-ns-track-gap, 2px);
  border-radius: var(--ha-ns-track-radius, 9999px);
  background: var(--ha-ns-track-bg, rgba(10, 10, 12, 0.055));
  border: var(--ha-ns-track-border, 1px solid rgba(10, 10, 12, 0.06));
  box-sizing: border-box;
}
#${SECTION_ID} .ha-ap-seg-btn {
  appearance: none;
  border: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--ha-ns-inactive-color, rgb(63, 63, 70));
  opacity: var(--ha-ns-inactive-opacity, 1);
  height: var(--ha-ns-btn-h, 26px);
  padding: var(--ha-ns-btn-pad, 0px 8px);
  border-radius: var(--ha-ns-btn-radius, 9999px);
  font-family: var(--ha-ns-btn-family, var(--ha-ap-control-family, inherit));
  font-size: var(--ha-ns-btn-size, 14px);
  font-weight: var(--ha-ns-btn-weight, 400);
  line-height: var(--ha-ns-btn-line, 20px);
  letter-spacing: var(--ha-ns-btn-spacing, normal);
  box-sizing: border-box;
  cursor: pointer;
  transition: background 140ms ease, color 140ms ease, opacity 140ms ease, box-shadow 140ms ease;
}
#${SECTION_ID} .ha-ap-seg-btn:hover {
  opacity: 0.95;
}
#${SECTION_ID} .ha-ap-seg-btn[aria-pressed="true"] {
  opacity: 1;
  background: var(--ha-ns-active-bg, rgb(255, 255, 255));
  color: var(--ha-ns-active-color, rgb(10, 10, 12));
  border: var(--ha-ns-active-border, 0);
  box-shadow: var(--ha-ns-active-shadow, rgb(255, 255, 255) 0px 1px 0px 0px inset, rgba(10, 10, 12, 0.067) 0px 0px 0px 0.5px, rgba(10, 10, 12, 0.05) 0px 1px 2px 0px, rgba(10, 10, 12, 0.04) 0px 3px 6px -2px);
}
html[data-ha-color-scheme="dark"] #${SECTION_ID} .ha-ap-seg-btn[aria-pressed="true"] {
  background: var(--ha-ns-active-bg, rgb(36, 37, 42));
  color: var(--ha-ns-active-color, rgb(255, 255, 255));
  box-shadow: var(--ha-ns-active-shadow, none);
}
/* Icon-only action buttons (Preview / Import) */
#${SECTION_ID} .ha-ap-icon-btn,
#${THEME_ROW_ID} .ha-ap-icon-btn {
  appearance: none;
  border: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--ha-ap-control-height, 28px);
  height: var(--ha-ap-control-height, 28px);
  padding: 0;
  border-radius: 9999px;
  background: var(--ha-ap-control-bg, color-mix(in srgb, currentColor 6%, transparent));
  color: var(--ha-ap-control-color, inherit);
  cursor: pointer;
  box-sizing: border-box;
  transition: background 140ms ease, border-color 140ms ease;
}
#${SECTION_ID} .ha-ap-icon-btn:hover,
#${THEME_ROW_ID} .ha-ap-icon-btn:hover {
  background: color-mix(in srgb, currentColor 11%, transparent);
  border-color: color-mix(in srgb, currentColor 16%, transparent);
}
#${SECTION_ID} .ha-ap-icon-btn svg,
#${THEME_ROW_ID} .ha-ap-icon-btn svg {
  width: 14px;
  height: 14px;
  display: block;
}
@keyframes ha-ap-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}
#${SECTION_ID} .ha-ap-icon-btn[data-sync-state="spinning"] svg {
  animation: ha-ap-spin 360ms cubic-bezier(0.4, 0, 0.2, 1) infinite;
}
#${SECTION_ID} .ha-ap-icon-btn[data-sync-state="done"] {
  color: var(--ha-accent, #6366f1);
}
#${SECTION_ID} :is(button, input:not(.ha-ap-input)):focus-visible,
#${THEME_ROW_ID} :is(button, input:not(.ha-ap-input)):focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -2px;
}
/* Native-matched Switch (cached from native switches: 44x24px, 16px thumb, 4px inset) */
#${SECTION_ID} .ha-ap-switch {
  appearance: none;
  border: var(--ha-nt-off-border, 0);
  position: relative;
  width: var(--ha-nt-w, 44px);
  height: var(--ha-nt-h, 24px);
  border-radius: 9999px;
  background: var(--ha-nt-off-bg, rgb(216, 216, 216));
  cursor: pointer;
  flex-shrink: 0;
  box-sizing: border-box;
  transition: background 160ms ease, border-color 160ms ease;
}
html[data-ha-color-scheme="dark"] #${SECTION_ID} .ha-ap-switch {
  background: var(--ha-nt-off-bg, rgba(255, 255, 255, 0.075));
}
#${SECTION_ID} .ha-ap-switch::after {
  content: '';
  position: absolute;
  top: var(--ha-nt-thumb-inset, 4px);
  left: var(--ha-nt-thumb-inset, 4px);
  width: var(--ha-nt-thumb, 16px);
  height: var(--ha-nt-thumb, 16px);
  border-radius: 9999px;
  background: var(--ha-nt-thumb-bg, rgb(255, 255, 255));
  box-shadow: var(--ha-nt-thumb-shadow, rgba(0, 0, 0, 0.18) 0px 1px 2px 0px, rgba(0, 0, 0, 0.04) 0px 0px 0px 0.5px);
  transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
}
#${SECTION_ID} .ha-ap-switch[aria-checked="true"] {
  background: var(--ha-nt-on-bg, rgb(47, 117, 195));
  border: var(--ha-nt-on-border, 0);
}
html[data-ha-color-scheme="dark"] #${SECTION_ID} .ha-ap-switch[aria-checked="true"] {
  background: var(--ha-nt-on-bg, rgb(47, 113, 227));
}
#${SECTION_ID} .ha-ap-switch[aria-checked="true"]::after {
  transform: translateX(calc(var(--ha-nt-w, 44px) - var(--ha-nt-thumb, 16px) - 2 * var(--ha-nt-thumb-inset, 4px)));
}
#${SECTION_ID} .ha-ap-pill-del {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 15px;
  height: 15px;
  border-radius: 9999px;
  margin-left: 2px;
  font-size: 11px;
  line-height: 1;
  opacity: 0.55;
  transition: opacity 120ms ease, background 120ms ease;
}
#${SECTION_ID} .ha-ap-pill-del:hover {
  opacity: 1;
  background: color-mix(in srgb, currentColor 14%, transparent);
}
`;

export class SettingsAppearanceInjector {
  private config: RuntimeConfig;
  private readonly manager: AppearanceManager;
  private observer: MutationObserver | null = null;
  private unsubscribe: (() => void) | null = null;
  private scheduled = false;
  private nativeAppearance: ReturnType<typeof findAppearanceGroupCard> = null;
  private placement: ReturnType<typeof findAppearancePlacement> = null;

  private retryTimers: ReturnType<typeof setTimeout>[] = [];
  private syncAnimState: 'idle' | 'spinning' | 'done' = 'idle';
  private syncResetTimer: ReturnType<typeof setTimeout> | null = null;
  private lastSectionRenderSig = '';

  constructor(config: RuntimeConfig, manager: AppearanceManager) {
    this.config = { ...config };
    this.manager = manager;
  }

  start(): void {
    if (!document.body) return;
    this.ensureStyle();
    nativeStyleSampler.start();
    this.tryMount();

    this.observer?.disconnect();
    this.observer = new MutationObserver(() => this.scheduleMountRetries());
    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributeFilter: ['hidden', 'aria-hidden', 'data-state'],
    });
    this.observer.observe(document.documentElement, { attributeFilter: ['class', 'style', 'data-theme'] });

    // Catch Settings open & tab switches immediately without waiting for unrelated DOM mutations
    const onInteract = () => this.scheduleMountRetries();
    document.addEventListener('click', onInteract, { passive: true, capture: true });
    document.addEventListener('keydown', onInteract, { passive: true, capture: true });

    this.unsubscribe?.();
    this.unsubscribe = this.manager.subscribe(() => this.refreshMounted());
  }

  syncConfig(next: RuntimeConfig): void {
    this.config = { ...next };
    this.refreshMounted();
    this.scheduleMountRetries();
  }

  private t(key: PluginUiKey): string {
    return formatPluginText(this.config, key);
  }

  private scheduleMountRetries(): void {
    this.scheduleCheck();
    for (const t of this.retryTimers) clearTimeout(t);
    this.retryTimers = [
      setTimeout(() => this.tryMount(), 50),
      setTimeout(() => this.tryMount(), 160),
    ];
  }

  private scheduleCheck(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    const run = () => {
      this.scheduled = false;
      this.tryMount();
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      queueMicrotask(run);
    }
  }

  private ensureStyle(): void {
    if (document.getElementById(STYLE_ID) || !document.head) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute('data-ha-ignore', 'true');
    style.textContent = SECTION_CSS;
    document.head.appendChild(style);
  }

  private syncNativeStyles(section: HTMLElement): void {
    if (section.parentElement) {
      const parentStyle = getComputedStyle(section.parentElement);
      const rowGap = Number.parseFloat(parentStyle.rowGap);
      if (Number.isFinite(rowGap) && rowGap >= 12) {
        section.style.setProperty('--ha-ap-section-gap', `${Math.round(rowGap)}px`);
      }
    }
    if (this.placement?.conversationHeading.isConnected) {
      const heading = getDropdownTextStyle(this.placement.conversationHeading);
      section.style.setProperty('--ha-ap-heading-family', heading.fontFamily);
      section.style.setProperty('--ha-ap-heading-size', heading.fontSize);
      section.style.setProperty('--ha-ap-heading-weight', heading.fontWeight);
      section.style.setProperty('--ha-ap-heading-style', heading.fontStyle);
      section.style.setProperty('--ha-ap-heading-variation', heading.fontVariationSettings);
      section.style.setProperty('--ha-ap-heading-line', heading.lineHeight);
      section.style.setProperty('--ha-ap-heading-spacing', heading.letterSpacing);
      section.style.setProperty('--ha-ap-heading-color', heading.color);
    }
    const target = this.nativeAppearance;
    if (!target?.card.isConnected) return;
    const cardStyle = getComputedStyle(target.card);
    const native = target.nativeDropdown;
    const labelEl = native?.label ?? target.card;
    const labelStyle = getComputedStyle(labelEl);
    const vars: Record<string, string> = {
      'label-family': labelStyle.fontFamily,
      'label-size': labelStyle.fontSize,
      'label-weight': labelStyle.fontWeight,
      'label-line': labelStyle.lineHeight,
      'label-color': labelStyle.color,
      'card-border': cardStyle.borderTopWidth === '0px' ? '' : cardStyle.borderTop,
      'card-radius': cardStyle.borderRadius === '0px' ? '' : cardStyle.borderRadius,
      'card-bg': cardStyle.backgroundColor,
    };

    if (native) {
      const rowRect = native.row.getBoundingClientRect();
      const triggerRect = native.trigger.getBoundingClientRect();
      const rowW = native.row.offsetWidth;
      const rowH = native.row.offsetHeight;
      const triggerH = native.trigger.offsetHeight || triggerRect.height;
      if ((rowH || rowRect.height) && triggerH) {
        // Compensate for dialog entrance transform: scale(...) animations so first paint matches final 1:1 layout.
        const scaleX = rowW > 0 && rowRect.width > 0 ? rowRect.width / rowW : 1;
        const scaleY = rowH > 0 && rowRect.height > 0 ? rowRect.height / rowH : 1;
        const triggerStyle = getComputedStyle(native.trigger);
        const textStyle = getDropdownTextStyle(native.trigger);
        const divider = getComputedStyle(native.row);
        Object.assign(vars, {
          'row-x': `${Math.max(0, Math.round((native.label.getBoundingClientRect().left - rowRect.left) / scaleX))}px`,
          'row-y': `${Math.max(0, Math.round((triggerRect.top - rowRect.top) / scaleY))}px`,
          'row-divider': divider.borderBottomWidth === '0px' ? '' : divider.borderBottom,
          'control-height': `${Math.round(triggerH)}px`,
          'control-family': textStyle.fontFamily,
          'control-size': textStyle.fontSize,
          'control-weight': textStyle.fontWeight,
          'control-line': textStyle.lineHeight,
          'control-color': textStyle.color,
          'control-bg': triggerStyle.backgroundColor === 'rgba(0, 0, 0, 0)' ? '' : triggerStyle.backgroundColor,
        });
      }
    }

    for (const [key, value] of Object.entries(vars)) {
      section.style.setProperty(`--ha-ap-${key}`, value);
      const themeRow = document.getElementById(THEME_ROW_ID);
      if (themeRow) themeRow.style.setProperty(`--ha-ap-${key}`, value);
    }

    // Sample native segmented control, dropdown trigger & switch styles (cached per color scheme)
    nativeStyleSampler.sampleControlsIn(section.parentElement ?? document, native?.trigger);
    nativeStyleSampler.applyControlMetrics(section);
    const triggerMetrics = nativeStyleSampler.getTriggerMetrics();
    const controlW = native?.trigger.offsetWidth || triggerMetrics?.width;
    if (controlW && controlW >= 72) {
      section.style.setProperty('--ha-ap-control-width', `${Math.round(controlW)}px`);
    }

    // Keep theme & pet dropdown triggers pixel-aligned with native Settings dropdowns
    const themeRow = document.getElementById(THEME_ROW_ID);
    for (const container of [section, themeRow]) {
      if (!container) continue;
      for (const btn of container.querySelectorAll<HTMLElement>('.ha-nd-trigger')) {
        syncNativeDropdownTrigger(btn, native?.trigger);
      }
    }
  }

  private syncNativeColorModeLabel(target: NonNullable<ReturnType<typeof findAppearanceGroupCard>>): void {
    const expected = this.t('appearance.nativeColorMode');
    const known = new Set(['Theme', '主题', '主題', 'テーマ', '테마', 'Color Mode', '颜色模式', '顏色模式', 'カラーモード', '색상 모드', expected]);
    for (const leaf of target.firstRow.querySelectorAll<HTMLElement>('div, span, p, label')) {
      if (leaf.childElementCount > 0 || leaf.closest('button')) continue;
      const txt = leaf.textContent?.trim();
      if (txt && known.has(txt)) {
        leaf.setAttribute('data-ha-ignore', 'true');
        if (txt !== expected) leaf.textContent = expected;
        break;
      }
    }
  }

  private mountThemeRowInNativeCard(target: NonNullable<ReturnType<typeof findAppearanceGroupCard>>): void {
    this.syncNativeColorModeLabel(target);
    let themeRow = document.getElementById(THEME_ROW_ID) as HTMLDivElement | null;
    if (!themeRow) {
      themeRow = document.createElement('div');
      themeRow.id = THEME_ROW_ID;
      themeRow.setAttribute('data-ha-ignore', 'true');
      this.renderThemeRowContents(themeRow, this.manager.getPreferences());
    }
    if (target.firstRow.nextElementSibling !== themeRow) {
      target.firstRow.after(themeRow);
    }
  }

  private tryMount(): void {
    const existing = document.getElementById(SECTION_ID);
    const inExpectedSpot =
      existing &&
      this.placement &&
      this.nativeAppearance?.card.isConnected &&
      this.nativeAppearance.card.checkVisibility({ visibilityProperty: true }) &&
      (this.placement.anchor
        ? existing.nextElementSibling === this.placement.anchor
        : this.placement.afterTarget
          ? existing.previousElementSibling === this.placement.afterTarget
          : false);
    if (
      inExpectedSpot && this.placement?.anchor &&
      this.placement.conversationHeading.checkVisibility({ visibilityProperty: true }) &&
      existing.parentElement && isSettingsColumn(existing.parentElement)
    ) {
      this.mountThemeRowInNativeCard(this.nativeAppearance!);
      this.syncNativeStyles(existing);
      return;
    }

    const nativeAppearance = findAppearanceGroupCard(this.config);
    const placement = nativeAppearance && findAppearancePlacement(this.config, nativeAppearance);
    if (!placement || !nativeAppearance) {
      existing?.remove();
      document.getElementById(THEME_ROW_ID)?.remove();
      return;
    }

    const headingChanged = placement.conversationHeading !== this.placement?.conversationHeading;
    this.placement = placement;
    this.nativeAppearance = nativeAppearance;

    const section = existing ?? document.createElement('div');
    section.id = SECTION_ID;
    section.setAttribute('data-ha-ignore', 'true');
    if (!existing || headingChanged) this.renderSection(section, this.manager.getPreferences());
    if (placement.anchor) {
      if (section.nextElementSibling !== placement.anchor) placement.anchor.before(section);
    } else if (placement.afterTarget) {
      if (section.previousElementSibling !== placement.afterTarget) placement.afterTarget.after(section);
    }
    this.mountThemeRowInNativeCard(nativeAppearance);
    this.syncNativeStyles(section);
  }

  private getSectionRenderSig(prefs: AppearancePreferences): string {
    const petsSig = this.manager
      .getInstalledPets()
      .map((p) => `${p.id}:${p.displayName}`)
      .join(',');
    return `${this.config.locale}|${prefs.activePetId}|${petsSig}`;
  }

  private patchSectionInPlace(section: HTMLElement, prefs: AppearancePreferences): boolean {
    const petCard = section.querySelector<HTMLElement>('[data-ha-pet-perch="true"]');
    if (!petCard) return false;

    const petEnabledSw = petCard.querySelector<HTMLButtonElement>('[data-ha-switch="petEnabled"]');
    if (petEnabledSw) petEnabledSw.setAttribute('aria-checked', String(prefs.petEnabled));

    const petDetailsCollapse = petCard.querySelector<HTMLElement>('[data-ha-collapse="petDetails"]');
    if (petDetailsCollapse) {
      petDetailsCollapse.dataset.open = String(prefs.petEnabled);
      petDetailsCollapse.inert = !prefs.petEnabled;
    }

    const bubbleSw = petCard.querySelector<HTMLButtonElement>('[data-ha-switch="petBubbleEnabled"]');
    if (bubbleSw) bubbleSw.setAttribute('aria-checked', String(prefs.petBubbleEnabled));

    const activityCollapse = petCard.querySelector<HTMLElement>('[data-ha-collapse="petActivity"]');
    if (activityCollapse) {
      activityCollapse.dataset.open = String(prefs.petBubbleEnabled);
      activityCollapse.inert = !prefs.petBubbleEnabled;
    }

    const modeSeg = petCard.querySelector<HTMLElement>('[data-ha-seg="petMode"]');
    if (modeSeg) {
      for (const btn of modeSeg.querySelectorAll<HTMLButtonElement>('.ha-ap-seg-btn')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.value === prefs.petMode));
      }
    }

    const activitySeg = petCard.querySelector<HTMLElement>('[data-ha-seg="petActivity"]');
    if (activitySeg) {
      for (const btn of activitySeg.querySelectorAll<HTMLButtonElement>('.ha-ap-seg-btn')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.value === prefs.petActivity));
      }
    }

    const titleInput = petCard.querySelector<HTMLInputElement>('[data-ha-input="petUserTitle"]');
    if (titleInput && document.activeElement !== titleInput && titleInput.value !== prefs.petUserTitle) {
      titleInput.value = prefs.petUserTitle;
      const clearBtn = titleInput.parentElement?.querySelector<HTMLButtonElement>('.ha-ap-input-clear');
      if (clearBtn) clearBtn.hidden = !prefs.petUserTitle;
    }

    return true;
  }

  private refreshMounted(): void {
    const prefs = this.manager.getPreferences();
    const section = document.getElementById(SECTION_ID);
    if (section && section.isConnected) {
      const nextSig = this.getSectionRenderSig(prefs);
      if (nextSig !== this.lastSectionRenderSig || !this.patchSectionInPlace(section, prefs)) {
        this.renderSection(section, prefs);
      }
    }
    const themeRow = document.getElementById(THEME_ROW_ID);
    if (themeRow && themeRow.isConnected) {
      this.renderThemeRowContents(themeRow, prefs);
    }
    if (this.nativeAppearance?.card.isConnected) {
      this.syncNativeColorModeLabel(this.nativeAppearance);
    }
    if (section && section.isConnected) {
      this.syncNativeStyles(section);
    }
  }

  private createGroupHeading(key: PluginUiKey): HTMLHeadingElement {
    const reference = this.placement?.conversationHeading.closest('h1, h2, h3, h4, h5, h6, [role="heading"]');
    const tag = reference?.localName ?? '';
    const level = reference?.getAttribute('aria-level') ?? '';
    const headingTag = /^h[1-6]$/.test(tag) ? tag : /^[1-6]$/.test(level) ? `h${level}` : 'h2';
    const heading = document.createElement(headingTag) as HTMLHeadingElement;
    heading.className = 'ha-ap-heading';
    heading.textContent = this.t(key);
    return heading;
  }

  private closeDropdownMenu(): void {
    closeNativeDropdownMenu(true);
  }

  private renderThemeRowContents(themeRow: HTMLElement, prefs: AppearancePreferences): void {
    this.closeDropdownMenu();
    themeRow.textContent = '';

    const themeLabel = document.createElement('div');
    themeLabel.className = 'ha-ap-label';
    themeLabel.textContent = this.t('appearance.suite.rowLabel');

    const themeControls = document.createElement('div');
    themeControls.className = 'ha-ap-controls';

    // Order: Preview icon -> Import icon -> Dropdown selector
    const previewBtn = this.buildIconButton(
      this.t('appearance.suite.previewSplash'),
      '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4.5 3.2c0-.6.65-.97 1.17-.66l7.2 4.3a.77.77 0 0 1 0 1.32l-7.2 4.3c-.52.31-1.17-.06-1.17-.66V3.2z"/></svg>',
      () => {
        void this.manager.previewActiveThemeSplash(this.t('appearance.splash.previewHint'));
      },
    );

    const importThemeBtn = this.buildIconButton(
      this.t('appearance.suite.importTheme'),
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v7.5m0 0-2.8-2.8M8 10l2.8-2.8M3 11.5v1a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5v-1"/></svg>',
      () => {
        void this.manager.importThemePackage();
      },
    );

    const installedThemes = this.manager.getInstalledThemes();
    const themeOptions: { value: string; label: string; deletable?: boolean }[] = [
      ...BUILTIN_THEME_IDS.map((id) => ({
        value: id,
        label: this.t(`appearance.suite.${id}` as PluginUiKey),
      })),
      ...installedThemes.map((item) => ({
        value: item.id,
        label: item.displayName,
        deletable: true,
      })),
    ];

    const themeSelect = this.buildDropdown(
      this.t('appearance.suite.rowLabel'),
      themeOptions,
      prefs.activeThemeId,
      (nextId) => {
        void this.manager.selectTheme(nextId);
      },
      (delId) => {
        void this.manager.deleteTheme(delId);
      },
    );

    themeControls.append(previewBtn, importThemeBtn, themeSelect);
    themeRow.append(themeLabel, themeControls);
  }

  private renderSection(root: HTMLElement, prefs: AppearancePreferences): void {
    this.closeDropdownMenu();
    root.textContent = '';
    this.lastSectionRenderSig = this.getSectionRenderSig(prefs);

    // Pet Companion Group
    const petGroup = document.createElement('section');
    petGroup.className = 'ha-ap-group';

    const petHeading = this.createGroupHeading('appearance.pet.title');

    const petCard = document.createElement('div');
    petCard.className = 'ha-ap-card';
    petCard.dataset.haPetPerch = 'true';

    petCard.appendChild(
      this.buildSwitchRow(
        this.t('appearance.pet.composerPet'),
        prefs.petEnabled,
        (checked) => {
          void this.manager.updatePreferences({ petEnabled: checked });
        },
        'petEnabled',
      ),
    );

    const petDetailsCollapse = document.createElement('div');
    petDetailsCollapse.className = 'ha-ap-collapse';
    petDetailsCollapse.dataset.haCollapse = 'petDetails';
    petDetailsCollapse.dataset.open = String(prefs.petEnabled);
    petDetailsCollapse.inert = !prefs.petEnabled;

    const petDetailsInner = document.createElement('div');
    petDetailsInner.className = 'ha-ap-collapse-inner';

    // Pet selector row: Sync icon -> Import icon -> Dropdown selector
    const petRow = document.createElement('div');
    petRow.className = 'ha-ap-row';

    const petLabel = document.createElement('div');
    petLabel.className = 'ha-ap-label';
    petLabel.textContent = this.t('appearance.pet.character');

    const petControls = document.createElement('div');
    petControls.className = 'ha-ap-controls';

    const syncCodexBtn = this.buildIconButton(
      this.t('appearance.pet.syncCodex'),
      this.syncAnimState === 'done' ? CHECK_ICON_SVG : SYNC_ICON_SVG,
      () => {
        if (this.syncAnimState === 'spinning') return;
        if (this.syncResetTimer) {
          clearTimeout(this.syncResetTimer);
          this.syncResetTimer = null;
        }
        this.setSyncButtonState('spinning');
        const startedAt = performance.now();
        void this.manager.syncCodexPets().then((res) => {
          const elapsed = performance.now() - startedAt;
          const waitMs = Math.max(0, 360 - elapsed);
          this.syncResetTimer = setTimeout(() => {
            this.syncResetTimer = null;
            if (!res.ok) {
              this.setSyncButtonState('idle');
              return;
            }
            const msg =
              res.imported.length > 0
                ? formatPluginText(this.config, 'appearance.pet.syncCodexDone', {
                    count: String(res.imported.length),
                    names: res.imported.map((p) => p.displayName).join(', '),
                  })
                : res.skipped.length > 0
                  ? this.t('appearance.pet.syncCodexUpToDate')
                  : this.t('appearance.pet.syncCodexEmpty');
            this.setSyncButtonState('done');
            this.manager.announcePetNotification(msg, 3600);
            this.syncResetTimer = setTimeout(() => {
              this.syncResetTimer = null;
              this.setSyncButtonState('idle');
            }, 1500);
          }, waitMs);
        });
      },
    );
    syncCodexBtn.dataset.haAction = 'sync-codex-pets';
    syncCodexBtn.dataset.syncState = this.syncAnimState;

    const importPetBtn = this.buildIconButton(
      this.t('appearance.pet.importCodex'),
      '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.5v7.5m0 0-2.8-2.8M8 10l2.8-2.8M3 11.5v1a1.5 1.5 0 0 0 1.5 1.5h7a1.5 1.5 0 0 0 1.5-1.5v-1"/></svg>',
      () => {
        void this.manager.importCodexPet();
      },
    );

    const installedPets = this.manager.getInstalledPets();
    const petOptions: { value: string; label: string; deletable?: boolean }[] = [
      { value: 'gemini', label: this.t('appearance.pet.builtinGemini') },
      ...installedPets.map((pet) => ({
        value: pet.id,
        label: pet.displayName,
        deletable: true,
      })),
    ];

    const petSelect = this.buildDropdown(
      this.t('appearance.pet.character'),
      petOptions,
      prefs.activePetId,
      (nextId) => {
        void this.manager.updatePreferences({ activePetId: nextId });
      },
      (delId) => {
        void this.manager.deletePet(delId);
      },
    );

    petControls.append(syncCodexBtn, importPetBtn, petSelect);
    petRow.append(petLabel, petControls);
    petDetailsInner.appendChild(petRow);

    // User title input row
    petDetailsInner.appendChild(
      this.buildTextInputRow(
        this.t('appearance.pet.userTitle'),
        prefs.petUserTitle,
        this.t('appearance.pet.userTitlePlaceholder'),
        (nextTitle) => {
          const clean = sanitizePetUserTitle(nextTitle);
          if (clean !== this.manager.getPreferences().petUserTitle) {
            void this.manager.updatePreferences({ petUserTitle: clean });
          }
        },
        'petUserTitle',
      ),
    );

    // Display mode segmented control
    petDetailsInner.appendChild(
      this.buildSegmentedRow(
        this.t('appearance.pet.mode'),
        [
          { value: 'in-app', label: this.t('appearance.pet.modeInAppShort') },
          { value: 'desktop', label: this.t('appearance.pet.modeDesktopShort') },
        ],
        prefs.petMode,
        (mode) => {
          void this.manager.updatePreferences({ petMode: mode as 'in-app' | 'desktop' });
        },
        'petMode',
      ),
    );

    // Bubble toggle
    petDetailsInner.appendChild(
      this.buildSwitchRow(
        this.t('appearance.pet.bubble'),
        prefs.petBubbleEnabled,
        (checked) => {
          void this.manager.updatePreferences({ petBubbleEnabled: checked });
        },
        'petBubbleEnabled',
      ),
    );

    // Activity level segmented control (smoothly collapses when status bubble is off)
    const activityCollapse = document.createElement('div');
    activityCollapse.className = 'ha-ap-collapse';
    activityCollapse.dataset.haCollapse = 'petActivity';
    activityCollapse.dataset.open = String(prefs.petBubbleEnabled);
    activityCollapse.inert = !prefs.petBubbleEnabled;

    const activityInner = document.createElement('div');
    activityInner.className = 'ha-ap-collapse-inner';
    activityInner.appendChild(
      this.buildSegmentedRow(
        this.t('appearance.pet.activity'),
        [
          { value: 'quiet', label: this.t('appearance.pet.activityQuiet') },
          { value: 'normal', label: this.t('appearance.pet.activityNormal') },
          { value: 'lively', label: this.t('appearance.pet.activityLively') },
        ],
        prefs.petActivity,
        (level) => {
          void this.manager.updatePreferences({ petActivity: level as 'quiet' | 'normal' | 'lively' });
        },
        'petActivity',
      ),
    );
    activityCollapse.appendChild(activityInner);
    petDetailsInner.appendChild(activityCollapse);

    petDetailsCollapse.appendChild(petDetailsInner);
    petCard.appendChild(petDetailsCollapse);

    petGroup.append(petHeading, petCard);
    root.append(petGroup);
  }

  private setSyncButtonState(state: 'idle' | 'spinning' | 'done'): void {
    this.syncAnimState = state;
    const btn = document.querySelector<HTMLButtonElement>(
      `#${SECTION_ID} [data-ha-action="sync-codex-pets"]`,
    );
    if (!btn) return;
    btn.dataset.syncState = state;
    btn.innerHTML = state === 'done' ? CHECK_ICON_SVG : SYNC_ICON_SVG;
  }

  private buildIconButton(title: string, svgMarkup: string, onClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ha-ap-icon-btn';
    btn.setAttribute('aria-label', title);
    btn.innerHTML = svgMarkup;
    bindNativeTooltip(btn);
    btn.addEventListener('click', onClick);
    return btn;
  }

  private buildDropdown(
    ariaLabel: string,
    options: readonly { value: string; label: string; deletable?: boolean }[],
    activeValue: string,
    onChange: (next: string) => void,
    onDelete?: (id: string) => void,
  ): HTMLButtonElement {
    const current = options.find((o) => o.value === activeValue) ?? options[0];
    const { trigger } = createNativeDropdownTrigger(
      ariaLabel,
      current?.label ?? '',
      this.nativeAppearance?.nativeDropdown?.trigger,
    );

    trigger.addEventListener('click', (ev) => {
      ev.stopPropagation();
      toggleNativeDropdownMenu(trigger, {
        options,
        activeValue,
        onSelect: onChange,
        onDelete,
        deleteTitle: this.t('appearance.theme.clear'),
      });
    });

    return trigger;
  }

  private buildTextInputRow(
    label: string,
    value: string,
    placeholder: string,
    onCommit: (next: string) => void,
    fieldKey?: string,
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ha-ap-row';

    const labelEl = document.createElement('div');
    labelEl.className = 'ha-ap-label';
    labelEl.textContent = label;

    const wrap = document.createElement('div');
    wrap.className = 'ha-ap-input-wrap';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'ha-ap-input';
    if (fieldKey) input.dataset.haInput = fieldKey;
    input.maxLength = 16;
    input.value = value;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', label);

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'ha-ap-input-clear';
    clearBtn.setAttribute('aria-label', this.t('appearance.theme.clear'));
    clearBtn.innerHTML =
      '<svg viewBox="0 0 14 14" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M3.5 3.5l7 7M10.5 3.5l-7 7"/></svg>';
    clearBtn.hidden = !value;

    const commit = () => {
      const clean = sanitizePetUserTitle(input.value);
      if (input.value !== clean) input.value = clean;
      clearBtn.hidden = !clean;
      onCommit(clean);
    };

    input.addEventListener('input', () => {
      clearBtn.hidden = !input.value;
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        input.blur();
      } else if (ev.key === 'Escape') {
        input.value = value;
        clearBtn.hidden = !value;
        input.blur();
      }
    });
    input.addEventListener('blur', commit);
    clearBtn.addEventListener('mousedown', (ev) => ev.preventDefault());
    clearBtn.addEventListener('click', () => {
      input.value = '';
      clearBtn.hidden = true;
      onCommit('');
    });

    wrap.append(input, clearBtn);
    row.append(labelEl, wrap);
    return row;
  }

  private buildSegmentedRow(
    label: string,
    options: readonly { value: string; label: string }[],
    activeValue: string,
    onChange: (next: string) => void,
    fieldKey?: string,
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ha-ap-row';

    const labelEl = document.createElement('div');
    labelEl.className = 'ha-ap-label';
    labelEl.textContent = label;

    const seg = document.createElement('div');
    seg.className = 'ha-ap-segmented';
    if (fieldKey) seg.dataset.haSeg = fieldKey;
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ha-ap-seg-btn';
      btn.dataset.value = opt.value;
      btn.setAttribute('aria-pressed', String(opt.value === activeValue));
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        if (btn.getAttribute('aria-pressed') !== 'true') onChange(opt.value);
      });
      seg.appendChild(btn);
    }

    row.append(labelEl, seg);
    return row;
  }

  private buildSwitchRow(
    label: string,
    checked: boolean,
    onChange: (next: boolean) => void,
    fieldKey?: string,
  ): HTMLDivElement {
    const row = document.createElement('div');
    row.className = 'ha-ap-row';

    const labelEl = document.createElement('div');
    labelEl.className = 'ha-ap-label';
    labelEl.textContent = label;

    const sw = document.createElement('button');
    sw.type = 'button';
    sw.role = 'switch';
    sw.className = 'ha-ap-switch';
    if (fieldKey) sw.dataset.haSwitch = fieldKey;
    sw.setAttribute('aria-checked', String(checked));
    sw.setAttribute('aria-label', label);
    sw.addEventListener('click', () => {
      const current = sw.getAttribute('aria-checked') === 'true';
      onChange(!current);
    });

    row.append(labelEl, sw);
    return row;
  }
}
