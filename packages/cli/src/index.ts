import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import cliPackage from '../package.json' with { type: 'json' };
import {
  getAutostartStatus,
  installAutostart,
  startWatchLoop,
  uninstallAutostart,
} from './autostart.ts';
import { listGravMatePets, syncCodexPetsToGravMate } from './codex-pet-sync.ts';
import { applyPatch, getStatus, inspectApp, restorePatch, syncRuntime } from './patcher.ts';
import { formatPayloadResult, runPayloadOperation } from './payload-commands.ts';
import { restartAntigravity } from './app-restart.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_RUNTIME_SOURCE = path.join(__dirname, 'runtime.js');
function defaultRuntimeSource(): string | undefined {
  if (fs.existsSync(path.resolve(__dirname, '../baseline/manifest.json'))) return undefined;
  return fs.existsSync(DEFAULT_RUNTIME_SOURCE) ? DEFAULT_RUNTIME_SOURCE : undefined;
}

const LOCALE_OPTION = '原生菜单与弹窗语言：en（保留原文） / zh-CN / zh-TW / ja-JP / ko-KR';

const program = new Command();

program
  .name('gravmate')
  .description('GravMate — Antigravity 2.0 多语言、视觉主题、互动宠物与本地用量增强伴侣')
  .version(cliPackage.version);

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
      console.log('=== GravMate 状态 ===');
      console.log(`应用路径:   ${s.appPath}`);
      console.log(`ASAR 路径:  ${s.asarPath}`);
      console.log(`应用版本:   ${s.version}`);
      console.log(`补丁状态:   ${s.isPatched ? '已应用' : '未应用'}`);
      console.log(`运行时同步: ${s.runtimeSynced ? `已就绪 (${s.runtimePath})` : '未同步'}`);
      console.log(`原始备份:   ${s.hasBackup ? s.backupPath : '无'}`);
      if (s.shellRulesUnmatched?.length) {
        console.log(`部分原生菜单或弹窗规则未匹配：${s.shellRulesUnmatched.join(', ')}`);
      }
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
  .description('仅同步最新编译的中文运行时到 ~/.gravmate/dist/（无需重打 asar 补丁）')
  .option('--runtime <path>', '指定 runtime.js 路径', DEFAULT_RUNTIME_SOURCE)
  .action((opts: { runtime: string }) => {
    try {
      const dest = syncRuntime(opts.runtime);
      console.log(`已同步最新中文运行时到: ${dest}`);
      console.log(`新版加载器可在开发时使用 GRAVMATE_DEV_RUNTIME_PATH=${dest} 启动 Antigravity。`);
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

program
  .command('apply')
  .description('备份原始 app.asar 并应用 GravMate 插件')
  .option('--app-path <path>', '手动指定 Antigravity.app 或 app.asar 路径')
  .option('--runtime <path>', '使用指定的本地 runtime.js（开发）')
  .option('--locale <id>', LOCALE_OPTION, 'en')
  .action(async (opts: { appPath?: string; runtime: string; locale: string }) => {
    try {
      console.log('正在同步运行时并应用轻量补丁...');
      const res = await applyPatch({
        appPath: opts.appPath,
        runtimeSourcePath: opts.runtime ?? defaultRuntimeSource(),
        locale: opts.locale,
      });
      console.log('=== 补丁应用成功 ===');
      console.log(`目标版本:   ${res.version}`);
      console.log(`原始备份:   ${res.backupPath}`);
      console.log(`运行时文件: ${res.runtimePath}`);
      console.log(`补丁文件:   ${res.patchedFiles.join(', ')}`);
      console.log('\n提示: 可在「设置 → 外观」中随时切换简体中文 / 繁體中文 / English / 日本語 / 한국어。');
      console.log('默认保留原生菜单与弹窗的原文。如需翻译，请重新执行 apply 并指定 --locale。');
      if (process.platform === 'darwin') {
        console.log('注意: macOS 修改 .app 内资源可能影响应用原有签名。');
      }
      const runFromSource = process.env.npm_package_name === 'gravmate-monorepo'
        && process.env.npm_lifecycle_event === 'gravmate';
      const restoreCommand = runFromSource ? 'npm run gravmate -- restore' : 'gravmate restore';
      console.log(`提示: 如需还原原始应用文件，请完全退出 Antigravity 后运行 ${restoreCommand}。`);
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

const payloadCommand = program.command('patch').description('管理功能与词典补丁');
for (const [operation, description] of [
  ['status', '查看本地补丁状态'],
  ['update', '检查并下载最新兼容补丁'],
  ['rollback', '切回上一可用补丁或离线基线'],
] as const) {
  payloadCommand.command(operation).description(description)
    .option('--app-path <path>', '指定 Antigravity 应用路径')
    .action(async ({ appPath }: { appPath?: string }) => {
      try {
        if (operation === 'status') {
          console.log(JSON.stringify(await runPayloadOperation('status', appPath), null, 2));
          return;
        }
        const result = await runPayloadOperation(operation, appPath);
        console.log(formatPayloadResult(result));
        if (!result.updated && !result.requiresRestart &&
            !['up-to-date', 'older-than-seen', 'no-rollback'].includes(result.reason ?? '')) process.exitCode = 1;
      } catch (error) {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
      }
    });
}

program
  .command('restart')
  .description('正常退出并重新打开 Antigravity，未运行时直接打开（支持 macOS / Windows / Linux）')
  .option('--app-path <path>', '手动指定 Antigravity 安装目录或 app.asar 路径')
  .action((opts: { appPath?: string }) => {
    try {
      const { restarted } = restartAntigravity(opts.appPath);
      console.log(restarted ? '已重启 Antigravity。' : '已打开 Antigravity。');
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

program
  .command('watch')
  .description('持续监听 Antigravity 更新并在应用退出后自动重新应用补丁')
  .option('--app-path <path>', '手动指定 Antigravity 安装目录或 app.asar 路径')
  .option('--runtime <path>', '使用指定的本地 runtime.js（开发）')
  .option('--locale <id>', LOCALE_OPTION)
  .action((opts: { appPath?: string; runtime: string; locale?: string }) => {
    console.log('GravMate 自动监听已启动（Ctrl+C 退出）...');
    const stop = startWatchLoop({
      appPath: opts.appPath,
      runtimeSourcePath: opts.runtime ?? defaultRuntimeSource(),
      locale: opts.locale,
    });
    const shutdown = () => {
      stop();
      process.exit(0);
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });

const autostartCmd = program
  .command('autostart')
  .description('管理开机自启的后台自动补丁恢复服务（支持 macOS / Windows / Linux）');

autostartCmd
  .command('install')
  .description('安装并立即启动后台自动恢复服务（客户端更新后自动重新应用补丁）')
  .option('--app-path <path>', '手动指定 Antigravity 安装目录或 app.asar 路径')
  .option('--runtime <path>', '使用指定的本地 runtime.js（开发）')
  .option('--locale <id>', LOCALE_OPTION)
  .action((opts: { appPath?: string; runtime: string; locale?: string }) => {
    try {
      const res = installAutostart({
        cliEntryPath: __filename,
        appPath: opts.appPath,
        runtimeSourcePath: opts.runtime ?? defaultRuntimeSource(),
        locale: opts.locale,
      });
      console.log('=== 后台自动恢复服务已安装并启动 ===');
      console.log(`平台:   ${res.platform}`);
      console.log(`配置:   ${res.target}`);
      console.log(`日志:   ${getAutostartStatus().logPath}`);
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

autostartCmd
  .command('uninstall')
  .description('停止并卸载后台自动恢复服务')
  .action(() => {
    try {
      const res = uninstallAutostart();
      console.log(res.removed ? '已停止并卸载后台自动恢复服务。' : '未检测到已安装的后台自动恢复服务。');
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

autostartCmd
  .command('status')
  .description('查看后台自动恢复服务状态')
  .action(() => {
    const s = getAutostartStatus();
    console.log('=== 后台自动恢复服务状态 ===');
    console.log(`平台:     ${s.platform}`);
    console.log(`状态:     ${s.installed ? '已启用' : '未启用'}`);
    console.log(`配置位置: ${s.target || '无'}`);
    console.log(`日志文件: ${s.logPath}`);
  });

const petCmd = program
  .command('pet')
  .description('管理与一键导入 Codex 宠物包（支持 ~/.codex/pets 与全局 npm 宠物包）');

petCmd
  .command('sync-codex')
  .description('一键扫描 ~/.codex/pets 与全局 npm 包并导入所有 Codex 宠物到 GravMate')
  .option('--from <dir>', '额外指定一个宠物目录一并扫描导入')
  .action((opts: { from?: string }) => {
    try {
      const res = syncCodexPetsToGravMate({
        extraDirs: opts.from ? [opts.from] : undefined,
      });
      if (res.imported.length > 0) {
        console.log(`已导入 ${res.imported.length} 个 Codex 宠物：`);
        for (const p of res.imported) {
          console.log(`  + ${p.displayName} (${p.id}) ← ${p.sourceDir}`);
        }
      }
      if (res.skipped.length > 0) {
        console.log(`已跳过 ${res.skipped.length} 个已存在的宠物：${res.skipped.map((p) => p.displayName).join(', ')}`);
      }
      if (res.totalFound === 0) {
        console.log('未在 ~/.codex/pets 或全局 npm 中发现任何 Codex 宠物。');
      }
    } catch (err) {
      console.error(`错误: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  });

petCmd
  .command('list')
  .description('列出已安装到 GravMate 的自定义宠物')
  .action(() => {
    const pets = listGravMatePets();
    if (pets.length === 0) {
      console.log('当前未安装自定义宠物（内置：Gemini）。可执行 `gravmate pet sync-codex` 一键导入 Codex 宠物。');
      return;
    }
    console.log(`已安装 ${pets.length} 个自定义宠物：`);
    for (const p of pets) {
      console.log(`  - ${p.displayName} (${p.id}) [${p.dir}]`);
    }
  });

program.parse();
