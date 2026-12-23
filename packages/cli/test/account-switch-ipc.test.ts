import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  patchUnifiedCredentialBlob,
} from '../src/account-switch-ipc.ts';
import { buildAccountSwitchOverlaySnippet } from '../src/account-switch-overlay.ts';

test('quota refresh reports actual updates and keeps cached quotas on empty responses and missing credentials', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'gravmate-quota-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const credentials = join(home, 'accounts', 'credentials');
  const indexPath = join(home, 'accounts', 'index.json');
  const ids = ['first', 'second', 'missing', 'shared'];
  const cached = { groups: [{ id: 'gemini', fiveHour: { pctLeft: 25 } }], updatedAt: 1 };
  mkdirSync(credentials, { recursive: true });
  writeFileSync(indexPath, JSON.stringify({
    accounts: ids.map((id) => ({ id, email: `${id}@example.test`, quota: cached })),
  }));
  for (const id of ids.filter((id) => id !== 'missing')) {
    writeFileSync(join(credentials, id + '.enc'), JSON.stringify({
      accessToken: id, refreshToken: 'test', expiryTimestamp: Date.now() / 1000 + 3600,
    }));
  }

  let refresh!: (event: unknown, id?: string) => Promise<{
    ok: boolean;
    refreshedAccountIds: string[];
    total: number;
    errors: string[];
  }>;
  const req = createRequire(import.meta.url);
  const legacyModelRequests: string[] = [];
  runInNewContext(installAccountSwitchIpc('"use strict";'), {
    URL,
    process: { env: { GRAVMATE_HOME_DIR: home }, platform: 'darwin' },
    require(name: string) {
      if (name !== 'electron') return req(name);
      return {
        ipcMain: { handle(channel: string, handler: typeof refresh) {
          if (channel === 'gravmate:accounts-refresh-quota') refresh = handler;
        } },
        net: { async fetch(url: string, init: RequestInit) {
          const token = (init.headers as Record<string, string>).Authorization;
          if (url.includes('fetchAvailableModels') && token) legacyModelRequests.push(token);
          if (url.includes('retrieveUserQuotaSummary') && token === 'Bearer shared') {
            return Response.json({ response: { groups: [{ displayName: 'All Models', buckets: [
              { bucketId: 'argon-5h', remainingFraction: 0.6 },
              { bucketId: 'argon-weekly', remainingFraction: 0.35 },
            ] }] } });
          }
          return Response.json(url.includes('retrieveUserQuotaSummary') && token === 'Bearer first'
            ? { groups: [{ displayName: 'Gemini', buckets: [{ remainingFraction: 0 }] }] }
            : {});
        } },
      };
    },
  });
  const frame = { url: 'http://localhost:4321/settings' };
  const event = { sender: { mainFrame: frame }, senderFrame: frame };

  const partial = await refresh(event);
  assert.equal(partial.ok, false);
  assert.equal(partial.total, 4);
  assert.deepEqual(Array.from(partial.refreshedAccountIds), ['first', 'shared']);
  assert.equal(partial.errors.length, 2);
  const raw = readFileSync(indexPath, 'utf8');
  const accounts = JSON.parse(raw).accounts;
  assert.equal(accounts[0].quota.groups[0].fiveHour.pctLeft, 0);
  assert.ok(accounts[0].quota.updatedAt > cached.updatedAt);
  assert.deepEqual(accounts[1].quota, cached);
  assert.deepEqual(accounts[2].quota, cached);
  assert.deepEqual(accounts[3].quota.groups, [{ id: 'other', displayName: 'All Models', fiveHour: { pctLeft: 60, resetAtMs: null }, weekly: { pctLeft: 35, resetAtMs: null } }]);
  assert.ok(!legacyModelRequests.includes('Bearer first'));
  assert.ok(!legacyModelRequests.includes('Bearer shared'));

  const failed = await refresh(event, 'second');
  assert.equal(failed.ok, false);
  assert.equal(failed.refreshedAccountIds.length, 0);
  assert.equal(readFileSync(indexPath, 'utf8'), raw);
  assert.equal((await refresh(event, 'first')).ok, true);
});

