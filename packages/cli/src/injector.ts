import { pathToFileURL } from 'node:url';

export const MARKER_START = '<!-- gravmate:start -->';
export const MARKER_END = '<!-- gravmate:end -->';

export const JS_MARKER_START = '/* gravmate:start */';
export const JS_MARKER_END = '/* gravmate:end */';

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const HTML_MARKER_BLOCK_RE = new RegExp(
  `${escapeRegExp(MARKER_START)}[\\s\\S]*?${escapeRegExp(MARKER_END)}\\n?`,
  'g',
);
const LEGACY_HTML_MARKER_BLOCK_RE = /<!-- handsome-antigravity:start -->[\s\S]*?<!-- handsome-antigravity:end -->\n?/g;

const JS_MARKER_BLOCK_RE = new RegExp(
  `\\n?${escapeRegExp(JS_MARKER_START)}[\\s\\S]*?${escapeRegExp(JS_MARKER_END)}\\n?`,
  'g',
);
const LEGACY_JS_MARKER_BLOCK_RE = /\n?\/\* handsome-antigravity:start \*\/[\s\S]*?\/\* handsome-antigravity:end \*\/\n?/g;

export function buildLoaderSnippet(runtimeFilePath: string, preserveLanguage = false): string {
  const scriptUrl = pathToFileURL(runtimeFilePath).href;
  const defaultLocale = preserveLanguage ? ' data-gravmate-default-locale="en"' : '';
  return [
    MARKER_START,
    `<script defer src="${scriptUrl}"${defaultLocale}></script>`,
    MARKER_END,
  ].join('\n');
}

export function isHtmlPatched(html: string): boolean {
  return html.includes(MARKER_START) && html.includes(MARKER_END);
}

export function removeInjection(html: string): string {
  return html.replace(HTML_MARKER_BLOCK_RE, '').replace(LEGACY_HTML_MARKER_BLOCK_RE, '');
}

export function injectHtml(html: string, snippet: string): string {
  const cleaned = removeInjection(html);

  if (/<\/head>/i.test(cleaned)) {
    return cleaned.replace(/<\/head>/i, `${snippet}\n</head>`);
  }

  if (/<\/body>/i.test(cleaned)) {
    return cleaned.replace(/<\/body>/i, `${snippet}\n</body>`);
  }

  return `${cleaned}\n${snippet}\n`;
}

/**
 * Builds a CSP-safe preload injection block:
 * 1. Tries `require(runtimeFilePath)` first (works when sandbox=false, enabling `gravmate sync` hot reload).
 * 2. Falls back to running the embedded runtime directly (works when sandbox=true, zero eval, zero CSP issues).
 */
export function buildPreloadSnippet(runtimeFilePath: string, runtimeCode: string, preserveLanguage = false): string {
  const escapedPath = JSON.stringify(runtimeFilePath);
  return [
    JS_MARKER_START,
    `;(function __haLoader__() {`,
    ...(preserveLanguage ? [`  globalThis.__GRAVMATE_DEFAULT_LOCALE__ = 'en';`] : []),
    `  try {`,
    `    if (typeof require === 'function') {`,
    `      var __haElectron = require('electron');`,
    `      if (__haElectron && __haElectron.ipcRenderer && typeof __haElectron.ipcRenderer.invoke === 'function') {`,
    `        globalThis.__GRAVMATE_IPC_INVOKE__ = __haElectron.ipcRenderer.invoke.bind(__haElectron.ipcRenderer);`,
    `      }`,
    `      if (__haElectron && __haElectron.ipcRenderer && typeof __haElectron.ipcRenderer.on === 'function') {`,
    `        globalThis.__GRAVMATE_IPC_ON__ = function(channel, listener) {`,
    `          var wrapped = function(_e, payload) { listener(payload); };`,
    `          __haElectron.ipcRenderer.on(channel, wrapped);`,
    `          return function() { __haElectron.ipcRenderer.removeListener(channel, wrapped); };`,
    `        };`,
    `      }`,
    `      if (__haElectron && __haElectron.webFrame && typeof __haElectron.webFrame.executeJavaScript === 'function') {`,
    `        globalThis.__GRAVMATE_EXEC_MAIN_WORLD__ = function(code) {`,
    `          return __haElectron.webFrame.executeJavaScript(code, true);`,
    `        };`,
    `      }`,
    `      globalThis.__GRAVMATE_SAVE_CONTEXT_STYLE__ = function(scheme, metrics) {`,
    `        if (scheme !== 'light' && scheme !== 'dark') return;`,
    `        var json = JSON.stringify(metrics, null, 2);`,
    `        if (!json || json.length > 8192) return;`,
    `        var fs = require('node:fs');`,
    `        var path = require('node:path');`,
    `        var homeDir = process.env.GRAVMATE_HOME_DIR || path.join(require('node:os').homedir(), '.gravmate');`,
    `        fs.mkdirSync(homeDir, { recursive: true });`,
    `        fs.writeFileSync(path.join(homeDir, 'native-context-popover-' + scheme + '.json'), json + '\\n', 'utf8');`,
    `      };`,
    `    }`,
    `  } catch (_) {}`,
    `  let loadedExternal = false;`,
    `  try {`,
    `    if (typeof require === 'function') {`,
    `      require(${escapedPath});`,
    `      loadedExternal = true;`,
    `    }`,
    `  } catch (_) {}`,
    `  if (loadedExternal) return;`,
    `  try {`,
    runtimeCode,
    `  } catch (err) {`,
    `    console.error('[gravmate] runtime error:', err);`,
    `  }`,
    `})();`,
    JS_MARKER_END,
  ].join('\n');
}

export function isJsPatched(js: string): boolean {
  return js.includes(JS_MARKER_START) && js.includes(JS_MARKER_END);
}

export function removeJsInjection(js: string): string {
  return js.replace(JS_MARKER_BLOCK_RE, '').replace(LEGACY_JS_MARKER_BLOCK_RE, '');
}

export function injectPreloadJs(js: string, runtimeFilePath: string, runtimeCode: string, preserveLanguage = false): string {
  const cleaned = removeJsInjection(js);
  const snippet = buildPreloadSnippet(runtimeFilePath, runtimeCode, preserveLanguage);
  return `${cleaned}\n${snippet}\n`;
}
