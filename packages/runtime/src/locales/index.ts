import type { LocaleBundle } from '../types.ts';
import { jaJP } from './ja-JP/index.ts';
import { koKR } from './ko-KR/index.ts';
import { zhCN } from './zh-CN/index.ts';
import { zhTW } from './zh-TW/index.ts';

export const DEFAULT_LOCALE = 'zh-CN';
export const EN_LOCALE = 'en';

export const LOCALE_BUNDLES: Record<string, LocaleBundle> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  'ja-JP': jaJP,
  'ko-KR': koKR,
};

export interface LocaleOption {
  locale: string;
  label: string;
}

export const SELECTABLE_LOCALES: readonly LocaleOption[] = [
  { locale: 'zh-CN', label: '简体中文' },
  { locale: 'zh-TW', label: '繁體中文' },
  { locale: EN_LOCALE, label: 'English' },
  { locale: 'ja-JP', label: '日本語' },
  { locale: 'ko-KR', label: '한국어' },
];

export function normalizeLocale(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_LOCALE;
  const trimmed = value.trim();
  if (trimmed === EN_LOCALE) return EN_LOCALE;
  const exact = Object.keys(LOCALE_BUNDLES).find((key) => key.toLowerCase() === trimmed.toLowerCase());
  if (exact) return exact;

  const lower = trimmed.toLowerCase();
  if (lower === 'en' || lower.startsWith('en-')) return EN_LOCALE;
  if (lower.startsWith('zh')) {
    return lower.includes('tw') || lower.includes('hk') || lower.includes('hant') ? 'zh-TW' : 'zh-CN';
  }
  if (lower.startsWith('ja')) return 'ja-JP';
  if (lower.startsWith('ko')) return 'ko-KR';
  return DEFAULT_LOCALE;
}

export function getLocaleBundle(locale: string): LocaleBundle | null {
  return LOCALE_BUNDLES[normalizeLocale(locale)] ?? null;
}

/** Merges a hot-updated remote bundle over the built-in bundle for the locale. */
export function applyDynamicLocaleBundle(locale: string, remoteBundle: LocaleBundle): LocaleBundle | null {
  const normalized = normalizeLocale(locale);
  const base = LOCALE_BUNDLES[normalized];
  if (!base || !remoteBundle || remoteBundle.locale !== normalized || !remoteBundle.exact) {
    return base ?? null;
  }
  const mergedScoped: Record<string, Record<string, string>> = { ...(base.scoped ?? {}) };
  if (remoteBundle.scoped) {
    for (const [scope, entries] of Object.entries(remoteBundle.scoped)) {
      mergedScoped[scope] = { ...(mergedScoped[scope] ?? {}), ...entries };
    }
  }
  const merged: LocaleBundle = {
    locale: normalized,
    exact: { ...base.exact, ...remoteBundle.exact },
    scoped: mergedScoped,
    patterns: Array.isArray(remoteBundle.patterns) && remoteBundle.patterns.length > 0
      ? remoteBundle.patterns
      : base.patterns,
  };
  LOCALE_BUNDLES[normalized] = merged;
  return merged;
}

/** Always returns a usable bundle; English uses an empty one so the engine can stay hot-swappable. */
export function getMatcherBundle(locale: string): LocaleBundle {
  return getLocaleBundle(locale) ?? { locale: EN_LOCALE, exact: {}, patterns: [] };
}

export function isLocalizationEnabled(locale: string): boolean {
  return normalizeLocale(locale) !== EN_LOCALE;
}