test('OAuth refresh reads the ASAR with original-fs and preserves the provider error if the fallback is unconfigured', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'gravmate-oauth-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const credsDir = join(home, 'accounts', 'credentials');
  const asarPath = join(home, 'app.asar');
  const clientId = '123456789012-abcdefghijklmnopqrstuvwxyz.apps.googleusercontent.com';
  mkdirSync(credsDir, { recursive: true });
  writeFileSync(asarPath, `{ clientId: "${clientId}", scopes: ["https://example.test/aicode"] }`);
  writeFileSync(join(home, 'accounts', 'index.json'), JSON.stringify({
    accounts: [{ id: 'test', email: 'oauth@example.test' }],
  }));
  writeFileSync(join(home, 'accounts', 'oauth-clients.json'), JSON.stringify({
    antigravity_enterprise: { clientSecret: 'fixture' },
  }));
  writeFileSync(join(credsDir, 'test.enc'), JSON.stringify({ refreshToken: 'fixture' }));

  const req = createRequire(import.meta.url);
  let refresh!: (event: unknown) => Promise<{ ok: boolean; errors: string[] }>;
  let oauthRequests = 0;
  runInNewContext(installAccountSwitchIpc('"use strict";'), {
    URL,
    URLSearchParams,
    process: { env: { GRAVMATE_HOME_DIR: home }, platform: 'darwin', resourcesPath: home },
    require(name: string) {
      if (name === 'node:fs') {
        return {
          ...req(name),
          readFileSync(file: string, encoding?: BufferEncoding) {
            if (file === asarPath) throw new Error('EISDIR: virtual ASAR directory');
            return readFileSync(file, encoding);
          },
        };
      }
      if (name === 'original-fs') return req('node:fs');
      if (name !== 'electron') return req(name);
      return {
        ipcMain: { handle(channel: string, handler: typeof refresh) {
          if (channel === 'gravmate:accounts-refresh-quota') refresh = handler;
        } },
        net: { async fetch(url: string, init: RequestInit) {
          assert.equal(url, 'https://oauth2.googleapis.com/token');
          const params = new URLSearchParams(String(init.body));
          assert.equal(params.get('client_id'), clientId);
          oauthRequests++;
          return Response.json({ error: 'invalid_grant' }, { status: 400 });
        } },
      };
    },
  });

  const frame = { url: 'http://localhost:4321/settings' };
  const result = await refresh({ sender: { mainFrame: frame }, senderFrame: frame });
  assert.equal(oauthRequests, 1);
  assert.equal(result.ok, false);
  assert.match(result.errors[0] ?? '', /HTTP 400.*invalid_grant/);
});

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
  let timeoutMessage = '';
  const sentErrors: Array<{ channel: string; payload: unknown }> = [];
  const page = () => ({
    isDestroyed: () => false,
    getURL: () => 'http://localhost:1234',
    send(channel: string, payload: unknown) { sentErrors.push({ channel, payload }); },
  });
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
  assert.match(overlayHtml, /class="ha-plan-pill" data-plan="ultra">Ultra<\/span><\/div><\/div><span class="ha-sw-name">Next account<\/span>/);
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
  assert.equal(timeoutMessage, '');
  assert.equal(sentErrors.length, 1);
  assert.equal(sentErrors[0]!.channel, 'gravmate:accounts-switch-error');
  assert.equal((sentErrors[0]!.payload as { message?: string }).message, '切换超时');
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

