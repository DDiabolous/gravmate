import { nativeStyleSampler } from './native-style-sampler.ts';
import { bindNativeTooltip } from './native-tooltip.ts';

const STYLE_ID = 'ha-native-dropdown-style';
const MENU_ID = 'ha-native-dropdown-menu';

export interface NativeDropdownOption {
  value: string;
  label: string;
  deletable?: boolean;
}

export interface NativeDropdownMenuConfig {
  options: readonly NativeDropdownOption[];
  activeValue: string;
  onSelect: (value: string) => void;
  onDelete?: (value: string) => void;
  deleteTitle?: string;
}

interface CachedNativeTriggerMetrics {
  width: number;
  height: number;
  paddingTop: string;
  paddingRight: string;
  paddingBottom: string;
  paddingLeft: string;
  borderRadius: string;
  backgroundColor?: string;
  color?: string;
  fontFamily: string;
  fontSize: string;
  fontWeight: string;
  lineHeight: string;
  letterSpacing: string;
}

let cachedTriggerMetrics: CachedNativeTriggerMetrics | null = null;

const DROPDOWN_CSS = `
.ha-nd-trigger {
  appearance: none;
  border: 0;
  outline: none;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  width: 120px;
  height: 28px;
  min-width: 0;
  min-height: 0;
  border-radius: 9999px;
  background: var(--ha-ap-control-bg, rgba(10, 10, 12, 0.06));
  color: rgb(63, 63, 70);
  font-family: inherit;
  font-size: 14px;
  font-weight: 400;
  line-height: 20px;
  padding: 4px 8px;
  cursor: pointer;
  flex-shrink: 0;
  box-sizing: border-box;
  transition: background 140ms ease;
}
html[data-ha-color-scheme="dark"] .ha-nd-trigger {
  background: var(--ha-ap-control-bg, rgba(255, 255, 255, 0.075));
  color: rgb(188, 189, 198);
}
.ha-nd-trigger:hover,
.ha-nd-trigger[aria-expanded="true"] {
  background: color-mix(in srgb, currentColor 9.5%, transparent);
}
.ha-nd-trigger:focus-visible {
  box-shadow: 0 0 0 2px color-mix(in srgb, currentColor 22%, transparent);
}
.ha-nd-value {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.ha-nd-chevron {
  width: 12px;
  height: 12px;
  opacity: 0.7;
  flex-shrink: 0;
}
#${MENU_ID} {
  position: fixed;
  z-index: 2147482000;
  max-width: 240px;
  max-height: 280px;
  overflow-y: auto;
  padding: var(--ha-nm-padding, 4px);
  border-radius: var(--ha-nm-radius, 12px);
  background: var(--ha-nm-bg, rgb(255, 255, 255));
  -webkit-backdrop-filter: var(--ha-nm-blur, blur(20px) saturate(1.6));
  backdrop-filter: var(--ha-nm-blur, blur(20px) saturate(1.6));
  color: var(--ha-nm-color, rgb(10, 10, 12));
  border: var(--ha-nm-border, 1px solid rgba(10, 10, 12, 0.067));
  box-shadow: var(--ha-nm-shadow, rgb(255, 255, 255) 0px 1px 0px 0px inset, rgba(10, 10, 12, 0.06) 0px 14px 34px -10px, rgba(10, 10, 12, 0.024) 0px 2px 6px -1px);
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: var(--ha-nm-gap, 1px);
  opacity: 0;
  transform: translateY(-4px) scale(0.96);
  transform-origin: top left;
  transition: opacity 140ms cubic-bezier(0.16, 1, 0.3, 1),
              transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
  will-change: opacity, transform;
}
html[data-ha-color-scheme="dark"] #${MENU_ID} {
  background: var(--ha-nm-bg, rgb(36, 37, 42));
  color: var(--ha-nm-color, rgb(255, 255, 255));
  border: var(--ha-nm-border, 1px solid rgba(255, 255, 255, 0.08));
  box-shadow: var(--ha-nm-shadow, rgba(0, 0, 0, 0.45) 0px 14px 34px -10px, rgba(0, 0, 0, 0.25) 0px 2px 6px -1px);
}
#${MENU_ID}[data-align="right"] {
  transform-origin: top right;
}
#${MENU_ID}[data-placement="top"] {
  transform: translateY(4px) scale(0.96);
  transform-origin: bottom left;
}
#${MENU_ID}[data-placement="top"][data-align="right"] {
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
#${MENU_ID} .ha-nd-option {
  appearance: none;
  border: 0;
  outline: none;
  width: 100%;
  min-height: var(--ha-nm-item-h, 25px);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: var(--ha-nm-item-pad, 4px 8px);
  border-radius: var(--ha-nm-item-radius, 7px);
  background: transparent;
  color: var(--ha-nm-item-color, rgb(63, 63, 70));
  font-family: inherit;
  font-size: var(--ha-nm-item-size, 13px);
  font-weight: var(--ha-nm-item-weight, 400);
  line-height: var(--ha-nm-item-line, 18.5714px);
  letter-spacing: inherit;
  text-align: left;
  cursor: pointer;
  box-sizing: border-box;
  transition: background 100ms ease;
}
#${MENU_ID} .ha-nd-option[data-highlighted="true"] {
  color: var(--ha-nm-hl-color, rgb(10, 10, 12));
  background: var(--ha-nm-hl-bg, rgba(10, 10, 12, 0.06));
}
html[data-ha-color-scheme="dark"] #${MENU_ID} .ha-nd-option {
  color: var(--ha-nm-item-color, rgb(188, 189, 198));
}
html[data-ha-color-scheme="dark"] #${MENU_ID} .ha-nd-option[data-highlighted="true"] {
  color: var(--ha-nm-hl-color, rgb(255, 255, 255));
  background: var(--ha-nm-hl-bg, rgba(255, 255, 255, 0.08));
}
#${MENU_ID} .ha-nd-option-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
#${MENU_ID} .ha-nd-check {
  width: 13.5px;
  height: 13.5px;
  flex-shrink: 0;
  visibility: hidden;
  color: currentColor;
}
#${MENU_ID} .ha-nd-option[aria-selected="true"] .ha-nd-check {
  visibility: visible;
}
#${MENU_ID} .ha-nd-del {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border-radius: 6px;
  font-size: 13px;
  line-height: 1;
  opacity: 0.45;
  flex-shrink: 0;
  transition: opacity 110ms ease, background 110ms ease;
}
#${MENU_ID} .ha-nd-del:hover {
  opacity: 1;
  background: rgba(239, 68, 68, 0.14);
  color: #dc2626;
}
`;

