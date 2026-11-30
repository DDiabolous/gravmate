import { getLocaleBundle, SELECTABLE_LOCALES } from '../locales/index.ts';
import { formatPluginText } from '../locales/plugin-ui.ts';
import type { RuntimeConfig } from '../types.ts';

const ROW_ID = 'ha-settings-language-row';
const MENU_ID = 'ha-settings-language-menu';
const STYLE_ID = 'ha-settings-language-style';

const APPEARANCE_SUBTITLES = [
  "Configure the agent's visual theme and display preferences.",
  '配置智能体界面的主题和显示偏好。',
];

const THEME_LABELS = ['Theme', '主题'];
const CONTRAST_LABELS = ['Contrast', '对比度'];
const FONT_LABELS = ['Font', '字体'];

/** Extend a set of known anchor texts with the active locale's dictionary translations. */
function withLocaleAnchors(config: RuntimeConfig, keys: readonly string[]): Set<string> {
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
#${ROW_ID}.ha-lang-standalone {
  margin-top: 16px;
  border: 1px solid color-mix(in srgb, currentColor 12%, transparent);
  border-radius: 12px;
}
#${ROW_ID} .ha-lang-label {
  font-size: 14px;
  font-weight: 400;
  line-height: 1.4;
  color: inherit;
}
#${ROW_ID} .ha-lang-trigger {
  appearance: none;
  border: 0;
  outline: none;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border-radius: 9999px;
  background: color-mix(in srgb, currentColor 5.5%, transparent);
  color: inherit;
  font-family: inherit;
  font-size: 13px;
  font-weight: 400;
  line-height: 1.3;
  padding: 5px 11px 5px 13px;
  cursor: pointer;
  flex-shrink: 0;
  box-sizing: border-box;
  transition: background 0.15s ease;
}
#${ROW_ID} .ha-lang-trigger:hover {
  background: color-mix(in srgb, currentColor 9.5%, transparent);
}
#${ROW_ID} .ha-lang-trigger:focus-visible {
  box-shadow: 0 0 0 2px color-mix(in srgb, currentColor 22%, transparent);
}
#${ROW_ID} .ha-lang-chevron {
  width: 11px;
  height: 11px;
  opacity: 0.55;
  flex-shrink: 0;
}
#${MENU_ID} {
  position: fixed;
  z-index: 2147483646;
  min-width: 128px;
  padding: 4px;
  border-radius: 14px;
  border: 1px solid color-mix(in srgb, currentColor 9%, transparent);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.04);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 2px;
  opacity: 0;
  transform: translateY(-4px) scale(0.96);
  transform-origin: top right;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1),
              transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
  will-change: opacity, transform;
}
#${MENU_ID}[data-placement="top"] {
  transform: translateY(4px) scale(0.96);
  transform-origin: bottom right;
}
#${MENU_ID}[data-state="open"] {
  opacity: 1;
  transform: translateY(0) scale(1);
}
#${MENU_ID}[data-state="closing"] {
  opacity: 0;
  transform: translateY(-3px) scale(0.97);
  transition: opacity 100ms ease-in, transform 100ms ease-in;
  pointer-events: none;
}
#${MENU_ID}[data-placement="top"][data-state="closing"] {
  transform: translateY(3px) scale(0.97);
}
#${MENU_ID} .ha-lang-option {
  appearance: none;
  border: 0;
  outline: none;
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 7px 10px;
  border-radius: 9px;
  background: transparent;
  color: inherit;
  opacity: 0.86;
  font-family: inherit;
  font-size: inherit;
  font-weight: 400;
  line-height: 1.35;
  letter-spacing: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.12s ease, opacity 0.12s ease;
}
#${MENU_ID} .ha-lang-option:hover {
  opacity: 1;
  background: color-mix(in srgb, currentColor 5.5%, transparent);
}
#${MENU_ID} .ha-lang-option[aria-selected="true"] {
  opacity: 1;
  font-weight: 500;
  background: color-mix(in srgb, currentColor 6.5%, transparent);
}
#${MENU_ID} .ha-lang-check {
  width: 13px;
  height: 13px;
  flex-shrink: 0;
  visibility: hidden;
}
#${MENU_ID} .ha-lang-option[aria-selected="true"] .ha-lang-check {
  visibility: visible;
}
`;

export interface SettingsLanguageCallbacks {
  onSelectLocale: (locale: string) => void;
}

interface NativeDropdown {
  row: HTMLElement;
  label: HTMLElement;
  trigger: HTMLElement;
}

interface AppearanceCardTarget {
  card: HTMLElement;
  firstRow: HTMLElement;
  themeLabel: HTMLElement;
  nativeDropdown: NativeDropdown | null;
}

export class SettingsLanguageInjector {
  private config: RuntimeConfig;
  private readonly callbacks: SettingsLanguageCallbacks;
  private observer: MutationObserver | null = null;
  private scheduled = false;
  private menuEl: HTMLDivElement | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | null = null;
  private closeCleanup: (() => void) | null = null;
  private nativeDropdown: NativeDropdown | null = null;

  constructor(config: RuntimeConfig, callbacks: SettingsLanguageCallbacks) {
    this.config = { ...config };
    this.callbacks = callbacks;
  }

  private anchors(keys: readonly string[]): Set<string> {
    return withLocaleAnchors(this.config, keys);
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
    if (this.menuEl) {
      this.updateMenuSelection(this.menuEl);
    }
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

  private isOnAppearancePage(): HTMLElement | null {
    const candidates = document.querySelectorAll('p, div, span');
    for (const el of candidates) {
      if (el.childElementCount > 0) continue;
      const text = el.textContent?.trim();
      if (text && this.anchors(APPEARANCE_SUBTITLES).has(text)) {
        return el as HTMLElement;
      }
    }
    return null;
  }

  private findNativeDropdown(card: HTMLElement): NativeDropdown | null {
    const fontLabels = this.anchors(FONT_LABELS);
    for (const child of Array.from(card.children)) {
      if (!(child instanceof HTMLElement)) continue;
      const label = Array.from(child.querySelectorAll<HTMLElement>('div, span, p, label')).find(
        (leaf) => leaf.childElementCount === 0 && fontLabels.has(leaf.textContent?.trim() ?? ''),
      );
      if (!label) continue;
      const trigger = child.querySelector<HTMLElement>('button, [role="combobox"]');
      if (trigger) return { row: child, label, trigger };
    }
    return null;
  }

  private findAppearanceGroupCard(subtitleEl: HTMLElement): AppearanceCardTarget | null {
    let scopeRoot: HTMLElement | null = subtitleEl.parentElement;
    while (scopeRoot && scopeRoot.parentElement && scopeRoot.parentElement !== document.body) {
      const text = scopeRoot.textContent ?? '';
      if (
        (text.includes('主题') || text.includes('Theme')) &&
        (text.includes('对比度') || text.includes('Contrast'))
      ) {
        break;
      }
      scopeRoot = scopeRoot.parentElement;
    }
    if (!scopeRoot) return null;

    let themeLabel: HTMLElement | null = null;
    for (const el of scopeRoot.querySelectorAll('div, span, p, label')) {
      if (el.childElementCount > 0) continue;
      if (this.anchors(THEME_LABELS).has(el.textContent?.trim() ?? '')) {
        themeLabel = el as HTMLElement;
        break;
      }
    }
    if (!themeLabel) return null;

    let row: HTMLElement | null = themeLabel;
    while (row && row.parentElement && row.parentElement !== scopeRoot) {
      const parent: HTMLElement = row.parentElement;
      const hasContrastSibling = Array.from(parent.children).some((child) => {
        if (child === row) return false;
        return Array.from(child.querySelectorAll('div, span, p, label')).some(
          (leaf) => leaf.childElementCount === 0 && this.anchors(CONTRAST_LABELS).has(leaf.textContent?.trim() ?? ''),
        );
      });
      if (hasContrastSibling) {
        return {
          card: parent,
          firstRow: row,
          themeLabel,
          nativeDropdown: this.findNativeDropdown(parent),
        };
      }
      row = parent;
    }

    return null;
  }

  private syncDropdownStyle(row: HTMLElement, trigger: HTMLElement): void {
    const native = this.nativeDropdown;
    if (!native?.trigger.isConnected) return;
    const rowBounds = native.row.getBoundingClientRect();
    const triggerBounds = native.trigger.getBoundingClientRect();
    if (!rowBounds.height || !triggerBounds.height) return;

    // The native row can put its spacing on an inner wrapper rather than the outer row.
    const labelBounds = native.label.getBoundingClientRect();
    const borderBottom = Number.parseFloat(getComputedStyle(row).borderBottomWidth) || 0;
    row.style.paddingLeft = `${Math.max(0, labelBounds.left - rowBounds.left)}px`;
    row.style.paddingRight = `${Math.max(0, rowBounds.right - triggerBounds.right)}px`;
    row.style.paddingTop = `${Math.max(0, triggerBounds.top - rowBounds.top)}px`;
    row.style.paddingBottom = `${Math.max(0, rowBounds.bottom - triggerBounds.bottom - borderBottom)}px`;

    const cs = getComputedStyle(native.trigger);
    trigger.style.fontFamily = cs.fontFamily;
    trigger.style.fontSize = cs.fontSize;
    trigger.style.fontWeight = cs.fontWeight;
    trigger.style.lineHeight = cs.lineHeight;
    trigger.style.letterSpacing = cs.letterSpacing;
    trigger.style.color = cs.color;
    trigger.style.height = cs.height;
    trigger.style.paddingTop = cs.paddingTop;
    trigger.style.paddingRight = cs.paddingRight;
    trigger.style.paddingBottom = cs.paddingBottom;
    trigger.style.paddingLeft = cs.paddingLeft;
    trigger.style.borderRadius = cs.borderRadius;
  }

  private tryMount(): void {
    const existing = document.getElementById(ROW_ID);
    if (existing && existing.isConnected) {
      this.updateRow(existing);
      const trigger = existing.querySelector('.ha-lang-trigger') as HTMLElement | null;
      if (trigger) this.syncDropdownStyle(existing, trigger);
      return;
    }

    this.closeMenu(true);

    const subtitleEl = this.isOnAppearancePage();
    if (!subtitleEl) return;

    const target = this.findAppearanceGroupCard(subtitleEl);
    this.nativeDropdown = target?.nativeDropdown ?? null;

    const row = document.createElement('div');
    row.id = ROW_ID;
    row.setAttribute('data-ha-ignore', 'true');
    row.innerHTML = `
      <span class="ha-lang-label"></span>
      <button type="button" class="ha-lang-trigger" aria-haspopup="listbox" aria-expanded="false">
        <span class="ha-lang-value"></span>
        <svg class="ha-lang-chevron" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
    `;

    const trigger = row.querySelector('.ha-lang-trigger') as HTMLButtonElement;

    if (target) {
      const labelStyle = getComputedStyle(target.themeLabel);
      const labelEl = row.querySelector('.ha-lang-label') as HTMLElement;
      labelEl.style.fontFamily = labelStyle.fontFamily;
      labelEl.style.fontSize = labelStyle.fontSize;
      labelEl.style.fontWeight = labelStyle.fontWeight;
      labelEl.style.lineHeight = labelStyle.lineHeight;
      labelEl.style.color = labelStyle.color;
    }

    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      if (this.menuEl) {
        this.closeMenu();
      } else {
        this.openMenu(trigger);
      }
    });

    this.updateRow(row);

    if (target) {
      target.card.insertBefore(row, target.firstRow);
      this.syncDropdownStyle(row, trigger);
    } else if (subtitleEl.parentElement?.parentElement) {
      row.classList.add('ha-lang-standalone');
      subtitleEl.parentElement.parentElement.appendChild(row);
    }
  }

  private isOpaqueColor(cssColor: string): boolean {
    if (!cssColor || cssColor === 'transparent') return false;
    const rgba = /^rgba?\(([^)]+)\)$/i.exec(cssColor.trim());
    if (rgba) {
      const parts = rgba[1]?.split(/[\s,/]+/).filter(Boolean) ?? [];
      if (parts.length === 4) {
        const alpha = Number.parseFloat(parts[3] ?? '0');
        return Number.isFinite(alpha) && alpha >= 0.98;
      }
      return parts.length === 3;
    }
    const slash = /\/\s*([0-9.]+%?)\s*\)$/.exec(cssColor.trim());
    if (slash) {
      const raw = slash[1] ?? '0';
      const val = raw.endsWith('%') ? Number.parseFloat(raw) / 100 : Number.parseFloat(raw);
      return Number.isFinite(val) && val >= 0.98;
    }
    return true;
  }

  private resolveSurfaceColors(anchor: HTMLElement): { bg: string; color: string } {
    let el: HTMLElement | null = anchor.parentElement;
    let bg = '';
    while (el) {
      const candidate = getComputedStyle(el).backgroundColor;
      if (this.isOpaqueColor(candidate)) {
        bg = candidate;
        break;
      }
      el = el.parentElement;
    }
    const color = getComputedStyle(anchor).color || getComputedStyle(document.body).color || '#18181b';
    if (!bg) {
      const isDark =
        document.documentElement.getAttribute('data-theme') === 'dark' ||
        document.documentElement.classList.contains('dark');
      bg = isDark ? '#27272a' : '#ffffff';
    }
    return { bg, color };
  }

  private openMenu(trigger: HTMLButtonElement): void {
    this.closeMenu(true);

    const nativeTrigger = this.nativeDropdown?.trigger;
    const refEl = nativeTrigger?.isConnected ? nativeTrigger : trigger;
    const refStyle = getComputedStyle(refEl);
    const { bg, color } = this.resolveSurfaceColors(trigger);
    const rect = trigger.getBoundingClientRect();

    const menu = document.createElement('div');
    menu.id = MENU_ID;
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('data-ha-ignore', 'true');
    menu.style.backgroundColor = bg;
    menu.style.color = color;
    menu.style.fontFamily = refStyle.fontFamily;
    menu.style.fontSize = refStyle.fontSize;
    menu.style.letterSpacing = refStyle.letterSpacing;
    menu.innerHTML = SELECTABLE_LOCALES.map(
      ({ locale, label }) => `
      <button type="button" class="ha-lang-option" role="option" data-lang="${locale}">
        <span>${label}</span>
        <svg class="ha-lang-check" viewBox="0 0 14 14" fill="none" aria-hidden="true">
          <path d="M2.5 7.5L5.5 10.5L11.5 3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>`,
    ).join('');

    this.updateMenuSelection(menu);
    document.body.appendChild(menu);

    const menuRect = menu.getBoundingClientRect();
    const openUpward = rect.bottom + 6 + menuRect.height > window.innerHeight;
    const left = Math.max(8, Math.min(rect.right - menuRect.width, window.innerWidth - menuRect.width - 8));
    const top = openUpward ? Math.max(8, rect.top - menuRect.height - 6) : rect.bottom + 6;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    menu.setAttribute('data-placement', openUpward ? 'top' : 'bottom');

    // Trigger CSS transition on next frame for smooth scale + slide + fade entrance
    requestAnimationFrame(() => {
      if (this.menuEl === menu) {
        menu.setAttribute('data-state', 'open');
      }
    });

    trigger.setAttribute('aria-expanded', 'true');
    this.menuEl = menu;

    menu.addEventListener('click', (event) => {
      const btn = (event.target as HTMLElement).closest('.ha-lang-option') as HTMLButtonElement | null;
      if (!btn) return;
      event.stopPropagation();
      const locale = btn.dataset.lang;
      if (!locale) return;
      this.closeMenu();
      if (locale !== this.config.locale) {
        this.callbacks.onSelectLocale(locale);
      }
    });

    const onOutside = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && (menu.contains(target) || trigger.contains(target))) return;
      this.closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        this.closeMenu();
        trigger.focus();
      }
    };
    const onScrollOrResize = () => this.closeMenu(true);

    window.addEventListener('mousedown', onOutside, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);

    this.closeCleanup = () => {
      trigger.setAttribute('aria-expanded', 'false');
      window.removeEventListener('mousedown', onOutside, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }

  private closeMenu(immediate = false): void {
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    if (this.closeCleanup) {
      this.closeCleanup();
      this.closeCleanup = null;
    }
    const menu = this.menuEl;
    if (!menu) return;
    this.menuEl = null;

    if (immediate) {
      menu.remove();
      return;
    }

    menu.setAttribute('data-state', 'closing');
    this.closeTimer = setTimeout(() => {
      this.closeTimer = null;
      menu.remove();
    }, 110);
  }

  private updateMenuSelection(menu: HTMLElement): void {
    for (const option of menu.querySelectorAll<HTMLElement>('.ha-lang-option')) {
      option.setAttribute('aria-selected', String(option.dataset.lang === this.config.locale));
    }
  }

  private updateRow(row: HTMLElement): void {
    const label = row.querySelector('.ha-lang-label');
    const value = row.querySelector('.ha-lang-value');
    const trigger = row.querySelector('.ha-lang-trigger');

    const labelText = formatPluginText(this.config, 'language.label');
    if (label && label.textContent !== labelText) label.textContent = labelText;
    const selected = SELECTABLE_LOCALES.find((option) => option.locale === this.config.locale);
    const valueText = selected?.label ?? this.config.locale;
    if (value && value.textContent !== valueText) value.textContent = valueText;
    trigger?.setAttribute('aria-label', formatPluginText(this.config, 'language.ariaLabel'));
  }
}
