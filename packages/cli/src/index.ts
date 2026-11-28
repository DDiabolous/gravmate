import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { applyPatch, getStatus, inspectApp, restorePatch, syncRuntime } from './patcher.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_RUNTIME_SOURCE = path.resolve(__dirname, '../../runtime/dist/runtime.js');

const program = new Command();

program
  .name('ha')
  .description('Handsome Antigravity — Antigravity 2.0 轻量中文界面补丁管理工具')
  .version('0.1.0');

program
  .command('inspect')
  .description('只读扫描 app.asar 内的 HTML 入口与 preload 脚本路径')
  .option('--app-path <path>', '手动指定 Antigravity.app 或 app.asar 路径')
  .action((opts: { appPath?: string }) => {
    try {
      const info = inspectApp({ appPath: opts.appPath });
      console.log('=== Antigravity ASAR 结构扫描 ===');
      console.log(`版本:     ${info.version}`);
      console.log(`顶层条目: ${info.topLevelEntries.join(', ')}`);
      console.log(`\nHTML 文件 (${info.htmlFiles.length}):`);
      for (const f of info.htmlFiles) console.log(`  - ${f}`);
      console.log(`\nPreload 候选 (${info.preloadCandidates.length}):`);
      for (const f of info.preloadCandidates) console.log(`  - ${f}`);
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('status')
  .description('查看 Antigravity 2.0 路径、版本与当前补丁状态')
  .option('--app-path <path>', '手动指定 Antigravity.app 或 app.asar 路径')
  .action((opts: { appPath?: string }) => {
    try {
      const s = getStatus({ appPath: opts.appPath });
      console.log('=== Handsome Antigravity 状态 ===');
      console.log(`应用路径:   ${s.appPath}`);
      console.log(`ASAR 路径:  ${s.asarPath}`);
      console.log(`应用版本:   ${s.version}`);
      console.log(`补丁状态:   ${s.isPatched ? '已应用' : '未应用'}`);
      console.log(`运行时同步: ${s.runtimeSynced ? `已就绪 (${s.runtimePath})` : '未同步'}`);
      console.log(`原始备份:   ${s.hasBackup ? s.backupPath : '无'}`);
      if (s.appUpdatedSincePatch) {
        console.log('提示: 检测到应用可能已更新，可重新执行 apply 以恢复中文补丁。');
      }
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('sync')
  .description('仅同步最新编译的中文运行时到 ~/.handsome-antigravity/dist/（无需重打 asar 补丁）')
  .option('--runtime <path>', '指定 runtime.js 路径', DEFAULT_RUNTIME_SOURCE)
  .action((opts: { runtime: string }) => {
    try {
      const dest = syncRuntime(opts.runtime);
      console.log(`已同步最新中文运行时到: ${dest}`);
      console.log('如果补丁使用内嵌运行时，请退出 Antigravity，重新执行 apply，再打开应用。');
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('apply')
  .description('备份原始 app.asar 并汉化界面、原生菜单和桌面弹窗')
  .option('--app-path <path>', '手动指定 Antigravity.app 或 app.asar 路径')
  .option('--runtime <path>', '指定 runtime.js 路径', DEFAULT_RUNTIME_SOURCE)
  .option('--locale <id>', '桌面菜单与弹窗语言：zh-CN / zh-TW / ja-JP / ko-KR', 'zh-CN')
  .action(async (opts: { appPath?: string; runtime: string; locale: string }) => {
    try {
      console.log('正在同步运行时并应用轻量补丁...');
      const res = await applyPatch({
        appPath: opts.appPath,
        runtimeSourcePath: opts.runtime,
        locale: opts.locale,
      });
      console.log('=== 补丁应用成功 ===');
      console.log(`目标版本:   ${res.version}`);
      console.log(`原始备份:   ${res.backupPath}`);
      console.log(`运行时文件: ${res.runtimePath}`);
      console.log(`补丁文件:   ${res.patchedFiles.join(', ')}`);
      console.log('\n提示: 可在「设置 → 外观」中随时切换简体中文 / 繁體中文 / English / 日本語 / 한국어。');
      console.log('窗口内语言即时切换；桌面菜单与弹窗由本次 --locale 决定，切换需重新 apply。');
      console.log('注意: macOS 修改 .app 内资源可能影响应用原有签名；如需还原，随时运行 ha restore。');
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('restore')
  .description('从校验通过的备份中一键无损还原原始 app.asar')
  .option('--app-path <path>', '手动指定 Antigravity.app 或 app.asar 路径')
  .action((opts: { appPath?: string }) => {
    try {
      const res = restorePatch({ appPath: opts.appPath });
      console.log('=== 已无损还原原始应用 ===');
      console.log(`还原目标: ${res.restoredTo}`);
      console.log(`使用备份: ${res.backupPath}`);
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program.parse();