test('patchUnifiedCredentialBlob preserves unknown metadata, strips stale id_token, and enforces platform size guards', () => {
  const existingJson = JSON.stringify({
    auth_method: 'unified',
    client_session_id: 'keep-me',
    id_token: 'stale-id-token',
    token: {
      access_token: 'old-access',
      refresh_token: 'old-refresh',
      token_type: 'Bearer',
      expiry: '2025-01-01T00:00:00.000000Z',
      expires_in: 3599,
      custom_token_meta: { bucket: 'u123' },
    },
  });

  // 1. Plain JSON input without new idToken strips stale id_token and keeps unknown fields
  const patchedPlain = patchUnifiedCredentialBlob(existingJson, {
    accessToken: 'new-access',
    refreshToken: '1//new-refresh',
    expiryTimestamp: 1800000000,
    email: 'new@example.test',
  });
  assert.ok(patchedPlain);
  assert.equal(patchedPlain.startsWith('{'), true);
  const parsedPlain = JSON.parse(patchedPlain) as Record<string, unknown>;
  assert.equal(parsedPlain.client_session_id, 'keep-me');
  assert.equal(parsedPlain.id_token_email, 'new@example.test');
  assert.equal('id_token' in parsedPlain, false);
  const tok = parsedPlain.token as Record<string, unknown>;
  assert.equal(tok.access_token, 'new-access');
  assert.equal(tok.refresh_token, '1//new-refresh');
  assert.deepEqual(tok.custom_token_meta, { bucket: 'u123' });

  // 2. go-keyring-base64 input preserves encoding and applies macOS size guard
  const encodedInput = 'go-keyring-base64:' + Buffer.from(existingJson, 'utf8').toString('base64');
  const patchedMac = patchUnifiedCredentialBlob(encodedInput, {
    accessToken: 'new-access',
    refreshToken: '1//new-refresh',
    expiryTimestamp: 1800000000,
    email: 'new@example.test',
    idToken: 'x'.repeat(4000),
    forMacKeychain: true,
  });
  assert.ok(patchedMac);
  assert.equal(patchedMac.startsWith('go-keyring-base64:'), true);
  const macB64 = patchedMac.slice('go-keyring-base64:'.length);
  assert.equal(macB64.length <= 3600, true);
  const decodedMac = JSON.parse(Buffer.from(macB64, 'base64').toString('utf8')) as Record<string, unknown>;
  assert.equal(decodedMac.client_session_id, 'keep-me');
  assert.equal('id_token' in decodedMac, false);

  // 3. Windows size guard drops id_token over 2560 bytes, and throws if still too large
  const patchedWin = patchUnifiedCredentialBlob(existingJson, {
    accessToken: 'new-access',
    refreshToken: '1//new-refresh',
    expiryTimestamp: 1800000000,
    email: 'new@example.test',
    idToken: 'y'.repeat(2600),
    forWinCredMan: true,
  });
  assert.ok(patchedWin);
  assert.equal(Buffer.byteLength(patchedWin) <= 2560, true);
  assert.throws(
    () =>
      patchUnifiedCredentialBlob(existingJson, {
        accessToken: 'a'.repeat(2600),
        refreshToken: '1//new-refresh',
        expiryTimestamp: 1800000000,
        email: 'new@example.test',
        forWinCredMan: true,
      }),
    /credential-too-large/,
  );

  // 4. Rejects non-object or missing-token payloads
  assert.equal(patchUnifiedCredentialBlob('not-json', { accessToken: 'a', refreshToken: 'r', expiryTimestamp: 1, email: 'e' }), null);
  assert.equal(patchUnifiedCredentialBlob('[]', { accessToken: 'a', refreshToken: 'r', expiryTimestamp: 1, email: 'e' }), null);
  assert.equal(patchUnifiedCredentialBlob('{"id_token_email":"a"}', { accessToken: 'a', refreshToken: 'r', expiryTimestamp: 1, email: 'e' }), null);
});

