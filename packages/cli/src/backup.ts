import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { uncache } from '@electron/asar';
import { getHaBackupsDir, getHaManifestPath, getLegacyManifestPath } from './paths.ts';

export interface BackupManifest {
  asarPath: string;
  appVersion: string;
  originalSha256: string;
  patchedSha256?: string;
  patchVersion?: string;
  loaderVersion?: number;
  externalMain?: boolean;
  externalAssets?: boolean;
  shellRulesVersion?: string;
  shellRulesUnmatched?: string[];
  baselinePayloadVersion?: string;
  locale?: string;
  backupPath: string;
  patchedHtmlFiles: string[];
  updatedAt: string;
}

export function sha256File(filePath: string): string {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function readManifestFile(manifestPath: string): BackupManifest | null {
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
    if (typeof manifest?.asarPath !== 'string' || typeof manifest.backupPath !== 'string' ||
        typeof manifest.originalSha256 !== 'string') return null;
    return manifest;
  } catch {
    return null;
  }
}

export function readManifest(asarPath?: string, currentHash?: string): BackupManifest | null {
  const manifestPath = getHaManifestPath();
  const legacyPath = getLegacyManifestPath();
  const current = readManifestFile(manifestPath);
  const legacy = legacyPath === manifestPath ? null : readManifestFile(legacyPath);

  // Repair the record left by an upgrade that backed up an already-patched archive.
  const currentWithOriginal = current && legacy && current.asarPath === legacy.asarPath &&
    current.originalSha256 === legacy.patchedSha256
    ? { ...current, originalSha256: legacy.originalSha256, backupPath: legacy.backupPath }
    : current;

  const candidates = [currentWithOriginal, legacy].filter(
    (entry): entry is BackupManifest => Boolean(entry && (!asarPath || entry.asarPath === asarPath)),
  );
  return candidates.find((entry) => currentHash === entry.originalSha256 ||
    (currentHash !== undefined && currentHash === entry.patchedSha256)) ?? candidates[0] ?? null;
}

export function writeManifest(manifest: BackupManifest): void {
  const manifestPath = getHaManifestPath();
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const tempPath = `${manifestPath}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(manifest, null, 2), 'utf8');
    fs.renameSync(tempPath, manifestPath);
  } finally {
    fs.rmSync(tempPath, { force: true });
  }
}

function verifyBackupHash(filePath: string, originalHash: string): void {
  if (sha256File(filePath) !== originalHash) {
    throw new Error('备份文件 SHA-256 校验失败，无法使用该备份。');
  }
}

function storeOriginal(source: string, appVersion: string, originalHash: string): string {
  const backupDir = path.join(getHaBackupsDir(), `${appVersion}-${originalHash.slice(0, 8)}`);
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, 'app.asar');
  if (fs.existsSync(backupPath)) {
    verifyBackupHash(backupPath, originalHash);
  } else {
    if (!fs.existsSync(source)) throw new Error(`备份文件丢失: ${source}`);
    const tempPath = path.join(backupDir, `app.${crypto.randomUUID()}.asar`);
    try {
      fs.copyFileSync(source, tempPath);
      verifyBackupHash(tempPath, originalHash);
      fs.renameSync(tempPath, backupPath);
    } finally {
      fs.rmSync(tempPath, { force: true });
    }
  }
  return backupPath;
}

export function ensureBackup(asarPath: string, appVersion: string): BackupManifest {
  const currentHash = sha256File(asarPath);
  const existing = readManifest(asarPath, currentHash);

  if (existing?.patchedSha256 === currentHash) {
    const backupPath = storeOriginal(existing.backupPath, appVersion, existing.originalSha256);
    return { ...existing, backupPath };
  }

  const backupPath = storeOriginal(asarPath, appVersion, currentHash);
  const manifest: BackupManifest = {
    asarPath,
    appVersion,
    originalSha256: currentHash,
    backupPath,
    patchedHtmlFiles: [],
    updatedAt: new Date().toISOString(),
  };
  writeManifest(manifest);
  return manifest;
}

export function replaceAsarFile(source: string, asarPath: string, beforeReplace?: () => void): void {
  const temporary = `${asarPath}.${crypto.randomUUID()}.tmp`;
  try {
    fs.copyFileSync(source, temporary, fs.constants.COPYFILE_EXCL);
    const existing = fs.statSync(asarPath, { throwIfNoEntry: false });
    if (existing) fs.chmodSync(temporary, existing.mode);
    // Finish copying and checking the archive before asking a running app to exit.
    if (beforeReplace) {
      if (sha256File(temporary) !== sha256File(source)) throw new Error('待写入的补丁文件校验失败。');
      beforeReplace();
    }
    fs.renameSync(temporary, asarPath);
    uncache(asarPath);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

export function restoreBackup(targetAsarPath?: string, beforeReplace?: () => void): { restoredTo: string; backupPath: string } {
  const currentHash = targetAsarPath && fs.existsSync(targetAsarPath) ? sha256File(targetAsarPath) : undefined;
  const manifest = readManifest(targetAsarPath, currentHash);
  if (!manifest) {
    throw new Error('未找到补丁备份记录（manifest.json），无法执行还原。');
  }

  const asarPath = targetAsarPath || manifest.asarPath;
  const backupPath = storeOriginal(manifest.backupPath, manifest.appVersion, manifest.originalSha256);

  replaceAsarFile(backupPath, asarPath, beforeReplace);
  if (beforeReplace && sha256File(asarPath) !== manifest.originalSha256) throw new Error('还原后的文件校验失败。');
  writeManifest({
    ...manifest,
    backupPath,
    patchedSha256: undefined,
    patchedHtmlFiles: [],
    updatedAt: new Date().toISOString(),
  });

  return { restoredTo: asarPath, backupPath };
}
