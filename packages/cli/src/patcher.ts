import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getRawHeader, uncache } from '@electron/asar';
import cliPackage from '../package.json' with { type: 'json' };
import { patchAsarInPlace } from './asar-patch.ts';
import { ensureBackup, readManifest, restoreBackup, sha256File, writeManifest } from './backup.ts';
import { isDesktopShellFile, localizeDesktopShell } from './desktop-shell.ts';
import { buildLoaderSnippet, injectHtml, injectPreloadJs } from './injector.ts';
import { locateAntigravityApp } from './locator.ts';
import { getHaDistDir, getHaRuntimePath } from './paths.ts';

export interface PatchOptions {
  appPath?: string;
  runtimeSourcePath?: string;
  locale?: string;
  patchVersion?: string;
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

export async function applyPatch(options: PatchOptions = {}): Promise<{
  asarPath: string;
  version: string;
  runtimePath: string;
  patchedFiles: string[];
  backupPath: string;
}> {
  const loc = locateAntigravityApp(options.appPath);

  const runtimePath = options.runtimeSourcePath
    ? syncRuntime(options.runtimeSourcePath)
    : getHaRuntimePath();

  if (!fs.existsSync(runtimePath)) {
    throw new Error(`未找到运行时文件: ${runtimePath}，请先执行 sync 或构建 runtime。`);
  }

  const runtimeCode = fs.readFileSync(runtimePath, 'utf8');
  const manifest = ensureBackup(loc.asarPath, loc.version);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-'));
  const tmpAsar = path.join(tmpDir, 'app.asar');

  try {
    const preserveLanguage = options.locale?.toLowerCase() === 'en';
    const htmlSnippet = buildLoaderSnippet(runtimePath, preserveLanguage);

    // Prefer preload injection (Antigravity 2.0 Electron architecture); fallback to index.html
    const { header } = getRawHeader(manifest.backupPath);
    const hasPreload = checkHasMatchingFile(header as { files?: Record<string, unknown> }, isCandidatePreload);
    const isRuntimeEntry = hasPreload ? isCandidatePreload : isCandidateEntryHtml;

    if (!hasPreload && !checkHasMatchingFile(header as { files?: Record<string, unknown> }, isRuntimeEntry)) {
      throw new Error('在 app.asar 中未找到 dist/preload.js 或 index.html 入口文件，请使用 inspect 子命令检查应用结构。');
    }

    const { patchedFiles } = patchAsarInPlace(
      manifest.backupPath,
      tmpAsar,
      (relPath) => isRuntimeEntry(relPath) || (hasPreload && isDesktopShellFile(relPath)),
      (relPath, originalBuf) => {
        const originalText = originalBuf.toString('utf8');
        const nextText = isRuntimeEntry(relPath)
          ? hasPreload
            ? injectPreloadJs(originalText, runtimePath, runtimeCode, preserveLanguage)
            : injectHtml(originalText, htmlSnippet)
          : localizeDesktopShell(relPath, originalText, options.locale);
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
      fs.copyFileSync(tmpAsar, loc.asarPath);
    } catch (err) {
      rethrowAsarWriteError(err, loc.asarPath);
    }
    uncache(loc.asarPath);

    const patchedSha256 = sha256File(loc.asarPath);
    writeManifest({
      ...manifest,
      patchedSha256,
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

export function restorePatch(options: { appPath?: string } = {}) {
  let targetAsar: string | undefined;
  if (options.appPath) {
    targetAsar = locateAntigravityApp(options.appPath).asarPath;
  }
  try {
    return restoreBackup(targetAsar);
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
  const runtimePath = getHaRuntimePath();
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
      ? (readSyncedRuntimeVersion(runtimePath) ?? manifest?.patchVersion)
      : undefined,
    bundledPatchVersion: cliPackage.version,
  };
}
