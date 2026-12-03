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

export interface NativeStyleSnapshot {
  menu?: NativeMenuMetrics;
  segmented?: NativeSegmentedMetrics;
  trigger?: NativeTriggerMetrics;
  toggle?: NativeToggleMetrics;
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
  },
};

class NativeStyleSampler {
  public start(): void {
    // Cached native metrics are built-in; no runtime DOM observer needed.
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
