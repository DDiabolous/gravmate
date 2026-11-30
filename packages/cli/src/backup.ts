import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { uncache } from '@electron/asar';
import { getHaBackupsDir, getHaManifestPath } from './paths.ts';

export interface BackupManifest {
  asarPath: string;
  appVersion: string;
  originalSha256: string;
  patchedSha256?: string;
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

export function readManifest(): BackupManifest | null {
  const manifestPath = getHaManifestPath();
  if (!fs.existsSync(manifestPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
  } catch {
    return null;
  }
}

export function writeManifest(manifest: BackupManifest): void {
  const manifestPath = getHaManifestPath();
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
}

export function ensureBackup(asarPath: string, appVersion: string): BackupManifest {
  const currentHash = sha256File(asarPath);
  const existing = readManifest();

  // If existing backup matches the same app and we already patched it, keep the original backup intact
  if (
    existing &&
    existing.asarPath === asarPath &&
    existing.patchedSha256 === currentHash &&
    fs.existsSync(existing.backupPath)
  ) {
    return existing;
  }

  const backupDir = path.join(getHaBackupsDir(), `${appVersion}-${currentHash.slice(0, 8)}`);
  fs.mkdirSync(backupDir, { recursive: true });
  const backupPath = path.join(backupDir, 'app.asar');

  if (!fs.existsSync(backupPath)) {
    fs.copyFileSync(asarPath, backupPath);
  }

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

export function restoreBackup(targetAsarPath?: string): { restoredTo: string; backupPath: string } {
  const manifest = readManifest();
  if (!manifest) {
    throw new Error('未找到补丁备份记录（manifest.json），无法执行还原。');
  }

  const asarPath = targetAsarPath || manifest.asarPath;
  if (!fs.existsSync(manifest.backupPath)) {
    throw new Error(`备份文件丢失: ${manifest.backupPath}`);
  }

  const backupHash = sha256File(manifest.backupPath);
  if (backupHash !== manifest.originalSha256) {
    throw new Error('备份文件 SHA-256 校验失败，已中止还原以保护应用完整性。');
  }

  fs.copyFileSync(manifest.backupPath, asarPath);
  uncache(asarPath);
  writeManifest({
    ...manifest,
    patchedSha256: undefined,
    patchedHtmlFiles: [],
    updatedAt: new Date().toISOString(),
  });

  return { restoredTo: asarPath, backupPath: manifest.backupPath };
}