export function ensureNativeDropdownStyle(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.setAttribute('data-ha-ignore', 'true');
  style.textContent = DROPDOWN_CSS;
  document.head.appendChild(style);
}

function getTriggerTextStyle(trigger: HTMLElement): CSSStyleDeclaration {
  const leaf = Array.from(trigger.querySelectorAll<HTMLElement>('span, div')).find(
    (el) => el.childElementCount === 0 && Boolean(el.textContent?.trim()),
  );
  return getComputedStyle(leaf ?? trigger);
}

export function findNativeSettingsDropdownTrigger(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const buttons = document.querySelectorAll<HTMLElement>(
    'button[role="combobox"], button[aria-haspopup="listbox"]',
  );
  for (const btn of buttons) {
    if (btn.closest('[data-ha-ignore="true"]')) continue;
    const width = btn.offsetWidth || btn.getBoundingClientRect().width;
    const height = btn.offsetHeight || btn.getBoundingClientRect().height;
    if (width >= 72 && width <= 260 && height >= 24 && height <= 44) {
      return btn;
    }
  }
  return null;
}

export function sampleNativeTriggerMetrics(nativeTrigger?: HTMLElement | null): CachedNativeTriggerMetrics | null {
  const ref = (nativeTrigger && nativeTrigger.isConnected ? nativeTrigger : null) ?? findNativeSettingsDropdownTrigger();
  if (!ref) return cachedTriggerMetrics;
  // Prefer offsetWidth/offsetHeight so CSS transform: scale(...) dialog open animations never shrink sampled metrics.
  const rect = ref.getBoundingClientRect();
  const width = ref.offsetWidth || Math.round(rect.width);
  const height = ref.offsetHeight || Math.round(rect.height);
  if (!width || !height) return cachedTriggerMetrics;
  const cs = getComputedStyle(ref);
  const textStyle = getTriggerTextStyle(ref);
  cachedTriggerMetrics = {
    width: Math.round(width),
    height: Math.round(height),
    paddingTop: cs.paddingTop,
    paddingRight: cs.paddingRight,
    paddingBottom: cs.paddingBottom,
    paddingLeft: cs.paddingLeft,
    borderRadius: cs.borderRadius,
    backgroundColor: cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? cs.backgroundColor : undefined,
    color: textStyle.color || cs.color || undefined,
    fontFamily: textStyle.fontFamily,
    fontSize: textStyle.fontSize,
    fontWeight: textStyle.fontWeight,
    lineHeight: textStyle.lineHeight,
    letterSpacing: textStyle.letterSpacing,
  };
  return cachedTriggerMetrics;
}

