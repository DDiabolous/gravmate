import runtimePackage from '../package.json' with { type: 'json' };
import { I18nEngine } from './i18n/engine.ts';
import { TextMatcher } from './i18n/matcher.ts';
import {
  DEFAULT_LOCALE,
  EN_LOCALE,
  getMatcherBundle,
  isLocalizationEnabled,
  normalizeLocale,
} from './locales/index.ts';
import type { RuntimeConfig } from './types.ts';
import { AppearanceManager } from './ui/appearance-manager.ts';
import { ComposerContextIndicator } from './ui/composer-context.ts';
import { GeminiPetCompanion } from './ui/gemini-pet.ts';
import { ModelSelectorEnhancer } from './ui/model-selector.ts';
import { SettingsAppearanceInjector } from './ui/settings-appearance.ts';
import { SettingsLanguageInjector } from './ui/settings-language.ts';
import { SettingsUsageInjector } from './ui/settings-usage.ts';
import { SidebarFooterInjector } from './ui/sidebar-footer.ts';

const STORAGE_KEY = 'gravmate:config:v1';

const DEFAULT_CONFIG: RuntimeConfig = {
  enabled: true,
  locale: DEFAULT_LOCALE,
  debug: false,
};

function loadConfig(): RuntimeConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<RuntimeConfig>;
    const legacyEnabled =
      typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_CONFIG.enabled;
    // Old configs only had `enabled`; keep them working by deriving the locale.
    const locale =
      parsed.locale === undefined
        ? legacyEnabled
          ? DEFAULT_LOCALE
          : EN_LOCALE
        : normalizeLocale(parsed.locale);
    return {
      locale,
      enabled: isLocalizationEnabled(locale),
      debug: typeof parsed.debug === 'boolean' ? parsed.debug : DEFAULT_CONFIG.debug,
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

function saveConfig(config: RuntimeConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function bootstrap(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }

  const globalWindow = window as unknown as Record<string, unknown>;
  if (globalWindow.__GRAVMATE_I18N_LOADED__ || globalWindow.__HA_I18N_LOADED__) {
    return;
  }
  globalWindow.__GRAVMATE_I18N_LOADED__ = true;
  globalWindow.__HA_I18N_LOADED__ = true;

  let config = loadConfig();
  const matcher = new TextMatcher(getMatcherBundle(config.locale));
  const engine = new I18nEngine(matcher);

  engine.setEnabled(config.enabled);

  const applyConfig = (next: RuntimeConfig) => {
    const locale = normalizeLocale(next.locale);
    config = { ...next, locale, enabled: isLocalizationEnabled(locale) };
    saveConfig(config);
    engine.setLocale(getMatcherBundle(config.locale));
    engine.setEnabled(config.enabled);
    settingsLanguage.syncConfig(config);
    settingsAppearance.syncConfig(config);
    geminiPet.syncConfig(config);
    composerContext.syncConfig(config);
    settingsUsage.syncConfig(config);
    sidebarFooter.syncConfig(config);
    modelSelector.syncConfig(config);
  };

  const appearanceManager = new AppearanceManager();
  const settingsAppearance = new SettingsAppearanceInjector(config, appearanceManager);
  const geminiPet = new GeminiPetCompanion(config, appearanceManager);
  const settingsLanguage = new SettingsLanguageInjector(config, {
    onSelectLocale(locale) {
      applyConfig({ ...config, locale });
    },
  });

  const composerContext = new ComposerContextIndicator(config);
  const settingsUsage = new SettingsUsageInjector(config);
  const sidebarFooter = new SidebarFooterInjector(config);
  const modelSelector = new ModelSelectorEnhancer(config);

  let mounted = false;
  const mountAll = () => {
    if (mounted) return;
    if (!document.body) {
      setTimeout(mountAll, 50);
      return;
    }
    mounted = true;
    appearanceManager.start();
    engine.start(document.body);
    settingsLanguage.start();
    settingsAppearance.start();
    geminiPet.start();
    composerContext.start();
    settingsUsage.start();
    sidebarFooter.start();
    modelSelector.start();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountAll, { once: true });
    window.addEventListener('load', mountAll, { once: true });
  } else {
    mountAll();
  }

  globalWindow.__GRAVMATE_I18N__ = {
    version: runtimePackage.version,
    engine,
    setEnabled: (enabled: boolean) =>
      applyConfig({
        ...config,
        locale: enabled
          ? config.locale === EN_LOCALE
            ? DEFAULT_LOCALE
            : config.locale
          : EN_LOCALE,
      }),
    setLocale: (locale: string) => applyConfig({ ...config, locale }),
    getLocale: () => config.locale,
    getContextUsage: () => composerContext.getSnapshot(),
  };
}

bootstrap();
