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
import { prependProxyBootstrapToMain } from './network-proxy-ipc.ts';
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

function menuLocaleFragments(locale: string) {
  const f = DESKTOP_SHELL_DATA[locale]!.menuFragments ?? {};
  return {
    view: f.view ?? '显示',
    fileHelp: `{ File: '${f.file ?? 'File'}', Help: '${f.help ?? 'Help'}' }`,
    connectToWsl: f.wsl ?? '连接到 WSL',
    reopenLocally: f.reopen ?? '在本机重新打开',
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

function buildMenuHelper(locale: string, unifiedPayload: boolean): string {
  const data = DESKTOP_SHELL_DATA[locale]!;
  const f = data.menuFragments ?? {};
  const aboutPrefix = `${f.about ?? data.menuLabels.About ?? '关于'} `;
  const hidePrefix = `${f.hide ?? '隐藏'} `;
  const quitPrefix = `${f.quit ?? data.menuLabels.Quit ?? '退出'} `;
  const builtinGeneratedAt = readBuiltinGeneratedAt();
  return `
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
function gravmateLocalizeMenu(menu) {
    const name = electron_1.app.name;
    const labels = new Map(Object.entries(${JSON.stringify(data.menuLabels)}));
    const extLabels = gravmateLoadExternalMenuLabels(${JSON.stringify(locale)}, ${JSON.stringify(builtinGeneratedAt)});
    if (extLabels) {
        for (const [k, v] of Object.entries(extLabels)) {
            if (typeof v === 'string' && v) labels.set(k, v);
        }
    }
    labels.set('About ' + name, '${aboutPrefix}' + name);
    labels.set('Hide ' + name, '${hidePrefix}' + name);
    labels.set('Quit ' + name, '${quitPrefix}' + name);
    function translateItems(items) {
        for (const item of items || []) {
            item.label = labels.get(item.label) ?? item.label;
            if (item.submenu) translateItems(item.submenu.items);
        }
    }
    function translateTemplate(tpl) {
        if (!Array.isArray(tpl)) return tpl;
        return tpl.map((item) => {
            if (!item || typeof item !== 'object') return item;
            const next = { ...item };
            if (typeof next.label === 'string' && labels.has(next.label)) {
                next.label = labels.get(next.label);
            }
            if (Array.isArray(next.submenu)) {
                next.submenu = translateTemplate(next.submenu);
            }
            return next;
        });
    }
    translateItems(menu.items);
    if (!electron_1.Menu.__haPatchedBuildFromTemplate) {
        electron_1.Menu.__haPatchedBuildFromTemplate = true;
        const origBuild = electron_1.Menu.buildFromTemplate.bind(electron_1.Menu);
        electron_1.Menu.buildFromTemplate = (template) => origBuild(translateTemplate(template));
    }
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
    if (!data) return source;
    const publish = 'electron_1.Menu.setApplicationMenu(menu);';
    if (!source.includes(publish) || source.includes('function gravmateLocalizeMenu(menu)')) return source;
    const markers = menuLocaleFragments(resolved);
    return source
      .replace(publish, `gravmateLocalizeMenu(menu);\n    ${publish}`)
      .replace("item.label === 'View'", `item.label === 'View' || item.label === '${markers.view}'`)
      .replace(
        'item.label === submenuLabel',
        `item.label === submenuLabel || item.label === (${markers.fileHelp})[submenuLabel]`,
      )
      .replace("label: 'Connect to WSL'", `label: '${markers.connectToWsl}'`)
      .replace("label: 'Reopen Locally'", `label: '${markers.reopenLocally}'`)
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
    if (!payload?.externalMain) source = installAccountSwitchIpc(prependProxyBootstrapToMain(source));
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
