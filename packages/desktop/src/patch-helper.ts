import path from 'node:path';
import { checkPatchDirectory } from '../../cli/src/write-check.ts';
import { withWindowsPatch } from '../../cli/src/windows-patch.ts';
import { macWriteIssue } from './mac-write-check.ts';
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
import { restartAntigravityOnWindows } from '../../cli/src/windows-restart.ts';
import { formatPayloadProgress, formatPayloadResult, runPayloadOperation } from '../../cli/src/payload-commands.ts';
import { checkForDesktopUpdate } from './updates.ts';

async function main() {
  const rawArgs = process.argv.slice(2);
  const emitProgress = rawArgs.includes('--progress') || process.env.GRAVMATE_PROGRESS === '1';
  const [operation, rawAppPath, extraArg] = rawArgs.filter((arg) => arg !== '--progress');
  const appPath = rawAppPath || undefined;
  if (operation === 'version') {
    console.log(JSON.stringify({ version: desktopPackage.version }));
    return;
  }
  if (operation === 'check-update') {
    console.log(JSON.stringify(await checkForDesktopUpdate(desktopPackage.version)));
    return;
  }
  if (operation === 'patch-update' || operation === 'patch-rollback') {
    const result = await runPayloadOperation(
      operation === 'patch-update' ? 'update' : 'rollback',
      appPath,
      operation === 'patch-update' && emitProgress
        ? (ev) => {
            process.stderr.write(`GRAVMATE_PROGRESS:${formatPayloadProgress(ev)}\n`);
          }
        : undefined,
    );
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
    'check-write',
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

  if (operation === 'check-write') {
    if (process.platform !== 'darwin') throw new Error('仅支持 macOS。');
    checkPatchDirectory(target.asarPath);
    console.log(JSON.stringify({ writable: true }));
    return;
  }

  if (operation === 'apply') {
    const install = async (beforeReplace?: () => void) => {
      const manifest = readManifest(target.asarPath);
      if (manifest?.loaderVersion && getStatus({ appPath: target.appPath }).appUpdatedSincePatch) {
        try {
          await runPayloadOperation('update', target.appPath);
        } catch {
          // Reapply using the cached payload or signed baseline while offline.
        }
      }
      await applyPatch({
        appPath: target.appPath,
        runtimeSourcePath: path.join(__dirname, 'baseline', 'runtime.js'),
        locale: manifest?.locale || 'zh-CN',
        patchVersion: desktopPackage.version,
        beforeReplace,
      });
    };
    if (process.platform === 'win32') await withWindowsPatch(target, 'apply', install);
    else await install();
  }

  if (operation === 'restore') {
    const current = getStatus({ appPath: target.appPath });
    if (!current.isPatched || !current.hasBackup) {
      throw new Error('当前版本没有可还原的补丁，已保留现有 app.asar。');
    }
    if (process.platform === 'win32') {
      await withWindowsPatch(target, 'restore', (beforeReplace) => {
        const auto = getAutostartStatus().installed;
        restorePatch({
          appPath: target.appPath,
          beforeReplace,
          afterRestore() {
            if (!auto) return;
            try {
              uninstallAutostart();
              if (getAutostartStatus().installed) throw new Error('自动恢复仍在运行。');
            } catch (error) {
              throw new Error('已还原原版，但未能关闭自动恢复，请手动关闭。' + String(error));
            }
          },
        });
      });
    } else {
      restorePatch({ appPath: target.appPath });
    }
  }

  console.log(JSON.stringify(getStatus({ appPath: target.appPath })));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const permissionDenied = /\b(?:EPERM|EACCES)\b/i.test(message);
  const fileBusy = /\b(?:EBUSY|ETXTBSY)\b/i.test(message) || message.includes('文件正在被 Antigravity 占用');
  let friendly = message;
  let needsAppManagement: boolean | undefined;
  let needsAdministrator: boolean | undefined;
  if (process.platform === 'darwin') {
    const issue = macWriteIssue(message);
    const targetWrite = process.argv[2] === 'check-write' ||
      (['apply', 'restore'].includes(process.argv[2] ?? '') &&
        (message.startsWith('无权写入 ') || message.includes('.app/Contents/')));
    if (issue && targetWrite) {
      friendly = issue.error;
      needsAppManagement = issue.needsAppManagement;
    } else if (fileBusy) {
      friendly = 'Antigravity 安装文件仍被占用。请完全退出 Antigravity 后重试。';
    }
  } else if (permissionDenied || fileBusy) {
    if (process.platform === 'win32') {
      needsAdministrator = !fileBusy && permissionDenied && ['apply', 'restore'].includes(process.argv[2] ?? '')
        && (message.startsWith('无权写入 ') || /[\\/]resources[\\/]app\.asar/i.test(message));
      if (fileBusy) friendly = '安装文件正被占用，请完全退出 Antigravity 后重试。';
      else if (needsAdministrator) friendly = '无法写入 Antigravity 安装目录，请检查目录权限或以管理员身份重试。';
    } else {
      friendly = `无权写入 Antigravity 安装目录。请先退出 Antigravity，并使用具备写入权限的用户（或 sudo）重新执行。\n\n${message}`;
    }
  }
  console.log(JSON.stringify({ error: friendly, needsAppManagement, needsAdministrator, detail: friendly !== message ? message : undefined }));
  process.exitCode = 1;
});
