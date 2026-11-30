import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { readManifest } from '../../cli/src/backup.ts';
import { LAUNCHD_LABEL } from '../../cli/src/autostart.ts';
import { locateAntigravityApp } from '../../cli/src/locator.ts';
import { applyPatch, getStatus, restorePatch } from '../../cli/src/patcher.ts';

async function main() {
  const [operation, appPath] = process.argv.slice(2);
  if (operation !== 'status' && operation !== 'apply' && operation !== 'restore') {
    throw new Error('未知的补丁操作。');
  }

  const target = locateAntigravityApp(appPath);
  if (operation !== 'status') {
    const watcher = spawnSync('/bin/launchctl', ['print', `gui/${process.getuid?.()}/${LAUNCHD_LABEL}`]);
    if (watcher.status === 0) {
      throw new Error('CLI 的自动修复仍在运行。请先运行 handsome-antigravity autostart uninstall，再使用管理器修改补丁。');
    }
  }

  if (operation === 'apply') {
    const manifest = readManifest();
    await applyPatch({
      appPath: target.appPath,
      runtimeSourcePath: path.join(__dirname, 'runtime.js'),
      locale: manifest?.asarPath === target.asarPath ? manifest.locale || 'zh-CN' : 'zh-CN',
    });
  }

  if (operation === 'restore') {
    const current = getStatus({ appPath: target.appPath });
    if (!current.isPatched || !current.hasBackup) {
      throw new Error('当前版本没有可还原的补丁，已保留现有 app.asar。');
    }
    restorePatch({ appPath: target.appPath });
  }

  console.log(JSON.stringify(getStatus({ appPath: target.appPath })));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  const permissionDenied = /\b(?:EPERM|EACCES)\b/.test(message);
  console.log(JSON.stringify({
    error: permissionDenied
      ? `macOS 拒绝写入。请把管理器移到「应用程序」，再到「系统设置 → 隐私与安全性 → App 管理」允许它更新其他应用。\n\n${message.replace(/请先退出.*$/, '')}`
      : message,
  }));
  process.exitCode = 1;
});
