import { nativeOnlyLocale } from './locales/options.ts';
import runtimePackage from '../package.json' with { type: 'json' };
import { I18nEngine } from './i18n/engine.ts';
import { startNativeCatalog } from './i18n/native-catalog.ts';
import { TextMatcher } from './i18n/matcher.ts';
import {
  DEFAULT_LOCALE,
  EN_LOCALE,
  LOCALE_BUNDLES,
  applyDynamicLocaleBundle,
  getMatcherBundle,
  isLocalizationEnabled,
  normalizeLocale,
} from './locales/index.ts';
import { formatPluginText } from './locales/plugin-ui.ts';
import type { LocaleBundle, RuntimeConfig } from './types.ts';
import { listenAccountSwitchErrors, resumeAccountSwitchOverlay } from './ui/account-switch.ts';
import { AppearanceManager } from './ui/appearance-manager.ts';
import { ComposerContextIndicator } from './ui/composer-context.ts';
import { GeminiPetCompanion } from './ui/gemini-pet.ts';
import { HeaderAppearanceButton } from './ui/header-appearance-btn.ts';
import { ModelSelectorEnhancer } from './ui/model-selector.ts';
import { PayloadUpdateNotifier } from './ui/payload-update-toast.ts';
import { SettingsAccountsInjector } from './ui/settings-accounts.ts';
import { SettingsAppearanceInjector } from './ui/settings-appearance.ts';
import { SettingsUsageInjector } from './ui/settings-usage.ts';
import { SidebarFooterInjector } from './ui/sidebar-footer.ts';

const STORAGE_KEY = 'gravmate:config:v1';

const DEFAULT_CONFIG: RuntimeConfig = {
  enabled: true,
  locale: DEFAULT_LOCALE,
  debug: false,
};

function loadConfig(defaultLocale: string): { config: RuntimeConfig; fromLocalOnly: boolean } {
  const defaults: RuntimeConfig = {
    ...DEFAULT_CONFIG,
    locale: defaultLocale,
    enabled: isLocalizationEnabled(defaultLocale),
  };
  let savedHostLocale = (globalThis as Record<string, unknown>).__GRAVMATE_SAVED_LOCALE__;
  if (typeof savedHostLocale !== 'string' || !savedHostLocale.trim()) {
    const sendSync = (globalThis as Record<string, unknown>).__GRAVMATE_IPC_SEND_SYNC__ as
      | ((channel: string, ...args: unknown[]) => unknown)
      | undefined;
    if (typeof sendSync === 'function') {
      try {
        const res = sendSync('gravmate:get-locale-pref-sync');
        if (typeof res === 'string' && res.trim()) {
          savedHostLocale = res;
          (globalThis as Record<string, unknown>).__GRAVMATE_SAVED_LOCALE__ = res;
        }
      } catch {
        // ignore if main process does not yet expose sync locale pref
      }
    }
  }
  if (typeof savedHostLocale === 'string' && savedHostLocale.trim()) {
    const locale = normalizeLocale(savedHostLocale);
    let debug = DEFAULT_CONFIG.debug;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<RuntimeConfig>;
        if (typeof parsed.debug === 'boolean') debug = parsed.debug;
      }
    } catch {
      // ignore
    }
    return {
      config: { locale, enabled: isLocalizationEnabled(locale), debug },
      fromLocalOnly: false,
    };
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { config: defaults, fromLocalOnly: false };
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
      config: {
        locale,
        enabled: isLocalizationEnabled(locale),
        debug: typeof parsed.debug === 'boolean' ? parsed.debug : DEFAULT_CONFIG.debug,
      },
      fromLocalOnly: true,
    };
  } catch {
    return { config: defaults, fromLocalOnly: false };
  }
}