export function syncNativeDropdownTrigger(
  trigger: HTMLElement,
  nativeTrigger?: HTMLElement | null,
): void {
  const metrics = sampleNativeTriggerMetrics(nativeTrigger);
  const sampled = nativeStyleSampler.getTriggerMetrics();
  const width = metrics?.width ?? sampled?.width;
  const height = metrics?.height ?? sampled?.height;
  if (!width || !height) return;

  trigger.style.minWidth = '0px';
  trigger.style.minHeight = '0px';
  trigger.style.width = `${width}px`;
  trigger.style.height = `${height}px`;
  const padTop = metrics?.paddingTop ?? sampled?.paddingTop;
  const padRight = metrics?.paddingRight ?? sampled?.paddingRight;
  const padBottom = metrics?.paddingBottom ?? sampled?.paddingBottom;
  const padLeft = metrics?.paddingLeft ?? sampled?.paddingLeft;
  const radius = metrics?.borderRadius ?? sampled?.borderRadius;
  const backgroundColor = metrics?.backgroundColor ?? sampled?.backgroundColor;
  const color = metrics?.color ?? sampled?.color;
  const fontFamily = metrics?.fontFamily ?? sampled?.fontFamily;
  const fontSize = metrics?.fontSize ?? sampled?.fontSize;
  const fontWeight = metrics?.fontWeight ?? sampled?.fontWeight;
  const lineHeight = metrics?.lineHeight ?? sampled?.lineHeight;
  const letterSpacing = metrics?.letterSpacing ?? sampled?.letterSpacing;

  if (padTop) trigger.style.paddingTop = padTop;
  if (padRight) trigger.style.paddingRight = padRight;
  if (padBottom) trigger.style.paddingBottom = padBottom;
  if (padLeft) trigger.style.paddingLeft = padLeft;
  if (radius) trigger.style.borderRadius = radius;
  if (backgroundColor) trigger.style.backgroundColor = backgroundColor;
  if (color) trigger.style.color = color;
  if (fontFamily) trigger.style.fontFamily = fontFamily;
  if (fontSize) trigger.style.fontSize = fontSize;
  if (fontWeight) trigger.style.fontWeight = fontWeight;
  if (lineHeight) trigger.style.lineHeight = lineHeight;
  if (letterSpacing) trigger.style.letterSpacing = letterSpacing;
  if (sampled?.gap) trigger.style.gap = sampled.gap;
  if (sampled?.chevronWidth || sampled?.chevronHeight || sampled?.chevronOpacity) {
    const chevron = trigger.querySelector<SVGElement>('.ha-nd-chevron');
    if (chevron) {
      if (sampled.chevronWidth) chevron.style.width = sampled.chevronWidth;
      if (sampled.chevronHeight) chevron.style.height = sampled.chevronHeight;
      if (sampled.chevronOpacity) chevron.style.opacity = sampled.chevronOpacity;
    }
  }
}

