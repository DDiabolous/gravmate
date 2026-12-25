import { hostLocale } from '../locales/options.ts';
import type { LocaleBundle } from '../types.ts';

import simplified from '../locales/zh-CN/settings-messages.json' with { type: 'json' };
import traditional from '../locales/zh-TW/settings-messages.json' with { type: 'json' };
import japanese from '../locales/ja-JP/settings-messages.json' with { type: 'json' };
import korean from '../locales/ko-KR/settings-messages.json' with { type: 'json' };

// Resolve ambiguous labels before the DOM matcher sees them (e.g. System).
export const SETTINGS_MESSAGES: Record<string, typeof simplified> = {
  'zh-CN': simplified, 'zh-TW': traditional, 'ja-JP': japanese, 'ko-KR': korean,
};

// Keep the vocabulary used by our settings anchors and product-specific controls.
// Other translations, including identical English strings in different contexts,
// are resolved by the host's message ID.
const TERMS = [
  'Appearance', 'Theme', 'Color Mode', 'Contrast', 'Font', 'Account', 'Sign Out', 'Sign out',
  'Plan', 'Models', 'Usage', 'Model Quota', 'Model Credits', 'Gemini Models', 'Claude and GPT models',
  'No quota information available.', 'Manage your model quota and credits.',
  'Conversation', 'Conversations', 'New Conversation', 'Skill', 'Skills', 'MCP Servers',
  'Orchestrator', 'Thinking', 'Thinking Level', 'General',
];

interface Entry {
  message: string;
  placeholders?: Record<string, { content: string }>;
}
type Catalog = Record<string, Entry>;

// Runs in the host world before main.js captures fetch. Keep this function
// self-contained: Electron serializes it without the preload's closure.
export function installCatalog(
  termsByLocale: Record<string, Record<string, string>>,
  anchors: string[] = [],
  settingsByLocale: Record<string, Record<string, string>> = {},
) {
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ||
      !['http:', 'https:'].includes(location.protocol) || typeof window.fetch !== 'function') return;
  const version = (window as Window & { __APP_CONFIG__?: { appVersion?: string } }).__APP_CONFIG__?.appVersion;
  const original = window.fetch;
  const signature = (entry: Entry) => (entry.message.match(/\$\w+\$|\$\d+/g) || []).map(token => {
    const name = token.slice(1, -1);
    return entry.placeholders?.[name]?.content ?? token;
  }).sort().join('|');
  const recordHostLocale = (locale: string, labels?: Record<string, string[]>) => {
    const hostVersion = version ?? (window as Window & { __APP_CONFIG__?: { appVersion?: string } }).__APP_CONFIG__?.appVersion;
    if (hostVersion) document.documentElement.dataset.gravmateHostVersion = hostVersion;
    if (labels) document.documentElement.dataset.gravmateLabels = JSON.stringify(labels);
    else delete document.documentElement.dataset.gravmateLabels;
    document.documentElement.dataset.gravmateCatalog = locale;
  };

  async function intercept(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const pass = () => original.call(window, input, init);
    if (typeof input !== 'string' || !input.includes('/i18n/') || (init?.method ?? 'GET') !== 'GET') return pass();
    let url: URL;
    try { url = new URL(input, location.href); } catch { return pass(); }
    if (url.origin !== location.origin) return pass();
    const match = url.pathname.match(/^(?:\/[^/]+)*\/i18n\/([a-z]{2,3}(?:-(?:[A-Z]{2}|419))?)\.json$/);
    if (!match) return pass();
    const requestedLocale = match[1]!;
    if (requestedLocale === 'en') {
      const res = await pass();
      if (res.ok) recordHostLocale('en');
      return res;
    }
    const loadEnglish = async (): Promise<Response> => {
      const target = new URL(url);
      target.pathname = target.pathname.replace(/[^/]+$/, 'en.json');
      return original.call(window, target.href, { credentials: 'same-origin', signal: AbortSignal.timeout(1800) });
    };
    let selected: Response | undefined;
    try {
      const [baseResult, selectedResult] = await Promise.allSettled([loadEnglish(), pass()]);
      const base = baseResult.status === 'fulfilled' ? baseResult.value : undefined;
      if (selectedResult.status === 'rejected') {
        return base?.ok ? base : Promise.reject(selectedResult.reason);
      }
      selected = selectedResult.value;
      if (!selected.ok) return base?.ok ? base : selected;
      if (!base?.ok) {
        recordHostLocale(requestedLocale);
        return selected;
      }
      const source: Catalog = await base.clone().json();
      if (!source || typeof source !== 'object' || Array.isArray(source) || !Object.keys(source).length) {
        recordHostLocale(requestedLocale);
        return selected;
      }
      let translated: Catalog;
      try {
        translated = await selected.clone().json();
      } catch {
        return base;
      }
      const terms = Object.hasOwn(termsByLocale, requestedLocale) ? termsByLocale[requestedLocale]! : {};
      const settings = Object.hasOwn(settingsByLocale, requestedLocale) ? settingsByLocale[requestedLocale]! : {};
      const merged: Catalog = {};
      const labels: Record<string, string[]> = {};
      const wanted = new Set(anchors);
      let found = false;
      for (const [id, entry] of Object.entries(source)) {
        if (typeof entry?.message !== 'string') {
          recordHostLocale(requestedLocale);
          return selected;
        }
        const local = translated?.[id];
        merged[id] = entry;
        if (typeof local?.message === 'string' && local.message.trim()) found = true;
        const message = settings[id];
        if (typeof message === 'string' && message.trim() &&
            signature(entry) === signature({ ...entry, message })) {
          merged[id] = { ...entry, message };
          if (wanted.has(entry.message)) (labels[entry.message] ??= []).push(message);
          continue;
        }
        if (!local || typeof local.message !== 'string' || !local.message.trim()) continue;
        if (Object.hasOwn(terms, entry.message) && !entry.message.includes('$')) {
          merged[id] = { message: terms[entry.message]! };
        } else if (signature(entry) === signature(local)) {
          merged[id] = local;
          if (wanted.has(entry.message)) (labels[entry.message] ??= []).push(local.message);
        }
      }
      if (!found) return base;
      recordHostLocale(requestedLocale, labels);
      return Response.json(merged);
    } catch {
      return selected?.ok ? selected : pass();
    }
  }
  window.fetch = intercept;
}

