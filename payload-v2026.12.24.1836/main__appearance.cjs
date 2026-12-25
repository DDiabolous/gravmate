
/* gravmate:appearance-ipc:start */
;(function __haInstallAppearanceIpc__() {
  try {
    if (globalThis.__GRAVMATE_APPEARANCE_IPC_INSTALLED__) return;
    globalThis.__GRAVMATE_APPEARANCE_IPC_INSTALLED__ = true;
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
    } = (function createCodexPetSync(
  fs                          ,
  os                          ,
  path                            ,
  crypto                              ,
  execFileSync                                                  ,
  system                                                       ,
) {
  const maxPetSheetBytes = 15 * 1024 * 1024;
  const maxActionSheetBytes = 8 * 1024 * 1024;
  const maxPetZipBytes = 40 * 1024 * 1024;
  const maxPetActions = 16;
  const sourceMarker = '.gravmate-sync-source';

  function isSafeSegment(segment        )          {
    if (!segment || segment === '.' || segment === '..') return false;
    return system.platform !== 'win32' ||
      (!/[. ]$/.test(segment) && !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:[.]|$)/i.test(segment));
  }

  function sanitizeId(raw         )         {
    if (typeof raw !== 'string') return '';
    const id = raw.trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
    return isSafeSegment(id) ? id : '';
  }

  function getPackageDir(root        , id        )                {
    if (!id || sanitizeId(id) !== id) return null;
    const base = path.resolve(root);
    const rootStat = fs.lstatSync(base, { throwIfNoEntry: false });
    if (rootStat && !rootStat.isDirectory()) return null;
    const dest = path.resolve(base, id);
    if (path.dirname(dest) !== base) return null;
    const stat = fs.lstatSync(dest, { throwIfNoEntry: false });
    return !stat || stat.isDirectory() ? dest : null;
  }

  function getGravMateHome(override         )         {
    return override || system.env.GRAVMATE_HOME_DIR || path.join(os.homedir(), '.gravmate');
  }

  function collectGlobalNpmRoots()           {
    const roots = new Set        ();
    const addIfDir = (p         ) => {
      if (!p) return;
      const resolved = path.resolve(p.trim());
      try {
        if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
          roots.add(resolved);
        }
      } catch {
        // ignore
      }
    };

    try {
      // npm.cmd needs the Windows command interpreter. All arguments are fixed.
      const windows = system.platform === 'win32';
      const npmBin = windows ? system.env.ComSpec || 'cmd.exe' : 'npm';
      const args = windows ? ['/d', '/s', '/c', 'npm.cmd root -g'] : ['root', '-g'];
      const out = execFileSync(npmBin, args, {
        ...(windows ? { cwd: path.dirname(system.execPath), windowsHide: true } : {}),
        encoding: 'utf8',
        timeout: 2500,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      if (out?.trim()) addIfDir(out.trim());
    } catch {
      // ignore if npm is not in PATH
    }

    const home = os.homedir();
    if (system.platform === 'win32') {
      if (system.env.APPDATA) addIfDir(path.join(system.env.APPDATA, 'npm', 'node_modules'));
      if (system.env.LOCALAPPDATA) addIfDir(path.join(system.env.LOCALAPPDATA, 'npm', 'node_modules'));
    } else {
      addIfDir(path.join(home, '.local', 'lib', 'node_modules'));
      addIfDir(path.join(home, '.npm-global', 'lib', 'node_modules'));
      addIfDir('/opt/homebrew/lib/node_modules');
      addIfDir('/usr/local/lib/node_modules');
    }

    if (system.env.NODE_PATH) {
      for (const seg of system.env.NODE_PATH.split(path.delimiter)) addIfDir(seg);
    }
    return Array.from(roots);
  }

  function discoverCodexPetDirs(options                       = {})           {
    const found           = [];
    const seen = new Set        ();

    const tryAddPetDir = (dir        ) => {
      const abs = path.resolve(dir);
      if (seen.has(abs)) return;
      try {
        const metaPath = path.join(abs, 'pet.json');
        if (!fs.existsSync(metaPath) || !fs.statSync(metaPath).isFile()) return;
        seen.add(abs);
        found.push(abs);
      } catch {
        // ignore
      }
    };

    const scanSubdirs = (parent        ) => {
      try {
        if (!fs.existsSync(parent) || !fs.statSync(parent).isDirectory()) return;
        for (const entry of fs.readdirSync(parent, { withFileTypes: true })) {
          if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
          if (entry.name.startsWith('.')) continue;
          tryAddPetDir(path.join(parent, entry.name));
        }
      } catch {
        // ignore
      }
    };

    // 1. Codex local pets (~/.codex/pets & $CODEX_HOME/pets)
    const codexHomes =
      options.codexHomeDirs ??
      Array.from(
        new Set([
          path.join(os.homedir(), '.codex'),
          ...(system.env.CODEX_HOME ? [path.resolve(system.env.CODEX_HOME)] : []),
        ]),
      );
    for (const ch of codexHomes) {
      scanSubdirs(path.join(ch, 'pets'));
    }

    // 2. Global npm packages containing pet.json (root, pet/, pets/*, assets/)
    const scanPkgDir = (pkgDir        ) => {
      if (path.basename(pkgDir).toLowerCase() === 'gravmate') return;
      tryAddPetDir(pkgDir);
      tryAddPetDir(path.join(pkgDir, 'pet'));
      tryAddPetDir(path.join(pkgDir, 'assets'));
      scanSubdirs(path.join(pkgDir, 'pets'));
    };

    const npmRoots = options.npmRoots ?? collectGlobalNpmRoots();
    for (const npmRoot of npmRoots) {
      try {
        for (const entry of fs.readdirSync(npmRoot, { withFileTypes: true })) {
          if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
          const full = path.join(npmRoot, entry.name);
          if (entry.name.startsWith('@')) {
            try {
              for (const sub of fs.readdirSync(full, { withFileTypes: true })) {
                if (!sub.isDirectory() && !sub.isSymbolicLink()) continue;
                scanPkgDir(path.join(full, sub.name));
              }
            } catch {
              // ignore
            }
          } else {
            scanPkgDir(full);
          }
        }
      } catch {
        // ignore
      }
    }

    // 3. Explicit extra directories
    if (options.extraDirs) {
      for (const dir of options.extraDirs) {
        tryAddPetDir(dir);
        scanSubdirs(dir);
      }
    }

    return found;
  }

  function safeAssetPath(raw         )                {
    if (typeof raw !== 'string') return null;
    const rel = raw.trim().replace(/\\/g, '/');
    if (/[:<>|?*"\x00-\x1f]/.test(rel) || !rel.split('/').every(isSafeSegment)) return null;
    return rel;
  }

  // Follow source directory aliases during discovery, but only read ordinary files
  // from installed packages when comparing content.
  function readPackageFile(dir        , rel        , maxBytes = Infinity)                     {
    const segments = rel.split('/');
    let file = dir;
    for (const segment of segments.slice(0, -1)) {
      file = path.join(file, segment);
      if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isDirectory()) return;
    }
    file = path.join(file, segments[segments.length - 1] );
    const info = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!info?.isFile() || info.size > maxBytes) return;
    const data = fs.readFileSync(file);
    if (data.length <= maxBytes) return data;
  }

  function replacePackage(petsDir        , id        , entries                     , source        )       {
    const dest = getPackageDir(petsDir, id);
    if (!dest) throw new Error('invalid-pet-directory');
    const staging = fs.mkdtempSync(path.join(petsDir, '.pet-sync-'));
    const pending = path.join(staging, 'new');
    const previous = path.join(staging, 'previous');
    let movedPrevious = false;
    try {
      fs.mkdirSync(pending);
      for (const [name, contents] of entries) {
        const file = path.join(pending, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, contents);
      }
      fs.writeFileSync(path.join(pending, sourceMarker), source);
      if (fs.lstatSync(dest, { throwIfNoEntry: false })) {
        if (!getPackageDir(petsDir, id) || readPackageFile(dest, sourceMarker, 64)?.toString() !== source) {
          throw new Error('pet-directory-already-in-use');
        }
        fs.renameSync(dest, previous);
        movedPrevious = true;
      }
      try {
        fs.renameSync(pending, dest);
      } catch (error) {
        if (movedPrevious && !fs.lstatSync(dest, { throwIfNoEntry: false })) {
          fs.renameSync(previous, dest);
          movedPrevious = false;
        }
        throw error;
      }
      movedPrevious = false;
    } finally {
      // Keep the prior directory if a concurrent writer prevented rolling back.
      if (!movedPrevious) fs.rmSync(staging, { recursive: true, force: true });
    }
  }

  function syncCodexPetsToGravMate(options                       = {})                      {
    const dirs = discoverCodexPetDirs(options);
    const petsDir = path.join(getGravMateHome(options.gravmateHomeDir), 'pets');
    const imported                   = [];
    const skipped                   = [];

    for (const srcDir of dirs) {
      try {
        const data = readPackageFile(srcDir, 'pet.json', maxPetZipBytes);
        if (!data) continue;
        const meta = JSON.parse(data.toString())     
                       
                                
                                    
                                                     
         ;
        const fallbackName = path.basename(srcDir, '.codex-pet');
        const rawId = typeof meta.id === 'string' && meta.id.trim() ? meta.id : fallbackName;
        const id = sanitizeId(rawId);
        if (!id || id.startsWith('.')) continue;
        const builtin = id.toLowerCase() === 'gemini';
        const baseId = builtin ? 'gemini_custom' : id;
        const sheetName = typeof meta.spritesheetPath === 'string'
          ? path.basename(meta.spritesheetPath) : 'spritesheet.webp';
        const fileNames = new Set(['pet.json', sourceMarker]);
        if (safeAssetPath(sheetName) !== sheetName || fileNames.has(sheetName.toLowerCase())) continue;
        fileNames.add(sheetName.toLowerCase());

        const sheet = readPackageFile(srcDir, sheetName, maxPetSheetBytes);
        if (!sheet) continue;
        const entries = new Map                ([
          ['pet.json', Buffer.from(JSON.stringify(meta, null, 2))],
          [sheetName, sheet],
        ]);
        const missing = new Set        ();
        for (const action of Array.isArray(meta.actions) ? meta.actions.slice(0, maxPetActions) : []) {
          const rel = safeAssetPath(action?.file);
          if (!rel || fileNames.has(rel.toLowerCase())) continue;
          fileNames.add(rel.toLowerCase());
          const asset = readPackageFile(srcDir, rel, maxActionSheetBytes);
          if (asset) entries.set(rel, asset);
          else missing.add(rel);
        }

        const sourcePath = path.resolve(srcDir);
        const source = crypto.createHash('sha256')
          .update(system.platform === 'win32' ? sourcePath.toLowerCase() : sourcePath).digest('hex');
        fs.mkdirSync(petsDir, { recursive: true });
        if (!fs.lstatSync(petsDir).isDirectory()) continue;
        const matches = (dir        ) =>
          [...entries].every(([name, bytes]) => readPackageFile(dir, name, bytes.length)?.equals(bytes)) &&
          [...missing].every((name) => !readPackageFile(dir, name, maxActionSheetBytes));

        let installedId                    ;
        let legacyId                    ;
        for (const entry of fs.readdirSync(petsDir, { withFileTypes: true })) {
          if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
          const dir = getPackageDir(petsDir, entry.name);
          if (!dir) continue;
          const marker = readPackageFile(dir, sourceMarker, 64)?.toString();
          if (marker === source) {
            installedId = entry.name;
            break;
          }
          const legacyName = entry.name === baseId ||
            (builtin && (entry.name === 'gemini-custom' || entry.name.startsWith('gemini_custom_')));
          if (!marker && !legacyId && legacyName && matches(dir)) legacyId = entry.name;
        }
        let selected = installedId ?? legacyId ?? baseId;
        if (!installedId && !legacyId) {
          for (let suffix = 2; fs.lstatSync(path.join(petsDir, selected), { throwIfNoEntry: false }); suffix++) {
            const tail = '_' + suffix;
            selected = baseId.slice(0, 64 - tail.length) + tail;
          }
        }

        const dest = getPackageDir(petsDir, selected);
        if (!dest) continue;
        const alreadyInstalled = Boolean((installedId || legacyId) && matches(dest));
        const displayName = typeof meta.displayName === 'string' && meta.displayName.trim()
          ? meta.displayName.trim() : selected;
        const entry = { id: selected, displayName, sourceDir: srcDir, alreadyInstalled };
        if (alreadyInstalled) {
          if (legacyId && !installedId) {
            fs.writeFileSync(path.join(dest, sourceMarker), source, { flag: 'wx' });
          }
          skipped.push(entry);
        } else {
          replacePackage(petsDir, selected, entries, source);
          imported.push(entry);
        }
      } catch {
        // A malformed or inaccessible source does not prevent other imports.
      }
    }

    return { imported, skipped, totalFound: dirs.length };
  }

  return {
    sanitizeId, getPackageDir, collectGlobalNpmRoots, discoverCodexPetDirs, syncCodexPetsToGravMate,
    maxPetSheetBytes, maxActionSheetBytes, maxPetZipBytes, maxPetActions,
  };
})(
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
        ? src.petUserTitle.replace(/[\r\n\t\u0000-\u001F\u007F]/g, '').trim().slice(0, 16)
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
        const rawName = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8').replace(/\\/g, '/');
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
          fallbackName = pathMod.basename(chosen, '.zip').replace(/\.gravmate-theme$/i, '');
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
        const relFile = typeof raw.file === 'string' ? raw.file.trim().replace(/\\/g, '/') : '';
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
          fallbackName = pathMod.basename(chosen, '.zip').replace(/\.codex-pet$/i, '');
          if (Array.isArray(meta.actions)) {
            for (const act of meta.actions.slice(0, maxPetActions)) {
              const rel = act && typeof act.file === 'string' ? act.file.trim().replace(/\\/g, '/') : '';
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
              const rel = act && typeof act.file === 'string' ? act.file.trim().replace(/\\/g, '/') : '';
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
    const DESKTOP_PET_PRELOAD = "'use strict';\nconst { contextBridge, ipcRenderer } = require('electron');\n\ncontextBridge.exposeInMainWorld('__GRAVMATE_PET_BRIDGE__', {\n  getInit: () => ipcRenderer.invoke('gravmate:desktop-pet-get-init'),\n  moveWindow: (dx, dy) => ipcRenderer.send('gravmate:desktop-pet-move', dx, dy),\n  savePosition: () => ipcRenderer.send('gravmate:desktop-pet-save-pos'),\n  focusApp: () => ipcRenderer.send('gravmate:desktop-pet-focus-app'),\n  openContextMenu: () => ipcRenderer.send('gravmate:desktop-pet-context-menu'),\n  syncAction: (payload) => ipcRenderer.send('gravmate:desktop-pet-sync-action', payload),\n  onState: (cb) => {\n    const listener = (_e, payload) => cb(payload);\n    ipcRenderer.on('gravmate:desktop-pet-state', listener);\n    return () => ipcRenderer.removeListener('gravmate:desktop-pet-state', listener);\n  },\n  onPetChanged: (cb) => {\n    const listener = (_e, payload) => cb(payload);\n    ipcRenderer.on('gravmate:desktop-pet-reload', listener);\n    return () => ipcRenderer.removeListener('gravmate:desktop-pet-reload', listener);\n  },\n  onAction: (cb) => {\n    const listener = (_e, action) => cb(action);\n    ipcRenderer.on('gravmate:desktop-pet-action', listener);\n    return () => ipcRenderer.removeListener('gravmate:desktop-pet-action', listener);\n  },\n});\n";
    const DESKTOP_PET_DOC = "<!DOCTYPE html>\n<html>\n<head>\n<meta charset=\"utf-8\" />\n<style>\n  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }\n  html, body {\n    margin: 0;\n    padding: 0;\n    width: 100%;\n    height: 100%;\n    background: transparent;\n    overflow: hidden;\n    font-family: -apple-system, BlinkMacSystemFont, \"SF Pro Text\", \"Segoe UI\", system-ui, sans-serif;\n  }\n  .root {\n    width: 100%;\n    height: 100%;\n    display: flex;\n    flex-direction: column;\n    align-items: center;\n    justify-content: flex-end;\n    padding-bottom: 10px;\n    position: relative;\n  }\n  .bubble {\n    max-width: 220px;\n    padding: 4px 10px;\n    margin-bottom: -6px;\n    border-radius: 11px;\n    font-size: 11.5px;\n    line-height: 1.35;\n    overflow: visible;\n    cursor: pointer;\n    opacity: 0;\n    z-index: 5;\n    transform: translateY(5px) scale(0.95);\n    transition: opacity 180ms ease, transform 180ms cubic-bezier(0.16, 1, 0.3, 1);\n    backdrop-filter: blur(14px);\n    -webkit-backdrop-filter: blur(14px);\n    background: var(--ha-bubble-bg, rgba(255, 255, 255, 0.92));\n    color: var(--ha-bubble-text, #1e1b4b);\n    border: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.38));\n    box-shadow: var(--ha-bubble-shadow, 0 3px 14px rgba(94, 74, 227, 0.16));\n    position: relative;\n  }\n  .bubble::before {\n    content: '';\n    position: absolute;\n    left: 50%;\n    bottom: -4px;\n    width: 6px;\n    height: 6px;\n    transform: translateX(-50%) rotate(45deg);\n    background: var(--ha-bubble-bg, rgba(255, 255, 255, 0.92));\n    border-right: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.38));\n    border-bottom: 1px solid var(--ha-bubble-border, rgba(124, 140, 255, 0.38));\n    border-bottom-right-radius: 1.5px;\n    pointer-events: none;\n  }\n  .bubble-text {\n    display: block;\n    max-width: 200px;\n    white-space: nowrap;\n    overflow: hidden;\n    text-overflow: ellipsis;\n  }\n  body.has-bubble-frame .bubble::before {\n    display: none;\n  }\n  body.has-bubble-frame .bubble {\n    border-style: solid;\n    border-color: transparent;\n    border-width: var(--ha-bubble-frame-width, 12px);\n    border-image-source: var(--ha-bubble-frame-url, none);\n    border-image-slice: var(--ha-bubble-frame-slice, 24) fill;\n    border-image-repeat: round;\n    background: transparent;\n    border-radius: 0;\n    overflow: visible;\n  }\n  body.has-bubble-badge .bubble {\n    overflow: visible;\n  }\n  body.has-bubble-badge .bubble::after {\n    content: '';\n    position: absolute;\n    top: -7px;\n    right: -7px;\n    width: var(--ha-bubble-badge-size, 18px);\n    height: var(--ha-bubble-badge-size, 18px);\n    background: var(--ha-bubble-badge-url, none) center / contain no-repeat;\n    pointer-events: none;\n  }\n  .bubble.show {\n    opacity: 1;\n    transform: translateY(0) scale(1);\n  }\n  .actor {\n    position: relative;\n    width: 104px;\n    height: 112px;\n    cursor: pointer;\n    transform-origin: center bottom;\n    transition: transform 90ms ease-out;\n  }\n  .actor.dragging { cursor: grabbing; }\n  .wrap {\n    width: 100%;\n    height: 100%;\n    transform-origin: center bottom;\n  }\n  .actor[data-mode=\"builtin\"][data-state=\"idle\"] .wrap { animation: breathe 2.6s ease-in-out infinite; }\n  .actor[data-mode=\"builtin\"][data-state=\"think\"] .wrap { animation: think 1.8s ease-in-out infinite; }\n  .actor[data-mode=\"builtin\"][data-state=\"work\"] .wrap { animation: work 0.55s ease-in-out infinite; }\n  .actor[data-mode=\"builtin\"][data-state=\"wave\"] .wrap { animation: wave 0.6s ease-in-out infinite; }\n  .actor[data-state=\"happy\"] .wrap { animation: hop 480ms cubic-bezier(0.34, 1.56, 0.64, 1) infinite; }\n  .actor[data-mode=\"builtin\"][data-state=\"sleep\"] .wrap { animation: sleep 3.4s ease-in-out infinite; }\n  .sprite, .canvas {\n    width: 100%;\n    height: 100%;\n    object-fit: contain;\n    display: block;\n    filter: drop-shadow(0 5px 12px rgba(94, 74, 227, 0.32));\n    pointer-events: none;\n  }\n  .zzz {\n    position: absolute;\n    top: 4px;\n    right: 4px;\n    font-size: 13px;\n    font-weight: 600;\n    color: #a78bfa;\n    display: none;\n    animation: zzz 2.2s ease-in-out infinite;\n  }\n  .spark {\n    position: absolute;\n    font-size: 13px;\n    pointer-events: none;\n    animation: spark-pop 700ms cubic-bezier(0.16, 1, 0.3, 1) forwards;\n  }\n  @keyframes breathe { 0%, 100% { transform: scaleY(1); } 50% { transform: scaleY(1.035) translateY(-1px); } }\n  @keyframes think { 0%, 100% { transform: translateY(0) rotate(0deg); } 50% { transform: translateY(-3px) rotate(-1.5deg); } }\n  @keyframes work { 0%, 100% { transform: translateY(0) scale(1); } 50% { transform: translateY(-3px) scale(1.03); } }\n  @keyframes wave { 0%, 100% { transform: rotate(0deg); } 35% { transform: rotate(-5deg); } 70% { transform: rotate(5deg); } }\n  @keyframes hop { 0%, 100% { transform: translateY(0) scale(1); } 45% { transform: translateY(-10px) scale(1.04); } }\n  @keyframes sleep { 0%, 100% { transform: scale(1, 1); } 50% { transform: scale(1.025, 0.97); } }\n  @keyframes zzz { 0% { opacity: 0; transform: translate(0, 4px); } 35% { opacity: 0.9; } 100% { opacity: 0; transform: translate(10px, -16px); } }\n  @keyframes spark-pop { 0% { opacity: 1; transform: translate(0, 0) scale(0.6); } 100% { opacity: 0; transform: translate(var(--dx, 0px), var(--dy, -26px)) scale(1.25); } }\n</style>\n</head>\n<body>\n  <div class=\"root\">\n    <div id=\"bubble\" class=\"bubble\"><span id=\"bubble-text\" class=\"bubble-text\"></span></div>\n    <div id=\"actor\" class=\"actor\" data-mode=\"builtin\" data-state=\"idle\">\n      <div id=\"wrap\" class=\"wrap\">\n        <img id=\"sprite\" class=\"sprite\" alt=\"Pet\" draggable=\"false\" />\n        <canvas id=\"canvas\" class=\"canvas\" width=\"208\" height=\"224\" style=\"display:none\"></canvas>\n      </div>\n      <span id=\"zzz\" class=\"zzz\">Zzz</span>\n    </div>\n  </div>\n  <script>\n    const bridge = window.__GRAVMATE_PET_BRIDGE__;\n    const bubbleEl = document.getElementById('bubble');\n    const bubbleTextEl = document.getElementById('bubble-text');\n    const actorEl = document.getElementById('actor');\n    const spriteEl = document.getElementById('sprite');\n    const canvasEl = document.getElementById('canvas');\n    const ctx = canvasEl.getContext('2d');\n    const zzzEl = document.getElementById('zzz');\n\n    const CODEX_COLS = 8;\n    const CODEX_ROWS = 9;\n    let builtinSprites = null;\n    let codexSheet = null;\n    let state = 'idle';\n    let localOverrideUntil = 0;\n    let bubbleEnabled = true;\n    let bubbleText = '';\n    let localBubbleUntil = 0;\n    let localBubbleText = '';\n    let animFrame = 0;\n    let lastFrameAt = 0;\n    let hoverTimer = null;\n    let facingLeft = true;\n    let activeAction = null;\n    let pendingRemoteAction = null;\n    let headpatLastX = 0, headpatLastDir = 0, headpatRev = 0, headpatWinStart = 0, headpatCooldown = 0;\n\n    function updateInwardFacing() {\n      try {\n        const availLeft = typeof window.screen.availLeft === 'number' ? window.screen.availLeft : 0;\n        const availW = window.screen.availWidth || window.screen.width || 1440;\n        const winCenterX = (window.screenX || 0) + (window.outerWidth || 300) / 2;\n        facingLeft = winCenterX >= availLeft + availW / 2;\n      } catch (_) {\n        facingLeft = true;\n      }\n    }\n    updateInwardFacing();\n\n    function detectRowCounts(img) {\n      const fw = Math.floor(img.width / CODEX_COLS);\n      const fh = Math.floor(img.height / CODEX_ROWS);\n      const defs = [6, 8, 8, 4, 5, 8, 6, 6, 6];\n      if (fw < 8 || fh < 8) return defs;\n      try {\n        const c = document.createElement('canvas');\n        c.width = fw; c.height = fh;\n        const g = c.getContext('2d', { willReadFrequently: true });\n        const out = [];\n        for (let r = 0; r < CODEX_ROWS; r++) {\n          let last = 0;\n          for (let col = 0; col < CODEX_COLS; col++) {\n            g.clearRect(0, 0, fw, fh);\n            g.drawImage(img, col * fw, r * fh, fw, fh, 0, 0, fw, fh);\n            const d = g.getImageData(0, 0, fw, fh).data;\n            let hit = false;\n            for (let i = 3; i < d.length; i += 64) { if (d[i] > 20) { hit = true; break; } }\n            if (hit) last = col + 1;\n          }\n          out.push(Math.max(1, last || defs[r] || 1));\n        }\n        return out;\n      } catch (_) { return defs; }\n    }\n\n    function spawnSparkles(count) {\n      const colors = ['#F5B951', '#F472D0', '#7C8CFF', '#C47DFF'];\n      for (let i = 0; i < count; i++) {\n        const s = document.createElement('span');\n        s.className = 'spark';\n        s.textContent = i % 2 === 0 ? '✦' : '✨';\n        s.style.left = (20 + Math.random() * 64) + 'px';\n        s.style.top = (12 + Math.random() * 28) + 'px';\n        s.style.color = colors[i % colors.length];\n        s.style.setProperty('--dx', Math.round((Math.random() - 0.5) * 56) + 'px');\n        s.style.setProperty('--dy', (-18 - Math.round(Math.random() * 28)) + 'px');\n        actorEl.appendChild(s);\n        setTimeout(() => s.remove(), 720);\n      }\n    }\n\n    function detectIdleFacing(img, fw, fh) {\n      if (fw < 8 || fh < 8) return 'front';\n      try {\n        const N = 16;\n        const c = document.createElement('canvas');\n        c.width = N; c.height = N;\n        const g = c.getContext('2d', { willReadFrequently: true });\n        const sample = (row, flipX) => {\n          g.save();\n          g.clearRect(0, 0, N, N);\n          if (flipX) { g.translate(N, 0); g.scale(-1, 1); }\n          g.drawImage(img, 0, row * fh, fw, fh, 0, 0, N, N);\n          g.restore();\n          return g.getImageData(0, 0, N, N).data;\n        };\n        const diff = (a, b) => {\n          let sum = 0;\n          for (let i = 0; i < a.length; i += 4) {\n            sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) + Math.abs(a[i + 3] - b[i + 3]) * 2;\n          }\n          return sum;\n        };\n        const idle = sample(0, false);\n        const idleMirror = sample(0, true);\n        const dR = diff(idle, sample(1, false));\n        const dL = diff(idle, sample(2, false));\n        const dSym = diff(idle, idleMirror);\n        const minDir = Math.max(1, Math.min(dR, dL));\n        if (dSym < minDir * 0.65 || Math.abs(dR - dL) / minDir < 0.06) return 'front';\n        return dR < dL ? 'right' : 'left';\n      } catch (_) { return 'front'; }\n    }\n\n    function applyPetAsset(payload) {\n      if (payload.builtinSprites) builtinSprites = payload.builtinSprites;\n      if (typeof payload.bubbleEnabled === 'boolean') bubbleEnabled = payload.bubbleEnabled;\n      activeAction = null;\n      if (payload.spritesheetDataUrl) {\n        const img = new Image();\n        img.onload = () => {\n          const fw = Math.floor(img.width / CODEX_COLS);\n          const fh = Math.floor(img.height / CODEX_ROWS);\n          const loadedActions = [];\n          const sheet = {\n            img,\n            fw,\n            fh,\n            rows: detectRowCounts(img),\n            defaultFacing: payload.defaultFacing || detectIdleFacing(img, fw, fh),\n            rowFacing: payload.rowFacing || {},\n            actions: loadedActions,\n          };\n          codexSheet = sheet;\n          if (Array.isArray(payload.actions)) {\n            for (const act of payload.actions) {\n              if (!act || !act.dataUrl) continue;\n              const aImg = new Image();\n              aImg.onload = () => {\n                if (codexSheet !== sheet) return;\n                const afw = Math.floor(aImg.width / Math.max(1, act.frames || 6));\n                const afh = aImg.height;\n                if (afw >= 8 && afh >= 8) {\n                  const loaded = Object.assign({}, act, { img: aImg, fw: afw, fh: afh });\n                  loadedActions.push(loaded);\n                  if (pendingRemoteAction && pendingRemoteAction.id === loaded.id && pendingRemoteAction.until > Date.now()) {\n                    const p = pendingRemoteAction;\n                    pendingRemoteAction = null;\n                    playCustomAction(loaded, {\n                      until: p.until,\n                      bubbleText: p.bubbleText,\n                      silentSync: true,\n                    });\n                  }\n                }\n              };\n              aImg.src = act.dataUrl;\n            }\n          }\n          actorEl.dataset.mode = 'codex';\n          spriteEl.style.display = 'none';\n          canvasEl.style.display = 'block';\n          drawFrame();\n        };\n        img.src = payload.spritesheetDataUrl;\n      } else {\n        codexSheet = null;\n        actorEl.dataset.mode = 'builtin';\n        spriteEl.style.display = 'block';\n        canvasEl.style.display = 'none';\n        drawFrame();\n      }\n      renderBubble();\n    }\n\n    function rowForState() {\n      if (state === 'wave') return 3;\n      if (state === 'think') return 4;\n      if (state === 'sleep') return 5;\n      if (state === 'happy') return 6;\n      if (state === 'work') return 7;\n      if (state === 'drag' || state === 'react') return 8;\n      return 0;\n    }\n\n    function playCustomAction(act, opts) {\n      if (!act) return;\n      const now = Date.now();\n      const o = opts || {};\n      const dur = o.until ? Math.max(250, o.until - now) : (act.durationMs || 4000);\n      const until = o.until || (now + dur);\n      activeAction = act;\n      localOverrideUntil = until;\n      setState('action');\n      if (!o.silentSync) spawnSparkles(4);\n      let chosenBubble = '';\n      if (typeof o.bubbleText === 'string' && o.bubbleText) {\n        chosenBubble = o.bubbleText;\n      } else if (Array.isArray(act.bubbles) && act.bubbles.length > 0) {\n        chosenBubble = act.bubbles[Math.floor(Math.random() * act.bubbles.length)];\n      }\n      if (chosenBubble) {\n        localBubbleText = chosenBubble;\n        localBubbleUntil = Math.max(until, now + 2400);\n        renderBubble();\n      }\n      if (!o.silentSync && bridge.syncAction) {\n        bridge.syncAction({\n          actionId: act.id,\n          until,\n          bubbleText: chosenBubble,\n          bubbleUntil: chosenBubble ? localBubbleUntil : 0,\n        });\n      }\n    }\n\n    function resolveRowFacing() {\n      if (!codexSheet) return 'front';\n      const rf = codexSheet.rowFacing || {};\n      if (state === 'drag') return rf.drag || rf.pinched || codexSheet.defaultFacing;\n      if (state === 'think' || state === 'work') return rf[state] || rf.working || codexSheet.defaultFacing;\n      return rf[state] || codexSheet.defaultFacing;\n    }\n\n    function drawFrame() {\n      if (codexSheet) {\n        const desiredFacing = facingLeft ? 'left' : 'right';\n        if (state === 'action' && activeAction) {\n          const cnt = Math.max(1, activeAction.frames || 6);\n          const col = animFrame % cnt;\n          ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);\n          const s = Math.min(canvasEl.width / activeAction.fw, canvasEl.height / activeAction.fh);\n          const dw = activeAction.fw * s;\n          const dh = activeAction.fh * s;\n          const af = activeAction.facing || codexSheet.defaultFacing;\n          const flip = (af === 'right' && desiredFacing === 'left') || (af === 'left' && desiredFacing === 'right');\n          if (flip) { ctx.save(); ctx.translate(canvasEl.width, 0); ctx.scale(-1, 1); }\n          ctx.drawImage(activeAction.img, col * activeAction.fw, 0, activeAction.fw, activeAction.fh, (canvasEl.width - dw) / 2, canvasEl.height - dh, dw, dh);\n          if (flip) ctx.restore();\n          return;\n        }\n        const row = rowForState();\n        const cnt = Math.max(1, codexSheet.rows[row] || 1);\n        const col = state === 'sleep' ? Math.min(animFrame, cnt - 1) : (animFrame % cnt);\n        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);\n        const s = Math.min(canvasEl.width / codexSheet.fw, canvasEl.height / codexSheet.fh);\n        const dw = codexSheet.fw * s;\n        const dh = codexSheet.fh * s;\n        const nativeFacing = resolveRowFacing();\n        const shouldFlip =\n          (nativeFacing === 'right' && desiredFacing === 'left') ||\n          (nativeFacing === 'left' && desiredFacing === 'right');\n        if (shouldFlip) {\n          ctx.save();\n          ctx.translate(canvasEl.width, 0);\n          ctx.scale(-1, 1);\n        }\n        ctx.drawImage(\n          codexSheet.img,\n          col * codexSheet.fw, row * codexSheet.fh, codexSheet.fw, codexSheet.fh,\n          (canvasEl.width - dw) / 2, canvasEl.height - dh, dw, dh\n        );\n        if (shouldFlip) {\n          ctx.restore();\n        }\n      } else if (builtinSprites) {\n        let src = builtinSprites.idle;\n        if (state === 'think' || state === 'work') src = builtinSprites.think;\n        else if (state === 'happy' || state === 'drag' || state === 'wave' || state === 'react') src = builtinSprites.happy;\n        else if (state === 'sleep') src = builtinSprites.sleep;\n        if (spriteEl.src !== src) spriteEl.src = src;\n      }\n    }\n\n    function renderBubble() {\n      const now = Date.now();\n      const text = (now < localBubbleUntil && localBubbleText) ? localBubbleText : bubbleText;\n      if (bubbleEnabled && text && state !== 'drag') {\n        bubbleTextEl.textContent = text;\n        bubbleEl.classList.add('show');\n      } else {\n        bubbleEl.classList.remove('show');\n      }\n    }\n\n    function setState(next) {\n      if (state === next) return;\n      state = next;\n      animFrame = 0;\n      actorEl.dataset.state = next;\n      zzzEl.style.display = next === 'sleep' ? 'block' : 'none';\n      drawFrame();\n      renderBubble();\n    }\n\n    // Hover > 1.1s triggers friendly wave\n    actorEl.addEventListener('pointerenter', () => {\n      if (hoverTimer) clearTimeout(hoverTimer);\n      hoverTimer = setTimeout(() => {\n        if (!dragging && (state === 'idle' || state === 'sleep')) {\n          localOverrideUntil = Date.now() + 1800;\n          setState('wave');\n        }\n      }, 1100);\n    });\n    actorEl.addEventListener('pointerleave', () => {\n      if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }\n    });\n\n    // Right-click opens native quick menu\n    actorEl.addEventListener('contextmenu', (e) => {\n      e.preventDefault();\n      bridge.openContextMenu();\n    });\n\n    // Drag across entire desktop screen; click focuses Antigravity\n    let down = false;\n    let dragging = false;\n    let startSX = 0, startSY = 0, lastSX = 0, lastSY = 0;\n    let prevStateBeforeDrag = 'idle';\n\n    actorEl.addEventListener('pointerdown', (e) => {\n      if (e.button !== 0) return;\n      if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }\n      down = true;\n      dragging = false;\n      startSX = lastSX = e.screenX;\n      startSY = lastSY = e.screenY;\n      prevStateBeforeDrag = state;\n      try { actorEl.setPointerCapture(e.pointerId); } catch (_) {}\n    });\n\n    actorEl.addEventListener('dblclick', (e) => {\n      e.preventDefault();\n      if (codexSheet && codexSheet.actions && codexSheet.actions.length > 0) {\n        const act = codexSheet.actions[Math.floor(Math.random() * codexSheet.actions.length)];\n        playCustomAction(act);\n      }\n    });\n\n    actorEl.addEventListener('pointermove', (e) => {\n      if (!down) {\n        const now = Date.now();\n        if (now >= headpatCooldown && !dragging) {\n          const rect = actorEl.getBoundingClientRect();\n          if (e.clientY - rect.top <= rect.height * 0.55) {\n            if (now - headpatWinStart > 1200) {\n              headpatWinStart = now; headpatRev = 0; headpatLastX = e.clientX; headpatLastDir = 0;\n            } else {\n              const dx = e.clientX - headpatLastX;\n              if (Math.abs(dx) >= 8) {\n                const dir = dx > 0 ? 1 : -1;\n                headpatLastX = e.clientX;\n                if (headpatLastDir !== 0 && dir !== headpatLastDir) {\n                  headpatRev += 1;\n                  if (headpatRev >= 2) {\n                    headpatRev = 0; headpatCooldown = now + 4500;\n                    const pat = codexSheet && codexSheet.actions && codexSheet.actions.find((a) => (a.triggers && a.triggers.includes('headpat')) || a.id.includes('pat'));\n                    if (pat) playCustomAction(pat);\n                    else { localOverrideUntil = now + 2200; setState('happy'); spawnSparkles(6); }\n                  }\n                }\n                headpatLastDir = dir;\n              }\n            }\n          }\n        }\n        return;\n      }\n      const dist = Math.hypot(e.screenX - startSX, e.screenY - startSY);\n      if (!dragging && dist >= 5) {\n        dragging = true;\n        actorEl.classList.add('dragging');\n        setState('drag');\n      }\n      if (dragging) {\n        const dx = e.screenX - lastSX;\n        const dy = e.screenY - lastSY;\n        lastSX = e.screenX;\n        lastSY = e.screenY;\n        const tilt = Math.max(-16, Math.min(16, -dx * 0.6));\n        actorEl.style.transform = 'rotate(' + tilt.toFixed(1) + 'deg) scale(1.04)';\n        if (dx !== 0 || dy !== 0) {\n          bridge.moveWindow(dx, dy);\n          updateInwardFacing();\n        }\n      }\n    });\n\n    const endDrag = (e) => {\n      if (!down) return;\n      down = false;\n      try { actorEl.releasePointerCapture(e.pointerId); } catch (_) {}\n      actorEl.classList.remove('dragging');\n      actorEl.style.transform = '';\n      if (!dragging) {\n        spawnSparkles(4);\n        bridge.focusApp();\n      } else {\n        dragging = false;\n        updateInwardFacing();\n        setState(prevStateBeforeDrag === 'drag' ? 'idle' : prevStateBeforeDrag);\n        bridge.savePosition();\n      }\n    };\n    actorEl.addEventListener('pointerup', endDrag);\n    actorEl.addEventListener('pointercancel', endDrag);\n    bubbleEl.addEventListener('click', () => bridge.focusApp());\n\n    function applyBubbleStyle(bs, isDark) {\n      if (!bs || typeof bs !== 'object') return;\n      const root = document.documentElement;\n      root.style.setProperty('--ha-bubble-bg', isDark ? bs.darkBg : bs.lightBg);\n      root.style.setProperty('--ha-bubble-text', isDark ? bs.darkText : bs.lightText);\n      root.style.setProperty('--ha-bubble-border', isDark ? bs.darkBorder : bs.lightBorder);\n      root.style.setProperty('--ha-bubble-shadow', isDark ? bs.darkShadow : bs.lightShadow);\n      if (bs.frameDataUrl) {\n        document.body.classList.add('has-bubble-frame');\n        root.style.setProperty('--ha-bubble-frame-url', 'url(\"' + bs.frameDataUrl + '\")');\n        root.style.setProperty('--ha-bubble-frame-slice', String(bs.frameSlice || '24'));\n        root.style.setProperty('--ha-bubble-frame-width', (bs.frameWidth || 12) + 'px');\n      } else {\n        document.body.classList.remove('has-bubble-frame');\n      }\n      if (bs.badgeDataUrl) {\n        document.body.classList.add('has-bubble-badge');\n        root.style.setProperty('--ha-bubble-badge-url', 'url(\"' + bs.badgeDataUrl + '\")');\n        root.style.setProperty('--ha-bubble-badge-size', (bs.badgeSize || 20) + 'px');\n      } else {\n        document.body.classList.remove('has-bubble-badge');\n      }\n    }\n\n    function applyRemoteState(payload) {\n      if (!payload || typeof payload !== 'object') return;\n      const dark = typeof payload.isDark === 'boolean' ? payload.isDark : document.body.classList.contains('dark');\n      if (typeof payload.isDark === 'boolean') document.body.classList.toggle('dark', payload.isDark);\n      if (payload.bubbleStyle) applyBubbleStyle(payload.bubbleStyle, dark);\n      if (typeof payload.bubbleEnabled === 'boolean') bubbleEnabled = payload.bubbleEnabled;\n      if (typeof payload.bubbleText === 'string') bubbleText = payload.bubbleText;\n      const now = Date.now();\n      if (payload.customActionId && Number(payload.customActionUntil || 0) > now) {\n        const match = codexSheet && codexSheet.actions && codexSheet.actions.find((a) => a.id === payload.customActionId);\n        if (match) {\n          if (!activeAction || activeAction.id !== match.id || Math.abs(localOverrideUntil - Number(payload.customActionUntil)) > 400) {\n            playCustomAction(match, {\n              until: Number(payload.customActionUntil),\n              bubbleText: payload.bubbleText || '',\n              silentSync: true,\n            });\n          }\n        } else {\n          pendingRemoteAction = {\n            id: payload.customActionId,\n            until: Number(payload.customActionUntil),\n            bubbleText: payload.bubbleText || '',\n          };\n        }\n        renderBubble();\n        return;\n      }\n      if (!dragging && now >= localOverrideUntil && typeof payload.state === 'string') {\n        const mapped = payload.state === 'run' || payload.state === 'action' ? 'idle' : payload.state;\n        setState(mapped);\n      }\n      renderBubble();\n    }\n\n    bridge.onState((payload) => applyRemoteState(payload));\n\n    bridge.onAction((action) => {\n      if (typeof action === 'string' && action.startsWith('custom:')) {\n        const id = action.slice('custom:'.length);\n        const match = codexSheet && codexSheet.actions && codexSheet.actions.find((a) => a.id === id);\n        if (match) {\n          playCustomAction(match);\n          return;\n        }\n      }\n      if (action === 'pet') {\n        const pat = codexSheet && codexSheet.actions && codexSheet.actions.find((a) => (a.triggers && a.triggers.includes('headpat')) || String(a.id || '').includes('pat'));\n        if (pat) {\n          playCustomAction(pat);\n          return;\n        }\n        spawnSparkles(6);\n        localOverrideUntil = Date.now() + 2200;\n        localBubbleText = '✦ 摸头收到啦，继续加油！';\n        localBubbleUntil = Date.now() + 2800;\n        setState('happy');\n      }\n    });\n\n    bridge.onPetChanged((payload) => applyPetAsset(payload));\n\n    function loop() {\n      const now = Date.now();\n      if (localOverrideUntil && now >= localOverrideUntil && !dragging) {\n        localOverrideUntil = 0;\n        activeAction = null;\n        setState('idle');\n      }\n      if (localBubbleUntil && now >= localBubbleUntil) {\n        localBubbleUntil = 0;\n        renderBubble();\n      }\n      const interval = state === 'sleep' ? 260 : (state === 'work' || state === 'happy' || state === 'drag' ? 125 : 180);\n      if (codexSheet && now - lastFrameAt >= interval) {\n        lastFrameAt = now;\n        animFrame += 1;\n        drawFrame();\n      }\n      requestAnimationFrame(loop);\n    }\n\n    bridge.getInit().then((init) => {\n      if (init) {\n        applyPetAsset(init);\n        if (init.initialState) applyRemoteState(init.initialState);\n      }\n      requestAnimationFrame(loop);\n    });\n  </script>\n</body>\n</html>\n";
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
      const builtin = globalThis.__GRAVMATE_PAYLOAD_JSON__?.('assets/gemini-pet.json') || {};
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

;(function installLocalePreferences() {
    const electronMod = require('electron');
    const fsMod = require('node:fs');
    const osMod = require('node:os');
    const pathMod = require('node:path');
    const ipc = electronMod.ipcMain;
    const VALID_PREF_LOCALES = new Set(["zh-CN","zh-TW","en","ja-JP","ko-KR","de","es","fr","id","it","pt-BR","ru","th","tr","vi","hi","es-419","bn","pl","nl","fil","uk","ms","ro","sv","si","cs","fi","uz","kk","en-XA"]);
    const version = [...VALID_PREF_LOCALES].join(',');
    if (globalThis.__GRAVMATE_PREF_LOCALES__ === version) return;
    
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
          JSON.stringify({ locale, updatedAt: new Date().toISOString() }, null, 2) + '\n',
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
