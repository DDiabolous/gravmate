import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractFile, uncache } from '@electron/asar';

export interface AppLocation {
  appPath: string;
  asarPath: string;
  version: string;
}

function readMacAppVersion(appPath: string): string {
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');
  if (!fs.existsSync(plistPath)) return 'unknown';

  try {
    const content = fs.readFileSync(plistPath, 'utf8');
    const match =
      /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/i.exec(content);
    return match?.[1]?.trim() || 'unknown';
  } catch {
    return 'unknown';
  }
}

export function readAsarPackageVersion(asarPath: string): string {
  try {
    const raw = extractFile(asarPath, 'package.json').toString('utf8');
    uncache(asarPath);
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'string' && parsed.version.trim()
      ? parsed.version.trim()
      : 'unknown';
  } catch {
    return 'unknown';
  }
}

export function getPlatformAppCandidates(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  homeDir: string = os.homedir(),
): string[] {
  const out: string[] = [];
  const push = (p: string | undefined) => {
    if (p && !out.includes(p)) out.push(p);
  };

  if (platform === 'darwin') {
    push('/Applications/Antigravity.app');
    push(path.join(homeDir, 'Applications', 'Antigravity.app'));
    return out;
  }

  if (platform === 'win32') {
    const joinWin = path.win32.join;
    const localAppData = env.LOCALAPPDATA || joinWin(homeDir, 'AppData', 'Local');
    const programFiles = env.PROGRAMFILES || 'C:\\Program Files';
    const programFilesX86 = env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)';

    push(joinWin(localAppData, 'Programs', 'Antigravity'));
    push(joinWin(localAppData, 'Programs', 'antigravity'));
    push(joinWin(localAppData, 'Programs', 'Google', 'Antigravity'));
    push(joinWin(localAppData, 'Antigravity'));
    push(joinWin(programFiles, 'Antigravity'));
    push(joinWin(programFiles, 'Google', 'Antigravity'));
    push(joinWin(programFilesX86, 'Antigravity'));
    return out;
  }

  if (platform === 'linux') {
    push('/opt/Antigravity');
    push('/opt/antigravity');
    push('/usr/lib/antigravity');
    push('/usr/share/antigravity');
    push('/usr/local/lib/antigravity');
    push(path.join(homeDir, '.local', 'share', 'Antigravity'));
    push(path.join(homeDir, 'Applications', 'Antigravity'));
    return out;
  }

  return out;
}

function findLinuxBinaryAppCandidates(env: NodeJS.ProcessEnv = process.env): string[] {
  const pathVal = env.PATH;
  if (!pathVal) return [];
  const out: string[] = [];
  for (const dir of pathVal.split(path.delimiter)) {
    if (!dir) continue;
    const bin = path.join(dir, 'antigravity');
    try {
      if (!fs.existsSync(bin)) continue;
      const real = fs.realpathSync(bin);
      let cur = path.dirname(real);
      for (let i = 0; i < 3; i++) {
        if (fs.existsSync(path.join(cur, 'resources', 'app.asar'))) {
          out.push(cur);
          break;
        }
        const parent = path.dirname(cur);
        if (parent === cur) break;
        cur = parent;
      }
    } catch {
      // Ignore unreadable PATH entries
    }
  }
  return out;
}

function resolveCandidateLocation(candidate: string): AppLocation | null {
  const macAsar = path.join(candidate, 'Contents', 'Resources', 'app.asar');
  if (fs.existsSync(macAsar)) {
    const plistVer = readMacAppVersion(candidate);
    return {
      appPath: candidate,
      asarPath: macAsar,
      version: plistVer !== 'unknown' ? plistVer : readAsarPackageVersion(macAsar),
    };
  }

  const winLinuxAsar = path.join(candidate, 'resources', 'app.asar');
  if (fs.existsSync(winLinuxAsar)) {
    return {
      appPath: candidate,
      asarPath: winLinuxAsar,
      version: readAsarPackageVersion(winLinuxAsar),
    };
  }

  return null;
}

export function locateAntigravityApp(customPath?: string): AppLocation {
  if (customPath) {
    const resolved = path.resolve(customPath);
    if (resolved.endsWith('.asar') && fs.existsSync(resolved)) {
      return {
        appPath: path.dirname(resolved),
        asarPath: resolved,
        version: readAsarPackageVersion(resolved),
      };
    }

    const fromDir = resolveCandidateLocation(resolved);
    if (fromDir) return fromDir;

    throw new Error(`未在指定路径找到 app.asar: ${resolved}`);
  }

  const candidates = getPlatformAppCandidates();
  if (process.platform === 'linux') {
    for (const c of findLinuxBinaryAppCandidates()) {
      if (!candidates.includes(c)) candidates.push(c);
    }
  }

  for (const candidate of candidates) {
    const loc = resolveCandidateLocation(candidate);
    if (loc) return loc;
  }

  throw new Error(
    '未自动检测到 Antigravity 2.0 安装路径，请通过 --app-path 指定应用安装目录（或 .app / app.asar 路径）。',
  );
}
