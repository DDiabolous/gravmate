import { NATIVE_ONLY } from '../../runtime/src/locales/options.ts';
import fs from 'node:fs';
import path from 'node:path';
import {
  APPEARANCE_IPC_MARKER,
  buildMainProcessAppearanceIpcSnippet,
  patchLoadingOverlaySource,
} from './appearance-ipc.ts';
import { installAccountSwitchIpc } from './account-switch-ipc.ts';
import {
  LOCALE_HOT_UPDATE_BLOCK_RE,
  LOCALE_HOT_UPDATE_IPC_MARKER,
  buildMainProcessLocaleHotUpdateIpcSnippet,
} from './locale-hot-update-ipc.ts';
import {
  PAYLOAD_LOADER_BLOCK_RE,
  PAYLOAD_LOADER_MARKER,
  buildMainProcessPayloadLoaderSnippet,
  type PayloadLoaderSnippetOptions,
} from './payload-loader-ipc.ts';
import { buildMainProcessUsageIpcSnippet } from './session-usage-ipc.ts';
import { DESKTOP_SHELL_DATA } from './desktop-shell-data.ts';

export const DEFAULT_SHELL_LOCALE = 'zh-CN';

function resolveShellLocale(locale: string | undefined): string {
  if (!locale) return DEFAULT_SHELL_LOCALE;
  if (Object.hasOwn(NATIVE_ONLY, locale)) return 'en';
  if (DESKTOP_SHELL_DATA[locale]) return locale;
  const lower = locale.toLowerCase();
  if (lower === 'en') return 'en';
  if (lower.startsWith('zh')) {
    return lower.includes('tw') || lower.includes('hk') || lower.includes('hant') ? 'zh-TW' : 'zh-CN';
  }
  if (lower.startsWith('ja')) return 'ja-JP';
  if (lower.startsWith('ko')) return 'ko-KR';
  return DEFAULT_SHELL_LOCALE;
}

function buildAllMenuMarkers() {
  const views = new Set<string>(['View']);
  const files = new Set<string>(['File']);
  const helps = new Set<string>(['Help']);
  for (const data of Object.values(DESKTOP_SHELL_DATA)) {
    const f = data.menuFragments ?? {};
    if (f.view) views.add(f.view);
    if (f.file) files.add(f.file);
    if (f.help) helps.add(f.help);
  }
  return {
    views: JSON.stringify([...views]),
    fileHelp: JSON.stringify({ File: [...files], Help: [...helps] }),
  };
}

function resolveModuleDir(): string | null {
  if (typeof __dirname === 'string' && __dirname) return __dirname;
  try {
    const dir = (import.meta as { dirname?: string } | undefined)?.dirname;
    if (typeof dir === 'string' && dir) return dir;
  } catch {
    // ignore in CJS bundles
  }
  return null;
}

function readBuiltinGeneratedAt(): string {
  const baseDir = resolveModuleDir();
  if (!baseDir) return '1970-01-01T00:00:00.000Z';
  const candidates = [
    path.resolve(baseDir, '../../locales-dist/manifest.json'),
    path.resolve(baseDir, '../locales-dist/manifest.json'),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as { generatedAt?: string };
        if (typeof parsed?.generatedAt === 'string') return parsed.generatedAt;
      }
    } catch {
      // ignore
    }
  }
  return '1970-01-01T00:00:00.000Z';
}

