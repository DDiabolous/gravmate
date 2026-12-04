import os from 'node:os';
import path from 'node:path';

export function getGravMateHomeDir(): string {
  return process.env.GRAVMATE_HOME_DIR || path.join(os.homedir(), '.gravmate');
}

export function getHaDistDir(): string {
  return path.join(getGravMateHomeDir(), 'dist');
}

export function getHaRuntimePath(): string {
  return path.join(getHaDistDir(), 'runtime.js');
}

export function getHaBackupsDir(): string {
  return path.join(getGravMateHomeDir(), 'backups');
}

export function getHaManifestPath(): string {
  return path.join(getGravMateHomeDir(), 'manifest.json');
}

export function getLegacyManifestPath(): string {
  const homeDir = process.env.HA_HOME_DIR || path.join(os.homedir(), '.handsome-antigravity');
  return path.join(homeDir, 'manifest.json');
}