export function createNativeDropdownTrigger(
  ariaLabel: string,
  valueLabel: string,
  nativeTrigger?: HTMLElement | null,
): { trigger: HTMLButtonElement; valueEl: HTMLSpanElement } {
  ensureNativeDropdownStyle();
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'ha-nd-trigger';
  trigger.setAttribute('aria-label', ariaLabel);
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');

  const valueEl = document.createElement('span');
  valueEl.className = 'ha-nd-value';
  valueEl.textContent = valueLabel;

  const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chevron.setAttribute('class', 'ha-nd-chevron');
  chevron.setAttribute('viewBox', '0 0 12 12');
  chevron.setAttribute('fill', 'none');
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML =
    '<path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" />';

  trigger.append(valueEl, chevron);
  syncNativeDropdownTrigger(trigger, nativeTrigger);
  return { trigger, valueEl };
}

let activeMenuEl: HTMLDivElement | null = null;
let activeTriggerEl: HTMLButtonElement | null = null;
let closeMenuTimer: ReturnType<typeof setTimeout> | null = null;
let activeCleanup: (() => void) | null = null;

export function closeNativeDropdownMenu(immediate = false): void {
  if (closeMenuTimer) {
    clearTimeout(closeMenuTimer);
    closeMenuTimer = null;
  }
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  if (activeTriggerEl) {
    activeTriggerEl.setAttribute('aria-expanded', 'false');
    activeTriggerEl = null;
  }
  const menu = activeMenuEl;
  activeMenuEl = null;
  if (!menu) return;
  if (immediate) {
    menu.remove();
    return;
  }
  menu.setAttribute('data-state', 'closing');
  closeMenuTimer = setTimeout(() => {
    closeMenuTimer = null;
    menu.remove();
  }, 110);
}