for (const variant of ['win32', 'darwin', 'darwin-2.40.1']) test(variant + ' verifies persistence, restart and live identity before committing', async (t) => {
  const platform = variant === 'win32' ? 'win32' : 'darwin';
  const writes: number[] = [];
  const home = mkdtempSync(join(tmpdir(), 'gravmate-win-switch-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const vault = join(home, 'accounts');
  mkdirSync(join(vault, 'credentials'), { recursive: true });
  const file = join(vault, 'index.json');
  const email = 'target@example.test';
  writeFileSync(file, JSON.stringify({ currentAccountId: 'old', accounts: [{ id: 'new', email }] }));
  writeFileSync(join(vault, 'credentials', 'new.enc'), JSON.stringify({
    refreshToken: 'private-refresh', accessToken: 'private-access', idToken: 'x'.repeat(3000),
    expiryTimestamp: Date.now() / 1000 + 3600,
  }));
  const req = createRequire(import.meta.url);
  const handlers = new Map<string, Function>();
  let mode = 'missing';
  let unblock!: () => void;
  let pid = 42;
  let stored = '';
  let now = Date.now();
  const child = {
    execFileSync(_: string, args: string[]) {
      if (args[0] === 'find-generic-password') {
        if (args[args.indexOf('-a') + 1] === 'antigravity-unified') return '';
        return mode === 'stale' ? '{"refresh_token":"old"}' : stored;
      }
      if (args.includes('-EncodedCommand')) {
        const script = Buffer.from(args[args.indexOf('-EncodedCommand') + 1]!, 'base64').toString('utf16le');
        if (script.includes('antigravity-unified')) return '';
        return mode === 'stale' ? '{"refresh_token":"old"}' : stored;
      }
      if (mode === 'missing') return '';
      return platform === 'darwin' ? pid + ' 1 language_server' : pid + '|1|language_server_windows_x64.exe';
    },
    spawnSync(command: string, args: string[], opts: { input: string }) {
      if (command === 'taskkill') {
        if (mode === 'stop') return { status: 1 };
        if (mode !== 'timeout') pid++;
        return { status: 0 };
      }
      if (mode === 'write') return { status: 1, stderr: 'private-access CredWrite failed: 87' };
      writes.push(pid);
      stored = Buffer.from(platform === 'darwin' ? opts.input.split('go-keyring-base64:')[1]!.trim() : opts.input, 'base64').toString();
      return { status: 0, stdout: 'written' };
    },
  };
  runInNewContext(installAccountSwitchIpc('"use strict";'), {
    URL, Buffer, clearTimeout, Date: class extends Date { static now() { return now; } },
    setTimeout(fn: () => void, delay: number) {
      if (delay === 150) { now += 16000; fn(); return; }
      return setTimeout(fn, delay).unref();
    },
    process: { pid: 1, env: { GRAVMATE_HOME_DIR: home }, platform, kill() {
      if (mode === 'stop') throw new Error('failed');
      if (mode !== 'timeout') pid++;
    } },
    require(name: string) {
      if (name === 'node:os') return { homedir: () => home };
      if (name === 'node:child_process') return child;
      if (name === 'electron') return { app: { getVersion: () => variant === 'darwin-2.40.1' ? '2.40.1' : '2.39.0' }, net: { async fetch() {
        if (mode === 'delayed') await new Promise<void>(resolve => { unblock = resolve; });
        return Response.json({ email: mode === 'wrong' ? 'other@example.test' : email });
      } }, ipcMain: { handle: (key: string, fn: Function) => handlers.set(key, fn) } };
      return req(name);
    },
  });
  const frame = { url: 'http://localhost:4321/settings' };
  const event = { sender: { mainFrame: frame }, senderFrame: frame };
  const start = () => handlers.get('gravmate:accounts-hot-switch')!(event, 'new');
  const finish = handlers.get('gravmate:accounts-switch-result')!;
  const current = () => JSON.parse(readFileSync(file, 'utf8')).currentAccountId;
  for (const [scenario, reason] of Object.entries({
    wrong: 'identity-mismatch', missing: 'server-not-found',
    write: platform === 'darwin' ? 'credential-write' : 'credential-write-win32-87', stale: 'credential-mismatch',
    stop: 'server-stop-failed', timeout: 'server-restart-timeout',
  })) {
    mode = scenario;
    assert.equal((await start()).error, reason);
    assert.equal(current(), 'old');
  }
  mode = 'success';
  assert.equal(finish(event, (await start()).ticket, 'old@example.test').ok, false);
  const enroll = handlers.get('gravmate:accounts-import-current')!;
  const resume = handlers.get('gravmate:accounts-switch-resume')!;
  assert.equal((await enroll(event, { email: 'old@example.test' })).ok, false);
  mode = 'delayed';
  const lateImport = enroll(event, { email });
  mode = 'success';
  const started = await start();
  assert.equal((await enroll(event, { email })).busy, true);
  const nextFrame = { url: 'http://localhost:9876/' };
  const reloaded = { sender: Object.assign(event.sender, { mainFrame: nextFrame }), senderFrame: nextFrame };
  const { ticket } = await resume(reloaded);
  assert.equal(ticket, started.ticket);
  assert.equal(await resume({ sender: { mainFrame: nextFrame }, senderFrame: nextFrame }), null);
  assert.equal(current(), 'old');
  assert.equal(finish(reloaded, ticket, email).ok, true);
  assert.equal(finish(reloaded, ticket, email).ok, false);
  unblock();
  assert.equal((await lateImport).busy, true);
  assert.equal(current(), 'new');
  assert.equal(JSON.parse(stored).id_token, undefined);
  const log = readFileSync(join(vault, 'switch.log'), 'utf8');
  assert.match(log, /identity-mismatch/);
  assert.match(log, /identity-confirmed/);
  assert.doesNotMatch(log, /example.test|private-|xxxxx/);
});

test('2.41.1 with unified marker and existing antigravity-unified entry hot-switches in-place', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'gravmate-unified-switch-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(join(home, '.gemini', 'antigravity-unified-session'), '');
  const vault = join(home, 'accounts');
  mkdirSync(join(vault, 'credentials'), { recursive: true });
  const file = join(vault, 'index.json');
  const email = 'target@example.test';
  writeFileSync(file, JSON.stringify({
    currentAccountId: 'old',
    accounts: [{ id: 'old', email: 'old@example.test' }, { id: 'new', email }],
  }));
  writeFileSync(join(vault, 'credentials', 'new.enc'), JSON.stringify({
    refreshToken: 'private-refresh', accessToken: 'private-access',
    expiryTimestamp: Date.now() / 1000 + 3600,
  }));

  const initialUnifiedJson = JSON.stringify({
    auth_method: 'unified',
    client_owned_tag: 'preserve-me',
    id_token: 'stale-old-id-token',
    token: {
      access_token: 'old-access',
      refresh_token: 'old-refresh',
      token_type: 'Bearer',
      expiry: '2025-01-01T00:00:00.000000Z',
      expires_in: 3599,
      bucket_meta: 'u99449217523ef841',
    },
  });
  const keyring = new Map<string, string>([
    ['antigravity-unified', 'go-keyring-base64:' + Buffer.from(initialUnifiedJson, 'utf8').toString('base64')],
  ]);
  let pid = 100;
  let now = Date.now();
  const child = {
    execFileSync(_: string, args: string[]) {
      if (args[0] === 'find-generic-password') {
        const account = args[args.indexOf('-a') + 1]!;
        const val = keyring.get(account);
        if (!val) throw Object.assign(new Error('not found'), { status: 44 });
        return val;
      }
      return pid + ' 1 language_server';
    },
    spawnSync(_: string, __: string[], opts: { input: string }) {
      const m = /-a\s+(\S+)\s+-w\s+(.+)$/.exec(opts.input.trim());
      if (m) keyring.set(m[1]!, m[2]!.replace(/^"|"$/g, ''));
      return { status: 0, stdout: '' };
    },
  };
  const req = createRequire(import.meta.url);
  const handlers = new Map<string, Function>();
  runInNewContext(installAccountSwitchIpc('"use strict";'), {
    URL, Buffer, clearTimeout, Date: class extends Date { static now() { return now; } },
    setTimeout(fn: () => void, delay: number) {
      if (delay === 150) { now += 16000; fn(); return; }
      return setTimeout(fn, delay).unref();
    },
    process: {
      pid: 1, env: { GRAVMATE_HOME_DIR: home }, platform: 'darwin',
      kill() { pid++; },
    },
    require(name: string) {
      if (name === 'node:os') return { homedir: () => home };
      if (name === 'node:child_process') return child;
      if (name !== 'electron') return req(name);
      return {
        app: { getVersion: () => '2.41.1' },
        net: { async fetch() { return Response.json({ email }); } },
        ipcMain: { handle: (key: string, fn: Function) => handlers.set(key, fn) },
      };
    },
  });
  const frame = { url: 'http://localhost:1234/' };
  const event = { sender: { mainFrame: frame }, senderFrame: frame };

  assert.equal(handlers.get('gravmate:accounts-native-login')!(event), false);
  const started = await handlers.get('gravmate:accounts-hot-switch')!(event, 'new');
  assert.equal(started.ok, true);
  assert.equal(started.hotSwitched, true);
  assert.ok(started.ticket);

  const unifiedRaw = keyring.get('antigravity-unified')!;
  assert.equal(unifiedRaw.startsWith('go-keyring-base64:'), true);
  const unifiedObj = JSON.parse(Buffer.from(unifiedRaw.slice('go-keyring-base64:'.length), 'base64').toString('utf8')) as Record<string, unknown>;
  assert.equal(unifiedObj.client_owned_tag, 'preserve-me');
  assert.equal(unifiedObj.id_token_email, email);
  assert.equal('id_token' in unifiedObj, false);
  const unifiedTok = unifiedObj.token as Record<string, unknown>;
  assert.equal(unifiedTok.refresh_token, 'private-refresh');
  assert.equal(unifiedTok.bucket_meta, 'u99449217523ef841');

  const done = handlers.get('gravmate:accounts-switch-result')!(event, started.ticket, email);
  assert.equal(done.ok, true);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).currentAccountId, 'new');

  // Import-current from antigravity-unified records antigravity_gcp clientKey
  const imported = await handlers.get('gravmate:accounts-import-current')!(event, { email });
  assert.equal(imported.ok, true);
  assert.equal(imported.account.oauthClientKey, 'antigravity_gcp');

  // Identity-unavailable with persisted match signals needsReauth for legacy token upgrade
  const retry = await handlers.get('gravmate:accounts-hot-switch')!(event, 'new');
  assert.equal(retry.ok, true);
  const reauthRes = handlers.get('gravmate:accounts-switch-result')!(event, retry.ticket, '');
  assert.equal(reauthRes.ok, false);
  assert.equal(reauthRes.needsReauth, true);

  // Native login start works even when antigravity-unified exists, and upgrades the vault secret
  assert.equal(handlers.get('gravmate:accounts-native-start')!(event, 'new'), true);
  const upgradedUnified = JSON.stringify({
    auth_method: 'unified',
    id_token_email: email,
    token: {
      access_token: 'upgraded-access',
      refresh_token: 'upgraded-refresh',
      token_type: 'Bearer',
      expiry: '2026-12-18T00:00:00.000000Z',
      expires_in: 3599,
    },
  });
  keyring.set('antigravity-unified', 'go-keyring-base64:' + Buffer.from(upgradedUnified, 'utf8').toString('base64'));
  const nativeDone = handlers.get('gravmate:accounts-native-current')!(event, email);
  assert.equal(nativeDone.currentAccountId, 'new');
  const savedRaw = readFileSync(join(vault, 'credentials', 'new.enc'), 'utf8');
  const savedSecret = JSON.parse(savedRaw.startsWith('GMRAW1:') ? Buffer.from(savedRaw.slice(7), 'base64').toString('utf8') : savedRaw) as Record<string, unknown>;
  assert.equal(savedSecret.refreshToken, 'upgraded-refresh');
  assert.equal(savedSecret.oauthClientKey, 'antigravity_gcp');

  const log = readFileSync(join(vault, 'switch.log'), 'utf8');
  assert.match(log, /unified-keyring-verified[\s\S]*identity-confirmed[\s\S]*legacy-token-reauth-needed[\s\S]*native-secret-upgraded/);
  assert.doesNotMatch(log, /example.test|private-/);
});

