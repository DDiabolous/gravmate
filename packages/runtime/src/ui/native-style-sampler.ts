import { detectDarkMode } from './appearance-manager.ts';

export type ColorScheme = 'light' | 'dark';

export interface NativeMenuMetrics {
  bg?: string;
  backdropFilter?: string;
  color?: string;
  border?: string;
  borderRadius?: string;
  boxShadow?: string;
  padding?: string;
  gap?: string;
  offsetY?: number;
  itemPadding?: string;
  itemMinHeight?: string;
  itemBorderRadius?: string;
  itemFontSize?: string;
  itemLineHeight?: string;
  itemFontWeight?: string;
  itemColor?: string;
  itemHighlightBg?: string;
  itemHighlightColor?: string;
}

export interface NativeSegmentedMetrics {
  trackHeight?: string;
  trackBg?: string;
  trackBorder?: string;
  trackPadding?: string;
  trackRadius?: string;
  trackGap?: string;
  btnHeight?: string;
  btnPadding?: string;
  btnRadius?: string;
  btnFontFamily?: string;
  btnFontSize?: string;
  btnFontWeight?: string;
  btnLineHeight?: string;
  btnLetterSpacing?: string;
  activeBg?: string;
  activeColor?: string;
  activeShadow?: string;
  activeBorder?: string;
  inactiveColor?: string;
  inactiveOpacity?: string;
}

export interface NativeTriggerMetrics {
  width?: number;
  height?: number;
  minWidth?: string;
  paddingTop?: string;
  paddingRight?: string;
  paddingBottom?: string;
  paddingLeft?: string;
  borderRadius?: string;
  backgroundColor?: string;
  border?: string;
  color?: string;
  gap?: string;
  fontFamily?: string;
  fontSize?: string;
  fontWeight?: string;
  lineHeight?: string;
  letterSpacing?: string;
  chevronWidth?: string;
  chevronHeight?: string;
  chevronOpacity?: string;
}

export interface NativeToggleMetrics {
  width?: string;
  height?: string;
  offBg?: string;
  onBg?: string;
  offBorder?: string;
  onBorder?: string;
  thumbSize?: string;
  thumbBg?: string;
  thumbShadow?: string;
  thumbInset?: string;
}

export interface NativeTooltipMetrics {
  bg?: string;
  backdropFilter?: string;
  color?: string;
  border?: string;
  borderRadius?: string;
  boxShadow?: string;
  padding?: string;
  fontSize?: string;
  lineHeight?: string;
  fontWeight?: string;
}

export interface NativeStyleSnapshot {
  menu?: NativeMenuMetrics;
  segmented?: NativeSegmentedMetrics;
  trigger?: NativeTriggerMetrics;
  toggle?: NativeToggleMetrics;
  tooltip?: NativeTooltipMetrics;
}

const SYSTEM_FONT_FAMILY =
  'system-ui, -apple-system, "system-ui", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/**
 * Sampled native Antigravity Settings UI metrics (light & dark schemes).
 * Kept as static cached presets so injected controls match native appearance
 * on first paint with zero runtime DOM probing or observer overhead.
 */
