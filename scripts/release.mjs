#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { fileURLToPath } from 'node:url';
import {
  buildCommitMessageFromChangelog,
  buildReleaseNotesFromChangelog,
  readChangelogSection,
} from './read-changelog.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
};

function readRootVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  return String(pkg.version || '').trim();
}

function capture(cmd, args) {
  try {
    return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function run(cmd, args, { dryRun = false, label = '' } = {}) {
  const display = `${cmd} ${args.join(' ')}`;
  if (label) {
    console.log(`\n${C.cyan}${C.bold}▶ ${label}${C.reset}`);
  }
  console.log(`${C.dim}$ ${display}${C.reset}`);
  if (dryRun) return;
  execFileSync(cmd, args, { cwd: ROOT, stdio: 'inherit' });
}

async function askYesNo(rl, question, defaultYes) {
  const hint = defaultYes ? 'Y/n' : 'y/N';
  while (true) {
    const raw = (await rl.question(`${question} [${hint}]: `)).trim().toLowerCase();
    if (!raw) return defaultYes;
    if (raw === 'y' || raw === 'yes') return true;
    if (raw === 'n' || raw === 'no') return false;
    console.log(`${C.yellow}请输入 y 或 n。${C.reset}`);
  }
}

async function askText(rl, question, defaultValue = '') {
  const suffix = defaultValue ? ` ${C.dim}(默认: ${defaultValue})${C.reset}` : '';
  const raw = (await rl.question(`${question}${suffix}: `)).trim();
  return raw || defaultValue;
}

function buildDefaultReleaseNotes(version, prevTag) {
  const range = prevTag ? `${prevTag}..HEAD` : 'HEAD~10..HEAD';
  const rawLog = capture('git', ['log', range, '--pretty=format:- %s', '--no-merges']) || '';
  const commits = rawLog
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('- chore: release'));

  const dmgArm64 = `GravMate-${version}-macOS-arm64.dmg`;
  const dmgX64 = `GravMate-${version}-macOS-x64.dmg`;
  const exe = `GravMate-${version}-Windows-x64-Setup.exe`;
  const linuxTar = `GravMate-${version}-Linux-x64.tar.gz`;

  const lines = [
    `## GravMate v${version}`,
    '',
    '### 安装包',
    `- **macOS (Apple Silicon, macOS 13+)**：下载 \`${dmgArm64}\`，拖入「应用程序」。`,
    `- **macOS (Intel x64, macOS 13+)**：下载 \`${dmgX64}\`，拖入「应用程序」。`,
    `- **Windows (x64)**：运行 \`${exe}\` 完成安装。`,
    `- **Linux (x64)**：解压 \`${linuxTar}\`，运行 \`./gravmate.sh\`。`,
    `- **CLI (npm)**：\`npm i -g gravmate@${version}\``,
  ];

  if (commits.length > 0) {
    lines.push('', '### 变更内容', ...commits);
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const localesOnly = args.includes('--locales-only');

  if (args.includes('-h') || args.includes('--help')) {
    console.log(
      [
        'GravMate 交互式发版脚本',
        '',
        '用法:',
        '  npm run release',
        '  npm run release -- --dry-run       # 演练模式，只打印命令不实际修改/发布',
        '  npm run release -- --locales-only  # 仅更新远程词典包 (locales-dist)',
      ].join('\n'),
    );
    return;
  }

  if (localesOnly) {
    console.log(`\n${C.bold}${C.cyan}=== 更新远程词典包 ===${C.reset}${dryRun ? ` ${C.yellow}[DRY-RUN]${C.reset}` : ''}`);
    run('npm', ['run', 'build:locales'], { dryRun, label: '更新远程词典包 (locales-dist)' });
    console.log(`\n${C.green}${C.bold}✓ 词典包更新完成${dryRun ? ' [DRY-RUN]' : ''}！${C.reset}`);
    return;
  }

  const currentVersion = readRootVersion();
  const match = SEMVER_RE.exec(currentVersion);
  if (!match) {
    throw new Error(`当前 package.json 版本号无效: ${currentVersion}`);
  }
  const [maj, min, pat] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const patchVer = `${maj}.${min}.${pat + 1}`;
  const minorVer = `${maj}.${min + 1}.0`;
  const majorVer = `${maj + 1}.0.0`;

  const branch = capture('git', ['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown';
  const statusShort = capture('git', ['status', '--short']) || '';
  const dirtyCount = statusShort ? statusShort.split('\n').filter(Boolean).length : 0;
  const prevTag = capture('git', ['describe', '--tags', '--abbrev=0']);
  const ghAvailable = Boolean(capture('gh', ['--version']));
  const npmUser = capture('npm', ['whoami']);

  console.log(`\n${C.bold}${C.cyan}=== GravMate 交互式发版向导 ===${C.reset}${dryRun ? ` ${C.yellow}[DRY-RUN]${C.reset}` : ''}`);
  console.log(`  当前版本 : ${C.bold}v${currentVersion}${C.reset}${prevTag ? ` ${C.dim}(最新 tag: ${prevTag})${C.reset}` : ''}`);
  console.log(`  Git 分支 : ${branch}${dirtyCount > 0 ? ` ${C.yellow}(有 ${dirtyCount} 处未提交改动)${C.reset}` : ` ${C.green}(干净)${C.reset}`}`);
  console.log(`  npm 登录 : ${npmUser ? `${C.green}${npmUser}${C.reset}` : `${C.yellow}未检测到登录（发布 npm 时需先 npm login）${C.reset}`}`);
  console.log(`  GitHub   : ${ghAvailable ? `${C.green}gh CLI 可用${C.reset}` : `${C.yellow}未安装 gh CLI${C.reset}`}`);

  const rl = readline.createInterface({ input, output });
  rl.on('SIGINT', () => {
    console.log(`\n${C.yellow}已取消发布。${C.reset}`);
    rl.close();
    process.exit(130);
  });

  try {
    // 1. Choose version
    console.log(`\n${C.bold}1. 选择目标版本号${C.reset}`);
    console.log(`  1) patch  -> ${patchVer} ${C.dim}(默认)${C.reset}`);
    console.log(`  2) minor  -> ${minorVer}`);
    console.log(`  3) major  -> ${majorVer}`);
    console.log(`  4) keep   -> ${currentVersion} ${C.dim}(保持当前版本，不修改版本号)${C.reset}`);
    console.log(`  5) 自定义版本号`);

    let targetVersion = patchVer;
    while (true) {
      const choice = (await rl.question('请选择 [1-5] (默认 1): ')).trim() || '1';
      if (choice === '1' || choice === 'patch') {
        targetVersion = patchVer;
        break;
      }
      if (choice === '2' || choice === 'minor') {
        targetVersion = minorVer;
        break;
      }
      if (choice === '3' || choice === 'major') {
        targetVersion = majorVer;
        break;
      }
      if (choice === '4' || choice === 'keep') {
        targetVersion = currentVersion;
        break;
      }
      if (choice === '5') {
        const custom = (await rl.question('请输入版本号 (X.Y.Z): ')).trim().replace(/^v/i, '');
        if (SEMVER_RE.test(custom)) {
          targetVersion = custom;
          break;
        }
        console.log(`${C.yellow}格式错误，请输入如 1.0.1 的 X.Y.Z 版本号。${C.reset}`);
        continue;
      }
      if (SEMVER_RE.test(choice.replace(/^v/i, ''))) {
        targetVersion = choice.replace(/^v/i, '');
        break;
      }
      console.log(`${C.yellow}请输入 1-5 或合法版本号。${C.reset}`);
    }
    const willBump = targetVersion !== currentVersion;

    // 2. Choose steps
    console.log(`\n${C.bold}2. 选择要执行的步骤${C.reset}`);
    const doChecks = await askYesNo(rl, '运行类型检查与单元测试 (typecheck + test)?', true);
    const doBuildLocales = await askYesNo(rl, '更新远程词典包 (npm run build:locales)?', true);
    const doBuildDesktop = await askYesNo(
      rl,
      '构建 CLI 与 macOS (arm64/x64) / Windows / Linux 安装包 (build:cli + build:desktop:all)?',
      true,
    );
    const doSync = await askYesNo(rl, '同步本地运行时 (npm run sync)?', true);
    const doGit = await askYesNo(rl, `创建 Git commit、打 tag (v${targetVersion}) 并推送远程?`, true);
    const commitMsg = doGit
      ? await askText(rl, 'Commit 提交信息', `chore: release v${targetVersion}`)
      : '';
    const doNpm = await askYesNo(rl, `发布 npm 包 (gravmate@${targetVersion})?`, false);
    const npmOtp = doNpm ? await askText(rl, 'npm 2FA OTP 验证码（如未开启直接回车跳过）', '') : '';
    const doGithub = ghAvailable
      ? await askYesNo(rl, `创建/更新 GitHub Release (v${targetVersion}) 并上传安装包?`, false)
      : false;

    const dmgArm64Path = path.join(ROOT, '.tmp/desktop-dist', `GravMate-${targetVersion}-macOS-arm64.dmg`);
    const dmgX64Path = path.join(ROOT, '.tmp/desktop-dist', `GravMate-${targetVersion}-macOS-x64.dmg`);
    const exePath = path.join(ROOT, '.tmp/desktop-dist', `GravMate-${targetVersion}-Windows-x64-Setup.exe`);
    const linuxPath = path.join(ROOT, '.tmp/desktop-dist', `GravMate-${targetVersion}-Linux-x64.tar.gz`);

    let customNotesPath = '';
    let releaseNotesPath = '';
    if (doGithub) {
      const customNotes = await askText(
        rl,
        'Release Notes 文件路径（直接回车优先读取 CHANGELOG.md，否则自动生成）',
        '',
      );
      customNotesPath = customNotes ? path.resolve(ROOT, customNotes) : '';
      releaseNotesPath = customNotesPath || path.join(ROOT, '.tmp', `release-v${targetVersion}.md`);
    }

    const hasChangelogEntry = Boolean(readChangelogSection(targetVersion));

    // 3. Summary & final confirmation
    console.log(`\n${C.bold}3. 发布计划确认${C.reset}`);
    console.log(`  目标版本       : ${C.bold}v${targetVersion}${C.reset}${willBump ? ` (从 v${currentVersion} 升级)` : ' (保持不变)'}`);
    console.log(
      `  CHANGELOG.md   : ${hasChangelogEntry ? `${C.green}已找到 v${targetVersion} 更新说明${C.reset}` : `${C.yellow}未找到 v${targetVersion} 章节（将回退默认说明）${C.reset}`}`,
    );
    console.log(`  类型检查+测试  : ${doChecks ? `${C.green}是${C.reset}` : '否'}`);
    console.log(`  更新远程词典包 : ${doBuildLocales ? `${C.green}是${C.reset} (locales-dist)` : '否'}`);
    console.log(
      `  构建桌面安装包 : ${doBuildDesktop ? `${C.green}是${C.reset} (macOS arm64/x64 .dmg + Windows Setup.exe + Linux .tar.gz)` : '否'}`,
    );
    console.log(`  同步本地运行时 : ${doSync ? `${C.green}是${C.reset}` : '否'}`);
    console.log(`  Git 提交与推送 : ${doGit ? `${C.green}是${C.reset} (${commitMsg} / tag v${targetVersion})` : '否'}`);
    console.log(`  发布 npm 包    : ${doNpm ? `${C.green}是${C.reset}` : '否'}`);
    console.log(`  GitHub Release : ${doGithub ? `${C.green}是${C.reset}` : '否'}`);

    const confirmed = await askYesNo(rl, `\n${C.bold}确认开始执行以上步骤?${C.reset}`, false);
    rl.close();

    if (!confirmed) {
      console.log(`${C.yellow}已取消。${C.reset}`);
      return;
    }

    // Execute steps
    if (willBump) {
      run('node', ['scripts/bump-version.mjs', targetVersion, ...(dryRun ? ['--dry-run'] : [])], {
        dryRun: false,
        label: `升级版本号至 ${targetVersion}`,
      });
    }

    if (doChecks) {
      run('npm', ['run', 'typecheck'], { dryRun, label: '运行 TypeScript 类型检查' });
      run('npm', ['test'], { dryRun, label: '运行单元测试' });
    }

    if (doBuildLocales) {
      run('npm', ['run', 'build:locales'], { dryRun, label: '更新远程词典包 (locales-dist)' });
    }

    if (doBuildDesktop) {
      run('npm', ['run', 'build:cli'], { dryRun, label: '构建 CLI 与运行时' });
      run('npm', ['run', 'build:desktop:all'], { dryRun, label: '构建 macOS (arm64/x64)、Windows 与 Linux 安装包' });
    }

    if (doSync) {
      run('npm', ['run', 'sync'], { dryRun, label: '同步本地运行时' });
    }

    if (doGit) {
      const tagName = `v${targetVersion}`;
      const existingTag = capture('git', ['tag', '-l', tagName]);
      run('git', ['add', '-A'], { dryRun, label: '暂存变更' });
      const staged = dryRun ? 'changes' : capture('git', ['diff', '--cached', '--name-only']);
      if (staged) {
        const fullCommitMsg = buildCommitMessageFromChangelog(targetVersion, commitMsg);
        const commitMsgFile = path.join(ROOT, '.tmp', `commit-msg-v${targetVersion}.txt`);
        if (!dryRun) {
          fs.mkdirSync(path.dirname(commitMsgFile), { recursive: true });
          fs.writeFileSync(commitMsgFile, fullCommitMsg, 'utf8');
        }
        run('git', ['commit', '-F', path.relative(ROOT, commitMsgFile)], {
          dryRun,
          label: hasChangelogEntry ? '提交代码（附带 CHANGELOG.md 更新说明）' : '提交代码',
        });
      } else {
        console.log(`${C.dim}工作区无新变更需要提交，跳过 git commit。${C.reset}`);
      }
      if (existingTag) {
        run('git', ['tag', '-f', tagName], { dryRun, label: `更新本地标签 ${tagName}` });
        run('git', ['push', 'origin', branch], { dryRun, label: `推送分支 ${branch}` });
        run('git', ['push', 'origin', tagName, '--force'], { dryRun, label: `强制推送标签 ${tagName}` });
      } else {
        run('git', ['tag', tagName], { dryRun, label: `创建标签 ${tagName}` });
        run('git', ['push', 'origin', branch], { dryRun, label: `推送分支 ${branch}` });
        run('git', ['push', 'origin', tagName], { dryRun, label: `推送标签 ${tagName}` });
      }
    }

    if (doNpm) {
      if (!doBuildDesktop) {
        run('npm', ['run', 'build:cli'], { dryRun, label: '发布前构建 CLI' });
      }
      const tgzPath = `.tmp/npm-dist/gravmate-${targetVersion}.tgz`;
      run('npm', ['run', 'pack:cli'], { dryRun, label: `打包 ${tgzPath}` });
      const pubArgs = ['publish', tgzPath, '--access', 'public', '--tag', 'latest'];
      if (npmOtp) pubArgs.push('--otp', npmOtp);
      run('npm', pubArgs, { dryRun, label: `发布 gravmate@${targetVersion} 到 npm` });
    }

    if (doGithub) {
      const tagName = `v${targetVersion}`;
      const changelogNotes = !customNotesPath ? buildReleaseNotesFromChangelog(targetVersion) : null;
      if (changelogNotes) {
        if (!dryRun) {
          fs.mkdirSync(path.dirname(releaseNotesPath), { recursive: true });
          fs.writeFileSync(releaseNotesPath, changelogNotes, 'utf8');
        }
        console.log(`${C.dim}已从 CHANGELOG.md 生成 Release Notes: ${path.relative(ROOT, releaseNotesPath)}${C.reset}`);
      } else if (!fs.existsSync(releaseNotesPath)) {
        const notes = buildDefaultReleaseNotes(targetVersion, prevTag);
        if (!dryRun) {
          fs.mkdirSync(path.dirname(releaseNotesPath), { recursive: true });
          fs.writeFileSync(releaseNotesPath, notes, 'utf8');
        }
        console.log(`${C.dim}已生成 Release Notes: ${path.relative(ROOT, releaseNotesPath)}${C.reset}`);
      }

      const assets = [dmgArm64Path, dmgX64Path, exePath, linuxPath].filter((p) => dryRun || fs.existsSync(p));
      if (!dryRun && assets.length === 0) {
        console.log(`${C.yellow}未在 .tmp/desktop-dist 找到安装包，将仅创建文字 Release。${C.reset}`);
      }

      const releaseExists = Boolean(capture('gh', ['release', 'view', tagName]));
      if (releaseExists) {
        if (assets.length > 0) {
          run('gh', ['release', 'upload', tagName, ...assets, '--clobber'], {
            dryRun,
            label: `覆盖上传安装包到现有 Release ${tagName}`,
          });
        }
        run('gh', ['release', 'edit', tagName, '--notes-file', releaseNotesPath], {
          dryRun,
          label: `更新 Release ${tagName} 说明`,
        });
      } else {
        run(
          'gh',
          ['release', 'create', tagName, ...assets, '--title', `GravMate ${tagName}`, '--notes-file', releaseNotesPath],
          { dryRun, label: `创建 GitHub Release ${tagName}` },
        );
      }
    }

    console.log(`\n${C.green}${C.bold}✓ 发布流程完成 (v${targetVersion})${dryRun ? ' [DRY-RUN]' : ''}！${C.reset}`);
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(`\n${C.red}✗ 发布失败: ${err instanceof Error ? err.message : String(err)}${C.reset}`);
  process.exit(1);
});