test('2.41.1 with unified marker and missing antigravity-unified entry falls back to host login', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'gravmate-native-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  mkdirSync(join(home, '.gemini'), { recursive: true });
  writeFileSync(join(home, '.gemini', 'antigravity-unified-session'), '');
  mkdirSync(join(home, 'accounts'));
  const file = join(home, 'accounts', 'index.json');
  writeFileSync(file, JSON.stringify({ currentAccountId: 'a', accounts: [
    { id: 'a', email: 'a@example.test' }, { id: 'b', email: 'b@example.test' },
  ] }));
  const req = createRequire(import.meta.url);
  const handlers = new Map<string, Function>();
  runInNewContext(installAccountSwitchIpc('"use strict";'), {
    URL, process: { platform: 'darwin', env: { GRAVMATE_HOME_DIR: home } },
    require(name: string) {
      if (name === 'node:os') return { homedir: () => home };
      if (name === 'node:child_process') return {};
      if (name !== 'electron') return req(name);
      return { app: { getVersion: () => '2.41.1' }, ipcMain: {
        handle: (key: string, fn: Function) => handlers.set(key, fn),
      } };
    },
  });
  const frame = { url: 'http://localhost:1234/' };
  const event = { sender: { mainFrame: frame }, senderFrame: frame };
  const call = (suffix: string, value?: string) => handlers.get('gravmate:accounts-' + suffix)!(event, value);
  assert.equal(call('native-login'), true);
  assert.equal((await call('hot-switch', 'b')).error, 'Native sign-in required');
  assert.equal(call('native-start', 'b'), true);
  assert.equal(call('list').currentAccountId, 'a');
  assert.equal(call('native-current', 'b@example.test').currentAccountId, 'b');
  const log = readFileSync(join(home, 'accounts', 'switch.log'), 'utf8');
  assert.match(log, /native-target-confirmed/);
  assert.doesNotMatch(log, /example.test/);
});

