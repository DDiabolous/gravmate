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

/** Root of the cloud-updatable payload store: baseline/, versions/<v>/, state.json */
export function getPayloadDir(): string {
  return path.join(getGravMateHomeDir(), 'payload');
}

export function getPayloadBaselineDir(): string {
  return path.join(getPayloadDir(), 'baseline');
}

export function getPayloadStatePath(): string {
  return path.join(getPayloadDir(), 'state.json');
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
