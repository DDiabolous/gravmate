import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface AppLocation {
  appPath: string;
  asarPath: string;
  version: string;
}

const DEFAULT_MAC_CANDIDATES = [
  '/Applications/Antigravity.app',
  path.join(os.homedir(), 'Applications', 'Antigravity.app'),
];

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

export function locateAntigravityApp(customPath?: string): AppLocation {
  if (customPath) {
    const resolved = path.resolve(customPath);
    if (resolved.endsWith('.asar') && fs.existsSync(resolved)) {
      return {
        appPath: path.dirname(resolved),
        asarPath: resolved,
        version: 'custom',
      };
    }

    const macAsar = path.join(resolved, 'Contents', 'Resources', 'app.asar');
    if (fs.existsSync(macAsar)) {
      return {
        appPath: resolved,
        asarPath: macAsar,
        version: readMacAppVersion(resolved),
      };
    }

    const winLinuxAsar = path.join(resolved, 'resources', 'app.asar');
    if (fs.existsSync(winLinuxAsar)) {
      return {
        appPath: resolved,
        asarPath: winLinuxAsar,
        version: 'unknown',
      };
    }

    throw new Error(`未在指定路径找到 app.asar: ${resolved}`);
  }

  for (const candidate of DEFAULT_MAC_CANDIDATES) {
    const asarPath = path.join(candidate, 'Contents', 'Resources', 'app.asar');
    if (fs.existsSync(asarPath)) {
      return {
        appPath: candidate,
        asarPath,
        version: readMacAppVersion(candidate),
      };
    }
  }

  throw new Error(
    '未自动检测到 Antigravity 2.0 安装路径，请通过 --app-path 指定 .app 目录或 app.asar 路径。',
  );
}