function saveConfig(config: RuntimeConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

function persistLocaleToHost(locale: string): void {
  const invoke = (window as unknown as Record<string, unknown>).__GRAVMATE_IPC_INVOKE__ as
    | ((channel: string, ...args: unknown[]) => Promise<unknown>)
    | undefined;
  if (typeof invoke !== 'function') return;
  void invoke('gravmate:set-locale-pref', locale).catch(() => {});
}

function resolveSystemLocale(): string {
  const raw = (navigator.language || navigator.languages?.[0] || '').trim().toLowerCase().replace(/_/g, '-');
  if (!raw) return EN_LOCALE;
  if (raw.startsWith('zh')) {
    return raw.includes('tw') || raw.includes('hk') || raw.includes('mo') || raw.includes('hant')
      ? 'zh-TW'
      : 'zh-CN';
  }
  if (raw.startsWith('ja')) return 'ja-JP';
  if (raw.startsWith('ko')) return 'ko-KR';
  return nativeOnlyLocale(raw) ?? EN_LOCALE;
}

function resolveHostCatalogLocale(raw: string): string {
  const lower = raw.trim().toLowerCase().replace(/_/g, '-');
  if (!lower) return EN_LOCALE;
  if (lower.startsWith('zh')) {
    return lower.includes('tw') || lower.includes('hk') || lower.includes('mo') || lower.includes('hant')
      ? 'zh-TW'
      : 'zh-CN';
  }
  if (lower.startsWith('ja')) return 'ja-JP';
  if (lower.startsWith('ko')) return 'ko-KR';
  const native = nativeOnlyLocale(lower);
  if (native) return native;
  if (lower === 'en' || lower.startsWith('en-')) return EN_LOCALE;
  return EN_LOCALE;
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

  const defaultLocale = resolveSystemLocale();
  const loaded = loadConfig(defaultLocale);
  let config = loaded.config;
  if (loaded.fromLocalOnly) {
    persistLocaleToHost(config.locale);
  }
  startNativeCatalog(LOCALE_BUNDLES);
  const initialBundle = getMatcherBundle(config.locale);
  const matcher = new TextMatcher(initialBundle);
  const engine = new I18nEngine(matcher);

  engine.setEnabled(config.enabled);

  const refreshLocaleFromHost = async (locale: string) => {
    if (!isLocalizationEnabled(locale)) return;
    const invoke = globalWindow.__GRAVMATE_IPC_INVOKE__ as
      | ((channel: string, ...args: unknown[]) => Promise<unknown>)
      | undefined;
    if (typeof invoke !== 'function') return;
    try {
      const res = (await invoke('gravmate:get-locale-bundle', locale)) as
        | { bundle?: LocaleBundle }
        | null
        | undefined;
      if (!res?.bundle) return;
      const merged = applyDynamicLocaleBundle(locale, res.bundle);
      if (merged && config.enabled && normalizeLocale(config.locale) === merged.locale) {
        engine.updateBundle(merged);
      }
    } catch {
      // Ignore host IPC errors; built-in bundle stays active
    }
  };

  const applyConfig = (next: RuntimeConfig, persistToHost = true) => {
    const locale = normalizeLocale(next.locale);
    config = { ...next, locale, enabled: isLocalizationEnabled(locale) };
    saveConfig(config);
    if (persistToHost) {
      persistLocaleToHost(config.locale);
    }
    engine.setLocale(getMatcherBundle(config.locale));
    engine.setEnabled(config.enabled);
    void refreshLocaleFromHost(config.locale);
    settingsAppearance.syncConfig(config);
    geminiPet.syncConfig(config);
    composerContext.syncConfig(config);
    settingsUsage.syncConfig(config);
    settingsAccounts.syncConfig(config);
    sidebarFooter.syncConfig(config);
    headerAppearanceBtn.syncConfig(config);
    modelSelector.syncConfig(config);
    payloadUpdateNotifier.syncConfig(config);
  };

  const hasOfficialI18n = () =>
    Boolean(document.documentElement?.dataset.gravmateCatalog || document.documentElement?.getAttribute('dir'));

  const syncFromHostCatalog = () => {
    if (!hasOfficialI18n()) return;
    const raw = document.documentElement?.lang || document.documentElement?.dataset.gravmateCatalog;
    if (!raw) return;
    const nextLocale = resolveHostCatalogLocale(raw);
    if (nextLocale !== normalizeLocale(config.locale)) {
      applyConfig({ ...config, locale: nextLocale }, true);
    }
  };

  const appearanceManager = new AppearanceManager();
  appearanceManager.restoreLocaleTheme();
  const settingsAppearance = new SettingsAppearanceInjector(config, appearanceManager);
  const geminiPet = new GeminiPetCompanion(config, appearanceManager);

  const composerContext = new ComposerContextIndicator(config);
  const settingsUsage = new SettingsUsageInjector(config);
  const settingsAccounts = new SettingsAccountsInjector(config);
  const sidebarFooter = new SidebarFooterInjector(config);
  const headerAppearanceBtn = new HeaderAppearanceButton(config);
  const modelSelector = new ModelSelectorEnhancer(config);
  const payloadUpdateNotifier = new PayloadUpdateNotifier(config, appearanceManager);

  let mounted = false;
  const mountAll = () => {
    if (mounted) return;
    if (!document.body) {
      setTimeout(mountAll, 50);
      return;
    }
    mounted = true;
    syncFromHostCatalog();
    if (typeof MutationObserver === 'function' && document.documentElement) {
      const catalogObserver = new MutationObserver(() => syncFromHostCatalog());
      catalogObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['data-gravmate-catalog', 'lang'],
      });
    }
    appearanceManager.start();
    engine.start(document.documentElement ?? document.body);
    settingsAppearance.start();
    geminiPet.start();
    composerContext.start();
    settingsUsage.start();
    settingsAccounts.start();
    sidebarFooter.start();
    headerAppearanceBtn.start();
    modelSelector.start();
    payloadUpdateNotifier.start();
    const ready = globalWindow.__GRAVMATE_PAYLOAD_READY__;
    if (typeof ready === 'function') ready();
    void resumeAccountSwitchOverlay();
    listenAccountSwitchErrors(
      () => formatPluginText(config, 'accounts.confirm.switchFailed.title'),
      () => formatPluginText(config, 'accounts.confirm.ok'),
    );
    void refreshLocaleFromHost(config.locale);

    const onIpc = globalWindow.__GRAVMATE_IPC_ON__ as
      | ((channel: string, listener: (...args: unknown[]) => void) => () => void)
      | undefined;
    if (typeof onIpc === 'function') {
      onIpc('gravmate:locale-updated', (_event: unknown, payload: unknown) => {
        const updatedLocales = (payload as { locales?: unknown } | undefined)?.locales;
        if (
          Array.isArray(updatedLocales) &&
          config.enabled &&
          updatedLocales.includes(normalizeLocale(config.locale))
        ) {
          void refreshLocaleFromHost(config.locale);
        }
      });
      onIpc('gravmate:locale-pref-changed', (arg1: unknown, arg2: unknown) => {
        const data = (arg2 ?? arg1) as { locale?: unknown } | undefined;
        if (
          !hasOfficialI18n() &&
          typeof data?.locale === 'string' &&
          data.locale.trim()
        ) {
          const nextLocale = normalizeLocale(data.locale);
          if (nextLocale !== normalizeLocale(config.locale)) {
            applyConfig({ ...config, locale: nextLocale }, false);
          }
        }
      });
    }

    // Fallback async sync if preload didn't populate __GRAVMATE_SAVED_LOCALE__ synchronously
    if (!globalWindow.__GRAVMATE_SAVED_LOCALE__ && !hasOfficialI18n()) {
      const invoke = globalWindow.__GRAVMATE_IPC_INVOKE__ as
        | ((channel: string, ...args: unknown[]) => Promise<unknown>)
        | undefined;
      if (typeof invoke === 'function') {
        void invoke('gravmate:get-locale-pref')
          .then((saved) => {
            if (
              !hasOfficialI18n() &&
              typeof saved === 'string' &&
              saved.trim()
            ) {
              const nextLocale = normalizeLocale(saved);
              if (nextLocale !== normalizeLocale(config.locale)) {
                applyConfig({ ...config, locale: nextLocale }, false);
              }
            }
          })
          .catch(() => {});
      }
    }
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
    getNativeLocale: () => document.documentElement?.dataset.gravmateCatalog ?? null,
    getContextUsage: () => composerContext.getSnapshot(),
  };
}

bootstrap();
