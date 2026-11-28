import os from 'node:os';
import path from 'node:path';

export function getHaHomeDir(): string {
  return process.env.HA_HOME_DIR || path.join(os.homedir(), '.handsome-antigravity');
}

export function getHaDistDir(): string {
  return path.join(getHaHomeDir(), 'dist');
}

export function getHaRuntimePath(): string {
  return path.join(getHaDistDir(), 'runtime.js');
}

export function getHaBackupsDir(): string {
  return path.join(getHaHomeDir(), 'backups');
}

export function getHaManifestPath(): string {
  return path.join(getHaHomeDir(), 'manifest.json');
}
