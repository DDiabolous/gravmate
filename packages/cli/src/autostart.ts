import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readManifest, sha256File } from './backup.ts';
import { locateAntigravityApp } from './locator.ts';
import { applyPatch } from './patcher.ts';
import { runPayloadOperation } from './payload-commands.ts';
import { getGravMateHomeDir } from './paths.ts';
import {
  getWindowsAutostartTarget,
  installWindowsAutostart,
  isWindowsProgramFilesPath,
  uninstallWindowsAutostart,
} from './windows-autostart.ts';
import {
  getWindowsAntigravityLaunchAgeSeconds,
  restartAntigravityOnWindows,
  stopAntigravityOnWindows,
} from './windows-restart.ts';

export const LAUNCHD_LABEL = 'com.gravmate.watch';
export const SYSTEMD_UNIT_NAME = 'gravmate-watch.service';
const LEGACY_LAUNCHD_LABEL = 'com.handsome-antigravity.watch';
const LEGACY_SYSTEMD_UNIT_NAME = 'handsome-antigravity-watch.service';

export interface AutoApplyOptions {
  appPath?: string;
  runtimeSourcePath?: string;
  locale?: string;
  forceWhenRunning?: boolean;
  /** On Windows, automatically stop -> patch -> reopen Antigravity when an upstream update is detected while running. */
  autoRestartWhenUpdated?: boolean;
}

export interface AutoApplyResult {
  status: 'up-to-date' | 'waiting-app-exit' | 'applied';
  asarPath: string;
  version: string;
}

export function getAutostartLogPath(): string {
  return path.join(getGravMateHomeDir(), 'autostart.log');
}

