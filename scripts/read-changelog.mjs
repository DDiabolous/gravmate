#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_CHANGELOG_PATH = path.join(ROOT, 'CHANGELOG.md');

export function normalizeVersion(version) {
  return String(version || '').trim().replace(/^v/i, '');
}

/**
 * Extract the markdown body of `## vX.Y.Z` (or `## [vX.Y.Z]` / `## X.Y.Z`) from CHANGELOG.md.
 * Returns null if the file or matching version section does not exist.
 */
export function readChangelogSection(version, changelogPath = DEFAULT_CHANGELOG_PATH) {
  const target = normalizeVersion(version);
  if (!target || !fs.existsSync(changelogPath)) return null;

  const lines = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const headingRe = /^##\s+(?:GravMate\s+)?\[?v?(\d+\.\d+\.\d+)\]?(?:\s+.*)?$/i;

  let startIdx = -1;
  let endIdx = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    const match = headingRe.exec(lines[i].trim());
    if (!match) continue;
    if (startIdx === -1) {
      if (match[1] === target) {
        startIdx = i + 1;
      }
    } else {
      endIdx = i;
      break;
    }
  }

  if (startIdx === -1) return null;
  const body = lines.slice(startIdx, endIdx).join('\n').trim();
  return body || null;
}

export function buildInstallersBlock(version) {
  const ver = normalizeVersion(version);
  return [
    '### 安装包',
    `- **macOS (Apple Silicon, macOS 13+)**：下载 \`GravMate-${ver}-macOS-arm64.dmg\`，把 GravMate 拖入「应用程序」。`,
    `- **macOS (Intel x64, macOS 13+)**：下载 \`GravMate-${ver}-macOS-x64.dmg\`，把 GravMate 拖入「应用程序」。`,
    `- **Windows (x64)**：运行 \`GravMate-${ver}-Windows-x64-Setup.exe\` 完成安装。`,
    `- **Windows (ARM64)**：运行 \`GravMate-${ver}-Windows-arm64-Setup.exe\` 完成安装。`,
    `- **Linux (x64)**：解压 \`GravMate-${ver}-Linux-x64.tar.xz\`，运行 \`./gravmate.sh\`。`,
    `- **Linux (ARM64)**：解压 \`GravMate-${ver}-Linux-arm64.tar.xz\`，运行 \`./gravmate.sh\`。`,
    `- **CLI (npm)**：\`npm i -g gravmate@${ver}\``,
  ].join('\n');
}

export function buildReleaseNotesFromChangelog(version, changelogPath = DEFAULT_CHANGELOG_PATH) {
  const ver = normalizeVersion(version);
  const section = readChangelogSection(ver, changelogPath);
  if (!section) return null;

  const hasInstallers = /^###\s+安装包/m.test(section);
  const parts = [`## GravMate v${ver}`];
  if (!hasInstallers) {
    parts.push('', buildInstallersBlock(ver));
  }
  parts.push('', section);
  return `${parts.join('\n')}\n`;
}

export function buildCommitMessageFromChangelog(version, subject, changelogPath = DEFAULT_CHANGELOG_PATH) {
  const ver = normalizeVersion(version);
  const title = String(subject || '').trim() || `chore: release v${ver}`;
  const section = readChangelogSection(ver, changelogPath);
  if (!section) return `${title}\n`;
  return `${title}\n\n${section}\n`;
}

/**
 * Extract the latest subsection (or full body) of the top `## 云端补丁更新` / `## 补丁更新` / `## Payload`
 * block appearing before the first `## vX.Y.Z` release heading in CHANGELOG.md.
 */
export function readLatestPayloadChangelogSection(changelogPath = DEFAULT_CHANGELOG_PATH) {
  if (!fs.existsSync(changelogPath)) return null;

  const lines = fs.readFileSync(changelogPath, 'utf8').replace(/\r\n/g, '\n').split('\n');
  const payloadHeadingRe = /^##\s+(?:云端补丁更新|补丁更新|Payload)(?:$|[\s（(—:-])/i;
  const semverHeadingRe = /^##\s+(?:GravMate\s+)?\[?v?(\d+\.\d+\.\d+)\]?(?:\s+.*)?$/i;

  let startIdx = -1;
  let endIdx = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (startIdx === -1) {
      if (semverHeadingRe.test(trimmed)) return null;
      if (payloadHeadingRe.test(trimmed)) startIdx = i + 1;
    } else if (/^##\s+/.test(trimmed)) {
      endIdx = i;
      break;
    }
  }

  if (startIdx === -1) return null;
  const sectionLines = lines.slice(startIdx, endIdx);
  const firstSubIdx = sectionLines.findIndex((line) => /^###\s+/.test(line.trim()));
  let chosen = sectionLines;
  if (firstSubIdx !== -1) {
    let nextSubIdx = sectionLines.length;
    for (let i = firstSubIdx + 1; i < sectionLines.length; i += 1) {
      if (/^###\s+/.test(sectionLines[i].trim())) {
        nextSubIdx = i;
        break;
      }
    }
    chosen = sectionLines.slice(firstSubIdx, nextSubIdx);
  }

  const body = chosen.join('\n').trim();
  return body || null;
}

export function buildPayloadCommitMessageFromChangelog(subject, changelogPath = DEFAULT_CHANGELOG_PATH) {
  const section = readLatestPayloadChangelogSection(changelogPath);
  if (!section) return null;
  const title = String(subject || '').trim() || 'chore: publish payload';
  return `${title}\n\n${section}\n`;
}

// CLI mode when executed directly
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const isPayload = args.includes('--payload');
  const version = args.find((a) => !a.startsWith('--'));
  if ((!isPayload && !version) || args.includes('-h') || args.includes('--help')) {
    console.log(
      [
        '用法:',
        '  node scripts/read-changelog.mjs <version> --section',
        '  node scripts/read-changelog.mjs <version> --release-notes [--out <file>]',
        '  node scripts/read-changelog.mjs <version> --commit-message [--subject <title>] [--out <file>]',
        '  node scripts/read-changelog.mjs --payload [--commit-message] [--subject <title>] [--out <file>]',
      ].join('\n'),
    );
    process.exit(isPayload || version ? 0 : 1);
  }

  const outIdx = args.indexOf('--out');
  const outPath = outIdx !== -1 ? args[outIdx + 1] : '';
  const subjIdx = args.indexOf('--subject');
  const subject = subjIdx !== -1 ? args[subjIdx + 1] : '';

  let result = null;
  if (isPayload) {
    if (args.includes('--commit-message')) {
      result = buildPayloadCommitMessageFromChangelog(subject);
    } else {
      const sec = readLatestPayloadChangelogSection();
      result = sec ? `${sec}\n` : null;
    }
  } else if (args.includes('--release-notes')) {
    result = buildReleaseNotesFromChangelog(version);
  } else if (args.includes('--commit-message')) {
    result = buildCommitMessageFromChangelog(version, subject);
  } else {
    const sec = readChangelogSection(version);
    result = sec ? `${sec}\n` : null;
  }

  if (!result) {
    process.exit(2);
  }

  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(ROOT, outPath)), { recursive: true });
    fs.writeFileSync(path.resolve(ROOT, outPath), result, 'utf8');
  } else {
    process.stdout.write(result);
  }
}
