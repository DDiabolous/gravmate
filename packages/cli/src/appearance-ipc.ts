import { createCodexPetSync } from './codex-pet-sync.ts';
import {
  DESKTOP_PET_HTML,
  DESKTOP_PET_PRELOAD_JS,
} from './desktop-pet-html.ts';
import {
  GEMINI_PET_BUILTIN_ACTIONS,
  GEMINI_PET_SHEET_DATA_URL,
  GEMINI_SPLASH_PORTRAIT_DATA_URL,
  GEMINI_THEME_BG_DARK_DATA_URL,
} from './gemini-assets.ts';

/**
 * Main-process IPC handlers for appearance preferences (startup animation,
 * visual themes, custom wallpaper, Gemini pet companion) and `dist/loadingOverlay.js` patcher.
 */

export const APPEARANCE_IPC_MARKER = '__GRAVMATE_APPEARANCE_IPC_INSTALLED__';
export const LOADING_OVERLAY_MARKER = '__GRAVMATE_LOADING_OVERLAY_PATCHED__';

export function buildMainProcessAppearanceIpcSnippet(externalAssets = false): string {
  return `
/* gravmate:appearance-ipc:start */
;(function __haInstallAppearanceIpc__() {
  try {
    if (globalThis.${APPEARANCE_IPC_MARKER}) return;
    globalThis.${APPEARANCE_IPC_MARKER} = true;
    const electronMod = require('electron');
    const fsMod = require('node:fs');
    const osMod = require('node:os');
    const pathMod = require('node:path');
    const zlibMod = require('node:zlib');
    if (!electronMod || !electronMod.ipcMain || typeof electronMod.ipcMain.handle !== 'function') return;

    const BUILTIN_THEMES = new Set(['default', 'gemini', 'aurora', 'sakura', 'forest', 'amber']);
    const VALID_PET_MODE = new Set(['in-app', 'desktop']);
    const VALID_PET_ACTIVITY = new Set(['quiet', 'normal', 'lively']);
    let activeAppearancePrefsTransitionId = null;
    const pendingAppearancePrefsAcks = new Map();
    const MIME_BY_EXT = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
      '.avif': 'image/avif',
      '.svg': 'image/svg+xml',
    };
    const SPLASH_MEDIA_MIME = {
      '.mp4': 'video/mp4',
      '.webm': 'video/webm',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.avif': 'image/avif',
    };
    const MAX_THEME_IMAGE_BYTES = 15 * 1024 * 1024;
    const MAX_SPLASH_MEDIA_BYTES = 50 * 1024 * 1024;
    const {
      sanitizeId, getPackageDir, syncCodexPetsToGravMate,
      maxPetSheetBytes, maxActionSheetBytes, maxPetZipBytes, maxPetActions,
    } = (${createCodexPetSync.toString()})(
      fsMod, osMod, pathMod, require('node:crypto'), require('node:child_process').execFileSync, process,
    );

    function getGravMateHome() {
      return process.env.GRAVMATE_HOME_DIR || pathMod.join(osMod.homedir(), '.gravmate');
    }

    function getPrefsPath() {
      return pathMod.join(getGravMateHome(), 'preferences.json');
    }

    function getThemesDir() {
      return pathMod.join(getGravMateHome(), 'themes');
    }

    function getPetsDir() {
      return pathMod.join(getGravMateHome(), 'pets');
    }

    function isBuiltinPetId(id) {
      return id === 'gemini' || (process.platform === 'win32' && id.toLowerCase() === 'gemini');
    }

    function getFreeGeminiId(petsDir) {
      let id = 'gemini_custom';
      let suffix = 2;
      while (fsMod.lstatSync(pathMod.join(petsDir, id), { throwIfNoEntry: false })) {
        id = 'gemini_custom_' + suffix++;
      }
      return id;
    }

    function sanitizePrefs(raw) {
      const src = raw && typeof raw === 'object' ? raw : {};
      let activeThemeId = sanitizeId(src.activeThemeId);
      if (activeThemeId === 'orbit') activeThemeId = 'sakura';
      if (!activeThemeId) {
        const rawLegacy = sanitizeId(src.themePreset || src.visualTheme || '');
        const legacy = rawLegacy === 'orbit' ? 'sakura' : rawLegacy;
        activeThemeId = BUILTIN_THEMES.has(legacy) ? legacy : 'default';
      }
      const petId = sanitizeId(src.activePetId);
      const activePetId = !petId || isBuiltinPetId(petId) ? 'gemini' : petId;
      const petMode = VALID_PET_MODE.has(src.petMode) ? src.petMode : 'in-app';
      const petActivity = VALID_PET_ACTIVITY.has(src.petActivity) ? src.petActivity : 'normal';
      const desktopPetX = Number.isFinite(Number(src.desktopPetX)) ? Math.round(Number(src.desktopPetX)) : null;
      const desktopPetY = Number.isFinite(Number(src.desktopPetY)) ? Math.round(Number(src.desktopPetY)) : null;
      const petUserTitle = typeof src.petUserTitle === 'string'
        ? src.petUserTitle.replace(/[\\r\\n\\t\\u0000-\\u001F\\u007F]/g, '').trim().slice(0, 16)
        : '';
      return {
        activeThemeId,
        activePetId,
        petMode,
        petActivity,
        desktopPetX,
        desktopPetY,
        petEnabled: typeof src.petEnabled === 'boolean' ? src.petEnabled : true,
        petBubbleEnabled: typeof src.petBubbleEnabled === 'boolean' ? src.petBubbleEnabled : true,
        petUserTitle,
      };
    }

    function readPrefs() {
      try {
        const p = getPrefsPath();
        if (!fsMod.existsSync(p)) return sanitizePrefs({});
        return sanitizePrefs(JSON.parse(fsMod.readFileSync(p, 'utf8')));
      } catch (_) {
        return sanitizePrefs({});
      }
    }

    function writePrefs(next) {
      const clean = sanitizePrefs(next);
      try {
        fsMod.mkdirSync(getGravMateHome(), { recursive: true });
        fsMod.writeFileSync(getPrefsPath(), JSON.stringify(clean, null, 2), 'utf8');
      } catch (_) {}
      return clean;
    }

    function readFileAsDataUrl(dir, relFile, mimeMap, maxBytes) {
      try {
        if (typeof relFile !== 'string' || !relFile.trim()) return null;
        const safeName = pathMod.basename(relFile.trim());
        const fullPath = pathMod.join(dir, safeName);
        if (!fsMod.existsSync(fullPath)) return null;
        const stat = fsMod.statSync(fullPath);
        if (!stat.isFile() || stat.size > maxBytes) return null;
        const ext = pathMod.extname(fullPath).toLowerCase();
        const mime = mimeMap[ext];
        if (!mime) return null;
        return {
          dataUrl: 'data:' + mime + ';base64,' + fsMod.readFileSync(fullPath).toString('base64'),
          mime,
          file: safeName,
        };
      } catch (_) {
        return null;
      }
    }

    function listInstalledThemes() {
      const dir = getThemesDir();
      if (!fsMod.existsSync(dir)) return [];
      const results = [];
      for (const entry of fsMod.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const themeDir = pathMod.join(dir, entry.name);
        const metaPath = pathMod.join(themeDir, 'theme.json');
        if (!fsMod.existsSync(metaPath)) continue;
        try {
          const meta = JSON.parse(fsMod.readFileSync(metaPath, 'utf8'));
          results.push({
            id: entry.name,
            displayName: typeof meta.displayName === 'string' && meta.displayName.trim() ? meta.displayName.trim() : entry.name,
            description: typeof meta.description === 'string' ? meta.description.trim() : '',
            swatch: typeof meta.swatch === 'string' && meta.swatch.trim() ? meta.swatch.trim() : 'linear-gradient(135deg, #6366f1, #ec4899)',
          });
        } catch (_) {}
      }
      return results.sort((a, b) => a.displayName.localeCompare(b.displayName));
    }

    electronMod.ipcMain.handle('gravmate:get-appearance-prefs', () => {
      const prefs = readPrefs();
      return activeAppearancePrefsTransitionId && prefs.petMode === 'in-app'
        ? Object.assign({}, prefs, { __haApplyToken: activeAppearancePrefsTransitionId })
        : prefs;
    });

    electronMod.ipcMain.handle('gravmate:save-appearance-prefs', (_event, partial) => {
      const current = readPrefs();
      const merged = Object.assign({}, current, partial && typeof partial === 'object' ? partial : {});
      const saved = writePrefs(merged);
      setImmediate(() => {
        syncDesktopPetWindow(saved);
        syncWinTitleBarOverlays(saved);
      });
      return saved;
    });

    electronMod.ipcMain.handle('gravmate:splash-ready', (event) => {
      try {
        const waiters = globalThis.__GRAVMATE_SPLASH_WAITERS__;
        if (waiters instanceof Map) {
          const senderId = event && event.sender ? event.sender.id : null;
          if (senderId !== null && waiters.has(senderId)) {
            const fn = waiters.get(senderId);
            if (typeof fn === 'function') fn('app-ready');
            return { ok: true, matched: 'sender' };
          }
          if (waiters.size > 0) {
            for (const fn of Array.from(waiters.values())) {
              if (typeof fn === 'function') fn('app-ready');
            }
            return { ok: true, matched: 'all' };
          }
        }
      } catch (_) {}
      return { ok: true, matched: 'none' };
    });

    // --- Standardized .gravmate-theme Package IPC ---
    electronMod.ipcMain.handle('gravmate:list-themes', () => listInstalledThemes());

    electronMod.ipcMain.handle('gravmate:get-theme-bundle', (_event, themeId) => {
      try {
        const safeId = sanitizeId(themeId);
        if (!safeId || BUILTIN_THEMES.has(safeId)) return null;
        const themeDir = getPackageDir(getThemesDir(), safeId);
        if (!themeDir) return null;
        const metaPath = pathMod.join(themeDir, 'theme.json');
        if (!fsMod.existsSync(metaPath)) return null;
        const meta = JSON.parse(fsMod.readFileSync(metaPath, 'utf8'));
        const bg = meta && typeof meta.background === 'object' ? meta.background : {};
        const comp = meta && typeof meta.composer === 'object' ? meta.composer : {};
        const bub = meta && typeof meta.bubble === 'object' ? meta.bubble : {};
        const sp = meta && typeof meta.splash === 'object' ? meta.splash : {};

        const bgFallback = readFileAsDataUrl(themeDir, bg.file, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES);
        const bgLight = readFileAsDataUrl(themeDir, bg.lightFile, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES) || bgFallback;
        const bgDark = readFileAsDataUrl(themeDir, bg.darkFile, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES) || bgFallback;
        const composerFrame = readFileAsDataUrl(themeDir, comp.frameImage, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES);
        const rawCorners = comp && typeof comp.corners === 'object' ? comp.corners : {};
        const composerCorners = {
          tl: (readFileAsDataUrl(themeDir, rawCorners.tl, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES) || {}).dataUrl || null,
          tr: (readFileAsDataUrl(themeDir, rawCorners.tr, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES) || {}).dataUrl || null,
          bl: (readFileAsDataUrl(themeDir, rawCorners.bl, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES) || {}).dataUrl || null,
          br: (readFileAsDataUrl(themeDir, rawCorners.br, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES) || {}).dataUrl || null,
        };
        const bubbleFrame = readFileAsDataUrl(themeDir, bub.frameImage, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES);
        const bubbleBadge = readFileAsDataUrl(themeDir, bub.badgeImage, MIME_BY_EXT, MAX_THEME_IMAGE_BYTES);
        const splashMedia = sp.type === 'media' ? readFileAsDataUrl(themeDir, sp.file, SPLASH_MEDIA_MIME, MAX_SPLASH_MEDIA_BYTES) : null;

        return {
          id: safeId,
          meta,
          assets: {
            bgLightDataUrl: bgLight ? bgLight.dataUrl : null,
            bgDarkDataUrl: bgDark ? bgDark.dataUrl : null,
            composerFrameDataUrl: composerFrame ? composerFrame.dataUrl : null,
            composerCorners,
            bubbleFrameDataUrl: bubbleFrame ? bubbleFrame.dataUrl : null,
            bubbleBadgeDataUrl: bubbleBadge ? bubbleBadge.dataUrl : null,
            splashMediaDataUrl: splashMedia ? splashMedia.dataUrl : null,
            splashIsVideo: Boolean(splashMedia && splashMedia.mime && splashMedia.mime.startsWith('video/')),
          },
        };
      } catch (_) {
        return null;
      }
    });

    function extractZipEntries(zipPath, maxTotalBytes) {
      const stat = fsMod.statSync(zipPath);
      if (!stat.isFile() || stat.size > maxTotalBytes) {
        throw new Error('zip-too-large');
      }
      const buf = fsMod.readFileSync(zipPath);
      if (buf.length < 22) throw new Error('invalid-zip');
      const minEocd = Math.max(0, buf.length - 65557);
      let eocd = -1;
      for (let i = buf.length - 22; i >= minEocd; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) {
          eocd = i;
          break;
        }
      }
      if (eocd < 0) throw new Error('invalid-zip');
      const cdCount = buf.readUInt16LE(eocd + 10);
      const cdOffset = buf.readUInt32LE(eocd + 16);
      const entries = new Map();
      let pos = cdOffset;
      let totalOut = 0;
      for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
        if (buf.readUInt32LE(pos) !== 0x02014b50) break;
        const method = buf.readUInt16LE(pos + 10);
        const compSize = buf.readUInt32LE(pos + 20);
        const uncompressedSize = buf.readUInt32LE(pos + 24);
        const nameLen = buf.readUInt16LE(pos + 28);
        const extraLen = buf.readUInt16LE(pos + 30);
        const commentLen = buf.readUInt16LE(pos + 32);
        const localOffset = buf.readUInt32LE(pos + 42);
        const rawName = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8').replace(/\\\\/g, '/');
        pos += 46 + nameLen + extraLen + commentLen;
        if (!rawName || rawName.endsWith('/') || rawName.startsWith('/') || rawName.includes('..')) continue;
        if (rawName.startsWith('__MACOSX/') || pathMod.posix.basename(rawName) === '.DS_Store') continue;
        if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
        const lNameLen = buf.readUInt16LE(localOffset + 26);
        const lExtraLen = buf.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + 30 + lNameLen + lExtraLen;
        if (dataStart + compSize > buf.length) continue;
        const comp = buf.subarray(dataStart, dataStart + compSize);
        const remaining = maxTotalBytes - totalOut;
        let data;
        if (method === 0) {
          if (compSize > remaining) throw new Error('zip-too-large');
          data = Buffer.from(comp);
        } else if (method === 8) {
          if (uncompressedSize > remaining) throw new Error('zip-too-large');
          try {
            data = zlibMod.inflateRawSync(comp, { maxOutputLength: Math.max(1, remaining) });
          } catch (err) {
            if (err && err.code === 'ERR_BUFFER_TOO_LARGE') throw new Error('zip-too-large');
            throw err;
          }
        } else {
          continue;
        }
        totalOut += data.length;
        if (totalOut > maxTotalBytes) throw new Error('zip-too-large');
        entries.set(rawName, data);
      }
      return entries;
    }

    function findManifestInZip(entries, manifestName) {
      let bestKey = null;
      let bestDepth = Infinity;
      for (const key of entries.keys()) {
        if (pathMod.posix.basename(key) === manifestName) {
          const depth = key.split('/').length;
          if (depth < bestDepth) {
            bestDepth = depth;
            bestKey = key;
          }
        }
      }
      if (!bestKey) return null;
      const prefix = bestKey.includes('/') ? bestKey.slice(0, bestKey.lastIndexOf('/') + 1) : '';
      return { key: bestKey, prefix, buf: entries.get(bestKey) };
    }

    function isZipFile(filePath, stat) {
      if (!stat || !stat.isFile()) return false;
      if (pathMod.extname(filePath).toLowerCase() === '.zip') return true;
      try {
        const fd = fsMod.openSync(filePath, 'r');
        const head = Buffer.alloc(4);
        fsMod.readSync(fd, head, 0, 4, 0);
        fsMod.closeSync(fd);
        return head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
      } catch (_) {
        return false;
      }
    }

    electronMod.ipcMain.handle('gravmate:import-ha-theme', async (event) => {
      try {
        const win = electronMod.BrowserWindow.fromWebContents(event.sender) || electronMod.BrowserWindow.getFocusedWindow();
        const res = await electronMod.dialog.showOpenDialog(win || undefined, {
          properties: ['openFile', 'openDirectory'],
          filters: [
            { name: 'Theme Package (.zip)', extensions: ['zip', 'json'] },
          ],
        });
        if (res.canceled || !res.filePaths || !res.filePaths[0]) {
          return { canceled: true };
        }
        const chosen = res.filePaths[0];
        const stat = fsMod.statSync(chosen);
        const isZip = isZipFile(chosen, stat);

        let meta = null;
        let zipEntries = null;
        let zipPrefix = '';
        let srcDir = '';
        let fallbackName = '';

        if (isZip) {
          zipEntries = extractZipEntries(chosen, 100 * 1024 * 1024);
          const found = findManifestInZip(zipEntries, 'theme.json');
          if (!found) return { error: 'missing-theme-json' };
          meta = JSON.parse(found.buf.toString('utf8'));
          zipPrefix = found.prefix;
          fallbackName = pathMod.basename(chosen, '.zip').replace(/\\.gravmate-theme$/i, '');
        } else {
          srcDir = stat.isDirectory() ? chosen : pathMod.dirname(chosen);
          const metaPath = pathMod.join(srcDir, 'theme.json');
          if (!fsMod.existsSync(metaPath)) return { error: 'missing-theme-json' };
          meta = JSON.parse(fsMod.readFileSync(metaPath, 'utf8'));
          fallbackName = pathMod.basename(srcDir, '.gravmate-theme');
        }

        const rawId = typeof meta.id === 'string' && meta.id.trim() ? meta.id : fallbackName;
        let safeId = sanitizeId(rawId);
        if (!safeId) return { error: 'invalid-theme-id' };
        if (BUILTIN_THEMES.has(safeId)) safeId = safeId + '_custom';

        const destDir = getPackageDir(getThemesDir(), safeId);
        if (!destDir) return { error: 'invalid-theme-id' };
        fsMod.mkdirSync(destDir, { recursive: true });
        fsMod.writeFileSync(pathMod.join(destDir, 'theme.json'), JSON.stringify(meta, null, 2), 'utf8');

        const refs = new Set();
        const addRef = (v) => { if (typeof v === 'string' && v.trim()) refs.add(pathMod.basename(v.trim())); };
        if (meta.splash && typeof meta.splash === 'object') addRef(meta.splash.file);
        if (meta.background && typeof meta.background === 'object') {
          addRef(meta.background.file);
          addRef(meta.background.lightFile);
          addRef(meta.background.darkFile);
        }
        if (meta.composer && typeof meta.composer === 'object') {
          addRef(meta.composer.frameImage);
          if (meta.composer.corners && typeof meta.composer.corners === 'object') {
            addRef(meta.composer.corners.tl);
            addRef(meta.composer.corners.tr);
            addRef(meta.composer.corners.bl);
            addRef(meta.composer.corners.br);
          }
        }
        if (meta.bubble && typeof meta.bubble === 'object') {
          addRef(meta.bubble.frameImage);
          addRef(meta.bubble.badgeImage);
        }
        for (const file of refs) {
          const ext = pathMod.extname(file).toLowerCase();
          const maxB = SPLASH_MEDIA_MIME[ext] ? MAX_SPLASH_MEDIA_BYTES : MAX_THEME_IMAGE_BYTES;
          if (zipEntries) {
            const data = zipEntries.get(zipPrefix + file);
            if (!data || data.length > maxB) continue;
            fsMod.writeFileSync(pathMod.join(destDir, file), data);
          } else {
            const srcFile = pathMod.join(srcDir, file);
            if (!fsMod.existsSync(srcFile)) continue;
            const fstat = fsMod.statSync(srcFile);
            if (!fstat.isFile() || fstat.size > maxB) continue;
            fsMod.copyFileSync(srcFile, pathMod.join(destDir, file));
          }
        }

        const prefs = writePrefs(Object.assign({}, readPrefs(), { activeThemeId: safeId }));
        return {
          canceled: false,
          theme: {
            id: safeId,
            displayName: typeof meta.displayName === 'string' && meta.displayName.trim() ? meta.displayName.trim() : safeId,
            description: typeof meta.description === 'string' ? meta.description.trim() : '',
            swatch: typeof meta.swatch === 'string' && meta.swatch.trim() ? meta.swatch.trim() : 'linear-gradient(135deg, #6366f1, #ec4899)',
          },
          themes: listInstalledThemes(),
          prefs,
        };
      } catch (err) {
        return { error: String(err && err.message ? err.message : err) };
      }
    });

    electronMod.ipcMain.handle('gravmate:delete-theme', (_event, themeId) => {
      const safeId = sanitizeId(themeId);
      if (!safeId || BUILTIN_THEMES.has(safeId)) return { ok: false };
      try {
        const destDir = getPackageDir(getThemesDir(), safeId);
        if (!destDir) return { ok: false };
        fsMod.rmSync(destDir, { recursive: true, force: true });
      } catch (_) {
        return { ok: false };
      }
      const current = readPrefs();
      const prefs = current.activeThemeId === safeId
        ? writePrefs(Object.assign({}, current, { activeThemeId: 'default' }))
        : current;
      return { ok: true, themes: listInstalledThemes(), prefs };
    });

    // --- .codex-pet Ecosystem IPC ---
    function listInstalledPets() {
      const dir = getPetsDir();
      if (!fsMod.existsSync(dir)) return [];
      const results = [];
      for (const entry of fsMod.readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        try {
          let id = entry.name;
          const petDir = pathMod.join(dir, id);
          const metaPath = pathMod.join(petDir, 'pet.json');
          if (!fsMod.existsSync(metaPath)) continue;
          const meta = JSON.parse(fsMod.readFileSync(metaPath, 'utf8'));
          const sheetRel = typeof meta.spritesheetPath === 'string' ? pathMod.basename(meta.spritesheetPath) : 'spritesheet.webp';
          if (!fsMod.existsSync(pathMod.join(petDir, sheetRel))) continue;
          // Older imports could leave a custom pet shadowed by the built-in ID.
          if (isBuiltinPetId(id)) {
            id = getFreeGeminiId(dir);
            fsMod.renameSync(petDir, pathMod.join(dir, id));
          }
          results.push({
            id,
            displayName: typeof meta.displayName === 'string' && meta.displayName.trim() ? meta.displayName.trim() : id,
            description: typeof meta.description === 'string' ? meta.description.trim() : '',
            kind: typeof meta.kind === 'string' ? meta.kind : 'person',
            spritesheetFile: sheetRel,
          });
        } catch (_) {}
      }
      return results.sort((a, b) => a.displayName.localeCompare(b.displayName));
    }

    electronMod.ipcMain.handle('gravmate:list-pets', () => listInstalledPets());

    function normalizePetFacing(raw) {
      return raw === 'left' || raw === 'right' || raw === 'front' ? raw : undefined;
    }

    function normalizeRowFacing(raw) {
      if (!raw || typeof raw !== 'object') return undefined;
      const out = {};
      let count = 0;
      for (const key of Object.keys(raw)) {
        const val = normalizePetFacing(raw[key]);
        if (val) {
          out[key] = val;
          count += 1;
        }
      }
      return count > 0 ? out : undefined;
    }

    function loadPetActionsFromDir(petDir, meta) {
      const list = Array.isArray(meta && meta.actions) ? meta.actions : [];
      const out = [];
      for (const raw of list.slice(0, maxPetActions)) {
        if (!raw || typeof raw !== 'object') continue;
        const id = sanitizeId(raw.id);
        const relFile = typeof raw.file === 'string' ? raw.file.trim().replace(/\\\\/g, '/') : '';
        if (!id || !relFile || relFile.includes('..') || pathMod.isAbsolute(relFile)) continue;
        const fullPath = pathMod.join(petDir, relFile);
        const resolvedBase = pathMod.resolve(petDir);
        const resolvedTarget = pathMod.resolve(fullPath);
        if (!resolvedTarget.startsWith(resolvedBase + pathMod.sep)) continue;
        if (!fsMod.existsSync(fullPath)) continue;
        try {
          const stat = fsMod.statSync(fullPath);
          if (!stat.isFile() || stat.size > maxActionSheetBytes) continue;
          const ext = pathMod.extname(fullPath).toLowerCase();
          const mime = MIME_BY_EXT[ext] || 'image/png';
          const b64 = fsMod.readFileSync(fullPath).toString('base64');
          const frames = typeof raw.frames === 'number' && Number.isFinite(raw.frames)
            ? Math.max(1, Math.min(24, Math.round(raw.frames)))
            : 6;
          const fps = typeof raw.fps === 'number' && Number.isFinite(raw.fps)
            ? Math.max(1, Math.min(30, raw.fps))
            : 8;
          const durationMs = typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs)
            ? Math.max(800, Math.min(15000, Math.round(raw.durationMs)))
            : 4000;
          const triggers = Array.isArray(raw.triggers)
            ? raw.triggers.filter((t) => typeof t === 'string').slice(0, 8)
            : ['menu'];
          const bubbles = Array.isArray(raw.bubbles)
            ? raw.bubbles.filter((b) => typeof b === 'string' && b.trim()).slice(0, 12)
            : [];
          out.push({
            id,
            label: typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 24) : id,
            icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim().slice(0, 4) : '✦',
            frames,
            fps,
            facing: normalizePetFacing(raw.facing),
            durationMs,
            triggers,
            bubbles,
            dataUrl: 'data:' + mime + ';base64,' + b64,
          });
        } catch (_) {}
      }
      return out;
    }

    electronMod.ipcMain.handle('gravmate:get-pet-sheet', (_event, petId) => {
      try {
        const safeId = sanitizeId(petId);
        if (!safeId || isBuiltinPetId(safeId)) return null;
        const petDir = getPackageDir(getPetsDir(), safeId);
        if (!petDir) return null;
        const metaPath = pathMod.join(petDir, 'pet.json');
        if (!fsMod.existsSync(metaPath)) return null;
        const meta = JSON.parse(fsMod.readFileSync(metaPath, 'utf8'));
        const sheetFile = typeof meta.spritesheetPath === 'string' ? pathMod.basename(meta.spritesheetPath) : 'spritesheet.webp';
        const fullPath = pathMod.join(petDir, sheetFile);
        if (!fsMod.existsSync(fullPath)) return null;
        const stat = fsMod.statSync(fullPath);
        if (!stat.isFile() || stat.size > maxPetSheetBytes) return null;
        const ext = pathMod.extname(fullPath).toLowerCase();
        const mime = MIME_BY_EXT[ext] || 'image/webp';
        const b64 = fsMod.readFileSync(fullPath).toString('base64');
        return {
          id: safeId,
          displayName: meta.displayName || safeId,
          dataUrl: 'data:' + mime + ';base64,' + b64,
          defaultFacing: normalizePetFacing(meta.defaultFacing),
          rowFacing: normalizeRowFacing(meta.rowFacing),
          actions: loadPetActionsFromDir(petDir, meta),
        };
      } catch (_) {
        return null;
      }
    });

    electronMod.ipcMain.handle('gravmate:import-codex-pet', async (event) => {
      try {
        const win = electronMod.BrowserWindow.fromWebContents(event.sender) || electronMod.BrowserWindow.getFocusedWindow();
        const res = await electronMod.dialog.showOpenDialog(win || undefined, {
          properties: ['openFile', 'openDirectory'],
          filters: [
            { name: 'Pet Package (.zip)', extensions: ['zip', 'codex-pet', 'json'] },
          ],
        });
        if (res.canceled || !res.filePaths || !res.filePaths[0]) {
          return { canceled: true };
        }
        const chosen = res.filePaths[0];
        const stat = fsMod.statSync(chosen);
        const isZip = isZipFile(chosen, stat);

        let meta = null;
        let sheetName = 'spritesheet.webp';
        let sheetBuf = null;
        let srcDir = '';
        let srcSheet = '';
        let fallbackName = '';
        const actionFilesToCopy = [];

        if (isZip) {
          const zipEntries = extractZipEntries(chosen, maxPetZipBytes);
          const found = findManifestInZip(zipEntries, 'pet.json');
          if (!found) return { error: 'missing-pet-json' };
          meta = JSON.parse(found.buf.toString('utf8'));
          sheetName = typeof meta.spritesheetPath === 'string' ? pathMod.basename(meta.spritesheetPath) : 'spritesheet.webp';
          sheetBuf = zipEntries.get(found.prefix + sheetName) || null;
          if (!sheetBuf) return { error: 'missing-spritesheet' };
          if (sheetBuf.length > maxPetSheetBytes) return { error: 'too-large' };
          fallbackName = pathMod.basename(chosen, '.zip').replace(/\\.codex-pet$/i, '');
          if (Array.isArray(meta.actions)) {
            for (const act of meta.actions.slice(0, maxPetActions)) {
              const rel = act && typeof act.file === 'string' ? act.file.trim().replace(/\\\\/g, '/') : '';
              if (!rel || rel.includes('..') || pathMod.isAbsolute(rel)) continue;
              const buf = zipEntries.get(found.prefix + rel);
              if (buf && buf.length <= maxActionSheetBytes) {
                actionFilesToCopy.push({ rel, buf });
              }
            }
          }
        } else {
          srcDir = stat.isDirectory() ? chosen : pathMod.dirname(chosen);
          const metaPath = pathMod.join(srcDir, 'pet.json');
          if (!fsMod.existsSync(metaPath)) return { error: 'missing-pet-json' };
          meta = JSON.parse(fsMod.readFileSync(metaPath, 'utf8'));
          sheetName = typeof meta.spritesheetPath === 'string' ? pathMod.basename(meta.spritesheetPath) : 'spritesheet.webp';
          srcSheet = pathMod.join(srcDir, sheetName);
          if (!fsMod.existsSync(srcSheet)) return { error: 'missing-spritesheet' };
          const sheetStat = fsMod.statSync(srcSheet);
          if (!sheetStat.isFile() || sheetStat.size > maxPetSheetBytes) return { error: 'too-large' };
          fallbackName = pathMod.basename(srcDir, '.codex-pet');
          if (Array.isArray(meta.actions)) {
            for (const act of meta.actions.slice(0, maxPetActions)) {
              const rel = act && typeof act.file === 'string' ? act.file.trim().replace(/\\\\/g, '/') : '';
              if (!rel || rel.includes('..') || pathMod.isAbsolute(rel)) continue;
              const full = pathMod.join(srcDir, rel);
              if (fsMod.existsSync(full)) {
                try {
                  const st = fsMod.statSync(full);
                  if (st.isFile() && st.size <= maxActionSheetBytes) {
                    actionFilesToCopy.push({ rel, srcPath: full });
                  }
                } catch (_) {}
              }
            }
          }
        }

        const rawId = typeof meta.id === 'string' && meta.id.trim() ? meta.id : fallbackName;
        let safeId = sanitizeId(rawId);
        if (!safeId) return { error: 'invalid-pet-id' };
        const petsDir = getPetsDir();
        if (isBuiltinPetId(safeId)) safeId = getFreeGeminiId(petsDir);
        const destDir = getPackageDir(petsDir, safeId);
        if (!destDir) return { error: 'invalid-pet-id' };
        fsMod.mkdirSync(destDir, { recursive: true });
        fsMod.writeFileSync(pathMod.join(destDir, 'pet.json'), JSON.stringify(meta, null, 2), 'utf8');
        if (sheetBuf) {
          fsMod.writeFileSync(pathMod.join(destDir, sheetName), sheetBuf);
        } else {
          fsMod.copyFileSync(srcSheet, pathMod.join(destDir, sheetName));
        }
        for (const item of actionFilesToCopy) {
          const outPath = pathMod.join(destDir, item.rel);
          fsMod.mkdirSync(pathMod.dirname(outPath), { recursive: true });
          if (item.buf) fsMod.writeFileSync(outPath, item.buf);
          else if (item.srcPath) fsMod.copyFileSync(item.srcPath, outPath);
        }

        const prefs = writePrefs(Object.assign({}, readPrefs(), {
          activePetId: safeId,
          petEnabled: true,
        }));
        syncDesktopPetWindow(prefs);
        return {
          canceled: false,
          pet: {
            id: safeId,
            displayName: typeof meta.displayName === 'string' && meta.displayName.trim() ? meta.displayName.trim() : safeId,
            description: typeof meta.description === 'string' ? meta.description.trim() : '',
            kind: typeof meta.kind === 'string' ? meta.kind : 'person',
            spritesheetFile: sheetName,
          },
          pets: listInstalledPets(),
          prefs,
        };
      } catch (err) {
        return { error: String(err && err.message ? err.message : err) };
      }
    });

    electronMod.ipcMain.handle('gravmate:sync-codex-pets', () => {
      try {
        const { imported, skipped, totalFound } = syncCodexPetsToGravMate({ gravmateHomeDir: getGravMateHome() });
        let prefs = readPrefs();
        if (imported.length === 1) {
          prefs = writePrefs(Object.assign({}, prefs, {
            activePetId: imported[0].id,
            petEnabled: true,
          }));
          syncDesktopPetWindow(prefs);
        }
        return {
          ok: true,
          imported,
          skipped,
          totalFound,
          pets: listInstalledPets(),
          prefs,
        };
      } catch (err) {
        return { ok: false, error: String(err && err.message ? err.message : err) };
      }
    });

    electronMod.ipcMain.handle('gravmate:delete-pet', (_event, petId) => {
      const safeId = sanitizeId(petId);
      if (!safeId || isBuiltinPetId(safeId)) return { ok: false };
      try {
        const destDir = getPackageDir(getPetsDir(), safeId);
        if (!destDir) return { ok: false };
        fsMod.rmSync(destDir, { recursive: true, force: true });
      } catch (_) {
        return { ok: false };
      }
      const current = readPrefs();
      const prefs = current.activePetId === safeId
        ? writePrefs(Object.assign({}, current, { activePetId: 'gemini' }))
        : current;
      syncDesktopPetWindow(prefs);
      return { ok: true, pets: listInstalledPets(), prefs };
    });

    // --- System-level Floating Desktop Pet Window ---
    const DESKTOP_PET_PRELOAD = ${JSON.stringify(DESKTOP_PET_PRELOAD_JS)};
    const DESKTOP_PET_DOC = ${JSON.stringify(DESKTOP_PET_HTML)};
    let desktopPetWin = null;
    let lastPetState = null;

    electronMod.ipcMain.handle('gravmate:appearance-prefs-applied', (_event, transitionId, source) => {
      if (typeof transitionId !== 'string') return false;
      const resolve = pendingAppearancePrefsAcks.get(transitionId);
      if (!resolve) return false;
      pendingAppearancePrefsAcks.delete(transitionId);
      if (activeAppearancePrefsTransitionId === transitionId) activeAppearancePrefsTransitionId = null;
      const safeSource = source === 'focus' || source === 'startup' ? source : 'broadcast';
      console.info('[GravMate] Pet mode transition acknowledged via ' + safeSource + '.');
      resolve(true);
      return true;
    });

    function getDesktopPetDir() {
      return pathMod.join(getGravMateHome(), 'desktop-pet');
    }

    function buildDesktopPetAssetPayload(prefs) {
      const builtin = ${externalAssets
        ? "globalThis.__GRAVMATE_PAYLOAD_JSON__?.('assets/gemini-pet.json') || {}"
        : JSON.stringify({ sheet: GEMINI_PET_SHEET_DATA_URL, actions: GEMINI_PET_BUILTIN_ACTIONS })};
      let spritesheetDataUrl = builtin.sheet || '';
      let defaultFacing = undefined;
      let rowFacing = undefined;
      let actions = builtin.actions || [];
      if (prefs.activePetId && prefs.activePetId !== 'gemini') {
        actions = [];
        try {
          const petDir = getPackageDir(getPetsDir(), sanitizeId(prefs.activePetId));
          const metaPath = petDir && pathMod.join(petDir, 'pet.json');
          if (metaPath && fsMod.existsSync(metaPath)) {
            const meta = JSON.parse(fsMod.readFileSync(metaPath, 'utf8'));
            const sheetFile = typeof meta.spritesheetPath === 'string' ? pathMod.basename(meta.spritesheetPath) : 'spritesheet.webp';
            const fullPath = pathMod.join(petDir, sheetFile);
            if (fsMod.existsSync(fullPath)) {
              const ext = pathMod.extname(fullPath).toLowerCase();
              const mime = MIME_BY_EXT[ext] || 'image/webp';
              spritesheetDataUrl = 'data:' + mime + ';base64,' + fsMod.readFileSync(fullPath).toString('base64');
            }
            defaultFacing = normalizePetFacing(meta.defaultFacing);
            rowFacing = normalizeRowFacing(meta.rowFacing);
            actions = loadPetActionsFromDir(petDir, meta);
          }
        } catch (_) {}
      }
      return {
        activePetId: prefs.activePetId || 'gemini',
        bubbleEnabled: prefs.petBubbleEnabled !== false,
        spritesheetDataUrl,
        defaultFacing,
        rowFacing,
        actions,
      };
    }

    function destroyDesktopPetWindow() {
      if (desktopPetWin && !desktopPetWin.isDestroyed()) {
        try { desktopPetWin.destroy(); } catch (_) {}
      }
      desktopPetWin = null;
    }

    function ensureDesktopPetWindow(prefs) {
      if (desktopPetWin && !desktopPetWin.isDestroyed()) {
        try {
          desktopPetWin.webContents.send('gravmate:desktop-pet-reload', buildDesktopPetAssetPayload(prefs));
        } catch (_) {}
        return;
      }
      try {
        const dir = getDesktopPetDir();
        fsMod.mkdirSync(dir, { recursive: true });
        const preloadPath = pathMod.join(dir, 'preload.js');
        const htmlPath = pathMod.join(dir, 'index.html');
        fsMod.writeFileSync(preloadPath, DESKTOP_PET_PRELOAD, 'utf8');
        fsMod.writeFileSync(htmlPath, DESKTOP_PET_DOC, 'utf8');

        const workArea = electronMod.screen && electronMod.screen.getPrimaryDisplay
          ? electronMod.screen.getPrimaryDisplay().workArea
          : { x: 0, y: 0, width: 1440, height: 900 };
        const winW = 300;
        const winH = 200;
        const defaultX = Math.round(workArea.x + workArea.width - winW - 24);
        const defaultY = Math.round(workArea.y + workArea.height - winH - 20);
        const x = typeof prefs.desktopPetX === 'number' ? prefs.desktopPetX : defaultX;
        const y = typeof prefs.desktopPetY === 'number' ? prefs.desktopPetY : defaultY;

        const winOpts = {
          width: winW,
          height: winH,
          x,
          y,
          frame: false,
          transparent: true,
          resizable: false,
          movable: true,
          minimizable: false,
          maximizable: false,
          fullscreenable: false,
          hasShadow: false,
          skipTaskbar: true,
          alwaysOnTop: true,
          backgroundColor: '#00000000',
          webPreferences: {
            preload: preloadPath,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
          },
        };
        if (process.platform === 'darwin') {
          winOpts.type = 'panel';
        }
        desktopPetWin = new electronMod.BrowserWindow(winOpts);
        desktopPetWin.__haIsDesktopPet = true;
        try {
          desktopPetWin.setAlwaysOnTop(true, 'floating');
          if (typeof desktopPetWin.setVisibleOnAllWorkspaces === 'function') {
            desktopPetWin.setVisibleOnAllWorkspaces(true, {
              visibleOnFullScreen: true,
              skipTransformProcessType: true,
            });
          }
        } catch (_) {}
        desktopPetWin.on('closed', () => { desktopPetWin = null; });
        void desktopPetWin.loadFile(htmlPath);
      } catch (_) {}
    }

    function broadcastPrefsChanged(saved, transitionId) {
      try {
        const contents = collectAppWebContents();
        if (!transitionId || contents.length === 0) {
          for (const webContents of contents) {
            try { webContents.send('gravmate:appearance-prefs-changed', saved); } catch (_) {}
          }
          return Promise.resolve(false);
        }

        let timeout = null;
        let settled = false;
        const applied = new Promise((resolve) => {
          const finish = (ok) => {
            if (settled) return;
            settled = true;
            if (timeout) clearTimeout(timeout);
            pendingAppearancePrefsAcks.delete(transitionId);
            resolve(ok);
          };
          pendingAppearancePrefsAcks.set(transitionId, finish);
          timeout = setTimeout(() => finish(false), 700);
        });
        const payload = Object.assign({}, saved, { __haApplyToken: transitionId });
        for (const webContents of contents) {
          try { webContents.send('gravmate:appearance-prefs-changed', payload); } catch (_) {}
        }
        return applied;
      } catch (_) {
        return Promise.resolve(false);
      }
    }

    function collectAppWindows() {
      const windows = [];
      const seen = new Set();
      const add = (win) => {
        if (!win || seen.has(win) || win.isDestroyed?.() || win.__haIsDesktopPet) return;
        seen.add(win);
        windows.push(win);
      };
      if (electronMod.BaseWindow && typeof electronMod.BaseWindow.getAllWindows === 'function') {
        for (const win of electronMod.BaseWindow.getAllWindows()) add(win);
      }
      if (electronMod.BrowserWindow && typeof electronMod.BrowserWindow.getAllWindows === 'function') {
        for (const win of electronMod.BrowserWindow.getAllWindows()) add(win);
      }
      return windows;
    }

    function collectAppWebContents() {
      const contents = [];
      const seen = new Set();
      const add = (webContents) => {
        if (!webContents || seen.has(webContents) || webContents.isDestroyed?.()) return;
        seen.add(webContents);
        contents.push(webContents);
      };
      for (const win of collectAppWindows()) {
        add(win.webContents);
        const stack = win.contentView ? [win.contentView] : [];
        while (stack.length > 0) {
          const view = stack.pop();
          if (!view) continue;
          add(view.webContents);
          if (Array.isArray(view.children)) stack.push(...view.children);
        }
      }
      return contents;
    }

    function syncDesktopPetWindow(prefs) {
      if (prefs && prefs.petEnabled && prefs.petMode === 'desktop') {
        ensureDesktopPetWindow(prefs);
      } else {
        destroyDesktopPetWindow();
      }
    }

    async function switchPetBackToInApp() {
      const transitionId = 'pet-mode-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      activeAppearancePrefsTransitionId = transitionId;
      const saved = writePrefs(Object.assign({}, readPrefs(), { petMode: 'in-app' }));
      // Register the acknowledgement before sending so the background renderer can
      // apply the change without being brought to the foreground.
      const pendingApply = broadcastPrefsChanged(saved, transitionId);
      let applied = await pendingApply;
      let latest = readPrefs();
      if (latest.petMode !== 'in-app') {
        if (activeAppearancePrefsTransitionId === transitionId) activeAppearancePrefsTransitionId = null;
        syncDesktopPetWindow(latest);
        return;
      }

      // Retry once if the renderer was busy or had not attached its IPC listener yet.
      if (!applied) applied = await broadcastPrefsChanged(latest, transitionId);
      latest = readPrefs();
      if (latest.petMode !== 'in-app') {
        if (activeAppearancePrefsTransitionId === transitionId) activeAppearancePrefsTransitionId = null;
        syncDesktopPetWindow(latest);
        return;
      }

      if (applied) {
        if (activeAppearancePrefsTransitionId === transitionId) activeAppearancePrefsTransitionId = null;
        syncDesktopPetWindow(latest);
        return;
      }

      // Do not leave the desktop pet closed while the app still has stale desktop state.
      // Roll back the preference and keep the desktop pet visible so the user can retry.
      console.warn('[GravMate] App renderer did not acknowledge the pet mode switch; keeping desktop mode.');
      if (activeAppearancePrefsTransitionId === transitionId) activeAppearancePrefsTransitionId = null;
      const restored = writePrefs(Object.assign({}, latest, { petMode: 'desktop' }));
      syncDesktopPetWindow(restored);
      broadcastPrefsChanged(restored);
    }

    electronMod.ipcMain.handle('gravmate:desktop-pet-get-init', () =>
      Object.assign({}, buildDesktopPetAssetPayload(readPrefs()), {
        initialState: lastPetState,
      })
    );

    electronMod.ipcMain.on('gravmate:desktop-pet-sync-action', (_event, payload) => {
      if (!payload || typeof payload !== 'object') return;
      lastPetState = Object.assign({}, lastPetState || {}, {
        state: payload.actionId ? 'action' : (payload.state || 'idle'),
        customActionId: payload.actionId || '',
        customActionUntil: Number(payload.until || 0),
        bubbleText: typeof payload.bubbleText === 'string' ? payload.bubbleText : '',
      });
      try {
        if (!electronMod.BrowserWindow || typeof electronMod.BrowserWindow.getAllWindows !== 'function') return;
        for (const win of electronMod.BrowserWindow.getAllWindows()) {
          if (!win || win.isDestroyed() || win.__haIsDesktopPet) continue;
          try {
            win.webContents.send('gravmate:pet-remote-action', payload);
          } catch (_) {}
        }
      } catch (_) {}
    });

    electronMod.ipcMain.on('gravmate:desktop-pet-move', (_event, dx, dy) => {
      if (!desktopPetWin || desktopPetWin.isDestroyed()) return;
      const [cx, cy] = desktopPetWin.getPosition();
      desktopPetWin.setPosition(Math.round(cx + Number(dx || 0)), Math.round(cy + Number(dy || 0)), false);
    });

    electronMod.ipcMain.on('gravmate:desktop-pet-save-pos', () => {
      if (!desktopPetWin || desktopPetWin.isDestroyed()) return;
      const [x, y] = desktopPetWin.getPosition();
      writePrefs(Object.assign({}, readPrefs(), { desktopPetX: x, desktopPetY: y }));
    });

    electronMod.ipcMain.on('gravmate:desktop-pet-context-menu', () => {
      if (!desktopPetWin || desktopPetWin.isDestroyed() || !electronMod.Menu) return;
      try {
        const cur = readPrefs();
        const assetPayload = buildDesktopPetAssetPayload(cur);
        const menuActions = Array.isArray(assetPayload.actions)
          ? assetPayload.actions.filter((a) => !Array.isArray(a.triggers) || a.triggers.length === 0 || a.triggers.includes('menu'))
          : [];
        const hasHeadpat = menuActions.some((a) => (Array.isArray(a.triggers) && a.triggers.includes('headpat')) || String(a.id || '').includes('pat'));
        const actionItems = menuActions.map((act) => ({
          label: (act.icon ? act.icon + ' ' : '') + (act.label || act.id),
          click: () => {
            if (desktopPetWin && !desktopPetWin.isDestroyed()) {
              desktopPetWin.webContents.send('gravmate:desktop-pet-action', 'custom:' + act.id);
            }
          },
        }));
        if (!hasHeadpat) {
          actionItems.push({
            label: '摸头互动 ✦',
            click: () => {
              if (desktopPetWin && !desktopPetWin.isDestroyed()) {
                desktopPetWin.webContents.send('gravmate:desktop-pet-action', 'pet');
              }
            },
          });
        }
        const menu = electronMod.Menu.buildFromTemplate([
          ...actionItems,
          { type: 'separator' },
          {
            label: '切换回应用内',
            click: () => {
              void switchPetBackToInApp();
            },
          },
          {
            label: cur.petBubbleEnabled ? '隐藏思考气泡' : '显示思考气泡',
            click: () => {
              const saved = writePrefs(Object.assign({}, readPrefs(), { petBubbleEnabled: !cur.petBubbleEnabled }));
              syncDesktopPetWindow(saved);
              broadcastPrefsChanged(saved);
            },
          },
          {
            label: '关闭宠物',
            click: () => {
              const saved = writePrefs(Object.assign({}, readPrefs(), { petEnabled: false }));
              syncDesktopPetWindow(saved);
              broadcastPrefsChanged(saved);
            },
          },
        ]);
        menu.popup({ window: desktopPetWin });
      } catch (_) {}
    });

    electronMod.ipcMain.on('gravmate:desktop-pet-focus-app', () => {
      try {
        let candidates = [];
        try {
          const utilsMod = require('./utils');
          if (utilsMod && typeof utilsMod.getHubWindows === 'function') {
            const hubs = utilsMod.getHubWindows();
            if (Array.isArray(hubs)) candidates.push(...hubs);
          }
        } catch (_) {}
        if (electronMod.BaseWindow && typeof electronMod.BaseWindow.getAllWindows === 'function') {
          candidates.push(...electronMod.BaseWindow.getAllWindows());
        }
        if (electronMod.BrowserWindow && typeof electronMod.BrowserWindow.getAllWindows === 'function') {
          candidates.push(...electronMod.BrowserWindow.getAllWindows());
        }
        const mainWin = candidates.find((w) => w && !w.isDestroyed?.() && !w.__haIsDesktopPet);
        if (electronMod.app && typeof electronMod.app.focus === 'function') {
          electronMod.app.focus({ steal: true });
        }
        if (mainWin) {
          if (mainWin.isMinimized?.()) mainWin.restore?.();
          mainWin.show?.();
          mainWin.focus?.();
        } else if (electronMod.app && typeof electronMod.app.emit === 'function') {
          electronMod.app.emit('activate', {}, false);
        }
      } catch (_) {}
    });

    electronMod.ipcMain.handle('gravmate:pet-sync-state', (_event, payload) => {
      lastPetState = payload && typeof payload === 'object' ? payload : null;
      if (!desktopPetWin || desktopPetWin.isDestroyed()) return false;
      try {
        desktopPetWin.webContents.send('gravmate:desktop-pet-state', payload);
        return true;
      } catch (_) {
        return false;
      }
    });

    function collectAppWindows() {
      const out = [];
      const seen = new Set();
      const add = (w) => {
        if (!w || seen.has(w) || w.isDestroyed?.() || w.__haIsDesktopPet) return;
        seen.add(w);
        out.push(w);
      };
      if (electronMod.BaseWindow && typeof electronMod.BaseWindow.getAllWindows === 'function') {
        for (const w of electronMod.BaseWindow.getAllWindows()) add(w);
      }
      if (electronMod.BrowserWindow && typeof electronMod.BrowserWindow.getAllWindows === 'function') {
        for (const w of electronMod.BrowserWindow.getAllWindows()) add(w);
      }
      return out;
    }

    function resolveWinOverlayOpts(win, baseOpts, active) {
      const merged = Object.assign({}, win.__haLastNativeOverlay || {}, baseOpts && typeof baseOpts === 'object' ? baseOpts : {});
      if (active && active.activeThemeId && active.activeThemeId !== 'default') {
        const isDark = Boolean(electronMod.nativeTheme && electronMod.nativeTheme.shouldUseDarkColors);
        // Never use fully transparent #00000000 on Windows WCO — alpha=0 breaks DWM caption button painting.
        // Using rgba(0, 0, 0, 0.01) stays visually transparent while keeping minimize/maximize/close visible.
        const nextOpts = Object.assign({}, merged, {
          color: 'rgba(0, 0, 0, 0.01)',
        });
        if (!nextOpts.symbolColor || typeof nextOpts.symbolColor !== 'string') {
          nextOpts.symbolColor = isDark ? '#e4e4e7' : '#18181b';
        }
        return nextOpts;
      }
      return merged;
    }

    function patchWinTitleBarOverlay(win, prefs, applyNow) {
      if (process.platform !== 'win32' || !win || win.isDestroyed?.() || win.__haIsDesktopPet) return;
      if (typeof win.setTitleBarOverlay !== 'function') return;
      if (!win.__haOrigSetTitleBarOverlay) {
        const orig = win.setTitleBarOverlay.bind(win);
        win.__haOrigSetTitleBarOverlay = orig;
        win.__haLastNativeOverlay = null;
        win.setTitleBarOverlay = (opts) => {
          if (opts && typeof opts === 'object') {
            win.__haLastNativeOverlay = Object.assign({}, win.__haLastNativeOverlay || {}, opts);
          }
          const active = readPrefs();
          if (active && active.activeThemeId && active.activeThemeId !== 'default') {
            return orig(resolveWinOverlayOpts(win, opts, active));
          }
          return orig(opts);
        };
      }
      if (!applyNow) return;
      try {
        if (prefs && prefs.activeThemeId && prefs.activeThemeId !== 'default') {
          // Only update after Antigravity has provided its overlay config, or pass non-zero alpha + safe symbolColor
          win.__haOrigSetTitleBarOverlay(resolveWinOverlayOpts(win, null, prefs));
        } else if (win.__haLastNativeOverlay) {
          win.__haOrigSetTitleBarOverlay(win.__haLastNativeOverlay);
        }
      } catch (_) {}
    }

    function syncWinTitleBarOverlays(prefs) {
      if (process.platform !== 'win32') return;
      const p = prefs || readPrefs();
      for (const win of collectAppWindows()) {
        patchWinTitleBarOverlay(win, p, true);
      }
    }

    if (electronMod.app && typeof electronMod.app.whenReady === 'function') {
      if (process.platform === 'win32' && typeof electronMod.app.on === 'function') {
        electronMod.app.on('browser-window-created', (_ev, win) => {
          // Hook setTitleBarOverlay immediately without prematurely overriding during splash startup
          patchWinTitleBarOverlay(win, readPrefs(), false);
        });
      }
      if (process.platform === 'win32' && electronMod.nativeTheme && typeof electronMod.nativeTheme.on === 'function') {
        electronMod.nativeTheme.on('updated', () => syncWinTitleBarOverlays(readPrefs()));
      }
      void electronMod.app.whenReady().then(() => {
        setTimeout(() => {
          const prefs = readPrefs();
          syncDesktopPetWindow(prefs);
          syncWinTitleBarOverlays(prefs);
        }, 1200);
        if (process.platform === 'win32') {
          setTimeout(() => syncWinTitleBarOverlays(readPrefs()), 3000);
        }
      });
      electronMod.app.on('before-quit', destroyDesktopPetWindow);
    }
  } catch (_) {}
})();
/* gravmate:appearance-ipc:end */
`;
}

