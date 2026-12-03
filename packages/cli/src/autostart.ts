import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readManifest, sha256File } from './backup.ts';
import { locateAntigravityApp } from './locator.ts';
import { applyPatch } from './patcher.ts';
import { getGravMateHomeDir } from './paths.ts';

export const LAUNCHD_LABEL = 'com.gravmate.watch';
export const WIN_TASK_NAME = 'GravMateWatch';
export const WIN_RUN_REG_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
export const WIN_RUN_VALUE_NAME = 'GravMateWatch';
export const SYSTEMD_UNIT_NAME = 'gravmate-watch.service';

export interface AutoApplyOptions {
  appPath?: string;
  runtimeSourcePath?: string;
  locale?: string;
  forceWhenRunning?: boolean;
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
      execFileSync('pgrep', ['-x', 'antigravity'], { stdio: 'ignore' });
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export async function checkAndAutoApply(options: AutoApplyOptions = {}): Promise<AutoApplyResult> {
  const loc = locateAntigravityApp(options.appPath);
  const manifest = readManifest();
  const currentSha256 = sha256File(loc.asarPath);

  if (manifest && manifest.asarPath === loc.asarPath && manifest.patchedSha256 === currentSha256) {
    return { status: 'up-to-date', asarPath: loc.asarPath, version: loc.version };
  }

  if (!options.forceWhenRunning && isAntigravityRunning()) {
    return { status: 'waiting-app-exit', asarPath: loc.asarPath, version: loc.version };
  }

  const locale = options.locale || manifest?.locale || 'zh-CN';
  await applyPatch({
    appPath: options.appPath,
    runtimeSourcePath: options.runtimeSourcePath,
    locale,
  });
  appendLog(`自动重新应用补丁成功 (version=${loc.version}, locale=${locale}, asar=${loc.asarPath})`);
  return { status: 'applied', asarPath: loc.asarPath, version: loc.version };
}

export function startWatchLoop(
  options: AutoApplyOptions & { intervalMs?: number } = {},
): () => void {
  const intervalMs = options.intervalMs ?? 15_000;
  let running = false;
  let watchedAsar = '';

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const res = await checkAndAutoApply(options);
      if (res.asarPath && res.asarPath !== watchedAsar) {
        if (watchedAsar) fs.unwatchFile(watchedAsar);
        watchedAsar = res.asarPath;
        fs.watchFile(watchedAsar, { interval: 5_000 }, () => {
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
  locale: string;
  appPath?: string;
  runtimeSourcePath?: string;
  logPath: string;
}): string {
  const args = [opts.nodePath, opts.cliEntryPath, 'watch', '--locale', opts.locale];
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
  locale: string;
  appPath?: string;
  runtimeSourcePath?: string;
}): string {
  const parts = [opts.nodePath, opts.cliEntryPath, 'watch', '--locale', opts.locale];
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

export function getMacLaunchAgentPath(homeDir: string = os.homedir()): string {
  return path.join(homeDir, 'Library', 'LaunchAgents', `${LAUNCHD_LABEL}.plist`);
}

export function getLinuxSystemdUnitPath(homeDir: string = os.homedir()): string {
  return path.join(homeDir, '.config', 'systemd', 'user', SYSTEMD_UNIT_NAME);
}

export function getWindowsAutostartVbsPath(): string {
  return path.join(getGravMateHomeDir(), 'autostart-watch.vbs');
}

function vbsQuote(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export function buildWindowsAutostartVbs(opts: {
  nodePath: string;
  cliEntryPath: string;
  locale: string;
  appPath?: string;
  runtimeSourcePath?: string;
}): string {
  const parts = [
    `"${opts.nodePath}"`,
    `"${opts.cliEntryPath}"`,
    'watch',
    '--locale',
    opts.locale,
    ...(opts.appPath ? ['--app-path', `"${opts.appPath}"`] : []),
    ...(opts.runtimeSourcePath ? ['--runtime', `"${opts.runtimeSourcePath}"`] : []),
  ];
  const cmdLine = parts.join(' ');
  return [
    'Set sh = CreateObject("WScript.Shell")',
    `sh.Run ${vbsQuote(cmdLine)}, 0, False`,
    '',
  ].join('\r\n');
}

export function installAutostart(opts: {
  cliEntryPath: string;
  locale?: string;
  appPath?: string;
  runtimeSourcePath?: string;
}): { platform: NodeJS.Platform; target: string } {
  const locale = opts.locale || readManifest()?.locale || 'zh-CN';
  const nodePath = process.execPath;
  const logPath = getAutostartLogPath();
  fs.mkdirSync(path.dirname(logPath), { recursive: true });

  if (process.platform === 'darwin') {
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

    const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
    try {
      execFileSync('launchctl', ['bootout', `gui/${uid}`, plistPath], { stdio: 'ignore' });
    } catch {
      // Ignore if not currently loaded
    }
    try {
      execFileSync('launchctl', ['bootstrap', `gui/${uid}`, plistPath], { stdio: 'ignore' });
    } catch {
      execFileSync('launchctl', ['load', '-w', plistPath], { stdio: 'ignore' });
    }
    return { platform: 'darwin', target: plistPath };
  }

  if (process.platform === 'win32') {
    const vbsPath = getWindowsAutostartVbsPath();
    fs.mkdirSync(path.dirname(vbsPath), { recursive: true });
    const vbs = buildWindowsAutostartVbs({
      nodePath,
      cliEntryPath: opts.cliEntryPath,
      locale,
      appPath: opts.appPath,
      runtimeSourcePath: opts.runtimeSourcePath,
    });
    fs.writeFileSync(vbsPath, vbs, 'utf8');

    const regValue = `wscript.exe //B "${vbsPath}"`;
    execFileSync(
      'reg',
      ['add', WIN_RUN_REG_KEY, '/v', WIN_RUN_VALUE_NAME, '/t', 'REG_SZ', '/d', regValue, '/f'],
      { stdio: 'ignore' },
    );

    // Launch the watcher immediately in the background (no console window)
    try {
      const watchArgs = [
        opts.cliEntryPath,
        'watch',
        '--locale',
        locale,
        ...(opts.appPath ? ['--app-path', opts.appPath] : []),
        ...(opts.runtimeSourcePath ? ['--runtime', opts.runtimeSourcePath] : []),
      ];
      const child = spawn(nodePath, watchArgs, {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      });
      child.unref();
    } catch {
      // Watcher will still launch automatically on next logon
    }

    return { platform: 'win32', target: `${WIN_RUN_REG_KEY}\\${WIN_RUN_VALUE_NAME}` };
  }

  if (process.platform === 'linux') {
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
    const plistPath = getMacLaunchAgentPath();
    const uid = typeof process.getuid === 'function' ? process.getuid() : 501;
    try {
      execFileSync('launchctl', ['bootout', `gui/${uid}`, plistPath], { stdio: 'ignore' });
    } catch {
      try {
        execFileSync('launchctl', ['unload', '-w', plistPath], { stdio: 'ignore' });
      } catch {
        // Ignore if not loaded
      }
    }
    const existed = fs.existsSync(plistPath);
    fs.rmSync(plistPath, { force: true });
    return { platform: 'darwin', removed: existed };
  }

  if (process.platform === 'win32') {
    let removed = false;
    try {
      execFileSync('reg', ['delete', WIN_RUN_REG_KEY, '/v', WIN_RUN_VALUE_NAME, '/f'], {
        stdio: 'ignore',
      });
      removed = true;
    } catch {
      // Ignore if registry value does not exist
    }
    const vbsPath = getWindowsAutostartVbsPath();
    if (fs.existsSync(vbsPath)) {
      fs.rmSync(vbsPath, { force: true });
      removed = true;
    }
    // Also clean up any legacy scheduled task from earlier versions
    try {
      execFileSync('schtasks', ['/End', '/TN', WIN_TASK_NAME], { stdio: 'ignore' });
    } catch {
      // Ignore
    }
    try {
      execFileSync('schtasks', ['/Delete', '/TN', WIN_TASK_NAME, '/F'], { stdio: 'ignore' });
      removed = true;
    } catch {
      // Ignore
    }
    return { platform: 'win32', removed };
  }

  if (process.platform === 'linux') {
    const unitPath = getLinuxSystemdUnitPath();
    try {
      execFileSync('systemctl', ['--user', 'disable', '--now', SYSTEMD_UNIT_NAME], {
        stdio: 'ignore',
      });
    } catch {
      // Ignore if not enabled
    }
    const existed = fs.existsSync(unitPath);
    fs.rmSync(unitPath, { force: true });
    try {
      execFileSync('systemctl', ['--user', 'daemon-reload'], { stdio: 'ignore' });
    } catch {
      // Ignore
    }
    return { platform: 'linux', removed: existed };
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
    const target = getMacLaunchAgentPath();
    return { platform: 'darwin', installed: fs.existsSync(target), target, logPath };
  }

  if (process.platform === 'win32') {
    let installed = false;
    try {
      execFileSync('reg', ['query', WIN_RUN_REG_KEY, '/v', WIN_RUN_VALUE_NAME], {
        stdio: 'ignore',
      });
      installed = true;
    } catch {
      try {
        execFileSync('schtasks', ['/Query', '/TN', WIN_TASK_NAME], { stdio: 'ignore' });
        installed = true;
      } catch {
        installed = false;
      }
    }
    return {
      platform: 'win32',
      installed,
      target: `${WIN_RUN_REG_KEY}\\${WIN_RUN_VALUE_NAME}`,
      logPath,
    };
  }

  if (process.platform === 'linux') {
    const target = getLinuxSystemdUnitPath();
    return { platform: 'linux', installed: fs.existsSync(target), target, logPath };
  }

  return { platform: process.platform, installed: false, target: '', logPath };
}