export function startNativeCatalog(bundles: Record<string, LocaleBundle>): void {
  if (document.readyState !== 'loading') return;
  const termsByLocale: Record<string, Record<string, string>> = {};
  for (const [locale, bundle] of Object.entries(bundles)) {
    termsByLocale[hostLocale(locale)] = Object.fromEntries(
      TERMS.filter(k => bundle.exact[k]).map(k => [k, bundle.exact[k]!]),
    );
  }
  const settingsByLocale: Record<string, Record<string, string>> = {};
  for (const [locale, messages] of Object.entries(SETTINGS_MESSAGES)) {
    settingsByLocale[hostLocale(locale)] = messages;
  }
  const bridge = globalThis as unknown as {
    __GRAVMATE_INSTALL_CATALOG__?: (fn: typeof installCatalog, args: unknown[]) => void;
    __GRAVMATE_EXEC_MAIN_WORLD__?: (source: string) => Promise<unknown>;
  };
  const args = [termsByLocale, [...TERMS, 'Models & Usage', 'Manage your plan, model quota, and credits.'], settingsByLocale];
  try {
    if (bridge.__GRAVMATE_INSTALL_CATALOG__) {
      bridge.__GRAVMATE_INSTALL_CATALOG__(installCatalog, args);
      return;
    }
  } catch {
    // Some Electron versions expose the synchronous bridge but reject execution.
  }
  try {
    // Existing preload installations only expose the asynchronous bridge.
    void bridge.__GRAVMATE_EXEC_MAIN_WORLD__?.('(' + installCatalog.toString() + ')(...' + JSON.stringify(args) + ')').catch(() => {});
  } catch {
    // Older Electron versions or a missing catalog retain the DOM translator.
  }
}

// Only share the few settings labels needed by the isolated preload world.
let previousLabels: string | undefined;
let labels: Record<string, string[]> = {};
export function nativeAnchors(keys: Iterable<string>): Set<string> {
  const texts = new Set(keys);
  const raw = document.documentElement?.dataset.gravmateLabels;
  if (!raw) return texts;
  if (raw !== previousLabels) {
    previousLabels = raw;
    try { labels = JSON.parse(raw); } catch { labels = {}; }
  }
  for (const key of keys) {
    const values = labels?.[key];
    if (Array.isArray(values)) for (const value of values) if (typeof value === 'string') texts.add(value);
  }
  return texts;
}
