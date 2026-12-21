import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getRawHeader } from '@electron/asar';
import cliPackage from '../package.json' with { type: 'json' };
import { patchAsarInPlace } from './asar-patch.ts';
import { ensureBackup, readManifest, replaceAsarFile, restoreBackup, sha256File, writeManifest } from './backup.ts';
import { isDesktopShellFile, localizeDesktopShell } from './desktop-shell.ts';
import { buildLoaderSnippet, injectHtml, injectPreloadJs } from './injector.ts';
import { locateAntigravityApp } from './locator.ts';
import { getHaDistDir, getHaRuntimePath, getPayloadBaselineDir, getPayloadDir } from './paths.ts';
import { BOOTSTRAP_API_VERSION, getPayloadSummary, installBaseline, readPayloadShellRules, type PayloadSummary } from './payload-store.ts';

export interface PatchOptions {
  appPath?: string;
  runtimeSourcePath?: string;
  locale?: string;
  patchVersion?: string;
  beforeReplace?: () => void;
}

export interface StatusResult {
  appPath: string;
  asarPath: string;
  version: string;
  runtimeSynced: boolean;
  runtimePath: string;
  isPatched: boolean;
  hasBackup: boolean;
  backupPath?: string;
  appUpdatedSincePatch: boolean;
  appliedPatchVersion?: string;
  bundledPatchVersion: string;
  loaderVersion?: number;
  pendingPayloadVersion?: string;
  canRollback?: boolean;
  shellRulesUnmatched?: string[];
  /** Cloud-updatable payload info (baseline + currently downloaded cloud version). */
  payload?: PayloadSummary;
}

export function syncRuntime(sourcePath: string): string {
  const resolvedSource = path.resolve(sourcePath);
  if (!fs.existsSync(resolvedSource)) {
    throw new Error(`未找到编译产物 runtime.js: ${resolvedSource}，请先运行 npm run build:runtime`);
  }

  const destDir = getHaDistDir();
  const destPath = getHaRuntimePath();
  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(resolvedSource, destPath);
  return destPath;
}

function isCandidatePreload(relPath: string): boolean {
  const normalized = relPath.toLowerCase();
  return normalized === 'dist/preload.js' || normalized === 'preload.js';
}

function isCandidateEntryHtml(relPath: string): boolean {
  const segments = relPath.split('/');
  if (segments.length > 5) return false;
  if (segments.some((seg) => seg === 'node_modules' || seg.startsWith('.'))) return false;
  const filename = segments[segments.length - 1]?.toLowerCase();
  return filename === 'index.html';
}

function withInstallLock<T>(action: () => T): T {
  fs.mkdirSync(getPayloadDir(), { recursive: true });
  const pathToLock = path.join(getPayloadDir(), 'install.lock');
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(pathToLock, String(process.pid), { flag: 'wx', mode: 0o600 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const owner = Number(fs.readFileSync(pathToLock, 'utf8'));
      if (Number.isSafeInteger(owner) && owner > 0) {
        try {
          process.kill(owner, 0);
        } catch (probe) {
          if ((probe as NodeJS.ErrnoException).code === 'ESRCH') {
            fs.rmSync(pathToLock, { force: true });
            continue;
          }
        }
      }
      break;
    }
    try {
      return action();
    } finally {
      fs.rmSync(pathToLock, { force: true });
    }
  }
  throw new Error('正在应用或还原补丁，请稍后重试。');
}

export async function applyPatch(options: PatchOptions = {}) {
  return withInstallLock(() => applyPatchLocked(options));
}