/**
 * Patches Antigravity's `dist/loadingOverlay.js` to support user-selected
 * startup animations persisted in `~/.gravmate/preferences.json`.
 * When set to `'default'`, original loading behavior is preserved verbatim.
 */
export function patchLoadingOverlaySource(source: string, externalAssets = false): string {
  if (source.includes(LOADING_OVERLAY_MARKER)) {
    return source;
  }
  if (!source.includes('function getLoadingHtml(') || !source.includes('function attachLoadingOverlay(')) {
    return source;
  }

  // 2.40 adds a lint comment between loadURL( and the data URL. Accept only
  // whitespace and line comments here, never arbitrary code or another call.
  const loadUrlLine =
    /void view\.webContents\.loadURL\(\s*(?:\/\/[^\r\n]*\r?\n\s*)*`data:text\/html;charset=utf-8,\$\{encodeURIComponent\(html\)\}`\s*\);/;
  if (!loadUrlLine.test(source) || !source.includes("hubContents?.once('did-finish-load', cleanupOverlay);")) {
    return source;
  }

  let next = source.replace(
    loadUrlLine,
    `const __haSplashCfg = __haReadSplashConfig();
    const __haSplashMode = __haSplashCfg.mode;
    const __haStartedAt = Date.now();
    if (__haSplashMode !== 'default') {
        try { view.setBackgroundColor?.('#00000000'); } catch (_) {}
    }
    const __haCustomSplashFile = __haSplashMode === 'custom-media' ? __haPrepareCustomSplashHtml(__haSplashCfg, backgroundColor) : null;
    if (__haCustomSplashFile) {
        void view.webContents.loadFile(__haCustomSplashFile).catch(() => {});
    } else {
        const __haHtml = __haGetSplashHtml(__haSplashMode, foregroundColor, backgroundColor) || html;
        void view.webContents.loadURL(\`data:text/html;charset=utf-8,\${encodeURIComponent(__haHtml)}\`).catch(() => {});
    }`,
  );

  // Never emit a half-patched file if the loadURL hook did not match
  if (next === source) {
    return source;
  }

  next = next.replace(
    "hubContents?.once('did-finish-load', cleanupOverlay);",
    `let __haDismissing = false;
    let __haAppReady = false;
    let __haMediaEnded = !__haCustomSplashFile || __haSplashCfg.playMode === 'until-ready' || !__haSplashCfg.isVideo;
    let __haFallbackTimer = null;
    const __haWaiterIds = [];
    const __haUnregisterWaiters = () => {
        if (__haFallbackTimer) {
            clearTimeout(__haFallbackTimer);
            __haFallbackTimer = null;
        }
        const waiters = globalThis.__GRAVMATE_SPLASH_WAITERS__;
        if (waiters instanceof Map) {
            for (const id of __haWaiterIds) {
                if (waiters.get(id) === __haNotifySignal) waiters.delete(id);
            }
        }
    };
    const __haRunFadeOut = (immediate) => {
        if (cleanedUp || __haDismissing) return;
        __haDismissing = true;
        __haUnregisterWaiters();
        const elapsed = Date.now() - __haStartedAt;
        const minHold = immediate ? 0 : (__haCustomSplashFile ? 800 : 900);
        const holdMs = Math.max(0, minHold - elapsed);
        const fadeMs = immediate ? 220 : 700;
        setTimeout(() => {
            if (cleanedUp) return;
            try {
                if (!view.webContents?.isDestroyed?.()) {
                    void view.webContents.executeJavaScript("document.body && document.body.classList.add('ha-leaving')").catch(() => {});
                }
            } catch (_) {}
            setTimeout(cleanupOverlay, fadeMs);
        }, holdMs);
    };
    const __haNotifySignal = (reason) => {
        if (reason === 'skip') {
            __haRunFadeOut(true);
            return;
        }
        if (reason === 'app-ready') __haAppReady = true;
        if (reason === 'media-ended') __haMediaEnded = true;
        if (__haAppReady && __haMediaEnded) {
            __haRunFadeOut(false);
        }
    };
    if (__haCustomSplashFile) {
        view.webContents.on('console-message', (ev, _level, legacyMessage) => {
            const msg = typeof legacyMessage === 'string'
                ? legacyMessage
                : (ev && typeof ev.message === 'string' ? ev.message : '');
            if (msg === '__GRAVMATE_SPLASH_MEDIA_ENDED__') __haNotifySignal('media-ended');
            else if (msg === '__GRAVMATE_SPLASH_SKIP__') __haNotifySignal('skip');
        });
        view.webContents.on('did-fail-load', () => __haNotifySignal('media-ended'));
    }
    const __haFinishOverlay = () => {
        if (__haSplashMode === 'default') {
            cleanupOverlay();
            return;
        }
        if (__haFallbackTimer) clearTimeout(__haFallbackTimer);
        __haFallbackTimer = setTimeout(() => __haRunFadeOut(false), __haCustomSplashFile ? 12000 : 10000);
    };
    if (__haSplashMode !== 'default') {
        if (!(globalThis.__GRAVMATE_SPLASH_WAITERS__ instanceof Map)) {
            globalThis.__GRAVMATE_SPLASH_WAITERS__ = new Map();
        }
        for (const wc of [hubContents, win.webContents]) {
            if (wc && typeof wc.id === 'number' && !__haWaiterIds.includes(wc.id)) {
                __haWaiterIds.push(wc.id);
                globalThis.__GRAVMATE_SPLASH_WAITERS__.set(wc.id, __haNotifySignal);
            }
        }
        __haFallbackTimer = setTimeout(() => __haRunFadeOut(false), __haCustomSplashFile ? 15000 : 12000);
    }
    hubContents?.once('did-finish-load', __haFinishOverlay);`,
  );

  next = next.replace(
    "hubContents?.off?.('did-finish-load', cleanupOverlay);",
    "hubContents?.off?.('did-finish-load', __haFinishOverlay);\n        __haUnregisterWaiters();",
  );

  if (next === source) {
    return source;
  }

  return next + buildLoadingOverlayHelpersSnippet(externalAssets);
}

