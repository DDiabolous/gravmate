import { sha256File } from './backup.ts';
import type { AppLocation } from './locator.ts';
import { reopenAntigravityOnWindows, stopAntigravityOnWindows } from './windows-restart.ts';
import { checkPatchDirectory } from './write-check.ts';

const lifecycle = {
  check: checkPatchDirectory,
  hash: sha256File,
  stop: stopAntigravityOnWindows,
  reopen: reopenAntigravityOnWindows,
};

// The callback runs inside the installation lock, after the replacement is staged.
// A fresh instance launched by the user must never be restarted by recovery.
export async function withWindowsPatch<T>(
  target: AppLocation,
  operation: 'apply' | 'restore',
  run: (beforeReplace: () => void) => Promise<T> | T,
  io = lifecycle,
): Promise<T> {
  io.check(target.asarPath);
  const original = io.hash(target.asarPath);
  let stopped = false;
  let result: T;
  try {
    result = await run(() => {
      if (io.hash(target.asarPath) !== original) throw new Error('Antigravity 已更新，请重新检查后再试。');
      stopped = io.stop(target.appPath).stopped;
      if (io.hash(target.asarPath) !== original) throw new Error('Antigravity 在退出时已更新，请重新检查后再试。');
    });
  } catch (error) {
    if (stopped) {
      try {
        if (io.hash(target.asarPath) === original) io.reopen(target.appPath);
      } catch {
        throw new Error(`${error instanceof Error ? error.message : error}\n无法恢复运行状态，请手动打开 Antigravity。`);
      }
    }
    throw error;
  }
  if (stopped && operation === 'apply') {
    try {
      io.reopen(target.appPath);
    } catch {
      throw new Error('补丁已安装，但未能重新打开 Antigravity，请手动打开。');
    }
  }
  return result;
}
