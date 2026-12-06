import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import {
  buildAntigravityKeyringPayload,
  installAccountSwitchIpc,
  parseAccountImportPayload,
  parseAntigravityCredentialBlob,
} from '../src/account-switch-ipc.ts';
import { buildAccountSwitchOverlaySnippet } from '../src/account-switch-overlay.ts';

test('installAccountSwitchIpc registers trusted account actions and uses native confirmations on macOS', async (t) => {
  const handlers = new Map<string, (event: unknown, arg?: unknown) => unknown>();
  const source = installAccountSwitchIpc('"use strict";');
  assert.equal(installAccountSwitchIpc(source), source);

  const home = mkdtempSync(join(tmpdir(), 'gravmate-account-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const req = createRequire(import.meta.url);
  const hostProcess = { env: { GRAVMATE_HOME_DIR: home }, platform: 'darwin', pid: process.pid };
  const ownerWindow = {};
  const dialogCalls: Array<{ owner: unknown; options: { buttons: string[]; defaultId: number; cancelId: number; type: string } }> = [];
  let dialogResponse = 1;

  runInNewContext(source, {
    URL,
    URLSearchParams,
    Buffer,
    console,
    setTimeout,
    clearTimeout,
    globalThis: {},
    process: hostProcess,
    require(name: string) {
      if (name !== 'electron') return req(name);
      return {
        ipcMain: {
          handle: (channel: string, handler: (event: unknown, arg?: unknown) => unknown) => {
            handlers.set(channel, handler);
          },
        },
        app: { getPath: () => home },
        BrowserWindow: { fromWebContents: () => ownerWindow },
        dialog: {
          async showMessageBox(owner: unknown, options: typeof dialogCalls[number]['options']) {
            dialogCalls.push({ owner, options });
            return { response: dialogResponse };
          },
        },
        shell: { openExternal: () => {} },
        safeStorage: {
          isEncryptionAvailable: () => false,
        },
      };
    },
  });

  const expectedChannels = [
    'gravmate:accounts-list',
    'gravmate:accounts-import-current',
    'gravmate:accounts-oauth-start',
    'gravmate:accounts-oauth-cancel',
    'gravmate:accounts-import-data',
    'gravmate:accounts-export-json',
    'gravmate:accounts-refresh-quota',
    'gravmate:accounts-update',
    'gravmate:accounts-delete',
    'gravmate:accounts-confirm',
    'gravmate:accounts-switch-overlay-status',
    'gravmate:accounts-switch-overlay-ready',
    'gravmate:accounts-hot-switch',
  ];
  for (const ch of expectedChannels) {
    assert.equal(handlers.has(ch), true, `Missing IPC channel: ${ch}`);
  }

  // Untrusted frame must be rejected
  const badFrame = { url: 'https://evil.example.com/' };
  const badEvent = { sender: { mainFrame: badFrame }, senderFrame: badFrame };
  const badRes = handlers.get('gravmate:accounts-export-json')!(badEvent) as { ok: boolean };
  assert.equal(badRes.ok, false);

  // Trusted localhost mainFrame succeeds
  const okFrame = { url: 'https://127.0.0.1:4321/c/conv-1' };
  const okEvent = { sender: { mainFrame: okFrame }, senderFrame: okFrame };
  const listRes = handlers.get('gravmate:accounts-list')!(okEvent) as { accounts: unknown[] };
  assert.equal(listRes.accounts.length, 0);

  const confirm = handlers.get('gravmate:accounts-confirm')!;
  const labels = { message: '切换账号？', confirmLabel: '切换', cancelLabel: '取消' };
  const confirmed = await confirm(okEvent, labels) as { available: boolean; confirmed: boolean };
  assert.equal(confirmed.available, true);
  assert.equal(confirmed.confirmed, true);
  assert.equal(dialogCalls[0]?.owner, ownerWindow);
  assert.deepEqual(Array.from(dialogCalls[0]!.options.buttons), ['取消', '切换']);
  assert.equal(dialogCalls[0]?.options.defaultId, 1);

  dialogResponse = 0;
  const cancelled = await confirm(okEvent, { ...labels, confirmLabel: '移除', destructive: true }) as typeof confirmed;
  assert.equal(cancelled.available, true);
  assert.equal(cancelled.confirmed, false);
  assert.equal(dialogCalls[1]?.options.defaultId, 0);
  assert.equal(dialogCalls[1]?.options.cancelId, 0);
  assert.equal(dialogCalls[1]?.options.type, 'warning');

  assert.equal((await confirm(badEvent, labels) as typeof confirmed).available, false);
  hostProcess.platform = 'win32';
  assert.equal((await confirm(okEvent, labels) as typeof confirmed).available, false);
  assert.equal(dialogCalls.length, 2);
});

test('account switch overlay survives replacement of the page and waits for the target account', async () => {
  const handlers = new Map<string, (event: unknown, arg?: unknown) => unknown>();
  const timers = new Map<number, () => void>();
  let timerId = 0;
  let attachedView: unknown;
  let faded = false;
  let destroyed = false;
  let overlayHtml = '';
  const page = () => ({ isDestroyed: () => false, getURL: () => 'http://localhost:1234' });
  const window = Object.assign(new EventEmitter(), {
    webContents: page(),
    isDestroyed: () => false,
    getContentBounds: () => ({ width: 400, height: 300 }),
    contentView: {
      get children() { return attachedView ? [attachedView] : []; },
      addChildView(view: unknown) { attachedView = view; },
      removeChildView(view: unknown) { if (view === attachedView) attachedView = undefined; },
    },
  });
  class OverlayView {
    setBounds() {}
    setBackgroundColor() {}
    webContents = {
      async loadURL(url: string) { overlayHtml = decodeURIComponent(url.slice(url.indexOf(',') + 1)); },
      async executeJavaScript() { faded = true; },
      isDestroyed: () => destroyed,
      close() { destroyed = true; },
    };
  }
  let timeoutMessage = '';
  const context = {
    URL,
    electronMod: {
      BrowserWindow: { getAllWindows: () => [window] },
      WebContentsView: OverlayView,
      dialog: { async showMessageBox(_window: unknown, options: { message: string }) { timeoutMessage = options.message; } },
    },
    ipcMain: { handle: (key: string, callback: (event: unknown, arg?: unknown) => unknown) => handlers.set(key, callback) },
    crypto: { randomUUID: () => 'switch-id' },
    trusted: () => true,
    shortenPlan: (plan: string) => plan,
    setTimeout: (callback: () => void) => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: (id: number) => timers.delete(id),
    setInterval: () => 1,
    clearInterval: () => {},
  };
  const api = runInNewContext(buildAccountSwitchOverlaySnippet() + '\n({ beginSwitchOverlay, finishSwitchOverlay })', context) as {
    beginSwitchOverlay(event: unknown, account: Record<string, string>, options: unknown): Promise<unknown>;
    finishSwitchOverlay(state: unknown, succeeded: boolean): void;
  };
  const event = () => ({ sender: window.webContents, senderFrame: { url: 'http://localhost:1234' } });
  const options = { nativeOverlay: true, theme: 'sakura', scheme: 'dark', failureMessage: '切换超时' };
  const account = {
    email: 'next@example.test', alias: 'private@example.test', name: 'Next account', plan: 'Ultra',
    avatarUrl: 'https://lh3.googleusercontent.com/profile=test',
  };
  const state = await api.beginSwitchOverlay(event(), account, options);
  const view = attachedView;
  assert(view instanceof OverlayView);
  assert.match(overlayHtml, /data-ha-color-scheme="dark"/);
  assert.match(overlayHtml, /data-theme="sakura" data-ha-ignore="true"/);
  assert.match(overlayHtml, /rgba\(118, 38, 76, 0.30\)/);
  assert.match(overlayHtml, /class="ha-sw-ring r2"/);
  assert.match(overlayHtml, /class="ha-sw-avatar-image"[^>]+https:\/\/lh3\.googleusercontent\.com\/profile=test/);
  assert.match(overlayHtml, /class="ha-plan-pill" data-plan="ultra">Ultra<\/span><\/div><span class="ha-sw-name">Next account/);
  assert.doesNotMatch(overlayHtml, /@example\.test/);

  window.webContents = page();
  const status = handlers.get('gravmate:accounts-switch-overlay-status')!;
  const sendReady = handlers.get('gravmate:accounts-switch-overlay-ready')!;
  assert.equal(attachedView, view);
  assert.equal(sendReady(event(), { id: 'switch-id', email: 'old@example.test' }), false);
  assert.equal(sendReady(event(), { id: 'switch-id', email: account.email }), true);
  assert.equal(faded, false);

  api.finishSwitchOverlay(state, true);
  assert.equal(faded, true);
  timers.get(timerId)!();
  assert.equal(attachedView, undefined);
  assert.equal(destroyed, true);
  assert.equal((status(event()) as { pending: unknown }).pending, null);

  destroyed = false;
  await api.beginSwitchOverlay(event(), { ...account, name: account.email, avatarUrl: 'https://example.test/avatar.png', plan: 'Free' },
    { ...options, theme: 'image', tint: '#765083' });
  assert.match(overlayHtml, /style="--ha-switch-tint:#765083"/);
  assert.match(overlayHtml, /class="ha-sw-name"><\/span>/);
  assert.doesNotMatch(overlayHtml, /avatar\.png|@example\.test|>Free</);
  timers.get(timerId)!();
  assert.equal(attachedView, undefined);
  assert.equal(destroyed, true);
  assert.equal(timeoutMessage, '切换超时');
});

test('parseAccountImportPayload parses raw refresh tokens, GravMate JSON, and Antigravity-Manager JSON', () => {
  // 1. Multi-line refresh tokens
  const rawTokens = '1//0gTokenAlpha123456789012345\n1//0gTokenBeta1234567890123456\n1//0gTokenAlpha123456789012345';
  const parsedLines = parseAccountImportPayload(rawTokens);
  assert.equal(parsedLines.length, 2);
  assert.equal(parsedLines[0]?.refreshToken, '1//0gTokenAlpha123456789012345');
  assert.equal(parsedLines[1]?.refreshToken, '1//0gTokenBeta1234567890123456');

  // 2. Antigravity-Manager array JSON format
  const agyManagerJson = JSON.stringify([
    {
      email: 'ultra@example.com',
      name: 'Ultra User',
      token: {
        access_token: 'ya29.access',
        refresh_token: '1//0gUltraRefreshToken1234567',
        expiry_timestamp: 1800000000,
        project_id: 'proj-123',
        is_gcp_tos: true,
        oauth_client_key: 'antigravity_gcp',
      },
    },
  ]);
  const parsedAgy = parseAccountImportPayload(agyManagerJson);
  assert.equal(parsedAgy.length, 1);
  assert.equal(parsedAgy[0]?.email, 'ultra@example.com');
  assert.equal(parsedAgy[0]?.refreshToken, '1//0gUltraRefreshToken1234567');
  assert.equal(parsedAgy[0]?.projectId, 'proj-123');
  assert.equal(parsedAgy[0]?.isGcpTos, true);
  assert.equal(parsedAgy[0]?.oauthClientKey, 'antigravity_gcp');

  // 3. GravMate export wrapper format
  const gravMateJson = JSON.stringify({
    version: 1,
    accounts: [
      { email: 'pro@example.com', alias: 'Work Pro', refresh_token: '1//0gProRefreshToken123456789' },
    ],
  });
  const parsedGm = parseAccountImportPayload(gravMateJson);
  assert.equal(parsedGm.length, 1);
  assert.equal(parsedGm[0]?.alias, 'Work Pro');
  assert.equal(parsedGm[0]?.refreshToken, '1//0gProRefreshToken123456789');
});

test('buildAntigravityKeyringPayload and parseAntigravityCredentialBlob round-trip cleanly including macOS size guard', () => {
  const payload = buildAntigravityKeyringPayload({
    accessToken: 'ya29.test_access',
    refreshToken: '1//0gTestRefreshToken',
    expiryTimestamp: 1800000000,
    email: 'test@example.com',
    idToken: 'x'.repeat(4000),
    forMacKeychain: true,
  });
  // macOS guard omits huge id_token so base64 stays under security -i 4KB limit
  assert.equal(Buffer.from(payload, 'utf8').toString('base64').length < 3600, true);

  const encoded = 'go-keyring-base64:' + Buffer.from(payload, 'utf8').toString('base64');
  const parsed = parseAntigravityCredentialBlob(encoded);
  assert.ok(parsed);
  assert.equal(parsed.email, 'test@example.com');
  assert.equal(parsed.accessToken, 'ya29.test_access');
  assert.equal(parsed.refreshToken, '1//0gTestRefreshToken');
  assert.equal(parsed.expiryTimestamp, 1800000000);
});