function buildLoadingOverlayHelpersSnippet(externalAssets: boolean): string {
  return `
/* gravmate:loading-overlay:start */
const ${LOADING_OVERLAY_MARKER} = true;
function __haReadSplashConfig() {
    try {
        const fsMod = require('node:fs');
        const osMod = require('node:os');
        const pathMod = require('node:path');
        const haHome = process.env.GRAVMATE_HOME_DIR || pathMod.join(osMod.homedir(), '.gravmate');
        const prefsPath = pathMod.join(haHome, 'preferences.json');
        if (!fsMod.existsSync(prefsPath)) return { mode: 'default', mediaFile: '', isVideo: false, playMode: 'full', splashDir: '' };
        const parsed = JSON.parse(fsMod.readFileSync(prefsPath, 'utf8'));
        const rawActiveThemeId = parsed && typeof parsed.activeThemeId === 'string' && parsed.activeThemeId.trim()
            ? parsed.activeThemeId.trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64)
            : 'default';
        const activeThemeId = rawActiveThemeId === 'orbit' ? 'sakura' : rawActiveThemeId;
        if (activeThemeId === 'default' || activeThemeId === 'gemini' || activeThemeId === 'aurora' || activeThemeId === 'sakura' || activeThemeId === 'forest' || activeThemeId === 'amber') {
            return { mode: activeThemeId, mediaFile: '', isVideo: false, playMode: 'full', splashDir: '' };
        }
        // Installed .gravmate-theme package
        const themeDir = pathMod.join(haHome, 'themes', activeThemeId);
        const metaPath = pathMod.join(themeDir, 'theme.json');
        if (!fsMod.existsSync(metaPath)) return { mode: 'default', mediaFile: '', isVideo: false, playMode: 'full', splashDir: '' };
        const meta = JSON.parse(fsMod.readFileSync(metaPath, 'utf8'));
        const sp = meta && typeof meta.splash === 'object' ? meta.splash : {};
        if (sp.type === 'media' && typeof sp.file === 'string' && sp.file.trim()) {
            const mediaFile = pathMod.basename(sp.file.trim());
            const ext = pathMod.extname(mediaFile).toLowerCase();
            const isVideo = ext === '.mp4' || ext === '.webm';
            const playMode = sp.playMode === 'until-ready' ? 'until-ready' : 'full';
            const rawColors = meta && meta.composer && Array.isArray(meta.composer.colors)
                ? meta.composer.colors.filter((c) => typeof c === 'string' && /^#[0-9a-f]{3,8}$/i.test(c.trim())).slice(0, 4)
                : [];
            return { mode: 'custom-media', mediaFile, isVideo, playMode, splashDir: themeDir, barColors: rawColors };
        }
        const rawPreset = typeof sp.preset === 'string' ? sp.preset : 'default';
        const preset = rawPreset === 'orbit' ? 'sakura' : rawPreset;
        const valid = preset === 'gemini' || preset === 'aurora' || preset === 'sakura' || preset === 'forest' || preset === 'amber' || preset === 'prism' || preset === 'minimal';
        return { mode: valid ? preset : 'default', mediaFile: '', isVideo: false, playMode: 'full', splashDir: '' };
    } catch (_) {
        return { mode: 'default', mediaFile: '', isVideo: false, playMode: 'full', splashDir: '' };
    }
}

function __haPrepareCustomSplashHtml(cfg, backgroundColor) {
    try {
        const fsMod = require('node:fs');
        const pathMod = require('node:path');
        if (!cfg || !cfg.mediaFile || !cfg.splashDir) return null;
        const mediaPath = pathMod.join(cfg.splashDir, cfg.mediaFile);
        if (!fsMod.existsSync(mediaPath)) return null;
        const bg = backgroundColor || '#0c0d24';
        const barColors = Array.isArray(cfg.barColors) && cfg.barColors.length >= 2
            ? cfg.barColors
            : ['#7C8CFF', '#F472D0', '#F5B951'];
        const barGradient = 'linear-gradient(90deg, ' + barColors.join(', ') + ')';
        const mediaTag = cfg.isVideo
            ? \`<video id="m" src="./\${encodeURIComponent(cfg.mediaFile)}" autoplay muted playsinline preload="auto"></video>\`
            : \`<img id="m" src="./\${encodeURIComponent(cfg.mediaFile)}" alt="" /><div class="ha-loader-bar"><div class="ha-loader-fill"></div></div>\`;
        const veilCss = cfg.isVideo
            ? \`
          .ha-veil {
            position: fixed; inset: 0; background: \${bg};
            display: flex; align-items: center; justify-content: center; cursor: pointer;
            opacity: 1; transform: scale(1); filter: blur(0px) brightness(1);
            transition: opacity 680ms cubic-bezier(0.22, 1, 0.36, 1), transform 680ms cubic-bezier(0.22, 1, 0.36, 1), filter 680ms cubic-bezier(0.22, 1, 0.36, 1);
            will-change: opacity, transform, filter;
          }
          .ha-veil::after {
            content: '';
            position: fixed; inset: -10%; pointer-events: none;
            background: radial-gradient(52% 48% at 50% 50%, rgba(255, 255, 255, 0.42), rgba(167, 139, 250, 0.16) 45%, transparent 72%);
            opacity: 0; transform: scale(0.82);
          }
          body.ha-leaving .ha-veil { opacity: 0; transform: scale(1.055); filter: blur(14px) brightness(1.08); }
          body.ha-leaving .ha-veil::after { animation: ha-reveal-bloom 680ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
          @keyframes ha-reveal-bloom {
            0% { opacity: 0; transform: scale(0.84); }
            30% { opacity: 0.72; transform: scale(1.06); }
            100% { opacity: 0; transform: scale(1.36); }
          }\`
            : \`
          .ha-veil {
            position: fixed; inset: 0; background: \${bg};
            display: flex; align-items: center; justify-content: center; cursor: pointer;
            opacity: 1;
            transition: opacity 240ms ease-out;
            will-change: opacity;
          }
          body.ha-leaving .ha-veil { opacity: 0; }
          .ha-loader-bar {
            position: fixed; left: 50%; bottom: 54px; transform: translateX(-50%); z-index: 2;
            width: 180px; height: 3px; border-radius: 999px; overflow: hidden;
            background: rgba(255, 255, 255, 0.22);
            box-shadow: 0 2px 10px rgba(0, 0, 0, 0.28);
            pointer-events: none;
          }
          .ha-loader-fill {
            width: 44%; height: 100%; border-radius: 999px;
            background: \${barGradient};
            animation: ha-img-slide 1.2s cubic-bezier(0.4, 0, 0.2, 1) infinite;
          }
          @keyframes ha-img-slide {
            0% { transform: translateX(-110%); }
            100% { transform: translateX(250%); }
          }\`;
        const html = \`<!DOCTYPE html><html><head><meta charset="utf-8"><style>
          html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: transparent; overflow: hidden; -webkit-user-select: none; }
          \${veilCss}
          #m { width: 100%; height: 100%; object-fit: cover; display: block; }
        </style></head><body><div class="ha-veil">\${mediaTag}</div><script>
          const m = document.getElementById('m');
          let sentEnd = false;
          const notifyEnd = () => { if (sentEnd) return; sentEnd = true; console.log('__GRAVMATE_SPLASH_MEDIA_ENDED__'); };
          if (m && m.tagName === 'VIDEO') {
            // Begin transparent dissolve during the final 0.45s so it blends smoothly without freezing on the last frame
            m.addEventListener('timeupdate', () => {
              if (!sentEnd && Number.isFinite(m.duration) && m.duration > 0.8 && (m.duration - m.currentTime) <= 0.45) {
                notifyEnd();
              }
            });
            m.addEventListener('ended', notifyEnd);
            m.addEventListener('error', notifyEnd);
          }
          window.addEventListener('click', () => console.log('__GRAVMATE_SPLASH_SKIP__'));
          window.addEventListener('keydown', (e) => { if (e.key === 'Escape') console.log('__GRAVMATE_SPLASH_SKIP__'); });
        </script></body></html>\`;
        const htmlPath = pathMod.join(cfg.splashDir, 'index.html');
        const tmpPath = htmlPath + '.tmp';
        fsMod.writeFileSync(tmpPath, html, 'utf8');
        fsMod.renameSync(tmpPath, htmlPath);
        return htmlPath;
    } catch (_) {
        return null;
    }
}

function __haIsDarkColor(color) {
    if (typeof color !== 'string') return false;
    const hex = color.trim().replace('#', '');
    if (/^[0-9a-f]{6}$/i.test(hex)) {
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        return (r * 0.299 + g * 0.587 + b * 0.114) < 128;
    }
    if (/^[0-9a-f]{3}$/i.test(hex)) {
        const r = parseInt(hex[0] + hex[0], 16);
        const g = parseInt(hex[1] + hex[1], 16);
        const b = parseInt(hex[2] + hex[2], 16);
        return (r * 0.299 + g * 0.587 + b * 0.114) < 128;
    }
    return false;
}

function __haGetSplashHtml(mode, foregroundColor, backgroundColor) {
    if (!mode || mode === 'default') return null;
    const isDark = __haIsDarkColor(backgroundColor);
    const bg = backgroundColor || (isDark ? '#070708' : '#FFFFFF');
    const fg = foregroundColor || (isDark ? '#FFFFFF' : '#0A0A0C');
    const logoPath = 'M144.248 149.062C151.748 154.688 162.998 150.938 152.685 140.625C121.748 110.625 128.31 28.125 89.8727 28.125C51.4352 28.125 57.9977 110.625 27.0602 140.625C15.8102 151.875 27.9977 154.688 35.4977 149.062C64.5602 129.375 62.6852 94.6875 89.8727 94.6875C117.06 94.6875 115.185 129.375 144.248 149.062Z';

    const commonStyle = \`
      * { box-sizing: border-box; }
      html {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: transparent;
        overflow: hidden;
      }
      body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: \${bg};
        color: \${fg};
        font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif;
        overflow: hidden;
        -webkit-app-region: drag;
        -webkit-user-select: none;
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 1;
        transform: scale(1);
        filter: blur(0px) brightness(1);
        transition: opacity 680ms cubic-bezier(0.22, 1, 0.36, 1), transform 680ms cubic-bezier(0.22, 1, 0.36, 1), filter 680ms cubic-bezier(0.22, 1, 0.36, 1);
        will-change: opacity, transform, filter;
      }
      body::after {
        content: '';
        position: fixed;
        inset: -10%;
        pointer-events: none;
        background: radial-gradient(52% 48% at 50% 50%, \${isDark ? 'rgba(167, 139, 250, 0.36)' : 'rgba(255, 255, 255, 0.55)'}, transparent 72%);
        opacity: 0;
        transform: scale(0.84);
      }
      body.ha-leaving {
        opacity: 0;
        transform: scale(1.055);
        filter: blur(14px) brightness(1.08);
      }
      body.ha-leaving::after {
        animation: ha-reveal-bloom 680ms cubic-bezier(0.22, 1, 0.36, 1) forwards;
      }
      @keyframes ha-reveal-bloom {
        0% { opacity: 0; transform: scale(0.84); }
        30% { opacity: 0.72; transform: scale(1.06); }
        100% { opacity: 0; transform: scale(1.36); }
      }
      .stage {
        position: relative;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 22px;
      }
      .wordmark {
        font-size: 13px;
        font-weight: 500;
        letter-spacing: 0.24em;
        text-transform: uppercase;
        opacity: 0;
        animation: ha-fade-up 580ms cubic-bezier(0.16, 1, 0.3, 1) 180ms forwards;
      }
      @keyframes ha-fade-up {
        from { opacity: 0; transform: translateY(8px); }
        to { opacity: 0.56; transform: translateY(0); }
      }
    \`;

    if (mode === 'gemini') {
        const bgImg = ${externalAssets
          ? "globalThis.__GRAVMATE_PAYLOAD_JSON__?.('assets/gemini-theme.json')?.dark || ''"
          : JSON.stringify(GEMINI_THEME_BG_DARK_DATA_URL)};
        const portraitImg = ${externalAssets
          ? "globalThis.__GRAVMATE_PAYLOAD_JSON__?.('assets/gemini-theme.json')?.portrait || ''"
          : JSON.stringify(GEMINI_SPLASH_PORTRAIT_DATA_URL)};
        return \`<!DOCTYPE html><html><head><style>
          * { box-sizing: border-box; }
          html { margin: 0; padding: 0; width: 100%; height: 100%; background: transparent; overflow: hidden; }
          body {
            margin: 0; padding: 0; width: 100%; height: 100%;
            background: #0c0d24; color: #f8f7ff;
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", system-ui, sans-serif;
            overflow: hidden; -webkit-app-region: drag; -webkit-user-select: none;
            display: flex; align-items: center; justify-content: center;
            opacity: 1; transform: scale(1); filter: blur(0px) brightness(1);
            transition: opacity 680ms cubic-bezier(0.22, 1, 0.36, 1), transform 680ms cubic-bezier(0.22, 1, 0.36, 1), filter 680ms cubic-bezier(0.22, 1, 0.36, 1);
            will-change: opacity, transform, filter;
          }
          body::after {
            content: '';
            position: fixed; inset: -10%; pointer-events: none; z-index: 9;
            background: radial-gradient(50% 46% at 50% 50%, rgba(244, 114, 208, 0.34), rgba(124, 140, 255, 0.24) 45%, transparent 72%);
            opacity: 0; transform: scale(0.84);
          }
          body.ha-leaving { opacity: 0; transform: scale(1.055); filter: blur(14px) brightness(1.1); }
          body.ha-leaving::after { animation: ha-g-bloom 680ms cubic-bezier(0.22, 1, 0.36, 1) forwards; }
          @keyframes ha-g-bloom {
            0% { opacity: 0; transform: scale(0.84); }
            30% { opacity: 0.78; transform: scale(1.06); }
            100% { opacity: 0; transform: scale(1.36); }
          }
          .g-bg {
            position: fixed; inset: -4%;
            background: url("\${bgImg}") center/cover no-repeat;
            opacity: 0.94;
            animation: g-bg-drift 9s ease-in-out infinite alternate;
          }
          .g-glow {
            position: fixed; inset: -6%;
            background:
              radial-gradient(46% 42% at 50% 48%, rgba(124,140,255,0.24), transparent 72%),
              radial-gradient(36% 34% at 36% 60%, rgba(244,114,208,0.20), transparent 70%),
              radial-gradient(36% 34% at 64% 38%, rgba(245,185,81,0.16), transparent 70%);
            animation: g-glow-pulse 5.5s ease-in-out infinite alternate;
          }
          .g-stars {
            position: fixed; inset: 0; pointer-events: none; z-index: 1;
            background-image:
              radial-gradient(1.3px 1.3px at 14% 22%, rgba(255,255,255,0.85), transparent 65%),
              radial-gradient(1.1px 1.1px at 28% 78%, rgba(245,185,81,0.82), transparent 65%),
              radial-gradient(1.4px 1.4px at 76% 18%, rgba(244,114,208,0.85), transparent 65%),
              radial-gradient(1.2px 1.2px at 84% 72%, rgba(196,125,255,0.85), transparent 65%),
              radial-gradient(1px 1px at 42% 14%, rgba(147,197,253,0.78), transparent 65%),
              radial-gradient(1.3px 1.3px at 64% 84%, rgba(255,255,255,0.75), transparent 65%),
              radial-gradient(1.1px 1.1px at 9% 54%, rgba(244,114,208,0.72), transparent 65%),
              radial-gradient(1.2px 1.2px at 91% 46%, rgba(245,185,81,0.78), transparent 65%);
            animation: g-stars-twinkle 4.2s ease-in-out infinite alternate;
          }
          .g-stars.near {
            background-image:
              radial-gradient(1.8px 1.8px at 22% 34%, rgba(255,255,255,0.92), transparent 65%),
              radial-gradient(1.6px 1.6px at 79% 30%, rgba(245,185,81,0.9), transparent 65%),
              radial-gradient(1.7px 1.7px at 18% 82%, rgba(196,125,255,0.88), transparent 65%),
              radial-gradient(1.5px 1.5px at 86% 80%, rgba(244,114,208,0.88), transparent 65%),
              radial-gradient(1.6px 1.6px at 56% 12%, rgba(255,255,255,0.84), transparent 65%);
            animation: g-stars-twinkle 3.1s ease-in-out 1.1s infinite alternate-reverse;
          }
          .g-meteor {
            position: fixed; z-index: 1; pointer-events: none;
            width: 150px; height: 2px; border-radius: 999px;
            background: linear-gradient(90deg, rgba(255,255,255,0), rgba(245,185,81,0.88) 72%, #fff);
            filter: drop-shadow(0 0 8px rgba(245,185,81,0.85));
            opacity: 0;
            transform: rotate(-28deg);
            animation: g-meteor-fly 4.4s cubic-bezier(0.22, 1, 0.36, 1) 0.4s infinite;
          }
          .g-meteor.m1 { top: 14%; left: 68%; }
          .g-meteor.m2 {
            top: 28%; left: 82%; width: 120px;
            background: linear-gradient(90deg, rgba(255,255,255,0), rgba(244,114,208,0.86) 72%, #fff);
            filter: drop-shadow(0 0 8px rgba(244,114,208,0.85));
            animation: g-meteor-fly 5.2s cubic-bezier(0.22, 1, 0.36, 1) 2.1s infinite;
          }
          .g-stage {
            position: relative; z-index: 2;
            display: flex; flex-direction: column; align-items: center; justify-content: center;
            gap: 13px;
          }
          .g-hero {
            position: relative; width: 344px; height: 344px;
            display: flex; align-items: center; justify-content: center;
          }
          .g-aura {
            position: absolute; inset: 22px; border-radius: 50%; z-index: 0;
            background: conic-gradient(from 0deg, rgba(124,140,255,0.22), rgba(244,114,208,0.28), rgba(245,185,81,0.24), rgba(196,125,255,0.22), rgba(124,140,255,0.22));
            filter: blur(28px);
            opacity: 0.78;
            animation: g-spin-slow 14s linear infinite, g-aura-breathe 4.2s ease-in-out infinite alternate;
          }
          .g-astrolabe {
            position: absolute; inset: 4px; z-index: 1; pointer-events: none;
            opacity: 0;
            animation: g-astro-in 900ms cubic-bezier(0.16,1,0.3,1) 60ms forwards, g-spin-slow 26s linear infinite;
          }
          .g-orbit {
            position: absolute; inset: 16px; border-radius: 50%; z-index: 2;
            border: 1.5px solid rgba(245,185,81,0.46);
            transform: rotateX(68deg) rotateZ(-18deg);
            animation: g-orbit-a 4.6s linear infinite;
          }
          .g-orbit::after {
            content: ''; position: absolute; top: -4px; left: 50%;
            width: 8px; height: 8px; margin-left: -4px; border-radius: 50%;
            background: #F5B951; box-shadow: 0 0 14px #F5B951, 0 0 28px rgba(245,185,81,0.88);
          }
          .g-orbit.b {
            inset: 28px;
            border-color: rgba(244,114,208,0.48);
            transform: rotateX(66deg) rotateZ(22deg);
            animation: g-orbit-b 6.0s linear infinite reverse;
          }
          .g-orbit.b::after {
            background: #F472D0; box-shadow: 0 0 14px #F472D0, 0 0 28px rgba(244,114,208,0.9);
          }
          .g-portrait {
            position: relative; z-index: 3; height: 294px; width: auto;
            filter: drop-shadow(0 14px 36px rgba(94,74,227,0.56)) drop-shadow(0 0 22px rgba(244,114,208,0.34));
            opacity: 0;
            animation: g-portrait-in 760ms cubic-bezier(0.16,1,0.3,1) 120ms forwards, g-float 3.6s ease-in-out 880ms infinite;
          }
          .g-star {
            position: absolute; z-index: 4; display: block; pointer-events: none;
            animation: g-twinkle 2.4s ease-in-out infinite;
          }
          .g-star.s1 { top: 28px; left: 30px; width: 18px; height: 18px; color: #F5B951; filter: drop-shadow(0 0 10px rgba(245,185,81,0.9)); }
          .g-star.s2 { top: 52px; right: 24px; width: 22px; height: 22px; color: #F472D0; animation-delay: 0.6s; filter: drop-shadow(0 0 12px rgba(244,114,208,0.92)); }
          .g-star.s3 { bottom: 52px; left: 20px; width: 14px; height: 14px; color: #93C5FD; animation-delay: 1.15s; filter: drop-shadow(0 0 8px rgba(147,197,253,0.85)); }
          .g-star.s4 { bottom: 42px; right: 38px; width: 13px; height: 13px; color: #FDE68A; animation-delay: 1.65s; filter: drop-shadow(0 0 8px rgba(253,230,138,0.88)); }
          .g-title {
            font-size: 21px; font-weight: 700; letter-spacing: 0.36em; padding-left: 0.36em;
            background: linear-gradient(90deg, #93C5FD 0%, #C47DFF 24%, #F472D0 48%, #F5B951 70%, #FFF7D6 82%, #93C5FD 100%);
            background-size: 240% 100%;
            -webkit-background-clip: text; -webkit-text-fill-color: transparent;
            filter: drop-shadow(0 0 14px rgba(196,125,255,0.34));
            opacity: 0;
            animation: g-up 560ms cubic-bezier(0.16,1,0.3,1) 240ms forwards, g-shimmer 3.4s linear 240ms infinite;
          }
          .g-sub {
            font-size: 10.5px; letter-spacing: 0.26em; padding-left: 0.26em; text-transform: uppercase;
            color: rgba(236,233,254,0.68);
            opacity: 0; animation: g-up 560ms cubic-bezier(0.16,1,0.3,1) 340ms forwards;
          }
          .g-bar {
            width: 156px; height: 2px; border-radius: 999px; overflow: hidden;
            background: rgba(255,255,255,0.14); margin-top: 4px;
            box-shadow: 0 0 12px rgba(196,125,255,0.22);
          }
          .g-bar-fill {
            width: 48%; height: 100%; border-radius: 999px;
            background: linear-gradient(90deg, #7C8CFF, #F472D0, #F5B951);
            animation: g-slide 1.15s cubic-bezier(0.4,0,0.2,1) infinite;
          }
          @keyframes g-bg-drift { 0% { transform: scale(1); } 100% { transform: scale(1.06); } }
          @keyframes g-glow-pulse { 0% { opacity: 0.82; transform: scale(1); } 100% { opacity: 1; transform: scale(1.05); } }
          @keyframes g-stars-twinkle { 0% { opacity: 0.42; } 100% { opacity: 0.96; } }
          @keyframes g-meteor-fly {
            0% { opacity: 0; transform: translate3d(0, 0, 0) rotate(-28deg) scaleX(0.4); }
            8% { opacity: 0.95; transform: translate3d(-48px, 26px, 0) rotate(-28deg) scaleX(1); }
            28% { opacity: 0; transform: translate3d(-340px, 184px, 0) rotate(-28deg) scaleX(0.85); }
            100% { opacity: 0; transform: translate3d(-340px, 184px, 0) rotate(-28deg) scaleX(0.85); }
          }
          @keyframes g-spin-slow { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
          @keyframes g-aura-breathe { 0% { opacity: 0.62; } 100% { opacity: 0.92; } }
          @keyframes g-astro-in { from { opacity: 0; transform: scale(0.88) rotate(-14deg); } to { opacity: 0.85; transform: scale(1) rotate(0deg); } }
          @keyframes g-orbit-a { from { transform: rotateX(68deg) rotateZ(-18deg) rotate(0deg); } to { transform: rotateX(68deg) rotateZ(-18deg) rotate(360deg); } }
          @keyframes g-orbit-b { from { transform: rotateX(66deg) rotateZ(22deg) rotate(0deg); } to { transform: rotateX(66deg) rotateZ(22deg) rotate(360deg); } }
          @keyframes g-portrait-in { from { opacity: 0; transform: translateY(18px) scale(0.92); } to { opacity: 1; transform: translateY(0) scale(1); } }
          @keyframes g-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
          @keyframes g-twinkle { 0%, 100% { opacity: 0.35; transform: scale(0.82) rotate(0deg); } 50% { opacity: 1; transform: scale(1.16) rotate(12deg); } }
          @keyframes g-up { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
          @keyframes g-shimmer { 0% { background-position: 0% 50%; } 100% { background-position: 240% 50%; } }
          @keyframes g-slide { 0% { transform: translateX(-110%); } 100% { transform: translateX(240%); } }
          @media (prefers-reduced-motion: reduce) {
            .g-bg, .g-glow, .g-stars, .g-meteor, .g-aura, .g-astrolabe, .g-orbit, .g-star, .g-title, .g-bar-fill { animation: none !important; }
            .g-astrolabe, .g-portrait, .g-title, .g-sub { opacity: 1 !important; }
          }
        </style></head><body>
          <div class="g-bg"></div>
          <div class="g-glow"></div>
          <div class="g-stars"></div>
          <div class="g-stars near"></div>
          <div class="g-meteor m1"></div>
          <div class="g-meteor m2"></div>
          <div class="g-stage">
            <div class="g-hero">
              <div class="g-aura"></div>
              <svg class="g-astrolabe" viewBox="0 0 336 336" fill="none" aria-hidden="true">
                <circle cx="168" cy="168" r="154" stroke="rgba(245,185,81,0.28)" stroke-width="1" stroke-dasharray="3 7"/>
                <circle cx="168" cy="168" r="136" stroke="rgba(196,125,255,0.22)" stroke-width="0.9"/>
                <circle cx="168" cy="168" r="118" stroke="rgba(244,114,208,0.16)" stroke-width="0.8" stroke-dasharray="10 14"/>
                <g stroke="rgba(245,185,81,0.42)" stroke-width="1">
                  <line x1="168" y1="8" x2="168" y2="20"/>
                  <line x1="168" y1="316" x2="168" y2="328"/>
                  <line x1="8" y1="168" x2="20" y2="168"/>
                  <line x1="316" y1="168" x2="328" y2="168"/>
                </g>
                <circle cx="168" cy="14" r="2.6" fill="#F5B951"/>
                <circle cx="322" cy="168" r="2.2" fill="#F472D0"/>
                <circle cx="168" cy="322" r="2.2" fill="#C47DFF"/>
                <circle cx="14" cy="168" r="2.2" fill="#93C5FD"/>
              </svg>
              <div class="g-orbit"></div>
              <div class="g-orbit b"></div>
              <svg class="g-star s1" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.5L14.3 9.7L22.5 12L14.3 14.3L12 22.5L9.7 14.3L1.5 12L9.7 9.7Z"/></svg>
              <svg class="g-star s2" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.5L14.3 9.7L22.5 12L14.3 14.3L12 22.5L9.7 14.3L1.5 12L9.7 9.7Z"/></svg>
              <svg class="g-star s3" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.5L14.3 9.7L22.5 12L14.3 14.3L12 22.5L9.7 14.3L1.5 12L9.7 9.7Z"/></svg>
              <svg class="g-star s4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.5L14.3 9.7L22.5 12L14.3 14.3L12 22.5L9.7 14.3L1.5 12L9.7 9.7Z"/></svg>
              <img class="g-portrait" src="\${portraitImg}" alt="Gemini" />
            </div>
            <div class="g-title">GEMINI</div>
            <div class="g-sub">A SMALL STAR IN A BIG WORLD</div>
            <div class="g-bar"><div class="g-bar-fill"></div></div>
          </div>
        </body></html>\`;
    }

    if (mode === 'aurora') {
        return \`<!DOCTYPE html><html><head><style>\${commonStyle}
          .aurora-bg {
            position: fixed; inset: -25%;
            background:
              radial-gradient(44% 40% at 30% 36%, \${isDark ? 'rgba(56, 189, 248, 0.24)' : 'rgba(56, 189, 248, 0.14)'}, transparent 74%),
              radial-gradient(40% 38% at 70% 42%, \${isDark ? 'rgba(99, 102, 241, 0.24)' : 'rgba(99, 102, 241, 0.13)'}, transparent 74%),
              radial-gradient(38% 36% at 52% 68%, \${isDark ? 'rgba(167, 139, 250, 0.18)' : 'rgba(167, 139, 250, 0.10)'}, transparent 74%);
            filter: blur(44px);
            animation: ha-aurora-drift 6.5s ease-in-out infinite alternate;
          }
          .emblem-wrap {
            position: relative; width: 92px; height: 92px;
            display: flex; align-items: center; justify-content: center;
          }
          .ring {
            position: absolute; inset: 0; border-radius: 50%;
            border: 1.25px solid \${isDark ? 'rgba(125, 211, 252, 0.34)' : 'rgba(56, 189, 248, 0.28)'};
            animation: ha-ring-pulse 2.4s cubic-bezier(0.16, 1, 0.3, 1) infinite;
          }
          .ring.r2 {
            border-color: \${isDark ? 'rgba(165, 180, 252, 0.30)' : 'rgba(99, 102, 241, 0.20)'};
            animation-delay: 0.8s;
          }
          .logo {
            width: 52px; height: 52px; position: relative; z-index: 2;
            filter: drop-shadow(0 6px 20px \${isDark ? 'rgba(56, 189, 248, 0.36)' : 'rgba(99, 102, 241, 0.20)'});
            animation: ha-logo-in 680ms cubic-bezier(0.16, 1, 0.3, 1) forwards, ha-float 3.4s ease-in-out 680ms infinite;
          }
          @keyframes ha-aurora-drift {
            0% { transform: translate(-2%, -2%) scale(1); }
            100% { transform: translate(2.5%, 2%) scale(1.06); }
          }
          @keyframes ha-ring-pulse {
            0% { transform: scale(0.76); opacity: 0.65; }
            100% { transform: scale(1.42); opacity: 0; }
          }
          @keyframes ha-logo-in {
            from { opacity: 0; transform: scale(0.82) translateY(6px); }
            to { opacity: 0.94; transform: scale(1) translateY(0); }
          }
          @keyframes ha-float {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-4px); }
          }
        </style></head><body>
          <div class="aurora-bg"></div>
          <div class="stage">
            <div class="emblem-wrap">
              <div class="ring"></div>
              <div class="ring r2"></div>
              <svg class="logo" viewBox="0 0 180 180" fill="none"><path d="\${logoPath}" fill="currentColor"/></svg>
            </div>
            <div class="wordmark">Antigravity</div>
          </div>
        </body></html>\`;
    }

    if (mode === 'forest') {
        return \`<!DOCTYPE html><html><head><style>\${commonStyle}
          .forest-bg {
            position: fixed; inset: -25%;
            background:
              radial-gradient(46% 40% at 32% 38%, \${isDark ? 'rgba(16, 185, 129, 0.22)' : 'rgba(16, 185, 129, 0.13)'}, transparent 74%),
              radial-gradient(42% 38% at 68% 54%, \${isDark ? 'rgba(20, 184, 166, 0.18)' : 'rgba(52, 211, 153, 0.11)'}, transparent 74%);
            filter: blur(46px);
            animation: ha-forest-drift 7.5s ease-in-out infinite alternate;
          }
          .emblem-wrap {
            position: relative; width: 96px; height: 96px;
            display: flex; align-items: center; justify-content: center;
          }
          .ring {
            position: absolute; inset: 0; border-radius: 50%;
            border: 1.25px solid \${isDark ? 'rgba(52, 211, 153, 0.32)' : 'rgba(16, 185, 129, 0.26)'};
            animation: ha-ring-pulse 2.8s cubic-bezier(0.16, 1, 0.3, 1) infinite;
          }
          .ring.r2 {
            border-color: \${isDark ? 'rgba(45, 212, 191, 0.26)' : 'rgba(20, 184, 166, 0.20)'};
            animation-delay: 0.95s;
          }
          .logo {
            width: 52px; height: 52px; position: relative; z-index: 2;
            filter: drop-shadow(0 6px 20px \${isDark ? 'rgba(16, 185, 129, 0.34)' : 'rgba(16, 185, 129, 0.20)'});
            animation: ha-logo-in 700ms cubic-bezier(0.16, 1, 0.3, 1) forwards, ha-float 3.8s ease-in-out 700ms infinite;
          }
          @keyframes ha-forest-drift {
            0% { transform: translate(-2%, -1.5%) scale(1); }
            100% { transform: translate(2%, 1.5%) scale(1.05); }
          }
          @keyframes ha-ring-pulse {
            0% { transform: scale(0.76); opacity: 0.6; }
            100% { transform: scale(1.42); opacity: 0; }
          }
          @keyframes ha-logo-in {
            from { opacity: 0; transform: scale(0.84) translateY(6px); }
            to { opacity: 0.94; transform: scale(1) translateY(0); }
          }
          @keyframes ha-float {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-3px); }
          }
        </style></head><body>
          <div class="forest-bg"></div>
          <div class="stage">
            <div class="emblem-wrap">
              <div class="ring"></div>
              <div class="ring r2"></div>
              <svg class="logo" viewBox="0 0 180 180" fill="none"><path d="\${logoPath}" fill="currentColor"/></svg>
            </div>
            <div class="wordmark">Antigravity</div>
          </div>
        </body></html>\`;
    }

    if (mode === 'amber') {
        return \`<!DOCTYPE html><html><head><style>\${commonStyle}
          .amber-bg {
            position: fixed; inset: -25%;
            background:
              radial-gradient(46% 40% at 32% 38%, \${isDark ? 'rgba(245, 158, 11, 0.24)' : 'rgba(245, 158, 11, 0.15)'}, transparent 74%),
              radial-gradient(42% 38% at 68% 54%, \${isDark ? 'rgba(251, 146, 60, 0.20)' : 'rgba(251, 191, 36, 0.14)'}, transparent 74%);
            filter: blur(46px);
            animation: ha-amber-drift 7.5s ease-in-out infinite alternate;
          }
          .emblem-wrap {
            position: relative; width: 96px; height: 96px;
            display: flex; align-items: center; justify-content: center;
          }
          .ring {
            position: absolute; inset: 0; border-radius: 50%;
            border: 1.25px solid \${isDark ? 'rgba(251, 191, 36, 0.34)' : 'rgba(245, 158, 11, 0.28)'};
            animation: ha-ring-pulse 2.8s cubic-bezier(0.16, 1, 0.3, 1) infinite;
          }
          .ring.r2 {
            border-color: \${isDark ? 'rgba(251, 146, 60, 0.28)' : 'rgba(217, 119, 6, 0.22)'};
            animation-delay: 0.95s;
          }
          .logo {
            width: 52px; height: 52px; position: relative; z-index: 2;
            filter: drop-shadow(0 6px 20px \${isDark ? 'rgba(245, 158, 11, 0.38)' : 'rgba(245, 158, 11, 0.24)'});
            animation: ha-logo-in 700ms cubic-bezier(0.16, 1, 0.3, 1) forwards, ha-float 3.8s ease-in-out 700ms infinite;
          }
          @keyframes ha-amber-drift {
            0% { transform: translate(-2%, -1.5%) scale(1); }
            100% { transform: translate(2%, 1.5%) scale(1.05); }
          }
          @keyframes ha-ring-pulse {
            0% { transform: scale(0.76); opacity: 0.6; }
            100% { transform: scale(1.42); opacity: 0; }
          }
          @keyframes ha-logo-in {
            from { opacity: 0; transform: scale(0.84) translateY(6px); }
            to { opacity: 0.94; transform: scale(1) translateY(0); }
          }
          @keyframes ha-float {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-3px); }
          }
        </style></head><body>
          <div class="amber-bg"></div>
          <div class="stage">
            <div class="emblem-wrap">
              <div class="ring"></div>
              <div class="ring r2"></div>
              <svg class="logo" viewBox="0 0 180 180" fill="none"><path d="\${logoPath}" fill="currentColor"/></svg>
            </div>
            <div class="wordmark">Antigravity</div>
          </div>
        </body></html>\`;
    }

    if (mode === 'sakura') {
        return \`<!DOCTYPE html><html><head><style>\${commonStyle}
          .sakura-bg {
            position: fixed; inset: -25%;
            background:
              radial-gradient(46% 40% at 32% 38%, \${isDark ? 'rgba(244, 114, 182, 0.24)' : 'rgba(244, 114, 182, 0.15)'}, transparent 74%),
              radial-gradient(42% 38% at 68% 54%, \${isDark ? 'rgba(251, 113, 133, 0.19)' : 'rgba(253, 164, 175, 0.14)'}, transparent 74%);
            filter: blur(46px);
            animation: ha-sakura-drift 7.5s ease-in-out infinite alternate;
          }
          .emblem-wrap {
            position: relative; width: 96px; height: 96px;
            display: flex; align-items: center; justify-content: center;
          }
          .ring {
            position: absolute; inset: 0; border-radius: 50%;
            border: 1.25px solid \${isDark ? 'rgba(249, 168, 212, 0.34)' : 'rgba(236, 72, 153, 0.26)'};
            animation: ha-ring-pulse 2.8s cubic-bezier(0.16, 1, 0.3, 1) infinite;
          }
          .ring.r2 {
            border-color: \${isDark ? 'rgba(253, 164, 175, 0.28)' : 'rgba(244, 114, 182, 0.22)'};
            animation-delay: 0.95s;
          }
          .logo {
            width: 52px; height: 52px; position: relative; z-index: 2;
            filter: drop-shadow(0 6px 20px \${isDark ? 'rgba(244, 114, 182, 0.38)' : 'rgba(236, 72, 153, 0.22)'});
            animation: ha-logo-in 700ms cubic-bezier(0.16, 1, 0.3, 1) forwards, ha-float 3.8s ease-in-out 700ms infinite;
          }
          @keyframes ha-sakura-drift {
            0% { transform: translate(-2%, -1.5%) scale(1); }
            100% { transform: translate(2%, 1.5%) scale(1.05); }
          }
          @keyframes ha-ring-pulse {
            0% { transform: scale(0.76); opacity: 0.6; }
            100% { transform: scale(1.42); opacity: 0; }
          }
          @keyframes ha-logo-in {
            from { opacity: 0; transform: scale(0.84) translateY(6px); }
            to { opacity: 0.94; transform: scale(1) translateY(0); }
          }
          @keyframes ha-float {
            0%, 100% { transform: translateY(0); }
            50% { transform: translateY(-3px); }
          }
        </style></head><body>
          <div class="sakura-bg"></div>
          <div class="stage">
            <div class="emblem-wrap">
              <div class="ring"></div>
              <div class="ring r2"></div>
              <svg class="logo" viewBox="0 0 180 180" fill="none"><path d="\${logoPath}" fill="currentColor"/></svg>
            </div>
            <div class="wordmark">Antigravity</div>
          </div>
        </body></html>\`;
    }

    if (mode === 'prism') {
        return \`<!DOCTYPE html><html><head><style>\${commonStyle}
          .halo-wrap {
            position: relative; width: 108px; height: 108px;
            display: flex; align-items: center; justify-content: center;
          }
          .halo {
            position: absolute; inset: 0; border-radius: 50%;
            background: conic-gradient(from 0deg, #38bdf8, #818cf8, #c084fc, #f472b6, #38bdf8);
            filter: blur(14px);
            opacity: \${isDark ? '0.62' : '0.42'};
            animation: ha-halo-spin 2.8s linear infinite;
          }
          .disc {
            position: relative; z-index: 2; width: 82px; height: 82px; border-radius: 26px;
            background: \${isDark ? 'rgba(15, 17, 23, 0.86)' : 'rgba(255, 255, 255, 0.88)'};
            border: 1px solid \${isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)'};
            box-shadow: 0 12px 32px \${isDark ? 'rgba(0,0,0,0.45)' : 'rgba(15,23,42,0.08)'};
            display: flex; align-items: center; justify-content: center;
            animation: ha-disc-in 620ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
          }
          .logo { width: 44px; height: 44px; opacity: 0.92; }
          @keyframes ha-halo-spin { to { transform: rotate(360deg); } }
          @keyframes ha-disc-in {
            from { opacity: 0; transform: scale(0.84) rotate(-6deg); }
            to { opacity: 1; transform: scale(1) rotate(0deg); }
          }
        </style></head><body>
          <div class="stage">
            <div class="halo-wrap">
              <div class="halo"></div>
              <div class="disc">
                <svg class="logo" viewBox="0 0 180 180" fill="none"><path d="\${logoPath}" fill="currentColor"/></svg>
              </div>
            </div>
            <div class="wordmark">Antigravity</div>
          </div>
        </body></html>\`;
    }

    return \`<!DOCTYPE html><html><head><style>\${commonStyle}
      .logo {
        width: 52px; height: 52px;
        animation: ha-min-in 520ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
      }
      .bar {
        width: 112px; height: 2px; border-radius: 999px; overflow: hidden;
        background: \${isDark ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.1)'};
      }
      .bar-fill {
        width: 46%; height: 100%; border-radius: 999px;
        background: currentColor; opacity: 0.72;
        animation: ha-slide 1.15s cubic-bezier(0.4, 0, 0.2, 1) infinite;
      }
      @keyframes ha-min-in {
        from { opacity: 0; transform: translateY(6px); }
        to { opacity: 0.9; transform: translateY(0); }
      }
      @keyframes ha-slide {
        0% { transform: translateX(-110%); }
        100% { transform: translateX(240%); }
      }
    </style></head><body>
      <div class="stage">
        <svg class="logo" viewBox="0 0 180 180" fill="none"><path d="\${logoPath}" fill="currentColor"/></svg>
        <div class="bar"><div class="bar-fill"></div></div>
      </div>
    </body></html>\`;
}
/* gravmate:loading-overlay:end */
`;
}