const CACHED_NATIVE_STYLES: Record<ColorScheme, NativeStyleSnapshot> = {
  light: {
    segmented: {
      trackHeight: '32px',
      trackBg: 'rgba(10, 10, 12, 0.055)',
      trackBorder: '1px solid rgba(10, 10, 12, 0.06)',
      trackPadding: '2px',
      trackRadius: '9999px',
      trackGap: '2px',
      btnHeight: '26px',
      btnPadding: '0px 8px',
      btnRadius: '9999px',
      btnFontFamily: SYSTEM_FONT_FAMILY,
      btnFontSize: '14px',
      btnFontWeight: '400',
      btnLineHeight: '20px',
      btnLetterSpacing: 'normal',
      activeBg: 'rgb(255, 255, 255)',
      activeColor: 'rgb(10, 10, 12)',
      activeShadow:
        'rgb(255, 255, 255) 0px 1px 0px 0px inset, rgba(10, 10, 12, 0.067) 0px 0px 0px 0.5px, rgba(10, 10, 12, 0.05) 0px 1px 2px 0px, rgba(10, 10, 12, 0.04) 0px 3px 6px -2px',
      activeBorder: '0px none transparent',
      inactiveColor: 'rgb(63, 63, 70)',
      inactiveOpacity: '1',
    },
    trigger: {
      width: 120,
      height: 28,
      minWidth: '120px',
      paddingTop: '4px',
      paddingRight: '8px',
      paddingBottom: '4px',
      paddingLeft: '8px',
      borderRadius: '9999px',
      backgroundColor: 'rgba(10, 10, 12, 0.06)',
      border: '0px none transparent',
      color: 'rgb(63, 63, 70)',
      gap: '4px',
      fontFamily: SYSTEM_FONT_FAMILY,
      fontSize: '14px',
      fontWeight: '400',
      lineHeight: '20px',
      letterSpacing: 'normal',
      chevronWidth: '12px',
      chevronHeight: '12px',
      chevronOpacity: '0.7',
    },
    menu: {
      bg: 'rgb(255, 255, 255)',
      backdropFilter: 'blur(20px) saturate(1.6)',
      color: 'rgb(10, 10, 12)',
      border: '1px solid rgba(10, 10, 12, 0.067)',
      borderRadius: '12px',
      boxShadow:
        'rgb(255, 255, 255) 0px 1px 0px 0px inset, rgba(10, 10, 12, 0.06) 0px 14px 34px -10px, rgba(10, 10, 12, 0.024) 0px 2px 6px -1px',
      padding: '4px',
      gap: '1px',
      offsetY: 6,
      itemPadding: '4px 8px',
      itemMinHeight: '25px',
      itemBorderRadius: '7px',
      itemFontSize: '13px',
      itemLineHeight: '18.5714px',
      itemFontWeight: '400',
      itemColor: 'rgb(63, 63, 70)',
      itemHighlightBg: 'rgba(10, 10, 12, 0.06)',
      itemHighlightColor: 'rgb(10, 10, 12)',
    },
    toggle: {
      width: '44px',
      height: '24px',
      offBg: 'rgb(216, 216, 216)',
      onBg: 'rgb(47, 117, 195)',
      offBorder: '0px none transparent',
      onBorder: '0px none transparent',
      thumbSize: '16px',
      thumbInset: '4px',
      thumbBg: 'rgb(255, 255, 255)',
      thumbShadow:
        'rgba(0, 0, 0, 0.18) 0px 1px 2px 0px, rgba(0, 0, 0, 0.04) 0px 0px 0px 0.5px',
    },
    tooltip: {
      bg: 'rgb(255, 255, 255)',
      backdropFilter: 'blur(16px)',
      color: 'rgb(10, 10, 12)',
      border: '1px solid rgba(10, 10, 12, 0.08)',
      borderRadius: '9999px',
      boxShadow:
        'rgba(10, 10, 12, 0.08) 0px 6px 18px -4px, rgba(10, 10, 12, 0.04) 0px 2px 6px -1px',
      padding: '5px 11px',
      fontSize: '12px',
      lineHeight: '16px',
      fontWeight: '400',
    },
  },
  dark: {
    segmented: {
      trackHeight: '32px',
      trackBg: 'rgb(17, 17, 21)',
      trackBorder: '1px solid rgba(255, 255, 255, 0.06)',
      trackPadding: '2px',
      trackRadius: '9999px',
      trackGap: '2px',
      btnHeight: '26px',
      btnPadding: '0px 8px',
      btnRadius: '9999px',
      btnFontFamily: SYSTEM_FONT_FAMILY,
      btnFontSize: '14px',
      btnFontWeight: '400',
      btnLineHeight: '20px',
      btnLetterSpacing: 'normal',
      activeBg: 'rgb(36, 37, 42)',
      activeColor: 'rgb(255, 255, 255)',
      activeShadow: 'none',
      activeBorder: '0px none transparent',
      inactiveColor: 'rgb(188, 189, 198)',
      inactiveOpacity: '1',
    },
    trigger: {
      width: 120,
      height: 28,
      minWidth: '120px',
      paddingTop: '4px',
      paddingRight: '8px',
      paddingBottom: '4px',
      paddingLeft: '8px',
      borderRadius: '9999px',
      backgroundColor: 'rgba(255, 255, 255, 0.075)',
      border: '0px none transparent',
      color: 'rgb(188, 189, 198)',
      gap: '4px',
      fontFamily: SYSTEM_FONT_FAMILY,
      fontSize: '14px',
      fontWeight: '400',
      lineHeight: '20px',
      letterSpacing: 'normal',
      chevronWidth: '12px',
      chevronHeight: '12px',
      chevronOpacity: '0.7',
    },
    menu: {
      bg: 'rgb(36, 37, 42)',
      backdropFilter: 'blur(20px) saturate(1.6)',
      color: 'rgb(255, 255, 255)',
      border: '1px solid rgba(255, 255, 255, 0.08)',
      borderRadius: '12px',
      boxShadow:
        'rgba(0, 0, 0, 0.45) 0px 14px 34px -10px, rgba(0, 0, 0, 0.25) 0px 2px 6px -1px',
      padding: '4px',
      gap: '1px',
      offsetY: 6,
      itemPadding: '4px 8px',
      itemMinHeight: '25px',
      itemBorderRadius: '7px',
      itemFontSize: '13px',
      itemLineHeight: '18.5714px',
      itemFontWeight: '400',
      itemColor: 'rgb(188, 189, 198)',
      itemHighlightBg: 'rgba(255, 255, 255, 0.08)',
      itemHighlightColor: 'rgb(255, 255, 255)',
    },
    toggle: {
      width: '44px',
      height: '24px',
      offBg: 'rgba(255, 255, 255, 0.075)',
      onBg: 'rgb(47, 113, 227)',
      offBorder: '0px none transparent',
      onBorder: '0px none transparent',
      thumbSize: '16px',
      thumbInset: '4px',
      thumbBg: 'rgb(255, 255, 255)',
      thumbShadow:
        'rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px',
    },
    tooltip: {
      bg: 'rgb(36, 37, 42)',
      backdropFilter: 'blur(16px)',
      color: 'rgb(244, 245, 250)',
      border: '1px solid rgba(255, 255, 255, 0.10)',
      borderRadius: '9999px',
      boxShadow:
        'rgba(0, 0, 0, 0.42) 0px 8px 22px -4px, rgba(0, 0, 0, 0.24) 0px 2px 6px -1px',
      padding: '5px 11px',
      fontSize: '12px',
      lineHeight: '16px',
      fontWeight: '400',
    },
  },
};

