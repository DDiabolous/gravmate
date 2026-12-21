// Shared with the main process preference validator. Only the original locales
// have GravMate UI resources. The others use the host catalog exclusively.
export const ADDED_IN_242: Readonly<Record<string, string>> = {
  hi: 'हिन्दी', 'es-419': 'Español (Latinoamérica)', bn: 'বাংলা', pl: 'Polski',
  nl: 'Nederlands', fil: 'Filipino', uk: 'Українська', ms: 'Bahasa Melayu',
  ro: 'Română', sv: 'Svenska', si: 'සිංහල', cs: 'Čeština', fi: 'Suomi',
  uz: 'O‘zbekcha', kk: 'Қазақша',
};

export const NATIVE_ONLY: Readonly<Record<string, string>> = {
  de: 'Deutsch',
  es: 'Español',
  fr: 'Français',
  id: 'Bahasa Indonesia',
  it: 'Italiano',
  'pt-BR': 'Português (Brasil)',
  ru: 'Русский',
  th: 'ไทย',
  tr: 'Türkçe',
  vi: 'Tiếng Việt',
  ...ADDED_IN_242,
  'en-XA': 'Pseudo (en-XA, test)',
};

export interface LocaleOption {
  locale: string;
  label: string;
}

export const SELECTABLE_LOCALES: readonly LocaleOption[] = [
  { locale: 'zh-CN', label: '简体中文' },
  { locale: 'zh-TW', label: '繁體中文' },
  { locale: 'en', label: 'English' },
  { locale: 'ja-JP', label: '日本語' },
  { locale: 'ko-KR', label: '한국어' },
  ...Object.entries(NATIVE_ONLY).map(([locale, label]) => ({ locale, label })),
];

export function hostLocale(locale: string): string {
  return locale === 'ja-JP' ? 'ja' : locale === 'ko-KR' ? 'ko' : locale;
}

export function nativeOnlyLocale(raw: string): string | undefined {
  const lower = raw.toLowerCase().replaceAll('_', '-');
  const language = lower.split('-')[0];
  const keys = Object.keys(NATIVE_ONLY);
  return keys.find(key => key.toLowerCase() === lower) ?? keys.find(key =>
    (key !== 'en-XA' && key.split('-')[0] === language));
}
