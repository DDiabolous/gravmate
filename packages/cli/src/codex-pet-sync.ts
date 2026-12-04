import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface SyncedPetEntry {
  id: string;
  displayName: string;
  sourceDir: string;
  alreadyInstalled: boolean;
}

export interface SyncCodexPetsOptions {
  gravmateHomeDir?: string;
  codexHomeDirs?: string[];
  npmRoots?: string[];
  extraDirs?: string[];
}

export interface SyncCodexPetsResult {
  imported: SyncedPetEntry[];
  skipped: SyncedPetEntry[];
  totalFound: number;
}

// Serialized into the patched Electron main process as well as used directly by the CLI.
export function createCodexPetSync(
  fs: typeof import('node:fs'),
  os: typeof import('node:os'),
  path: typeof import('node:path'),
  crypto: typeof import('node:crypto'),
  execFileSync: typeof import('node:child_process').execFileSync,
  system: Pick<NodeJS.Process, 'env' | 'platform' | 'execPath'>,
) {
  const maxPetSheetBytes = 15 * 1024 * 1024;
  const maxActionSheetBytes = 8 * 1024 * 1024;
  const maxPetZipBytes = 40 * 1024 * 1024;
  const maxPetActions = 16;
  const sourceMarker = '.gravmate-sync-source';

  function isSafeSegment(segment: string): boolean {
    if (!segment || segment === '.' || segment === '..') return false;
    return system.platform !== 'win32' ||
      (!/[. ]$/.test(segment) && !/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:[.]|$)/i.test(segment));
  }

  function sanitizeId(raw: unknown): string {
    if (typeof raw !== 'string') return '';
    const id = raw.trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
    return isSafeSegment(id) ? id : '';
  }

  function getPackageDir(root: string, id: string): string | null {
    if (!id || sanitizeId(id) !== id) return null;
    const base = path.resolve(root);
    const rootStat = fs.lstatSync(base, { throwIfNoEntry: false });
    if (rootStat && !rootStat.isDirectory()) return null;
    const dest = path.resolve(base, id);
    if (path.dirname(dest) !== base) return null;
    const stat = fs.lstatSync(dest, { throwIfNoEntry: false });
    return !stat || stat.isDirectory() ? dest : null;
  }

  function getGravMateHome(override?: string): string {
    return override || system.env.GRAVMATE_HOME_DIR || path.join(os.homedir(), '.gravmate');
  }

  function collectGlobalNpmRoots(): string[] {
    const roots = new Set<string>();
    const addIfDir = (p?: string) => {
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

  function discoverCodexPetDirs(options: SyncCodexPetsOptions = {}): string[] {
    const found: string[] = [];
    const seen = new Set<string>();

    const tryAddPetDir = (dir: string) => {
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

    const scanSubdirs = (parent: string) => {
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
    const scanPkgDir = (pkgDir: string) => {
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

  function safeAssetPath(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const rel = raw.trim().replace(/\\/g, '/');
    if (/[:<>|?*"\x00-\x1f]/.test(rel) || !rel.split('/').every(isSafeSegment)) return null;
    return rel;
  }

  // Follow source directory aliases during discovery, but only read ordinary files
  // from installed packages when comparing content.
  function readPackageFile(dir: string, rel: string, maxBytes = Infinity): Buffer | undefined {
    const segments = rel.split('/');
    let file = dir;
    for (const segment of segments.slice(0, -1)) {
      file = path.join(file, segment);
      if (!fs.lstatSync(file, { throwIfNoEntry: false })?.isDirectory()) return;
    }
    file = path.join(file, segments[segments.length - 1]!);
    const info = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!info?.isFile() || info.size > maxBytes) return;
    const data = fs.readFileSync(file);
    if (data.length <= maxBytes) return data;
  }

  function replacePackage(petsDir: string, id: string, entries: Map<string, Buffer>, source: string): void {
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

  function syncCodexPetsToGravMate(options: SyncCodexPetsOptions = {}): SyncCodexPetsResult {
    const dirs = discoverCodexPetDirs(options);
    const petsDir = path.join(getGravMateHome(options.gravmateHomeDir), 'pets');
    const imported: SyncedPetEntry[] = [];
    const skipped: SyncedPetEntry[] = [];

    for (const srcDir of dirs) {
      try {
        const data = readPackageFile(srcDir, 'pet.json', maxPetZipBytes);
        if (!data) continue;
        const meta = JSON.parse(data.toString()) as {
          id?: unknown;
          displayName?: unknown;
          spritesheetPath?: unknown;
          actions?: Array<{ file?: unknown } | null>;
        };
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
        const entries = new Map<string, Buffer>([
          ['pet.json', Buffer.from(JSON.stringify(meta, null, 2))],
          [sheetName, sheet],
        ]);
        const missing = new Set<string>();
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
        const matches = (dir: string) =>
          [...entries].every(([name, bytes]) => readPackageFile(dir, name, bytes.length)?.equals(bytes)) &&
          [...missing].every((name) => !readPackageFile(dir, name, maxActionSheetBytes));

        let installedId: string | undefined;
        let legacyId: string | undefined;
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
}

export const { collectGlobalNpmRoots, discoverCodexPetDirs, syncCodexPetsToGravMate } =
  createCodexPetSync(fs, os, path, crypto, execFileSync, process);

export function listGravMatePets(gravmateHomeDir?: string): Array<{ id: string; displayName: string; dir: string }> {
  const homeDir = gravmateHomeDir || process.env.GRAVMATE_HOME_DIR || path.join(os.homedir(), '.gravmate');
  const petsDir = path.join(homeDir, 'pets');
  if (!fs.existsSync(petsDir)) return [];
  const out: Array<{ id: string; displayName: string; dir: string }> = [];
  for (const entry of fs.readdirSync(petsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const dir = path.join(petsDir, entry.name);
    const metaPath = path.join(dir, 'pet.json');
    if (!fs.existsSync(metaPath)) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { displayName?: string };
      out.push({ id: entry.name, displayName: meta.displayName?.trim() || entry.name, dir });
    } catch {
      // ignore
    }
  }
  return out;
}