function buildMenuHelper(explicitLocale: string, unifiedPayload: boolean): string {
  const bundles: Record<string, {
    menuLabels: Record<string, string>;
    about: string;
    hide: string;
    quit: string;
    wsl?: string;
    reopen?: string;
  }> = {};
  for (const [loc, data] of Object.entries(DESKTOP_SHELL_DATA)) {
    const f = data.menuFragments ?? {};
    bundles[loc] = {
      menuLabels: data.menuLabels,
      about: `${f.about ?? data.menuLabels.About ?? 'About'} `,
      hide: `${f.hide ?? 'Hide'} `,
      quit: `${f.quit ?? data.menuLabels.Quit ?? 'Quit'} `,
      ...(f.wsl ? { wsl: f.wsl } : {}),
      ...(f.reopen ? { reopen: f.reopen } : {}),
    };
  }
  const builtinGeneratedAt = readBuiltinGeneratedAt();
  const patchFallback = explicitLocale && explicitLocale !== 'en' ? explicitLocale : '';
  return `
function gravmateGetMenuBundles() {
    return ${JSON.stringify(bundles)};
}
function gravmateIsValidMenuLocale(loc) {
    return loc === 'en' || Object.prototype.hasOwnProperty.call(gravmateGetMenuBundles(), loc);
}
function gravmateMapSystemLocale(raw) {
    const lower = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
    if (!lower) return 'en';
    if (lower.startsWith('zh')) {
        return lower.includes('tw') || lower.includes('hk') || lower.includes('mo') || lower.includes('hant') ? 'zh-TW' : 'zh-CN';
    }
    if (lower.startsWith('ja')) return 'ja-JP';
    if (lower.startsWith('ko')) return 'ko-KR';
    return 'en';
}
function gravmateResolveMenuLocale(overrideLocale) {
    const nativeOnly = ${JSON.stringify(Object.keys(NATIVE_ONLY))};
    if (nativeOnly.includes(overrideLocale)) return 'en';
    if (typeof overrideLocale === 'string' && gravmateIsValidMenuLocale(overrideLocale)) {
        return overrideLocale;
    }
    try {
        const fsMod = require('node:fs');
        const osMod = require('node:os');
        const pathMod = require('node:path');
        const home = process.env.GRAVMATE_HOME_DIR || pathMod.join(osMod.homedir(), '.gravmate');
        const prefPath = pathMod.join(home, 'locale-pref.json');
        if (fsMod.existsSync(prefPath)) {
            const parsed = JSON.parse(fsMod.readFileSync(prefPath, 'utf8'));
            const saved = parsed && typeof parsed.locale === 'string' ? parsed.locale.trim() : '';
            if (nativeOnly.includes(saved)) return 'en';
            if (gravmateIsValidMenuLocale(saved)) return saved;
        }
    } catch {
        // ignore pref read errors
    }
    if (${JSON.stringify(patchFallback)}) return ${JSON.stringify(patchFallback)};
    let sys = '';
    try {
        if (electron_1.app && typeof electron_1.app.getLocale === 'function') sys = electron_1.app.getLocale() || '';
    } catch { /* ignore */ }
    if (!sys) {
        try { sys = Intl.DateTimeFormat().resolvedOptions().locale || ''; } catch { /* ignore */ }
    }
    if (!sys) sys = process.env.LC_ALL || process.env.LANG || '';
    return gravmateMapSystemLocale(sys);
}
function gravmateLoadExternalMenuLabels(locale, builtinGeneratedAt) {
    if (${unifiedPayload}) return globalThis.__GRAVMATE_PAYLOAD_JSON__?.('locales/menu-labels.json')?.[locale]?.menuLabels || null;
    try {
        const fsMod = require('node:fs');
        const osMod = require('node:os');
        const pathMod = require('node:path');
        const home = process.env.GRAVMATE_HOME_DIR || pathMod.join(osMod.homedir(), '.gravmate');
        const localesDir = pathMod.join(home, 'locales');
        const manifestPath = pathMod.join(localesDir, 'manifest.json');
        const menuPath = pathMod.join(localesDir, 'menu-labels.json');
        if (!fsMod.existsSync(manifestPath) || !fsMod.existsSync(menuPath)) return null;
        const manifest = JSON.parse(fsMod.readFileSync(manifestPath, 'utf8'));
        const cachedMs = Date.parse(manifest && manifest.generatedAt);
        const builtinMs = Date.parse(builtinGeneratedAt);
        if (!Number.isFinite(cachedMs) || cachedMs <= (Number.isFinite(builtinMs) ? builtinMs : 0)) return null;
        const allMenu = JSON.parse(fsMod.readFileSync(menuPath, 'utf8'));
        const entry = allMenu && allMenu[locale];
        return entry && entry.menuLabels && typeof entry.menuLabels === 'object' ? entry.menuLabels : null;
    } catch {
        return null;
    }
}
function gravmateBuildMenuLabelMap(locale) {
    const bundle = gravmateGetMenuBundles()[locale];
    if (!bundle) return null;
    const name = electron_1.app.name;
    const labels = new Map(Object.entries(bundle.menuLabels));
    const extLabels = gravmateLoadExternalMenuLabels(locale, ${JSON.stringify(builtinGeneratedAt)});
    if (extLabels) {
        for (const [k, v] of Object.entries(extLabels)) {
            if (typeof v === 'string' && v) labels.set(k, v);
        }
    }
    if (bundle.wsl) labels.set('Connect to WSL', bundle.wsl);
    if (bundle.reopen) labels.set('Reopen Locally', bundle.reopen);
    labels.set('About ' + name, bundle.about + name);
    labels.set('Hide ' + name, bundle.hide + name);
    labels.set('Quit ' + name, bundle.quit + name);
    return labels;
}
function gravmateLocalizeMenu(menu, overrideLocale) {
    const activeLocale = gravmateResolveMenuLocale(overrideLocale);
    const labels = gravmateBuildMenuLabelMap(activeLocale);
    function translateItems(items) {
        for (const item of items || []) {
            if (typeof item.label === 'string') {
                if (typeof item.__gravmateOrigLabel !== 'string') item.__gravmateOrigLabel = item.label;
                item.label = labels ? (labels.get(item.__gravmateOrigLabel) ?? item.__gravmateOrigLabel) : item.__gravmateOrigLabel;
            }
            if (item.submenu) translateItems(item.submenu.items);
        }
    }
    function translateTemplate(tpl, activeMap) {
        if (!Array.isArray(tpl) || !activeMap) return tpl;
        return tpl.map((item) => {
            if (!item || typeof item !== 'object') return item;
            const next = { ...item };
            if (typeof next.label === 'string' && activeMap.has(next.label)) {
                next.label = activeMap.get(next.label);
            }
            if (Array.isArray(next.submenu)) {
                next.submenu = translateTemplate(next.submenu, activeMap);
            }
            return next;
        });
    }
    if (menu && menu.items) translateItems(menu.items);
    if (!electron_1.Menu.__haPatchedBuildFromTemplate) {
        electron_1.Menu.__haPatchedBuildFromTemplate = true;
        const origBuild = electron_1.Menu.buildFromTemplate.bind(electron_1.Menu);
        electron_1.Menu.buildFromTemplate = (template) => {
            const currentMap = gravmateBuildMenuLabelMap(gravmateResolveMenuLocale());
            return origBuild(translateTemplate(template, currentMap));
        };
    }
    globalThis.__GRAVMATE_REFRESH_MENU__ = (nextLocale) => {
        try {
            const current = electron_1.Menu.getApplicationMenu && electron_1.Menu.getApplicationMenu();
            if (!current) return;
            gravmateLocalizeMenu(current, nextLocale);
            electron_1.Menu.setApplicationMenu(current);
        } catch {
            // ignore menu refresh errors
        }
    };
}
`;
}

