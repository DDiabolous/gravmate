import { SELECTABLE_LOCALES } from '../../runtime/src/locales/options.ts';
import fs from 'node:fs';
import path from 'node:path';

export const LOCALE_HOT_UPDATE_IPC_MARKER = '__GRAVMATE_LOCALE_HOT_UPDATE_IPC_INSTALLED__';
export const LOCALE_HOT_UPDATE_BLOCK_RE =
  /\n?\/\* gravmate:locale-hot-update-ipc:start \*\/[\s\S]*?\/\* gravmate:locale-hot-update-ipc:end \*\/\n?/g;

export interface BuiltinLocaleManifestMeta {
  generatedAt: string;
  locales: Record<string, { sha256: string; file: string }>;
  menuLabels?: { sha256: string; file: string };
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

function readBuiltinLocaleMeta(): BuiltinLocaleManifestMeta {
  const baseDir = resolveModuleDir();
  const candidates = baseDir
    ? [
        path.resolve(baseDir, '../../locales-dist/manifest.json'),
        path.resolve(baseDir, '../locales-dist/manifest.json'),
      ]
    : [];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const parsed = JSON.parse(fs.readFileSync(candidate, 'utf8')) as BuiltinLocaleManifestMeta;
        if (parsed && typeof parsed.generatedAt === 'string' && parsed.locales) {
          return parsed;
        }
      }
    } catch {
      // ignore and try next candidate
    }
  }
  return {
    generatedAt: '1970-01-01T00:00:00.000Z',
    locales: {},
  };
}

const localeFileHelpers = `
    function getGravMateHome() {
      return process.env.GRAVMATE_HOME_DIR || pathMod.join(osMod.homedir(), '.gravmate');
    }

    function readJsonSafe(filePath) {
      try {
        if (!fsMod.existsSync(filePath)) return null;
        return JSON.parse(fsMod.readFileSync(filePath, 'utf8'));
      } catch {
        return null;
      }
    }

    function writeFileAtomic(filePath, content) {
      const dir = pathMod.dirname(filePath);
      fsMod.mkdirSync(dir, { recursive: true });
      const tmp = filePath + '.tmp.' + process.pid + '.' + Date.now();
      fsMod.writeFileSync(tmp, content, 'utf8');
      fsMod.renameSync(tmp, filePath);
    }

`;

