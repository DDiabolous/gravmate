import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import path from 'node:path';
import { readManifest } from './backup.ts';
import { locateAntigravityApp } from './locator.ts';
import { buildMainProcessPayloadLoaderSnippet } from './payload-loader-ipc.ts';

export type PayloadOperation = 'status' | 'update' | 'rollback';

export interface PayloadProgressEvent {
  phase: 'checking' | 'found' | 'downloading' | 'applying';
  version?: string;
  done?: number;
  total?: number;
}

interface PatchResult {
  updated: boolean;
  version?: string;
  reason?: string;
  requiresRestart?: boolean;
}

interface PatchStatus {
  baselineVersion?: string | null;
  current?: { version: string } | null;
  previous?: { version: string } | null;
  lastError?: string | null;
  updatesEnabled: boolean;
}

interface PayloadService {
  status(): PatchStatus;
  update(onProgress?: (event: PayloadProgressEvent) => void): Promise<PatchResult>;
  rollback(): Promise<PatchResult>;
}

export async function runPayloadOperation(operation: 'status', appPath?: string): Promise<PatchStatus>;
export async function runPayloadOperation(
  operation: 'update' | 'rollback',
  appPath?: string,
  onProgress?: (event: PayloadProgressEvent) => void,
): Promise<PatchResult>;
export async function runPayloadOperation(
  operation: PayloadOperation,
  appPath?: string,
  onProgress?: (event: PayloadProgressEvent) => void,
): Promise<PatchResult | PatchStatus> {
  const target = locateAntigravityApp(appPath);
  const installed = readManifest(target.asarPath);
  if (!installed?.loaderVersion && operation !== 'status') {
    throw new Error('请先应用新版 GravMate 补丁以安装更新加载器。');
  }

  // The locally generated loader is shared with Electron. The standalone mode
  // verifies and stages files without evaluating any downloaded executable code.
  const scope: { __GRAVMATE_PAYLOAD_SERVICE__?: PayloadService; [key: string]: unknown } = {
    require: createRequire(path.join(process.cwd(), 'package.json')),
    process,
    Buffer,
    URL,
    AbortController,
    fetch,
    setTimeout,
    clearTimeout,
  };
  runInNewContext(buildMainProcessPayloadLoaderSnippet({
    clientVersion: installed?.patchVersion,
    antigravityVersion: target.version,
    standalone: true,
    externalMain: installed?.externalMain,
    externalAssets: installed?.externalAssets,
  }), scope, { filename: 'gravmate-payload-loader.js' });
  const service = scope.__GRAVMATE_PAYLOAD_SERVICE__;
  if (!service) throw new Error('补丁更新器无法启动。');
  if (operation === 'update') {
    return await service.update(onProgress);
  }
  return await service[operation]();
}

export function formatPayloadProgress(event: PayloadProgressEvent): string {
  const shortVer = event.version ? event.version.replace(/^\d{4}\./, '') : '';
  switch (event.phase) {
    case 'checking':
      return '检查更新中…';
    case 'found':
      return shortVer ? `发现新补丁 ${shortVer}…` : '发现新补丁…';
    case 'downloading':
      return event.total && event.total > 0
        ? `下载中 (${event.done ?? 0}/${event.total})…`
        : '准备补丁中…';
    case 'applying':
      return '校验并应用中…';
  }
}

export function formatPayloadResult(result: PatchResult): string {
  if (result.requiresRestart) return `补丁 ${result.version ?? ''} 已准备就绪，重启 Antigravity 后生效。`;
  switch (result.reason) {
    case 'up-to-date': return '补丁已是最新版本。';
    case 'older-than-seen': return '云端补丁低于本机已验证的版本，已保留当前补丁。';
    case 'release-recorded': return '本机已记录此云端版本，但缺少可验证的补丁副本。';
    case 'failed-to-start': return '此补丁此前未能正常启动，已保留当前补丁。';
    case 'no-rollback': return '没有可回滚的补丁版本。';
    case 'busy': return '正在处理另一项补丁操作，请稍后重试。';
    case 'disabled': return '补丁更新已关闭。';
    case 'client-too-old': return '当前已安装的补丁加载器版本较旧，请先重新安装补丁。';
    case 'fetch-failed': return '无法下载补丁，请检查网络后重试。';
    default: return `补丁操作失败（${result.reason ?? 'unknown'}）。`;
  }
}
