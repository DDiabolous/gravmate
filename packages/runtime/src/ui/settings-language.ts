import { ADDED_IN_242, NATIVE_ONLY } from '../locales/options.ts';
import { SELECTABLE_LOCALES } from '../locales/index.ts';
import { formatPluginText } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';
import { findAppearanceGroupCard, type NativeDropdown } from './appearance-settings-dom.ts';
import {
  closeNativeDropdownMenu,
  createNativeDropdownTrigger,
  syncNativeDropdownTrigger,
  toggleNativeDropdownMenu,
} from './native-dropdown.ts';

const ROW_ID = 'ha-settings-language-row';
const STYLE_ID = 'ha-settings-language-style';

function copyTypography(element: HTMLElement, source: CSSStyleDeclaration): void {
  element.style.fontFamily = source.fontFamily;
  element.style.fontSize = source.fontSize;
  element.style.fontWeight = source.fontWeight;
  element.style.fontStyle = source.fontStyle;
  element.style.fontVariationSettings = source.fontVariationSettings;
  element.style.lineHeight = source.lineHeight;
  element.style.letterSpacing = source.letterSpacing;
  element.style.color = source.color;
}

const ROW_CSS = `
#${ROW_ID} {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 14px;
  border-bottom: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  font-family: inherit;
  color: inherit;
  box-sizing: border-box;
}
#${ROW_ID} .ha-lang-label {
  font-size: 14px;
  font-weight: 400;
  line-height: 1.4;
  color: inherit;
}
`;

export interface SettingsLanguageCallbacks {
  onSelectLocale: (locale: string) => void;
}

export class SettingsLanguageInjector {
  private config: RuntimeConfig;
  private readonly callbacks: SettingsLanguageCallbacks;
  private observer: MutationObserver | null = null;
  private scheduled = false;
  private nativeDropdown: NativeDropdown | null = null;
  private dropdownResizeObserver: ResizeObserver | null = null;

  constructor(config: RuntimeConfig, callbacks: SettingsLanguageCallbacks) {
    this.config = { ...config };
    this.callbacks = callbacks;
  }

  start(): void {
    if (!document.body) return;
    this.ensureStyle();
    this.tryMount();

    this.observer?.disconnect();
    this.observer = new MutationObserver(() => this.scheduleCheck());
    this.observer.observe(document.body, { childList: true, subtree: true });
  }

  syncConfig(next: RuntimeConfig): void {
    this.config = { ...next };
    const existing = document.getElementById(ROW_ID);
    if (existing) {
      this.updateRow(existing);
    }
  }

  showSaveError(): void {
    const hint = document.querySelector<HTMLElement>(`#${ROW_ID} .ha-lang-hint`);
    if (!hint) return;
    hint.hidden = false;
    hint.textContent = formatPluginText(this.config, 'language.saveFailed');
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
    style.textContent = ROW_CSS;
    document.head.appendChild(style);
  }

  private syncDropdownStyle(row: HTMLElement, trigger: HTMLElement): void {
    const native = this.nativeDropdown;
    if (!native?.trigger.isConnected) return;
    const rowBounds = native.row.getBoundingClientRect();
    const triggerBounds = native.trigger.getBoundingClientRect();
    const rowW = native.row.offsetWidth;
    const rowH = native.row.offsetHeight;
    const triggerW = native.trigger.offsetWidth || triggerBounds.width;
    const triggerH = native.trigger.offsetHeight || triggerBounds.height;
    if (!(rowH || rowBounds.height) || !triggerW || !triggerH) return;

    // The native row can put its spacing on an inner wrapper rather than the outer row.
    // Compensate for dialog entrance transform: scale(...) animations so first paint matches final 1:1 layout.
    const scaleX = rowW > 0 && rowBounds.width > 0 ? rowBounds.width / rowW : 1;
    const scaleY = rowH > 0 && rowBounds.height > 0 ? rowBounds.height / rowH : 1;
    const labelBounds = native.label.getBoundingClientRect();
    const borderBottom = Number.parseFloat(getComputedStyle(row).borderBottomWidth) || 0;
    row.style.paddingLeft = `${Math.max(0, Math.round((labelBounds.left - rowBounds.left) / scaleX))}px`;
    row.style.paddingRight = `${Math.max(0, Math.round((rowBounds.right - triggerBounds.right) / scaleX))}px`;
    row.style.paddingTop = `${Math.max(0, Math.round((triggerBounds.top - rowBounds.top) / scaleY))}px`;
    row.style.paddingBottom = `${Math.max(0, Math.round((rowBounds.bottom - triggerBounds.bottom) / scaleY - borderBottom))}px`;

    const label = row.querySelector<HTMLElement>('.ha-lang-label');
    if (label) copyTypography(label, getComputedStyle(native.label));
    syncNativeDropdownTrigger(trigger, native.trigger);
  }