// Older shells register preferences in app.asar before loading the signed
// appearance module. Replace only GravMate's three preference endpoints when
// that shell's locale list differs from the one bundled with the renderer.
export function buildLocalePreferenceIpcSnippet(): string {
  return `
;(function installLocalePreferences() {
    const electronMod = require('electron');
    const fsMod = require('node:fs');
    const osMod = require('node:os');
    const pathMod = require('node:path');
    const ipc = electronMod.ipcMain;
    const VALID_PREF_LOCALES = new Set(${JSON.stringify(SELECTABLE_LOCALES.map(option => option.locale))});
    const version = [...VALID_PREF_LOCALES].join(',');
    if (globalThis.__GRAVMATE_PREF_LOCALES__ === version) return;
    ${localeFileHelpers}
    const VALID_MENU_LOCALES = new Set(['en', 'zh-CN', 'zh-TW', 'ja-JP', 'ko-KR']);
    function getLocalePrefPath() {
      return pathMod.join(getGravMateHome(), 'locale-pref.json');
    }

    function readLocalePref() {
      const data = readJsonSafe(getLocalePrefPath());
      const locale = data && typeof data.locale === 'string' ? data.locale.trim() : '';
      return VALID_PREF_LOCALES.has(locale) ? locale : null;
    }

    globalThis.__GRAVMATE_READ_LOCALE__ = readLocalePref;

    function writeLocalePref(locale) {
      if (typeof locale !== 'string' || !VALID_PREF_LOCALES.has(locale)) return false;
      try {
        writeFileAtomic(
          getLocalePrefPath(),
          JSON.stringify({ locale, updatedAt: new Date().toISOString() }, null, 2) + '\\n',
        );
        return true;
      } catch {
        return false;
      }
    }

    ipc.removeHandler?.('gravmate:get-locale-pref');
    ipc.removeHandler?.('gravmate:set-locale-pref');
    ipc.removeAllListeners?.('gravmate:get-locale-pref-sync');
    if (typeof electronMod.ipcMain.on === 'function') {
      electronMod.ipcMain.on('gravmate:get-locale-pref-sync', (event) => {
        event.returnValue = readLocalePref();
      });
    }

    electronMod.ipcMain.handle('gravmate:get-locale-pref', () => {
      return readLocalePref();
    });

    electronMod.ipcMain.handle('gravmate:set-locale-pref', (event, locale) => {
      const clean = typeof locale === 'string' ? locale.trim() : '';
      if (!VALID_PREF_LOCALES.has(clean)) return { ok: false };
      const ok = writeLocalePref(clean);
      if (ok) {
        try {
          if (typeof globalThis.__GRAVMATE_REFRESH_MENU__ === 'function') {
            globalThis.__GRAVMATE_REFRESH_MENU__(VALID_MENU_LOCALES.has(clean) ? clean : 'en');
          }
        } catch {
          // ignore menu refresh errors
        }
      }
      if (ok && electronMod.BrowserWindow && typeof electronMod.BrowserWindow.getAllWindows === 'function') {
        for (const win of electronMod.BrowserWindow.getAllWindows()) {
          try {
            if (win && win.webContents && !win.webContents.isDestroyed() && win.webContents !== event.sender) {
              win.webContents.send('gravmate:locale-pref-changed', { locale: clean });
            }
          } catch {
            // ignore closed window
          }
        }
      }
      return { ok, locale: clean };
    });

    globalThis.__GRAVMATE_PREF_LOCALES__ = version;
})();
`;
}

/**
 * Main-process IPC & background hot-updater for GravMate locale bundles and native menu labels.
 * Checks GitHub/jsDelivr for newer `locales-dist/manifest.json`, caches updates in
 * `~/.gravmate/locales/`, and notifies open renderer windows immediately.
 */
