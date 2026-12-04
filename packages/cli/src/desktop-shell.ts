import {
  APPEARANCE_IPC_MARKER,
  buildMainProcessAppearanceIpcSnippet,
  patchLoadingOverlaySource,
} from './appearance-ipc.ts';
import { prependProxyBootstrapToMain } from './network-proxy-ipc.ts';
import { buildMainProcessUsageIpcSnippet } from './session-usage-ipc.ts';
import { DESKTOP_SHELL_DATA } from './desktop-shell-data.ts';

export const DEFAULT_SHELL_LOCALE = 'zh-CN';

function resolveShellLocale(locale: string | undefined): string {
  if (!locale) return DEFAULT_SHELL_LOCALE;
  if (DESKTOP_SHELL_DATA[locale]) return locale;
  const lower = locale.toLowerCase();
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

function buildMenuHelper(locale: string): string {
  const data = DESKTOP_SHELL_DATA[locale]!;
  const f = data.menuFragments ?? {};
  const aboutPrefix = `${f.about ?? data.menuLabels.About ?? '关于'} `;
  const hidePrefix = `${f.hide ?? '隐藏'} `;
  const quitPrefix = `${f.quit ?? data.menuLabels.Quit ?? '退出'} `;
  return `
function gravmateLocalizeMenu(menu) {
    const name = electron_1.app.name;
    const labels = new Map(Object.entries(${JSON.stringify(data.menuLabels)}));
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

export function localizeDesktopShell(file: string, source: string, locale?: string): string {
  if (file === 'dist/loadingOverlay.js') {
    return patchLoadingOverlaySource(source);
  }

  const resolved = resolveShellLocale(locale);
  const data = DESKTOP_SHELL_DATA[resolved]!;

  if (file === 'dist/menu.js') {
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
      + buildMenuHelper(resolved);
  }

  for (const [english, localized] of Object.entries(data.fragments[file] ?? {})) {
    source = source.replaceAll(english, () => localized);
  }
  if (file === 'dist/main.js') {
    source = prependProxyBootstrapToMain(source);
    source = source.replace(USAGE_IPC_BLOCK_RE, '');
    if (!source.includes('__GRAVMATE_USAGE_IPC_INSTALLED__')) {
      source += buildMainProcessUsageIpcSnippet();
    }
    source = source.replace(APPEARANCE_IPC_BLOCK_RE, '');
    if (!source.includes(APPEARANCE_IPC_MARKER)) {
      source += buildMainProcessAppearanceIpcSnippet();
    }
  }
  return source;
}
