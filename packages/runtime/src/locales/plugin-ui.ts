import type { PluginUiConfig } from '../types.ts';
import enPluginUi from './en/plugin-ui.json' with { type: 'json' };
import jaJPPluginUi from './ja-JP/plugin-ui.json' with { type: 'json' };
import koKRPluginUi from './ko-KR/plugin-ui.json' with { type: 'json' };
import zhCNPluginUi from './zh-CN/plugin-ui.json' with { type: 'json' };
import zhTWPluginUi from './zh-TW/plugin-ui.json' with { type: 'json' };

export type PluginUiKey = keyof typeof enPluginUi;

export const PLUGIN_UI_LOCALES: Record<string, Record<string, string>> = {
  en: enPluginUi,
  'zh-CN': zhCNPluginUi,
  'zh-TW': zhTWPluginUi,
  'ja-JP': jaJPPluginUi,
  'ko-KR': koKRPluginUi,
};

export function resolvePluginLocale(config: PluginUiConfig): string {
  if (config.locale && Object.hasOwn(PLUGIN_UI_LOCALES, config.locale)) {
    return config.locale;
  }
  return config.enabled ? 'zh-CN' : 'en';
}

export function formatPluginText(
  configOrLocale: PluginUiConfig | string,
  key: PluginUiKey,
  params?: Record<string, string | number>,
): string {
  const locale =
    typeof configOrLocale === 'string' ? configOrLocale : resolvePluginLocale(configOrLocale);
  const dict = PLUGIN_UI_LOCALES[locale] ?? PLUGIN_UI_LOCALES.en!;
  let template = dict[key] ?? PLUGIN_UI_LOCALES.en![key] ?? key;

  if (params) {
    for (const [name, value] of Object.entries(params)) {
      template = template.replaceAll(`{${name}}`, String(value));
    }
  }
  return template;
}

export function localizeBreakdownLabel(
  configOrLocale: PluginUiConfig | string,
  label: string,
): string {
  const locale =
    typeof configOrLocale === 'string' ? configOrLocale : resolvePluginLocale(configOrLocale);
  const dict = PLUGIN_UI_LOCALES[locale] ?? PLUGIN_UI_LOCALES.en!;
  const key = `breakdown.${label}`;
  return dict[key] ?? PLUGIN_UI_LOCALES.en![key] ?? label;
}