export function isDesktopShellFile(file: string): boolean {
  return (
    file === 'dist/menu.js' ||
    file === 'dist/loadingOverlay.js' ||
    Object.keys(DESKTOP_SHELL_DATA).some((locale) =>
      Object.hasOwn(DESKTOP_SHELL_DATA[locale]!.fragments, file),
    )
  );
}

const USAGE_IPC_BLOCK_RE = /\n?\/\* (?:gravmate|handsome-antigravity):usage-ipc:start \*\/[\s\S]*?\/\* (?:gravmate|handsome-antigravity):usage-ipc:end \*\/\n?/g;
const APPEARANCE_IPC_BLOCK_RE = /\n?\/\* (?:gravmate|handsome-antigravity):appearance-ipc:start \*\/[\s\S]*?\/\* (?:gravmate|handsome-antigravity):appearance-ipc:end \*\/\n?/g;

export function localizeDesktopShell(
  file: string,
  source: string,
  locale?: string,
  payload?: PayloadLoaderSnippetOptions,
  cloudFragments?: Record<string, Record<string, string>>,
): string {
  if (file === 'dist/loadingOverlay.js') {
    return patchLoadingOverlaySource(source, payload?.externalAssets);
  }

  const resolved = resolveShellLocale(locale);
  const data = DESKTOP_SHELL_DATA[resolved];

  if (file === 'dist/menu.js') {
    const publish = 'electron_1.Menu.setApplicationMenu(menu);';
    if (!source.includes(publish) || source.includes('function gravmateLocalizeMenu(menu')) return source;
    const markers = buildAllMenuMarkers();
    return source
      .replace(publish, `gravmateLocalizeMenu(menu);\n    ${publish}`)
      .replace("item.label === 'View'", `${markers.views}.includes(item.label)`)
      .replace(
        'item.label === submenuLabel',
        `((${markers.fileHelp})[submenuLabel] || [submenuLabel]).includes(item.label)`,
      )
      + buildMenuHelper(resolved, Boolean(payload));
  }

  const localFragments = data?.fragments[file] ?? {};
  const cloud = cloudFragments?.[file];
  const replacements = new Map(Object.entries(localFragments));
  if (data && cloud && typeof cloud === 'object') {
    for (const [anchor, translation] of Object.entries(cloud)) {
      if (anchor && typeof translation === 'string') replacements.set(anchor, translation);
    }
  }
  for (const [english, localized] of replacements) {
    source = source.replaceAll(english, () => localized);
  }
  if (file === 'dist/main.js') {
    // Resolve all four fields together when Electron creates the quit dialog.
    const fields = [
      "buttons: ['Cancel', 'Quit']", "title: 'Confirm Quit'",
      "message: 'Are you sure you want to quit?'",
      "detail: 'There may be agents or background tasks running.'",
    ];
    const detail = replacements.get(fields[3]!) ?? fields[3]!;
    if (source.includes(detail) && !source.includes('/* gravmate:quit-locale */')) {
      const choices = Object.entries(DESKTOP_SHELL_DATA).map(([id, bundle]) => {
        const entries = fields.map(field => bundle.fragments[file]?.[field] ?? field);
        return JSON.stringify(id) + ': {' + entries.join(',') + '}';
      });
      choices.push('en: {' + fields.join(',') + '}');
      const override = '/* gravmate:quit-locale */ ...(({' + choices.join(',') +
        '})[globalThis.__GRAVMATE_READ_LOCALE__?.() ?? ' + JSON.stringify(resolved) +
        '] ?? {' + fields.join(',') + '})';
      source = source.replace(detail, () => detail + ', ' + override);
    }
    if (!payload?.externalMain) source = installAccountSwitchIpc(source);
    source = source.replace(USAGE_IPC_BLOCK_RE, '');
    if (!payload?.externalMain && !source.includes('__GRAVMATE_USAGE_IPC_INSTALLED__')) {
      source += buildMainProcessUsageIpcSnippet();
    }
    source = source.replace(APPEARANCE_IPC_BLOCK_RE, '');
    if (!payload?.externalMain && !source.includes(APPEARANCE_IPC_MARKER)) {
      source += buildMainProcessAppearanceIpcSnippet();
    }
    source = source.replace(LOCALE_HOT_UPDATE_BLOCK_RE, '');
    if (!source.includes(LOCALE_HOT_UPDATE_IPC_MARKER)) {
      source += buildMainProcessLocaleHotUpdateIpcSnippet(Boolean(payload));
    }
    source = source.replace(PAYLOAD_LOADER_BLOCK_RE, '');
    if (!source.includes(PAYLOAD_LOADER_MARKER)) {
      const start = /^(?:#![^\n]*\n)?(?:['"]use strict['"];?[^\S\n]*\n)?/.exec(source)?.[0].length ?? 0;
      const early = payload?.externalMain ? '\nglobalThis.__GRAVMATE_LOAD_PAYLOAD_MAIN__?.("early");\n' : '';
      source = source.slice(0, start) + buildMainProcessPayloadLoaderSnippet(payload) + early + source.slice(start);
      if (payload?.externalMain) source += '\nglobalThis.__GRAVMATE_LOAD_PAYLOAD_MAIN__?.("late");\n';
    }
  }
  return source;
}