  private tryMount(): void {
    const existing = document.getElementById(ROW_ID);
    if (existing && this.nativeDropdown?.trigger.isConnected && existing.parentElement === this.nativeDropdown.row.parentElement) {
      this.updateRow(existing);
      const trigger = existing.querySelector('.ha-nd-trigger') as HTMLElement | null;
      if (trigger) this.syncDropdownStyle(existing, trigger);
      return;
    }

    existing?.remove();
    closeNativeDropdownMenu(true);
    this.dropdownResizeObserver?.disconnect();

    const target = findAppearanceGroupCard(this.config);
    if (!target) return;
    this.nativeDropdown = target.nativeDropdown;

    const row = document.createElement('div');
    row.id = ROW_ID;
    row.setAttribute('data-ha-ignore', 'true');

    const labelEl = document.createElement('span');
    labelEl.className = 'ha-lang-label';

    const selected = SELECTABLE_LOCALES.find((option) => option.locale === this.config.locale);
    const { trigger } = createNativeDropdownTrigger(
      formatPluginText(this.config, 'language.ariaLabel'),
      selected?.label ?? this.config.locale,
      target.nativeDropdown.trigger,
    );

    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      const [major, minor] = (document.documentElement.dataset.gravmateHostVersion ?? '').split('.').map(Number);
      const expanded = (major ?? 0) > 2 || (major === 2 && (minor ?? 0) >= 42);
      toggleNativeDropdownMenu(trigger, {
        options: SELECTABLE_LOCALES.filter(({ locale }) => {
          if (!Object.hasOwn(NATIVE_ONLY, locale)) return true;
          if (!document.documentElement.dataset.gravmateCatalog) return false;
          return expanded ? locale !== 'en-XA' : !Object.hasOwn(ADDED_IN_242, locale);
        }).map(({ locale, label }) => ({ value: locale, label })),
        activeValue: this.config.locale,
        onSelect: (locale) => this.callbacks.onSelectLocale(locale),
      });
    });

    const description = document.createElement('div');
    const hint = document.createElement('div');
    hint.className = 'ha-lang-hint';
    hint.setAttribute('role', 'status');
    hint.style.cssText = 'font-size:12px;opacity:.7;line-height:1.4';
    hint.hidden = !document.documentElement.dataset.gravmateCatalog;
    hint.textContent = formatPluginText(this.config, 'language.reload');
    description.append(labelEl, hint);
    row.append(description, trigger);
    this.updateRow(row);

    target.card.insertBefore(row, target.firstRow);
    this.syncDropdownStyle(row, trigger);
    this.dropdownResizeObserver = new ResizeObserver(() => this.syncDropdownStyle(row, trigger));
    this.dropdownResizeObserver.observe(target.nativeDropdown.row);
    this.dropdownResizeObserver.observe(target.nativeDropdown.trigger);
  }

  private updateRow(row: HTMLElement): void {
    const label = row.querySelector('.ha-lang-label');
    const value = row.querySelector('.ha-nd-value');
    const trigger = row.querySelector('.ha-nd-trigger');

    const labelText = formatPluginText(this.config, 'language.label');
    if (label && label.textContent !== labelText) label.textContent = labelText;
    const selected = SELECTABLE_LOCALES.find((option) => option.locale === this.config.locale);
    const valueText = selected?.label ?? this.config.locale;
    if (value && value.textContent !== valueText) value.textContent = valueText;
    trigger?.setAttribute('aria-label', formatPluginText(this.config, 'language.ariaLabel'));
  }
}