export function buildMainProcessLocaleHotUpdateIpcSnippet(unifiedPayload = false): string {
  const builtinMeta = readBuiltinLocaleMeta();
  return `
/* gravmate:locale-hot-update-ipc:start */
;(function __gravmateInstallLocaleHotUpdateIpc__() {
  try {
    if (globalThis.${LOCALE_HOT_UPDATE_IPC_MARKER}) return;
    globalThis.${LOCALE_HOT_UPDATE_IPC_MARKER} = true;
    const electronMod = require('electron');
    const fsMod = require('node:fs');
    const osMod = require('node:os');
    const pathMod = require('node:path');
    const cryptoMod = require('node:crypto');
    if (!electronMod || !electronMod.ipcMain || typeof electronMod.ipcMain.handle !== 'function') return;

    const BUILTIN_META = ${JSON.stringify(builtinMeta)};
    const VALID_LOCALES = new Set(['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR']);
    const DEFAULT_BASE_URLS = [
      'https://cdn.jsdelivr.net/gh/DDiabolous/gravmate@main/locales-dist',
      'https://raw.githubusercontent.com/DDiabolous/gravmate/main/locales-dist',
    ];
    const FETCH_TIMEOUT_MS = 8000;
    const MAX_BUNDLE_BYTES = 2 * 1024 * 1024;

    ${localeFileHelpers}
    function getLocalesCacheDir() {
      return pathMod.join(getGravMateHome(), 'locales');
    }

    function sha256Text(text) {
      return cryptoMod.createHash('sha256').update(text, 'utf8').digest('hex');
    }

    function parseIsoMs(value) {
      if (typeof value !== 'string') return 0;
      const ms = Date.parse(value);
      return Number.isFinite(ms) ? ms : 0;
    }

    function getCachedManifest() {
      const manifest = readJsonSafe(pathMod.join(getLocalesCacheDir(), 'manifest.json'));
      if (!manifest || typeof manifest !== 'object' || typeof manifest.generatedAt !== 'string') {
        return null;
      }
      return manifest;
    }

    function getCachedBundleIfNewer(locale) {
      if (!VALID_LOCALES.has(locale)) return null;
      const cachedManifest = getCachedManifest();
      if (!cachedManifest) return null;
      const builtinMs = parseIsoMs(BUILTIN_META.generatedAt);
      const cachedMs = parseIsoMs(cachedManifest.generatedAt);
      if (cachedMs <= builtinMs) return null;

      const meta = cachedManifest.locales && cachedManifest.locales[locale];
      if (!meta || typeof meta.sha256 !== 'string') return null;

      // If cached sha matches builtin sha, no need to override builtin bundle.
      const builtinEntry = BUILTIN_META.locales && BUILTIN_META.locales[locale];
      if (builtinEntry && builtinEntry.sha256 === meta.sha256) return null;

      const filePath = pathMod.join(getLocalesCacheDir(), locale + '.json');
      try {
        if (!fsMod.existsSync(filePath)) return null;
        const raw = fsMod.readFileSync(filePath, 'utf8');
        if (sha256Text(raw) !== meta.sha256) return null;
        const bundle = JSON.parse(raw);
        if (!bundle || bundle.locale !== locale || !bundle.exact || typeof bundle.exact !== 'object') {
          return null;
        }
        return {
          bundle,
          generatedAt: cachedManifest.generatedAt,
          sha256: meta.sha256,
        };
      } catch {
        return null;
      }
    }

    function getBaseUrls() {
      const custom = process.env.GRAVMATE_LOCALE_BASE_URLS;
      if (typeof custom === 'string' && custom.trim()) {
        return custom.split(',').map((s) => s.trim().replace(/\\/+$/, '')).filter(Boolean);
      }
      return DEFAULT_BASE_URLS;
    }

    async function fetchTextWithTimeout(url) {
      if (typeof fetch !== 'function') return null;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
      if (typeof timer.unref === 'function') timer.unref();
      try {
        const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) return null;
        const text = await res.text();
        if (Buffer.byteLength(text, 'utf8') > MAX_BUNDLE_BYTES) return null;
        return text;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    }

    async function fetchFromMirrors(relPath, expectedSha) {
      const bases = getBaseUrls();
      for (const base of bases) {
        const text = await fetchTextWithTimeout(base + '/' + relPath);
        if (!text) continue;
        if (expectedSha && sha256Text(text) !== expectedSha) continue;
        return text;
      }
      return null;
    }

    let updateInFlight = null;
    async function checkForLocaleUpdates() {
      if (process.env.GRAVMATE_DISABLE_LOCALE_UPDATE === '1') {
        return { updated: false, reason: 'disabled' };
      }
      if (updateInFlight) return updateInFlight;
      updateInFlight = (async () => {
        try {
          const manifestRaw = await fetchFromMirrors('manifest.json');
          if (!manifestRaw) return { updated: false, reason: 'fetch-failed' };
          let remoteManifest = null;
          try {
            remoteManifest = JSON.parse(manifestRaw);
          } catch {
            return { updated: false, reason: 'invalid-manifest' };
          }
          if (
            !remoteManifest ||
            remoteManifest.schemaVersion !== 1 ||
            typeof remoteManifest.generatedAt !== 'string' ||
            !remoteManifest.locales ||
            typeof remoteManifest.locales !== 'object'
          ) {
            return { updated: false, reason: 'invalid-manifest' };
          }

          const cachedManifest = getCachedManifest();
          const knownMs = Math.max(
            parseIsoMs(BUILTIN_META.generatedAt),
            parseIsoMs(cachedManifest && cachedManifest.generatedAt),
          );
          const remoteMs = parseIsoMs(remoteManifest.generatedAt);
          if (remoteMs <= knownMs) {
            return { updated: false, reason: 'up-to-date' };
          }

          const cacheDir = getLocalesCacheDir();
          const updatedLocales = [];

          for (const locale of VALID_LOCALES) {
            const remoteEntry = remoteManifest.locales[locale];
            if (!remoteEntry || typeof remoteEntry.sha256 !== 'string') continue;
            const currentSha =
              (cachedManifest && cachedManifest.locales && cachedManifest.locales[locale] && cachedManifest.locales[locale].sha256) ||
              (BUILTIN_META.locales && BUILTIN_META.locales[locale] && BUILTIN_META.locales[locale].sha256);
            const targetPath = pathMod.join(cacheDir, locale + '.json');
            const alreadyOnDisk = fsMod.existsSync(targetPath) && sha256Text(fsMod.readFileSync(targetPath, 'utf8')) === remoteEntry.sha256;
            if (currentSha === remoteEntry.sha256 && alreadyOnDisk) continue;

            const bundleText = await fetchFromMirrors(remoteEntry.file || (locale + '.json'), remoteEntry.sha256);
            if (!bundleText) continue;
            try {
              const parsed = JSON.parse(bundleText);
              if (!parsed || parsed.locale !== locale || !parsed.exact) continue;
            } catch {
              continue;
            }
            writeFileAtomic(targetPath, bundleText);
            updatedLocales.push(locale);
          }

          if (remoteManifest.menuLabels && typeof remoteManifest.menuLabels.sha256 === 'string') {
            const menuSha = remoteManifest.menuLabels.sha256;
            const menuPath = pathMod.join(cacheDir, 'menu-labels.json');
            const menuOnDisk = fsMod.existsSync(menuPath) && sha256Text(fsMod.readFileSync(menuPath, 'utf8')) === menuSha;
            if (!menuOnDisk) {
              const menuText = await fetchFromMirrors(remoteManifest.menuLabels.file || 'menu-labels.json', menuSha);
              if (menuText) {
                try {
                  const parsedMenu = JSON.parse(menuText);
                  if (parsedMenu && typeof parsedMenu === 'object') {
                    writeFileAtomic(menuPath, menuText);
                  }
                } catch {
                  // ignore invalid menu json
                }
              }
            }
          }

          writeFileAtomic(pathMod.join(cacheDir, 'manifest.json'), JSON.stringify(remoteManifest, null, 2));

          if (updatedLocales.length > 0 && electronMod.BrowserWindow && typeof electronMod.BrowserWindow.getAllWindows === 'function') {
            for (const win of electronMod.BrowserWindow.getAllWindows()) {
              try {
                if (win && !win.isDestroyed() && win.webContents) {
                  win.webContents.send('gravmate:locale-updated', {
                    generatedAt: remoteManifest.generatedAt,
                    locales: updatedLocales,
                  });
                }
              } catch {
                // ignore closed window
              }
            }
          }

          return { updated: updatedLocales.length > 0, locales: updatedLocales, generatedAt: remoteManifest.generatedAt };
        } catch {
          return { updated: false, reason: 'error' };
        } finally {
          updateInFlight = null;
        }
      })();
      return updateInFlight;
    }

    ${buildLocalePreferenceIpcSnippet()}

    electronMod.ipcMain.handle('gravmate:get-locale-bundle', (_event, locale) => {
      if (!VALID_LOCALES.has(locale)) return null;
      if (${unifiedPayload}) {
        const bundle = globalThis.__GRAVMATE_PAYLOAD_JSON__?.('locales/' + locale + '.json');
        return bundle?.locale === locale ? { bundle } : null;
      }
      return getCachedBundleIfNewer(locale);
    });

    if (${unifiedPayload}) return;

    electronMod.ipcMain.handle('gravmate:check-locale-updates', () => {
      return checkForLocaleUpdates();
    });

    const bgTimer = setTimeout(() => {
      checkForLocaleUpdates().catch(() => {});
    }, 1500);
    if (typeof bgTimer.unref === 'function') bgTimer.unref();
  } catch {
    // Never break host app startup
  }
})();
/* gravmate:locale-hot-update-ipc:end */
`;
}
