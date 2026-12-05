#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

function resolveTargetVersion(arg, currentVersion) {
  const curMatch = SEMVER_RE.exec(currentVersion);
  if (!curMatch) {
    throw new Error(`当前 package.json 版本号不是标准 X.Y.Z 格式: ${currentVersion}`);
  }
  const major = Number(curMatch[1]);
  const minor = Number(curMatch[2]);
  const patch = Number(curMatch[3]);

  if (arg === 'patch') return `${major}.${minor}.${patch + 1}`;
  if (arg === 'minor') return `${major}.${minor + 1}.0`;
  if (arg === 'major') return `${major + 1}.0.0`;

  const cleaned = arg.replace(/^v/i, '');
  if (!SEMVER_RE.test(cleaned)) {
    throw new Error(`无效的版本号 "${arg}"。请传入 X.Y.Z（如 1.0.1）或 patch / minor / major。`);
  }
  return cleaned;
}

function updateFile(relPath, transform, dryRun, updatedFiles) {
  const absPath = path.join(ROOT, relPath);
  if (!fs.existsSync(absPath)) return;
  const before = fs.readFileSync(absPath, 'utf8');
  const after = transform(before);
  if (after === before) return;
  if (!dryRun) {
    fs.writeFileSync(absPath, after, 'utf8');
  }
  updatedFiles.push(relPath);
}

function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const skipLock = args.includes('--no-lock');
  const targetArg = args.find((a) => !a.startsWith('--'));

  if (!targetArg || args.includes('-h') || args.includes('--help')) {
    console.log(
      [
        '用法:',
        '  npm run bump -- <version | patch | minor | major> [--dry-run] [--no-lock]',
        '',
        '示例:',
        '  npm run bump -- 1.0.1',
        '  npm run bump -- patch',
        '  npm run bump -- 1.0.1 --dry-run',
      ].join('\n'),
    );
    process.exit(targetArg ? 0 : 1);
  }

  const rootPkg = readJson('package.json');
  const oldVersion = String(rootPkg.version || '').trim();
  const nextVersion = resolveTargetVersion(targetArg, oldVersion);

  if (nextVersion === oldVersion) {
    console.log(`当前版本已经是 ${nextVersion}，无需修改。`);
    return;
  }

  const [, maj, min, pat] = SEMVER_RE.exec(nextVersion);
  const winQuadDot = `${maj}.${min}.${pat}.0`;
  const winQuadComma = `${maj},${min},${pat},0`;
  const updatedFiles = [];

  // 1. npm workspace package.json files
  for (const rel of ['package.json', 'packages/cli/package.json', 'packages/runtime/package.json']) {
    updateFile(
      rel,
      (src) => src.replace(/("version"\s*:\s*")([^"]+)(")/, `$1${nextVersion}$3`),
      dryRun,
      updatedFiles,
    );
  }

  // 2. macOS Info.plist (version + auto-increment CFBundleVersion)
  updateFile(
    'packages/desktop/Info.plist',
    (src) => {
      let next = src.replace(
        /(<key>CFBundleShortVersionString<\/key>\s*<string>)([^<]+)(<\/string>)/,
        `$1${nextVersion}$3`,
      );
      next = next.replace(
        /(<key>CFBundleVersion<\/key>\s*<string>)(\d+)(<\/string>)/,
        (_m, p1, num, p3) => `${p1}${Number(num) + 1}${p3}`,
      );
      return next;
    },
    dryRun,
    updatedFiles,
  );

  // 3. Windows resource file (.rc)
  updateFile(
    'packages/desktop/src/win/gravmate.rc',
    (src) =>
      src
        .replace(/(FILEVERSION\s+)\d+,\d+,\d+,\d+/, `$1${winQuadComma}`)
        .replace(/(PRODUCTVERSION\s+)\d+,\d+,\d+,\d+/, `$1${winQuadComma}`)
        .replace(/(VALUE\s+"FileVersion",\s*")([^"]+)(")/, `$1${winQuadDot}$3`)
        .replace(/(VALUE\s+"ProductVersion",\s*")([^"]+)(")/, `$1${nextVersion}$3`),
    dryRun,
    updatedFiles,
  );

  // 4. Windows application manifest
  updateFile(
    'packages/desktop/src/win/gravmate.manifest',
    (src) => src.replace(/(version=")\d+\.\d+\.\d+\.\d+(")/, `$1${winQuadDot}$2`),
    dryRun,
    updatedFiles,
  );

  // 5. Windows NSIS installer fallback version
  updateFile(
    'packages/desktop/scripts/win/installer.nsi',
    (src) => src.replace(/(!define\s+APP_VERSION\s+")([^"]+)(")/, `$1${nextVersion}$3`),
    dryRun,
    updatedFiles,
  );

  // 6. README artifact filename examples
  const escapedOld = oldVersion.replace(/\./g, '\\.');
  const artifactRe = new RegExp(`((?:gravmate|GravMate)-)${escapedOld}(?=[-.])`, 'g');
  for (const rel of ['README.md', 'README.en.md']) {
    updateFile(
      rel,
      (src) => src.replace(artifactRe, `$1${nextVersion}`),
      dryRun,
      updatedFiles,
    );
  }

  // 7. Sync package-lock.json
  if (!dryRun && !skipLock) {
    execFileSync('npm', ['install', '--package-lock-only', '--ignore-scripts'], {
      cwd: ROOT,
      stdio: 'inherit',
    });
    updatedFiles.push('package-lock.json');
  }

  console.log(`\n${dryRun ? '[dry-run] 将升级版本' : '已升级版本'}: ${oldVersion} -> ${nextVersion}`);
  for (const file of updatedFiles) {
    console.log(`  - ${file}`);
  }
  if (!dryRun) {
    console.log(
      [
        '',
        '后续发版命令参考:',
        '  npm test && npm run build:cli && npm run build:desktop:all',
        '  npm run pack:cli   # 或 npm publish -w gravmate',
        `  git add -A && git commit -m "chore: release v${nextVersion}" && git tag v${nextVersion}`,
      ].join('\n'),
    );
  }
}

main();