export function toggleNativeDropdownMenu(
  trigger: HTMLButtonElement,
  config: NativeDropdownMenuConfig,
): void {
  ensureNativeDropdownStyle();
  const wasSameOpen = activeTriggerEl === trigger && activeMenuEl !== null;
  closeNativeDropdownMenu(true);
  if (wasSameOpen) return;

  const menu = document.createElement('div');
  menu.id = MENU_ID;
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('data-ha-ignore', 'true');

  const triggerStyle = getComputedStyle(trigger);
  menu.style.fontFamily = triggerStyle.fontFamily;
  menu.style.fontSize = triggerStyle.fontSize;
  menu.style.fontWeight = triggerStyle.fontWeight;
  menu.style.letterSpacing = triggerStyle.letterSpacing;
  menu.style.lineHeight = triggerStyle.lineHeight;
  const offsetY = nativeStyleSampler.applyMenuMetrics(menu);

  const items: HTMLButtonElement[] = [];
  const setHighlighted = (target: HTMLButtonElement | null) => {
    for (const el of items) {
      if (el === target) {
        el.setAttribute('data-highlighted', 'true');
      } else {
        el.removeAttribute('data-highlighted');
      }
    }
  };

  for (const opt of config.options) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'ha-nd-option';
    item.setAttribute('role', 'option');
    const isSelected = opt.value === config.activeValue;
    item.setAttribute('aria-selected', String(isSelected));
    if (isSelected) {
      item.setAttribute('data-highlighted', 'true');
    }

    const lbl = document.createElement('span');
    lbl.className = 'ha-nd-option-label';
    lbl.textContent = opt.label;

    const check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    check.setAttribute('class', 'ha-nd-check');
    check.setAttribute('viewBox', '0 0 14 14');
    check.setAttribute('fill', 'none');
    check.setAttribute('aria-hidden', 'true');
    check.innerHTML =
      '<path d="M2.5 7.5L5.5 10.5L11.5 3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />';

    item.append(lbl, check);
    item.addEventListener('pointerenter', () => setHighlighted(item));

    if (opt.deletable && config.onDelete) {
      const del = document.createElement('span');
      del.className = 'ha-nd-del';
      del.textContent = '×';
      if (config.deleteTitle) bindNativeTooltip(del, config.deleteTitle);
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        closeNativeDropdownMenu(false);
        config.onDelete?.(opt.value);
      });
      item.appendChild(del);
    }

    item.addEventListener('click', (e) => {
      e.stopPropagation();
      closeNativeDropdownMenu(false);
      if (opt.value !== config.activeValue) {
        config.onSelect(opt.value);
      }
    });

    items.push(item);
    menu.appendChild(item);
  }

  menu.addEventListener('pointerleave', () => setHighlighted(null));

  const rect = trigger.getBoundingClientRect();
  menu.style.minWidth = `${Math.round(rect.width)}px`;
  document.body.appendChild(menu);

  const menuW = menu.offsetWidth || menu.getBoundingClientRect().width;
  const menuH = menu.offsetHeight || menu.getBoundingClientRect().height;
  const openUpward = rect.bottom + offsetY + menuH > window.innerHeight - 8;

  // Align left edge to trigger left edge (matching native Radix Select), falling back to right-align near viewport edge
  let left = rect.left;
  let alignRight = false;
  if (left + menuW > window.innerWidth - 8) {
    left = Math.max(8, rect.right - menuW);
    alignRight = true;
  }
  const top = openUpward
    ? Math.max(8, rect.top - menuH - offsetY)
    : Math.min(window.innerHeight - menuH - 8, rect.bottom + offsetY);

  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
  menu.setAttribute('data-placement', openUpward ? 'top' : 'bottom');
  if (alignRight) menu.setAttribute('data-align', 'right');

  const selected = items.find(item => item.getAttribute('aria-selected') === 'true');
  if (selected && menu.scrollHeight > menu.clientHeight) {
    menu.scrollTop = selected.offsetTop - (menu.clientHeight - selected.offsetHeight) / 2;
  }
  trigger.setAttribute('aria-expanded', 'true');
  activeMenuEl = menu;
  activeTriggerEl = trigger;

  requestAnimationFrame(() => {
    if (activeMenuEl === menu) {
      menu.setAttribute('data-state', 'open');
    }
  });

  const onOutsideDown = (ev: MouseEvent) => {
    const target = ev.target as Node | null;
    if (target && (menu.contains(target) || trigger.contains(target))) return;
    closeNativeDropdownMenu(false);
  };
  const onKeyDown = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape') {
      closeNativeDropdownMenu(false);
      trigger.focus();
      return;
    }
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      if (items.length === 0) return;
      const curIdx = items.findIndex((el) => el.getAttribute('data-highlighted') === 'true');
      const nextIdx =
        ev.key === 'ArrowDown'
          ? (curIdx + 1) % items.length
          : (curIdx - 1 + items.length) % items.length;
      setHighlighted(items[nextIdx] ?? null);
      return;
    }
    if (ev.key === 'Enter') {
      const hi = items.find((el) => el.getAttribute('data-highlighted') === 'true');
      if (hi) {
        ev.preventDefault();
        hi.click();
      }
    }
  };
  const onScrollOrResize = (ev: Event) => {
    if (ev.target instanceof Node && menu.contains(ev.target)) return;
    closeNativeDropdownMenu(true);
  };

  window.addEventListener('mousedown', onOutsideDown, true);
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('scroll', onScrollOrResize, true);
  window.addEventListener('resize', onScrollOrResize);
  activeCleanup = () => {
    window.removeEventListener('mousedown', onOutsideDown, true);
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('scroll', onScrollOrResize, true);
    window.removeEventListener('resize', onScrollOrResize);
  };
}