test('2.41.1 OAuth discovery parses scopeSets and oauth-start uses flexible-api unified scope', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'gravmate-oauth-unified-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const asarPath = join(home, 'app.asar');
  const enterpriseId = '111111111111-aaaaaaaaaaaaaaaaaaaaaaaaaaaa.apps.googleusercontent.com';
  const unifiedId = '222222222222-bbbbbbbbbbbbbbbbbbbbbbbbbbbb.apps.googleusercontent.com';
  writeFileSync(asarPath, `
    const SIGN_IN_CLIENTS = [
      { clientId: '${enterpriseId}', scopeSets: [[...LS_GOOGLE_SCOPES, 'https://www.googleapis.com/auth/aicode']], prompt: 'consent' },
      { clientId: '${unifiedId}', scopeSets: [LS_GOOGLE_SCOPES, LS_UNIFIED_SCOPES], prompt: 'consent' },
    ];
  `);
  mkdirSync(join(home, 'accounts'), { recursive: true });
  writeFileSync(join(home, 'accounts', 'oauth-clients.json'), JSON.stringify({
    antigravity_enterprise: { clientSecret: 'sec-ent' },
    antigravity_gcp: { clientSecret: 'sec-gcp' },
  }));

  const openedUrls: string[] = [];
  const req = createRequire(import.meta.url);
  const handlers = new Map<string, Function>();
  runInNewContext(installAccountSwitchIpc('"use strict";'), {
    URL, URLSearchParams, Buffer, setTimeout, clearTimeout,
    process: { env: { GRAVMATE_HOME_DIR: home }, platform: 'darwin', resourcesPath: home },
    require(name: string) {
      if (name === 'original-fs') return req('node:fs');
      if (name !== 'electron') return req(name);
      return {
        app: { getVersion: () => '2.41.1' },
        shell: { openExternal: (u: string) => openedUrls.push(u) },
        ipcMain: { handle: (key: string, fn: Function) => handlers.set(key, fn) },
      };
    },
  });
  const frame = { url: 'http://localhost:1234/' };
  const event = { sender: { mainFrame: frame }, senderFrame: frame };
  const oauthPromise = handlers.get('gravmate:accounts-oauth-start')!(event, {});
  await new Promise((r) => setTimeout(r, 80));
  await handlers.get('gravmate:accounts-oauth-cancel')!(event);
  await oauthPromise;

  assert.equal(openedUrls.length, 1);
  const authUrl = new URL(openedUrls[0]!);
  assert.equal(authUrl.searchParams.get('client_id'), unifiedId);
  assert.match(authUrl.searchParams.get('scope') || '', /flexible-api/);
});
