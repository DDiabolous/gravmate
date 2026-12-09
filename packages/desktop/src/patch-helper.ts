import path from 'node:path';
import desktopPackage from '../../../package.json' with { type: 'json' };
import { readManifest } from '../../cli/src/backup.ts';
import {
  getAutostartStatus,
  installAutostart,
  isMacAutostartRunning,
  uninstallAutostart,
} from '../../cli/src/autostart.ts';
import { locateAntigravityApp } from '../../cli/src/locator.ts';
import { applyPatch, getStatus, restorePatch } from '../../cli/src/patcher.ts';
import { restartAntigravityOnWindows, stopAntigravityOnWindows } from '../../cli/src/windows-restart.ts';
import { formatPayloadResult, runPayloadOperation } from '../../cli/src/payload-commands.ts';
import { checkForDesktopUpdate } from './updates.ts';

async function main() {
  const [operation, appPath, extraArg] = process.argv.slice(2);
  if (operation === 'version') {
    console.log(JSON.stringify({ version: desktopPackage.version }));
    return;
  }
  if (operation === 'check-update') {
    console.log(JSON.stringify(await checkForDesktopUpdate(desktopPackage.version)));
    return;
  }
  if (operation === 'patch-update' || operation === 'patch-rollback') {
    const result = await runPayloadOperation(operation === 'patch-update' ? 'update' : 'rollback', appPath);
    console.log(JSON.stringify({ ...result, message: formatPayloadResult(result) }));
    return;
  }
  if (operation === 'restart') {
    const result = restartAntigravityOnWindows(appPath || undefined);
    console.log(JSON.stringify({ ok: true, ...result }));
    return;
  }
  const validOps = new Set([
    'status',
    'apply',
    'restore',
    'autostart-status',
    'autostart-install',
    'autostart-uninstall',
  ]);
  if (!operation || !validOps.has(operation)) {
    throw new Error('未知的补丁操作。');
  }

  if (operation === 'autostart-status') {
    console.log(JSON.stringify(getAutostartStatus()));
    return;
  }

  if (operation === 'autostart-install') {
    const cliEntry = extraArg || path.join(__dirname, 'cli.mjs');
    const result = installAutostart({
      appPath: appPath || undefined,
      cliEntryPath: cliEntry,
      runtimeSourcePath: path.join(__dirname, 'baseline', 'runtime.js'),
    });
    console.log(JSON.stringify(result));
    return;
  }

  if (operation === 'autostart-uninstall') {
    console.log(JSON.stringify(uninstallAutostart()));
    return;
  }

  const target = locateAntigravityApp(appPath || undefined);
  if (operation !== 'status' && process.platform === 'darwin' && isMacAutostartRunning()) {
    throw new Error('CLI 的自动修复仍在运行。请先运行 gravmate autostart uninstall，再使用管理器修改补丁。');
  }

  if (operation === 'apply') {
    const manifest = readManifest(target.asarPath);
    if (manifest?.loaderVersion && getStatus({ appPath: target.appPath }).appUpdatedSincePatch) {
      try {
        await runPayloadOperation('update', target.appPath);
      } catch {
        // Reapply using the cached payload or signed baseline while offline.
      }
    }
    const stoppedOnWin = process.platform === 'win32' && stopAntigravityOnWindows(target.appPath).stopped;
    await applyPatch({
      appPath: target.appPath,
      runtimeSourcePath: path.join(__dirname, 'baseline', 'runtime.js'),
      locale: manifest?.locale || 'zh-CN',
      patchVersion: desktopPackage.version,
    });
    if (stoppedOnWin) {
      try {
        restartAntigravityOnWindows(target.appPath);
      } catch {
        // Patch succeeded; user can reopen Antigravity manually if auto-relaunch fails.
      }
    }
  }

  if (operation === 'restore') {
    const current = getStatus({ appPath: target.appPath });
    if (!current.isPatched || !current.hasBackup) {
      throw new Error('当前版本没有可还原的补丁，已保留现有 app.asar。');
    }
    if (process.platform === 'win32') {
      stopAntigravityOnWindows(target.appPath);
    }
    restorePatch({ appPath: target.appPath });
  }

  console.log(
    JSON.stringify({
      ...getStatus({ appPath: target.appPath }),

    }),
  );
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const permissionDenied = /\b(?:EPERM|EACCES)\b/i.test(message);
  const fileBusy = /\b(?:EBUSY|ETXTBSY)\b/i.test(message) || message.includes('文件正在被 Antigravity 占用');
  let friendly = message;
  if (process.platform === 'darwin') {
    if (permissionDenied && message.startsWith('无权写入 ')) {
      const action = process.argv[2] === 'restore' ? '卸载' : '安装';
      friendly = `补丁${action}失败。请在「系统设置 → 隐私与安全 → App 管理」允许 GravMate 后重试。`;
    } else if (fileBusy) {
      friendly = 'Antigravity 安装文件仍被占用。请完全退出 Antigravity 后重试。';
    }
  } else if (permissionDenied || fileBusy) {
    if (process.platform === 'win32') {
      friendly = `Windows 拒绝写入或文件被占用。请先完全退出 Antigravity，然后右键「以管理员身份运行」本程序。\n\n${message}`;
    } else {
      friendly = `无权写入 Antigravity 安装目录。请先退出 Antigravity，并使用具备写入权限的用户（或 sudo）重新执行。\n\n${message}`;
    }
  }
  console.log(JSON.stringify({ error: friendly, detail: friendly !== message ? message : undefined }));
  process.exitCode = 1;
});