const TOOLTIP_STORAGE_KEY = 'gravmate:native-tooltip:v1';
const CONTEXT_PANEL_SELECTOR = '[data-testid="context-usage-panel"]';
const NATIVE_POPOVER_SELECTOR = '[data-popover-popup]';
const MODEL_MENU_PANEL_SELECTOR = '[data-testid="model-selector-panel"]';
const PERMISSIONS_MENU_SELECTOR = '[data-testid="permissions-menu"]';
const SPACING_SOURCE_SELECTOR = `${MODEL_MENU_PANEL_SELECTOR}, ${PERMISSIONS_MENU_SELECTOR}`;

interface NativeMenuSpacing {
  padding: string;
  titlePadding: string;
  gap: string;
  itemPadding: string;
}

function readMenuSpacing(panels: Iterable<HTMLElement>): NativeMenuSpacing | null {
  for (const panel of panels) {
    if (!panel.isConnected) continue;
    if (isHaElement(panel) || !panel.checkVisibility({ visibilityProperty: true })) continue;
    const isModelMenu = panel.matches(MODEL_MENU_PANEL_SELECTOR);
    const surface = isModelMenu ? panel.closest<HTMLElement>('[role="menu"]') : panel;
    const group = isModelMenu ? null : panel.querySelector<HTMLElement>('[data-testid="permissions-project-options"]');
    const itemSelector = isModelMenu
      ? '[data-testid="model-selector-item"], [data-testid="model-selector-effort-group-row"]'
      : '[data-testid^="permissions-preset-option-"]';
    const item = panel.querySelector<HTMLElement>(itemSelector);
    const title = isModelMenu
      ? panel.querySelector<HTMLElement>('[data-testid="model-selector-header"]')
      : group?.firstElementChild;
    if (!surface || !title || title.matches(itemSelector) || !item?.parentElement) continue;
    const surfaceStyle = getComputedStyle(surface);
    const groupStyle = group ? getComputedStyle(group) : null;
    // The permissions menu can put some of its inset on the options group.
    const padding = (['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const)
      .map((side) => `${parseFloat(surfaceStyle[side]) + (groupStyle ? parseFloat(groupStyle[side]) : 0)}px`)
      .join(' ');
    const gap = getComputedStyle(item.parentElement).rowGap;
    return {
      padding,
      titlePadding: getComputedStyle(title).padding,
      gap: gap === 'normal' ? '0px' : gap,
      itemPadding: getComputedStyle(item).padding,
    };
  }
  return null;
}

interface NativeContextPopoverMetrics {
  backgroundColor: string;
  backgroundImage: string;
  backdropFilter: string;
  color: string;
  headingColor: string;
  border: string;
  borderRadius: string;
  boxShadow: string;
}

function isNonEmptyBg(value: string | null | undefined): boolean {
  if (!value) return false;
  const v = value.trim().toLowerCase();
  return v !== '' && v !== 'transparent' && v !== 'rgba(0, 0, 0, 0)';
}

function isHaElement(el: Element): boolean {
  return (
    el.id.startsWith('ha-') ||
    el.hasAttribute('data-ha-ignore') ||
    el.closest('[data-ha-ignore="true"]') !== null
  );
}

function readContextPopoverMetrics(panel: HTMLElement): NativeContextPopoverMetrics | null {
  const surface = panel.closest<HTMLElement>(NATIVE_POPOVER_SELECTOR);
  if (!surface || isHaElement(surface) || !surface.checkVisibility({ visibilityProperty: true })) {
    return null;
  }

  const style = getComputedStyle(surface);
  const heading = panel.firstElementChild;
  return {
    backgroundColor: style.backgroundColor,
    backgroundImage: style.backgroundImage,
    backdropFilter: style.backdropFilter,
    color: style.color,
    headingColor: heading ? getComputedStyle(heading).color : style.color,
    border: style.borderTop,
    borderRadius: style.borderRadius,
    boxShadow: style.boxShadow,
  };
}

class NativeStyleSampler {
  private sampledTooltips: Partial<Record<ColorScheme, NativeTooltipMetrics>> = {};
  private sampledMenuSpacing: Partial<Record<ColorScheme, NativeMenuSpacing>> = {};
  private tooltipObserver: MutationObserver | null = null;
  private started = false;

  constructor() {
    this.sampledTooltips = this.loadSampledTooltips();
  }

  public start(): void {
    if (this.started || typeof document === 'undefined' || !document.body) return;
    this.started = true;
    this.ensureTooltipObserverIfNeeded();
    this.observeContextPopover();
    this.observeMenuSpacing();
  }

  private observeMenuSpacing(): void {
    const pending = new Set<HTMLElement>();
    const schedule = (panel: HTMLElement) => {
      if (pending.size === 0) requestAnimationFrame(() => {
        const spacing = readMenuSpacing(pending);
        pending.clear();
        if (spacing) this.sampledMenuSpacing[this.getCurrentScheme()] = spacing;
      });
      pending.add(panel);
    };
    const observer = new MutationObserver(records => {
      for (const { target, addedNodes } of records) {
        if (!addedNodes.length) continue;
        const panel = target instanceof Element && target.closest<HTMLElement>(SPACING_SOURCE_SELECTOR);
        if (panel) { schedule(panel); continue; }
        for (const node of addedNodes) {
          if (!(node instanceof HTMLElement)) continue;
          if (node.matches(SPACING_SOURCE_SELECTOR)) schedule(node);
          else node.querySelectorAll<HTMLElement>(SPACING_SOURCE_SELECTOR).forEach(schedule);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    document.querySelectorAll<HTMLElement>(SPACING_SOURCE_SELECTOR).forEach(schedule);
  }

  private observeContextPopover(): void {
    const save = (globalThis as {
      __GRAVMATE_SAVE_CONTEXT_STYLE__?: (scheme: ColorScheme, metrics: NativeContextPopoverMetrics) => void;
    }).__GRAVMATE_SAVE_CONTEXT_STYLE__;
    if (typeof save !== 'function') return;

    const sampledSchemes = new Set<ColorScheme>();
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        const scheme = this.getCurrentScheme();
        if (sampledSchemes.has(scheme)) return;
        const panel = document.querySelector<HTMLElement>(
          `${NATIVE_POPOVER_SELECTOR} ${CONTEXT_PANEL_SELECTOR}`,
        );
        const metrics = panel && readContextPopoverMetrics(panel);
        if (!metrics) return;
        try {
          save(scheme, metrics);
          sampledSchemes.add(scheme);
          if (sampledSchemes.size === 2) observer.disconnect();
        } catch {
          // Retry on the next opening if the cache could not be written.
        }
      });
    };
    const observer = new MutationObserver((records) => {
      const panelAdded = records.some((record) => Array.from(record.addedNodes).some((node) =>
        node instanceof HTMLElement &&
        (node.matches(CONTEXT_PANEL_SELECTOR) || node.querySelector(CONTEXT_PANEL_SELECTOR)),
      ));
      if (panelAdded) schedule();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    schedule();
  }

  private ensureTooltipObserverIfNeeded(): void {
    if (this.sampledTooltips.light && this.sampledTooltips.dark) {
      this.tooltipObserver?.disconnect();
      this.tooltipObserver = null;
      return;
    }
    if (this.tooltipObserver || !document.body) return;
    this.tooltipObserver = new MutationObserver((records) => {
      for (const rec of records) {
        for (const node of rec.addedNodes) {
          if (!(node instanceof HTMLElement) || isHaElement(node)) continue;
          const tip = node.matches('[role="tooltip"]')
            ? node
            : node.querySelector<HTMLElement>('[role="tooltip"]');
          if (tip && !isHaElement(tip)) {
            requestAnimationFrame(() => {
              if (tip.isConnected) this.sampleNativeTooltip(tip);
            });
            return;
          }
        }
      }
    });
    this.tooltipObserver.observe(document.body, { childList: true, subtree: true });
  }

  private sampleNativeTooltip(tip: HTMLElement): void {
    const scheme = this.getCurrentScheme();
    if (this.sampledTooltips[scheme]) return;
    // Radix renders the visual bubble either on [role="tooltip"] or its immediate wrapper
    let visual: HTMLElement = tip;
    let cs = getComputedStyle(visual);
    if (!isNonEmptyBg(cs.backgroundColor) && visual.parentElement && !isHaElement(visual.parentElement)) {
      const pCs = getComputedStyle(visual.parentElement);
      if (isNonEmptyBg(pCs.backgroundColor)) {
        visual = visual.parentElement;
        cs = pCs;
      }
    }
    if (!isNonEmptyBg(cs.backgroundColor)) return;

    const textCs = getComputedStyle(tip);
    const blur =
      cs.backdropFilter ||
      (cs as CSSStyleDeclaration & { webkitBackdropFilter?: string }).webkitBackdropFilter;
    const metrics: NativeTooltipMetrics = {
      bg: cs.backgroundColor,
      backdropFilter: blur && blur !== 'none' ? blur : undefined,
      color: textCs.color || cs.color,
      border: cs.borderTopWidth !== '0px' ? cs.borderTop : '0px none transparent',
      borderRadius: cs.borderRadius && cs.borderRadius !== '0px' ? cs.borderRadius : undefined,
      boxShadow: cs.boxShadow && cs.boxShadow !== 'none' ? cs.boxShadow : undefined,
      padding: cs.padding && cs.padding !== '0px' ? cs.padding : undefined,
      fontSize: textCs.fontSize,
      lineHeight: textCs.lineHeight,
      fontWeight: textCs.fontWeight,
    };
    this.sampledTooltips[scheme] = metrics;
    this.saveSampledTooltips();
    this.ensureTooltipObserverIfNeeded();
  }

  private loadSampledTooltips(): Partial<Record<ColorScheme, NativeTooltipMetrics>> {
    try {
      const raw = window.localStorage.getItem(TOOLTIP_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Partial<Record<ColorScheme, NativeTooltipMetrics>>;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private saveSampledTooltips(): void {
    const serialized = JSON.stringify(this.sampledTooltips, null, 2);
    try {
      window.localStorage.setItem(TOOLTIP_STORAGE_KEY, serialized);
    } catch {
      // ignore
    }
    try {
      const req = (globalThis as unknown as { require?: (id: string) => unknown }).require;
      if (typeof req === 'function') {
        const fs = req('node:fs') as {
          mkdirSync: (p: string, o?: { recursive?: boolean }) => void;
          writeFileSync: (p: string, d: string, enc: string) => void;
        };
        const os = req('node:os') as { homedir: () => string };
        const path = req('node:path') as { join: (...parts: string[]) => string };
        const homeDir =
          (typeof process !== 'undefined' && process.env?.GRAVMATE_HOME_DIR) ||
          path.join(os.homedir(), '.gravmate');
        fs.mkdirSync(homeDir, { recursive: true });
        fs.writeFileSync(path.join(homeDir, 'native-tooltip-sample.json'), serialized, 'utf8');
      }
    } catch {
      // ignore
    }
  }

  public applyTooltipMetrics(tip: HTMLElement, scheme: ColorScheme = this.getCurrentScheme()): void {
    const m = this.sampledTooltips[scheme] ?? CACHED_NATIVE_STYLES[scheme].tooltip;
    if (!m) return;
    const setVar = (name: string, value?: string) => {
      if (value && value.trim()) tip.style.setProperty(name, value);
    };
    setVar('--ha-ntip-bg', m.bg);
    setVar('--ha-ntip-blur', m.backdropFilter);
    setVar('--ha-ntip-color', m.color);
    setVar('--ha-ntip-border', m.border);
    setVar('--ha-ntip-radius', m.borderRadius);
    setVar('--ha-ntip-shadow', m.boxShadow);
    setVar('--ha-ntip-pad', m.padding);
    setVar('--ha-ntip-size', m.fontSize);
    setVar('--ha-ntip-line', m.lineHeight);
    setVar('--ha-ntip-weight', m.fontWeight);
  }

  public getCurrentScheme(): ColorScheme {
    const attr = document.documentElement.getAttribute('data-ha-color-scheme');
    if (attr === 'dark' || attr === 'light') return attr;
    return detectDarkMode() ? 'dark' : 'light';
  }

  public getSnapshot(scheme: ColorScheme = this.getCurrentScheme()): NativeStyleSnapshot {
    return CACHED_NATIVE_STYLES[scheme];
  }

  public getTriggerMetrics(scheme: ColorScheme = this.getCurrentScheme()): NativeTriggerMetrics | null {
    return CACHED_NATIVE_STYLES[scheme].trigger ?? null;
  }

  public sampleControlsIn(_root: ParentNode, _preferredTrigger?: HTMLElement | null): void {
    // No-op: cached metrics are statically embedded in CACHED_NATIVE_STYLES.
  }

  public applyMenuSpacing(menu: HTMLElement): void {
    const scheme = this.getCurrentScheme();
    const spacing = this.sampledMenuSpacing[scheme];
    const fallback = CACHED_NATIVE_STYLES[scheme].menu;
    menu.style.setProperty('--ha-nm-padding', spacing?.padding ?? fallback?.padding ?? '4px');
    menu.style.setProperty('--ha-nm-title-pad', spacing?.titlePadding ?? '0 8px 4px');
    menu.style.setProperty('--ha-nm-gap', spacing?.gap ?? fallback?.gap ?? '1px');
    menu.style.setProperty('--ha-nm-item-pad', spacing?.itemPadding ?? fallback?.itemPadding ?? '4px 8px');
  }

  public applyMenuMetrics(menu: HTMLElement, scheme: ColorScheme = this.getCurrentScheme()): number {
    const m = CACHED_NATIVE_STYLES[scheme].menu;
    if (!m) return 6;

    const setVar = (name: string, value?: string) => {
      if (value && value.trim()) {
        menu.style.setProperty(name, value);
      }
    };

    setVar('--ha-nm-bg', m.bg);
    setVar('--ha-nm-blur', m.backdropFilter);
    setVar('--ha-nm-color', m.color);
    setVar('--ha-nm-border', m.border);
    setVar('--ha-nm-radius', m.borderRadius);
    setVar('--ha-nm-shadow', m.boxShadow);
    setVar('--ha-nm-padding', m.padding);
    setVar('--ha-nm-gap', m.gap);
    setVar('--ha-nm-item-pad', m.itemPadding);
    setVar('--ha-nm-item-h', m.itemMinHeight);
    setVar('--ha-nm-item-radius', m.itemBorderRadius);
    setVar('--ha-nm-item-size', m.itemFontSize);
    setVar('--ha-nm-item-line', m.itemLineHeight);
    setVar('--ha-nm-item-weight', m.itemFontWeight);
    setVar('--ha-nm-item-color', m.itemColor);
    setVar('--ha-nm-hl-bg', m.itemHighlightBg);
    setVar('--ha-nm-hl-color', m.itemHighlightColor);

    return typeof m.offsetY === 'number' && Number.isFinite(m.offsetY) && m.offsetY >= 2 && m.offsetY <= 16
      ? m.offsetY
      : 6;
  }

  public applyControlMetrics(target: HTMLElement, scheme: ColorScheme = this.getCurrentScheme()): void {
    const snap = CACHED_NATIVE_STYLES[scheme];

    const setVar = (name: string, value?: string) => {
      if (value && value.trim()) {
        target.style.setProperty(name, value);
      }
    };

    const seg = snap.segmented;
    if (seg) {
      setVar('--ha-ns-track-h', seg.trackHeight);
      setVar('--ha-ns-track-bg', seg.trackBg);
      setVar('--ha-ns-track-border', seg.trackBorder);
      setVar('--ha-ns-track-pad', seg.trackPadding);
      setVar('--ha-ns-track-radius', seg.trackRadius);
      setVar('--ha-ns-track-gap', seg.trackGap);
      setVar('--ha-ns-btn-h', seg.btnHeight);
      setVar('--ha-ns-btn-pad', seg.btnPadding);
      setVar('--ha-ns-btn-radius', seg.btnRadius);
      setVar('--ha-ns-btn-family', seg.btnFontFamily);
      setVar('--ha-ns-btn-size', seg.btnFontSize);
      setVar('--ha-ns-btn-weight', seg.btnFontWeight);
      setVar('--ha-ns-btn-line', seg.btnLineHeight);
      setVar('--ha-ns-btn-spacing', seg.btnLetterSpacing);
      setVar('--ha-ns-active-bg', seg.activeBg);
      setVar('--ha-ns-active-color', seg.activeColor);
      setVar('--ha-ns-active-shadow', seg.activeShadow);
      setVar('--ha-ns-active-border', seg.activeBorder);
      setVar('--ha-ns-inactive-color', seg.inactiveColor);
      setVar('--ha-ns-inactive-opacity', seg.inactiveOpacity);
    }

    const tog = snap.toggle;
    if (tog) {
      setVar('--ha-nt-w', tog.width);
      setVar('--ha-nt-h', tog.height);
      setVar('--ha-nt-off-bg', tog.offBg);
      setVar('--ha-nt-on-bg', tog.onBg);
      setVar('--ha-nt-off-border', tog.offBorder);
      setVar('--ha-nt-on-border', tog.onBorder);
      setVar('--ha-nt-thumb', tog.thumbSize);
      setVar('--ha-nt-thumb-bg', tog.thumbBg);
      setVar('--ha-nt-thumb-shadow', tog.thumbShadow);
      setVar('--ha-nt-thumb-inset', tog.thumbInset);
    }
  }
}

export const nativeStyleSampler = new NativeStyleSampler();