function applyPatchLocked(options: PatchOptions): {
  asarPath: string;
  version: string;
  runtimePath: string;
  patchedFiles: string[];
  backupPath: string;
} {
  const loc = locateAntigravityApp(options.appPath);

  // The runtime is no longer embedded in app.asar. Refresh the baseline payload that the
  // main-process Loader falls back to (cloud updates are layered on top of it at runtime).
  const baseline = installBaseline(options.runtimeSourcePath, {
    clientVersion: options.patchVersion || cliPackage.version, antigravityVersion: loc.version,
  });
  const loaderOptions = {
    antigravityVersion: loc.version,
    baselineManifestSha256: baseline.manifestSha256,
    externalMain: baseline.externalMain,
    externalAssets: baseline.externalAssets,
    clientVersion: options.patchVersion || cliPackage.version,
  };
  const runtimePath = path.join(baseline.baselineDir, 'runtime.js');

  const manifest = ensureBackup(loc.asarPath, loc.version);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-'));
  const tmpAsar = path.join(tmpDir, 'app.asar');

  try {
    const preserveLanguage = options.locale?.toLowerCase() === 'en';

    // Prefer preload injection (Antigravity 2.0 Electron architecture); fallback to index.html
    const { header } = getRawHeader(manifest.backupPath);
    const hasPreload = checkHasMatchingFile(header as { files?: Record<string, unknown> }, isCandidatePreload);
    const isRuntimeEntry = hasPreload ? isCandidatePreload : isCandidateEntryHtml;
    const hasPayloadHost = hasPreload && checkHasMatchingFile(
      header as { files?: Record<string, unknown> }, (file) => file === 'dist/main.js',
    );

    if (!hasPreload && !checkHasMatchingFile(header as { files?: Record<string, unknown> }, isRuntimeEntry)) {
      throw new Error('在 app.asar 中未找到 dist/preload.js 或 index.html 入口文件，请使用 inspect 子命令检查应用结构。');
    }

    let legacyRuntime: string | undefined;
    let legacyPath = runtimePath;
    if (!hasPayloadHost) {
      legacyRuntime = fs.readFileSync(runtimePath, 'utf8');
      if (baseline.externalAssets) {
        const assets = Object.fromEntries(['gemini-pet', 'gemini-theme'].map((name) => [
          name, JSON.parse(fs.readFileSync(path.join(baseline.baselineDir, 'assets', name + '.json'), 'utf8')),
        ]));
        legacyRuntime = `globalThis.__GRAVMATE_PAYLOAD_ASSET__ = (name) => ({value: (${JSON.stringify(assets)})[name]});\n` + legacyRuntime;
      }
      if (!hasPreload) {
        legacyPath = getHaRuntimePath();
        fs.mkdirSync(path.dirname(legacyPath), { recursive: true });
        fs.writeFileSync(legacyPath, legacyRuntime);
      }
    }
    const htmlSnippet = buildLoaderSnippet(legacyPath, preserveLanguage);
    const cloudRules = hasPayloadHost ? readPayloadShellRules(loc.version, loaderOptions.clientVersion) : null;
    const fragments = cloudRules?.locales[options.locale ?? 'zh-CN'];
    const shellRulesUnmatched = new Set(Object.keys(fragments ?? {}));
    const { patchedFiles } = patchAsarInPlace(
      manifest.backupPath,
      tmpAsar,
      (relPath) =>
        isRuntimeEntry(relPath) ||
        (hasPreload && (isDesktopShellFile(relPath) || Boolean(fragments && Object.hasOwn(fragments, relPath)))),
      (relPath, originalBuf) => {
        const originalText = originalBuf.toString('utf8');
        if (Object.keys(fragments?.[relPath] ?? {}).some((anchor) => anchor && originalText.includes(anchor))) {
          shellRulesUnmatched.delete(relPath);
        }
        const nextText = isRuntimeEntry(relPath)
          ? hasPreload
            ? injectPreloadJs(originalText, preserveLanguage, legacyRuntime)
            : injectHtml(originalText, htmlSnippet)
          : localizeDesktopShell(relPath, originalText, options.locale, hasPayloadHost ? loaderOptions : undefined, fragments);
        if (nextText === originalText) return originalBuf;
        return Buffer.from(nextText, 'utf8');
      },
    );

    if (patchedFiles.length === 0) {
      // If backup itself already contains the exact latest patch markers, treat as already up-to-date
      const currentSha = sha256File(loc.asarPath);
      if (manifest.patchedSha256 && currentSha === manifest.patchedSha256) {
        const nextPatchVersion = options.patchVersion || cliPackage.version;
        if (manifest.patchVersion !== nextPatchVersion) {
          writeManifest({
            ...manifest,
            patchVersion: nextPatchVersion,
            updatedAt: new Date().toISOString(),
          });
        }
        return {
          asarPath: loc.asarPath,
          version: loc.version,
          runtimePath,
          patchedFiles: manifest.patchedHtmlFiles ?? [],
          backupPath: manifest.backupPath,
        };
      }
      throw new Error('没有生成可应用的补丁。');
    }

    try {
      replaceAsarFile(tmpAsar, loc.asarPath, options.beforeReplace);
    } catch (err) {
      rethrowAsarWriteError(err, loc.asarPath);
    }

    const patchedSha256 = sha256File(loc.asarPath);
    if (options.beforeReplace && patchedSha256 !== sha256File(tmpAsar)) throw new Error('安装后的文件校验失败。');
    writeManifest({
      ...manifest,
      patchedSha256,
      loaderVersion: hasPayloadHost ? BOOTSTRAP_API_VERSION : undefined,
      externalMain: hasPayloadHost && baseline.externalMain,
      externalAssets: hasPayloadHost && baseline.externalAssets,
      shellRulesVersion: fragments ? cloudRules?.version : undefined,
      shellRulesUnmatched: shellRulesUnmatched.size ? [...shellRulesUnmatched] : undefined,
      baselinePayloadVersion: baseline.payloadVersion,
      patchVersion: options.patchVersion || cliPackage.version,
      locale: options.locale || manifest.locale || 'zh-CN',
      patchedHtmlFiles: patchedFiles,
      updatedAt: new Date().toISOString(),
    });

    return {
      asarPath: loc.asarPath,
      version: loc.version,
      runtimePath,
      patchedFiles,
      backupPath: manifest.backupPath,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function checkHasMatchingFile(
  root: { files?: Record<string, unknown> },
  predicate: (relPath: string) => boolean,
): boolean {
  const walk = (node: { files?: Record<string, unknown> }, prefix: string): boolean => {
    if (!node.files) return false;
    for (const [name, child] of Object.entries(node.files)) {
      const rel = prefix ? `${prefix}/${name}` : name;
      const obj = child as { files?: Record<string, unknown>; unpacked?: boolean; link?: string };
      if (obj.files) {
        if (name === 'node_modules') continue;
        if (walk(obj, rel)) return true;
      } else if (!obj.unpacked && obj.link === undefined && predicate(rel)) {
        return true;
      }
    }
    return false;
  };
  return walk(root, '');
}

function rethrowAsarWriteError(err: unknown, asarPath: string): never {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  if (code === 'EBUSY' || code === 'ETXTBSY') {
    throw new Error(
      `无法写入 ${asarPath}：文件正在被 Antigravity 占用。请先完全退出 Antigravity（包括系统托盘/后台进程）后再重试。`,
    );
  }
  if (code === 'EACCES' || code === 'EPERM') {
    const hint =
      process.platform === 'win32'
        ? '请先退出 Antigravity，并以管理员身份运行终端后再重试。'
        : '请先退出 Antigravity，或使用 sudo 运行后再重试。';
    throw new Error(`无权写入 ${asarPath}（${code}）。${hint}`);
  }
  throw err;
}

export function restorePatch(options: { appPath?: string; beforeReplace?: () => void; afterRestore?: () => void } = {}) {
  let targetAsar: string | undefined;
  if (options.appPath) {
    targetAsar = locateAntigravityApp(options.appPath).asarPath;
  }
  try {
    return withInstallLock(() => {
      const restored = restoreBackup(targetAsar, options.beforeReplace);
      // Keep the watcher out until it has been unregistered.
      options.afterRestore?.();
      return restored;
    });
  } catch (err) {
    rethrowAsarWriteError(err, targetAsar ?? 'app.asar');
  }
}

export interface InspectResult {
  asarPath: string;
  version: string;
  topLevelEntries: string[];
  htmlFiles: string[];
  preloadCandidates: string[];
}

export function inspectApp(options: { appPath?: string } = {}): InspectResult {
  const loc = locateAntigravityApp(options.appPath);
  const { header } = getRawHeader(loc.asarPath);
  const rootFiles = (header as { files?: Record<string, unknown> }).files ?? {};
  const topLevelEntries = Object.keys(rootFiles).sort();

  const htmlFiles: string[] = [];
  const preloadCandidates: string[] = [];

  const walk = (node: { files?: Record<string, unknown> }, prefix: string) => {
    if (!node.files) return;
    for (const [name, child] of Object.entries(node.files)) {
      const rel = prefix ? `${prefix}/${name}` : name;
      const childObj = child as { files?: Record<string, unknown> };
      if (childObj.files) {
        if (name === 'node_modules') continue;
        walk(childObj, rel);
      } else {
        const lower = name.toLowerCase();
        if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          htmlFiles.push(rel);
        } else if (lower.includes('preload') && (lower.endsWith('.js') || lower.endsWith('.cjs') || lower.endsWith('.mjs'))) {
          preloadCandidates.push(rel);
        }
      }
    }
  };

  walk(header as { files?: Record<string, unknown> }, '');

  return {
    asarPath: loc.asarPath,
    version: loc.version,
    topLevelEntries,
    htmlFiles: htmlFiles.sort(),
    preloadCandidates: preloadCandidates.sort(),
  };
}

function readSyncedRuntimeVersion(runtimePath: string): string | undefined {
  try {
    if (!fs.existsSync(runtimePath)) return undefined;
    // The bundled runtime.js embeds `version: "x.y.z"` from packages/runtime/package.json near the end.
    const stat = fs.statSync(runtimePath);
    const tailBytes = Math.min(stat.size, 16384);
    const fd = fs.openSync(runtimePath, 'r');
    try {
      const buf = Buffer.alloc(tailBytes);
      fs.readSync(fd, buf, 0, tailBytes, stat.size - tailBytes);
      const tail = buf.toString('utf8');
      const m = tail.match(/"?version"?\s*:\s*"(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)"/);
      if (m?.[1]) return m[1];
    } finally {
      fs.closeSync(fd);
    }
    const head = fs.readFileSync(runtimePath, 'utf8').slice(0, 8192);
    const hm = head.match(/"?version"?\s*:\s*"(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)"/);
    return hm?.[1];
  } catch {
    return undefined;
  }
}

export function getStatus(options: { appPath?: string } = {}): StatusResult {
  const loc = locateAntigravityApp(options.appPath);
  const runtimePath = path.join(getPayloadBaselineDir(), 'runtime.js');
  const runtimeSynced = fs.existsSync(runtimePath);
  const currentHash = sha256File(loc.asarPath);
  const manifest = readManifest(loc.asarPath, currentHash);

  const hasBackup = Boolean(manifest && fs.existsSync(manifest.backupPath));
  const isPatched = Boolean(
    manifest && manifest.asarPath === loc.asarPath && manifest.patchedSha256 === currentHash,
  );
  const appUpdatedSincePatch = Boolean(
    manifest &&
      manifest.asarPath === loc.asarPath &&
      manifest.patchedSha256 &&
      currentHash !== manifest.patchedSha256 &&
      currentHash !== manifest.originalSha256,
  );

  const payload = manifest?.loaderVersion ? getPayloadSummary() : undefined;
  return {
    appPath: loc.appPath,
    asarPath: loc.asarPath,
    version: loc.version,
    runtimeSynced,
    runtimePath,
    isPatched,
    hasBackup,
    backupPath: manifest?.backupPath,
    appUpdatedSincePatch,
    appliedPatchVersion: isPatched
      ? (manifest?.loaderVersion ? (payload?.runningVersion ?? payload?.pendingVersion ?? manifest.baselinePayloadVersion)
        : readSyncedRuntimeVersion(getHaRuntimePath()) ?? manifest?.patchVersion)
      : undefined,
    bundledPatchVersion: payload?.baselineVersion ?? cliPackage.version,
    loaderVersion: manifest?.loaderVersion,
    pendingPayloadVersion: payload?.runningVersion && payload.pendingVersion !== payload.runningVersion
      ? payload.pendingVersion : undefined,
    canRollback: Boolean(isPatched && manifest?.loaderVersion && payload?.cloudVersion),
    shellRulesUnmatched: manifest?.shellRulesUnmatched,
    payload,
  };
}