function appendLog(message: string): void {
  try {
    const logPath = getAutostartLogPath();
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`, 'utf8');
  } catch {
    // Ignore log write errors
  }
}

export function isAntigravityRunning(platform: NodeJS.Platform = process.platform): boolean {
  try {
    if (platform === 'darwin') {
      execFileSync('pgrep', ['-x', 'Antigravity'], { stdio: 'ignore' });
      return true;
    }
    if (platform === 'win32') {
      const out = execFileSync(
        'tasklist',
        ['/FI', 'IMAGENAME eq Antigravity.exe', '/NH'],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      );
      return /antigravity\.exe/i.test(out);
    }
    if (platform === 'linux') {
      execFileSync('pgrep', ['-xi', 'antigravity'], { stdio: 'ignore' });
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function checkAndAutoApply(options: AutoApplyOptions = {}): Promise<AutoApplyResult> {
  const loc = locateAntigravityApp(options.appPath);
  const currentSha256 = sha256File(loc.asarPath);
  const manifest = readManifest(loc.asarPath, currentSha256);

  if (manifest && manifest.asarPath === loc.asarPath && manifest.patchedSha256 === currentSha256) {
    return { status: 'up-to-date', asarPath: loc.asarPath, version: loc.version };
  }

  const appUpdatedSincePatch = Boolean(
    manifest &&
      manifest.asarPath === loc.asarPath &&
      manifest.patchedSha256 &&
      currentSha256 !== manifest.patchedSha256 &&
      currentSha256 !== manifest.originalSha256,
  );

  let stoppedForRestart = false;
  if (!options.forceWhenRunning && isAntigravityRunning()) {
    if (process.platform === 'win32' && options.autoRestartWhenUpdated && appUpdatedSincePatch) {
      appendLog(`检测到 Antigravity 已更新且正在运行，准备重启以自动恢复补丁 (version=${loc.version})`);
      const stopRes = stopAntigravityOnWindows(loc.appPath);
      stoppedForRestart = stopRes.stopped;
    } else if (process.platform === 'linux' && options.autoRestartWhenUpdated && appUpdatedSincePatch) {
      // On POSIX/Linux, replaceAsarFile uses atomic renameSync, so the running Electron
      // process keeps reading its old inode safely and the patch takes effect on next launch.
      appendLog(`检测到 Antigravity 已更新，Linux 下原子写入补丁（下次重启 Antigravity 生效，version=${loc.version}）`);
    } else {
      return { status: 'waiting-app-exit', asarPath: loc.asarPath, version: loc.version };
    }
  }

  const locale = options.locale || manifest?.locale || 'zh-CN';
  try {
    if (manifest?.loaderVersion && currentSha256 !== manifest.originalSha256) {
      try {
        await runPayloadOperation('update', loc.appPath);
      } catch {
        // Restore the loader from local files when the release service is unavailable.
      }
    }
    await applyPatch({
      appPath: options.appPath,
      runtimeSourcePath: options.runtimeSourcePath,
      locale,
    });
    appendLog(`自动重新应用补丁成功 (version=${loc.version}, locale=${locale}, asar=${loc.asarPath})`);
    return { status: 'applied', asarPath: loc.asarPath, version: loc.version };
  } finally {
    if (stoppedForRestart) {
      try {
        restartAntigravityOnWindows(loc.appPath);
      } catch (reopenErr) {
        appendLog(`自动恢复后重新启动 Antigravity 失败: ${(reopenErr as Error).message}`);
      }
    }
  }
}

export function startWatchLoop(
  options: AutoApplyOptions & { intervalMs?: number } = {},
): () => void {
  const intervalMs = options.intervalMs ?? 8_000;
  let running = false;
  let watchedAsar = '';
  let lastSeenAsarSha256 = '';
  let lastFailedAutoRestartSha256 = '';

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      let currentSha = '';
      try {
        const loc = locateAntigravityApp(options.appPath);
        currentSha = sha256File(loc.asarPath);
      } catch {
        // Let checkAndAutoApply report the error cleanly.
      }

      const changedLive = Boolean(lastSeenAsarSha256 && currentSha && currentSha !== lastSeenAsarSha256);
      const recentlyLaunchedOnWin =
        process.platform === 'win32' &&
        !changedLive &&
        (() => {
          const age = getWindowsAntigravityLaunchAgeSeconds(options.appPath);
          return age !== null && age < 90;
        })();

      const allowAutoRestart =
        Boolean(currentSha && currentSha !== lastFailedAutoRestartSha256) &&
        (changedLive || recentlyLaunchedOnWin);

      let res: AutoApplyResult;
      try {
        res = await checkAndAutoApply({
          ...options,
          autoRestartWhenUpdated: options.autoRestartWhenUpdated ?? allowAutoRestart,
        });
      } catch (err) {
        if (allowAutoRestart && currentSha) {
          lastFailedAutoRestartSha256 = currentSha;
        }
        throw err;
      }

      if (res.asarPath) {
        try {
          lastSeenAsarSha256 = sha256File(res.asarPath);
        } catch {
          if (currentSha) lastSeenAsarSha256 = currentSha;
        }
      }
      if (res.asarPath && res.asarPath !== watchedAsar) {
        if (watchedAsar) fs.unwatchFile(watchedAsar);
        watchedAsar = res.asarPath;
        fs.watchFile(watchedAsar, { interval: 2_000 }, () => {
          void tick();
        });
      }
    } catch (err) {
      appendLog(`自动检查失败: ${(err as Error).message}`);
    } finally {
      running = false;
    }
  };

  void tick();
  const timer = setInterval(() => {
    void tick();
  }, intervalMs);

  return () => {
    clearInterval(timer);
    if (watchedAsar) fs.unwatchFile(watchedAsar);
  };
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildMacLaunchAgentPlist(opts: {
  nodePath: string;
  cliEntryPath: string;
  locale?: string;
  appPath?: string;
  runtimeSourcePath?: string;
  logPath: string;
}): string {
  const args = [opts.nodePath, opts.cliEntryPath, 'watch'];
  if (opts.locale) args.push('--locale', opts.locale);
  if (opts.appPath) args.push('--app-path', opts.appPath);
  if (opts.runtimeSourcePath) args.push('--runtime', opts.runtimeSourcePath);

  const argXml = args.map((a) => `    <string>${xmlEscape(a)}</string>`).join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    '  <key>Label</key>',
    `  <string>${LAUNCHD_LABEL}</string>`,
    '  <key>ProgramArguments</key>',
    '  <array>',
    argXml,
    '  </array>',
    '  <key>RunAtLoad</key>',
    '  <true/>',
    '  <key>KeepAlive</key>',
    '  <true/>',
    '  <key>StandardOutPath</key>',
    `  <string>${xmlEscape(opts.logPath)}</string>`,
    '  <key>StandardErrorPath</key>',
    `  <string>${xmlEscape(opts.logPath)}</string>`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

export function buildLinuxSystemdUnit(opts: {
  nodePath: string;
  cliEntryPath: string;
  locale?: string;
  appPath?: string;
  runtimeSourcePath?: string;
}): string {
  const parts = [opts.nodePath, opts.cliEntryPath, 'watch'];
  if (opts.locale) parts.push('--locale', opts.locale);
  if (opts.appPath) parts.push('--app-path', opts.appPath);
  if (opts.runtimeSourcePath) parts.push('--runtime', opts.runtimeSourcePath);
  const execStart = parts.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ');

  return [
    '[Unit]',
    'Description=GravMate Auto-Reapply Watcher',
    'After=default.target',
    '',
    '[Service]',
    `ExecStart=${execStart}`,
    'Restart=always',
    'RestartSec=10',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

export function getMacLaunchAgentPath(homeDir: string = os.homedir(), label = LAUNCHD_LABEL): string {
  return path.join(homeDir, 'Library', 'LaunchAgents', `${label}.plist`);
}

export function getLinuxSystemdUnitPath(homeDir: string = os.homedir(), name = SYSTEMD_UNIT_NAME): string {
  return path.join(homeDir, '.config', 'systemd', 'user', name);
}

function commandSucceeded(file: string, args: string[]): boolean {
  try {
    execFileSync(file, args, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function macLaunchDomain(): string {
  return `gui/${process.getuid?.() ?? 501}`;
}

function macAgentIsLoaded(label: string): boolean {
  return commandSucceeded('launchctl', ['print', `${macLaunchDomain()}/${label}`]);
}

export function isMacAutostartRunning(): boolean {
  return [LAUNCHD_LABEL, LEGACY_LAUNCHD_LABEL].some(macAgentIsLoaded);
}

function removeMacAgent(label: string): boolean {
  const plist = getMacLaunchAgentPath(os.homedir(), label);
  const loaded = macAgentIsLoaded(label);
  const exists = fs.existsSync(plist);
  if (loaded && !commandSucceeded('launchctl', ['bootout', `${macLaunchDomain()}/${label}`])) {
    if (exists) commandSucceeded('launchctl', ['unload', '-w', plist]);
    if (macAgentIsLoaded(label)) throw new Error(`无法停止自动恢复服务: ${label}`);
  }
  if (exists) fs.rmSync(plist, { force: true });
  return loaded || exists;
}

function systemdUnitIsActive(name: string): boolean {
  return commandSucceeded('systemctl', ['--user', 'is-active', '--quiet', name]);
}

function removeLinuxUnit(name: string): boolean {
  const unit = getLinuxSystemdUnitPath(os.homedir(), name);
  const exists = fs.existsSync(unit);
  const active = systemdUnitIsActive(name);
  const enabled = commandSucceeded('systemctl', ['--user', 'is-enabled', '--quiet', name]);
  if (!exists && !active && !enabled) return false;

  if (exists || enabled) {
    execFileSync('systemctl', ['--user', 'disable', '--now', name], { stdio: 'ignore' });
  } else {
    execFileSync('systemctl', ['--user', 'stop', name], { stdio: 'ignore' });
  }
  if (exists) fs.rmSync(unit, { force: true });
  return true;
}

export function installAutostart(opts: {
  cliEntryPath: string;
  locale?: string;
  appPath?: string;
  runtimeSourcePath?: string;
}): { platform: NodeJS.Platform; target: string } {
  const locale = opts.locale;
  const nodePath = process.execPath;
  const logPath = getAutostartLogPath();
  fs.mkdirSync(path.dirname(logPath), { recursive: true });

  if (process.platform === 'darwin') {
    removeMacAgent(LEGACY_LAUNCHD_LABEL);
    removeMacAgent(LAUNCHD_LABEL);
    const plistPath = getMacLaunchAgentPath();
    fs.mkdirSync(path.dirname(plistPath), { recursive: true });
    const plist = buildMacLaunchAgentPlist({
      nodePath,
      cliEntryPath: opts.cliEntryPath,
      locale,
      appPath: opts.appPath,
      runtimeSourcePath: opts.runtimeSourcePath,
      logPath,
    });
    fs.writeFileSync(plistPath, plist, 'utf8');

    try {
      execFileSync('launchctl', ['bootstrap', macLaunchDomain(), plistPath], { stdio: 'ignore' });
    } catch {
      execFileSync('launchctl', ['load', '-w', plistPath], { stdio: 'ignore' });
    }
    return { platform: 'darwin', target: plistPath };
  }

  if (process.platform === 'win32') {
    const { asarPath } = locateAntigravityApp(opts.appPath);
    if (isWindowsProgramFilesPath(asarPath) || isWindowsProgramFilesPath(fs.realpathSync.native(asarPath))) {
      throw new Error('Windows 自动恢复以普通权限运行，无法更新 Program Files 中的 Antigravity。请以管理员身份手动应用补丁，或将 Antigravity 安装到当前用户可写的目录。');
    }
    const probePath = path.join(path.dirname(asarPath), `.gravmate-write-probe-${crypto.randomUUID()}.tmp`);
    try {
      fs.writeFileSync(probePath, '');
      fs.rmSync(probePath, { force: true });
    } catch (error) {
      try { fs.rmSync(probePath, { force: true }); } catch {}
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM') {
        throw new Error('Windows 自动恢复无法写入 Antigravity 安装目录。请检查写入权限，或以管理员身份手动应用补丁。');
      }
      throw error;
    }
    const target = installWindowsAutostart(nodePath, [
      opts.cliEntryPath,
      'watch',
      ...(locale ? ['--locale', locale] : []),
      ...(opts.appPath ? ['--app-path', opts.appPath] : []),
      ...(opts.runtimeSourcePath ? ['--runtime', opts.runtimeSourcePath] : []),
    ]);
    return { platform: 'win32', target };
  }

  if (process.platform === 'linux') {
    const { asarPath } = locateAntigravityApp(opts.appPath);
    const probePath = path.join(path.dirname(asarPath), `.gravmate-write-probe-${crypto.randomUUID()}.tmp`);
    try {
      fs.writeFileSync(probePath, '');
      fs.rmSync(probePath, { force: true });
    } catch (error) {
      try { fs.rmSync(probePath, { force: true }); } catch {}
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'EACCES' || code === 'EPERM') {
        throw new Error('Linux 自动恢复（systemd --user）以普通用户权限运行，无法写入当前 Antigravity 安装目录（如 /opt 或 /usr/share）。请使用 sudo 手动应用补丁，或将 Antigravity 安装到当前用户可写的目录。');
      }
      throw error;
    }
    removeLinuxUnit(LEGACY_SYSTEMD_UNIT_NAME);
    removeLinuxUnit(SYSTEMD_UNIT_NAME);
    const unitPath = getLinuxSystemdUnitPath();
    fs.mkdirSync(path.dirname(unitPath), { recursive: true });
    const unit = buildLinuxSystemdUnit({
      nodePath,
      cliEntryPath: opts.cliEntryPath,
      locale,
      appPath: opts.appPath,
      runtimeSourcePath: opts.runtimeSourcePath,
    });
    fs.writeFileSync(unitPath, unit, 'utf8');
    execFileSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' });
    execFileSync('systemctl', ['--user', 'enable', '--now', SYSTEMD_UNIT_NAME], { stdio: 'ignore' });
    return { platform: 'linux', target: unitPath };
  }

  throw new Error(`当前平台暂不支持自动后台监听安装: ${process.platform}`);
}

export function uninstallAutostart(): { platform: NodeJS.Platform; removed: boolean } {
  if (process.platform === 'darwin') {
    const removedLegacy = removeMacAgent(LEGACY_LAUNCHD_LABEL);
    const removedCurrent = removeMacAgent(LAUNCHD_LABEL);
    return { platform: 'darwin', removed: removedLegacy || removedCurrent };
  }

  if (process.platform === 'win32') {
    return { platform: 'win32', removed: uninstallWindowsAutostart() };
  }

  if (process.platform === 'linux') {
    const removedLegacy = removeLinuxUnit(LEGACY_SYSTEMD_UNIT_NAME);
    const removedCurrent = removeLinuxUnit(SYSTEMD_UNIT_NAME);
    if (removedLegacy || removedCurrent) commandSucceeded('systemctl', ['--user', 'daemon-reload']);
    return { platform: 'linux', removed: removedLegacy || removedCurrent };
  }

  return { platform: process.platform, removed: false };
}

export function getAutostartStatus(): {
  platform: NodeJS.Platform;
  installed: boolean;
  target: string;
  logPath: string;
} {
  const logPath = getAutostartLogPath();

  if (process.platform === 'darwin') {
    for (const label of [LAUNCHD_LABEL, LEGACY_LAUNCHD_LABEL]) {
      const target = getMacLaunchAgentPath(os.homedir(), label);
      if (fs.existsSync(target) || macAgentIsLoaded(label)) {
        return { platform: 'darwin', installed: true, target, logPath };
      }
    }
    return { platform: 'darwin', installed: false, target: getMacLaunchAgentPath(), logPath };
  }

  if (process.platform === 'win32') {
    const target = getWindowsAutostartTarget();
    return { platform: 'win32', installed: target !== undefined, target: target ?? '', logPath };
  }

  if (process.platform === 'linux') {
    for (const name of [SYSTEMD_UNIT_NAME, LEGACY_SYSTEMD_UNIT_NAME]) {
      const target = getLinuxSystemdUnitPath(os.homedir(), name);
      if (fs.existsSync(target) || systemdUnitIsActive(name)) {
        return { platform: 'linux', installed: true, target, logPath };
      }
    }
    return { platform: 'linux', installed: false, target: getLinuxSystemdUnitPath(), logPath };
  }

  return { platform: process.platform, installed: false, target: '', logPath };
}
