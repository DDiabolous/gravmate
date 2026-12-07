import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { locateAntigravityApp } from './locator.ts';
import { restartAntigravityOnWindows } from './windows-restart.ts';

function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

export function parseMacPsPids(psOutput: string, appBundlePath: string): number[] {
  const prefix = path.join(appBundlePath, 'Contents', 'MacOS') + '/';
  const pids: number[] = [];
  for (const rawLine of psOutput.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = /^(\d+)\s+(.+)$/.exec(line);
    if (!match || !match[1] || !match[2]) continue;
    const pid = Number(match[1]);
    const comm = match[2].trim();
    if (Number.isInteger(pid) && pid > 0 && comm.startsWith(prefix)) {
      pids.push(pid);
    }
  }
  return pids;
}

function findMacAppPids(resolvedAppPath: string): number[] {
  try {
    const output = execFileSync('ps', ['-axo', 'pid=,comm='], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return parseMacPsPids(output, resolvedAppPath);
  } catch {
    return [];
  }
}

export function restartAntigravityOnMac(appPath?: string): { restarted: boolean } {
  const { appPath: locatedApp } = locateAntigravityApp(appPath);
  if (!fs.existsSync(locatedApp)) {
    throw new Error(`找不到 Antigravity 应用：${locatedApp}`);
  }
  const resolvedApp = fs.realpathSync(locatedApp);
  const wasRunning = findMacAppPids(resolvedApp).length > 0;

  if (wasRunning) {
    try {
      execFileSync(
        'osascript',
        ['-e', 'on run argv\n  tell application (item 1 of argv) to quit\nend run', resolvedApp],
        { stdio: ['ignore', 'ignore', 'pipe'], timeout: 15_000 },
      );
    } catch {
      // Fall back to SIGTERM on main app processes if AppleScript quit was declined or unavailable
      for (const pid of findMacAppPids(resolvedApp)) {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // already exited
        }
      }
    }

    const deadline = Date.now() + 20_000;
    while (findMacAppPids(resolvedApp).length > 0) {
      if (Date.now() >= deadline) {
        throw new Error('等待 Antigravity 退出超时。请保存工作并退出应用后重试。');
      }
      sleepMs(250);
    }

    // Give Electron helper processes and SingletonLock a brief moment to finish tearing down.
    sleepMs(800);
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    execFileSync('open', ['-a', resolvedApp], { stdio: ['ignore', 'ignore', 'pipe'], timeout: 15_000 });
    sleepMs(1000);
    if (findMacAppPids(resolvedApp).length > 0) {
      return { restarted: wasRunning };
    }
  }

  throw new Error('未检测到 Antigravity 启动。请检查安装目录，或手动打开应用。');
}

export function resolveLinuxExecutable(asarPath: string): string {
  const appDir = path.resolve(path.dirname(asarPath), '..');
  for (const name of ['antigravity', 'Antigravity']) {
    const candidate = path.join(appDir, name);
    if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) {
      return fs.realpathSync(candidate);
    }
  }
  throw new Error(`在安装目录中找不到 Antigravity 可执行文件：${appDir}`);
}

function findLinuxExePids(resolvedExe: string): number[] {
  const pids: number[] = [];
  let entries: string[];
  try {
    entries = fs.readdirSync('/proc');
  } catch {
    return pids;
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue;
    const pid = Number(entry);
    if (pid === process.pid) continue;
    try {
      const target = fs.readlinkSync(`/proc/${entry}/exe`);
      if (target === resolvedExe || target === `${resolvedExe} (deleted)`) {
        pids.push(pid);
      }
    } catch {
      // ignore processes owned by other users or already exited
    }
  }
  return pids;
}

export function restartAntigravityOnLinux(appPath?: string): { restarted: boolean } {
  const { asarPath } = locateAntigravityApp(appPath);
  const resolvedExe = resolveLinuxExecutable(asarPath);
  const running = findLinuxExePids(resolvedExe);
  const wasRunning = running.length > 0;

  if (wasRunning) {
    for (const pid of running) {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // already exited
      }
    }
    const deadline = Date.now() + 15_000;
    while (findLinuxExePids(resolvedExe).length > 0) {
      if (Date.now() >= deadline) {
        throw new Error('等待 Antigravity 退出超时。请保存工作并退出应用后重试。');
      }
      sleepMs(250);
    }
    sleepMs(500);
  }

  const child = spawn(resolvedExe, [], {
    cwd: path.dirname(resolvedExe),
    detached: true,
    stdio: 'ignore',
  });
  child.unref();

  const startDeadline = Date.now() + 8_000;
  while (Date.now() < startDeadline) {
    if (findLinuxExePids(resolvedExe).length > 0) {
      return { restarted: wasRunning };
    }
    sleepMs(250);
  }

  return { restarted: wasRunning };
}

export function restartAntigravity(appPath?: string): { restarted: boolean } {
  if (process.platform === 'win32') {
    return restartAntigravityOnWindows(appPath);
  }
  if (process.platform === 'darwin') {
    return restartAntigravityOnMac(appPath);
  }
  if (process.platform === 'linux') {
    return restartAntigravityOnLinux(appPath);
  }
  throw new Error(`当前系统 (${process.platform}) 暂不支持自动重启 Antigravity。`);
}
