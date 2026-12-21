import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { localizeDesktopShell } from '../src/desktop-shell.ts';
import {
  LOCALE_HOT_UPDATE_IPC_MARKER,
  buildMainProcessLocaleHotUpdateIpcSnippet,
  buildLocalePreferenceIpcSnippet,
} from '../src/locale-hot-update-ipc.ts';

test('buildMainProcessLocaleHotUpdateIpcSnippet produces valid JS and handles newer cached bundles', async () => {
  const snippet = buildMainProcessLocaleHotUpdateIpcSnippet();
  assert.ok(snippet.includes(LOCALE_HOT_UPDATE_IPC_MARKER));
  assert.doesNotThrow(() => new Function(snippet));

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-locale-ipc-'));
  const prevHome = process.env.GRAVMATE_HOME_DIR;
  const prevDisable = process.env.GRAVMATE_DISABLE_LOCALE_UPDATE;
  process.env.GRAVMATE_HOME_DIR = tmpHome;
  process.env.GRAVMATE_DISABLE_LOCALE_UPDATE = '1';

  try {
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    const fakeElectron = {
      ipcMain: {
        handle(channel: string, fn: (...args: unknown[]) => unknown) {
          handlers.set(channel, fn);
        },
      },
      BrowserWindow: {
        getAllWindows: () => [],
      },
    };
    const sandboxGlobal: Record<string, unknown> = {
      require: (id: string) => (id === 'electron' ? fakeElectron : createRequire(import.meta.url)(id)),
      process,
      Buffer,
      setTimeout,
      clearTimeout,
      fetch: undefined,
    };
    sandboxGlobal.globalThis = sandboxGlobal;
    vm.runInNewContext(snippet, sandboxGlobal);

    assert.ok(handlers.has('gravmate:get-locale-bundle'));
    assert.ok(handlers.has('gravmate:check-locale-updates'));

    const getBundle = handlers.get('gravmate:get-locale-bundle')!;
    const saveLocale = handlers.get('gravmate:set-locale-pref')!;
    const readLocale = handlers.get('gravmate:get-locale-pref')!;
    for (const locale of ['fr', 'pt-BR', 'en-XA']) {
      await saveLocale({}, locale);
      assert.equal(await readLocale(), locale);
      assert.equal(await getBundle({}, locale), null);
    }
    await saveLocale({}, 'unsupported');
    assert.equal(await readLocale(), 'en-XA');
    // No cache yet -> returns null
    assert.equal(await getBundle({}, 'zh-CN'), null);

    // Write a newer cached bundle into GRAVMATE_HOME_DIR/locales
    const localesDir = path.join(tmpHome, 'locales');
    fs.mkdirSync(localesDir, { recursive: true });
    const bundleContent = JSON.stringify({
      locale: 'zh-CN',
      exact: { 'Remote Test Key': '远程测试键' },
      patterns: [],
    });
    const sha256 = crypto.createHash('sha256').update(bundleContent, 'utf8').digest('hex');
    fs.writeFileSync(path.join(localesDir, 'zh-CN.json'), bundleContent, 'utf8');
    fs.writeFileSync(
      path.join(localesDir, 'manifest.json'),
      JSON.stringify({
        schemaVersion: 1,
        version: '9.9.9',
        generatedAt: '2099-01-01T00:00:00.000Z',
        locales: { 'zh-CN': { sha256, file: 'zh-CN.json' } },
      }),
      'utf8',
    );

    const result = (await getBundle({}, 'zh-CN')) as { bundle?: { exact?: Record<string, string> } } | null;
    assert.equal(result?.bundle?.exact?.['Remote Test Key'], '远程测试键');
  } finally {
    if (prevHome === undefined) delete process.env.GRAVMATE_HOME_DIR;
    else process.env.GRAVMATE_HOME_DIR = prevHome;
    if (prevDisable === undefined) delete process.env.GRAVMATE_DISABLE_LOCALE_UPDATE;
    else process.env.GRAVMATE_DISABLE_LOCALE_UPDATE = prevDisable;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('localized dist/menu.js merges newer external menu-labels.json over built-in labels', () => {
  const sampleMenu = `
"use strict";
const electron_1 = require("electron");
function setupMenu() {
    const menu = electron_1.Menu.buildFromTemplate([{ label: 'New Remote Menu Item' }, { label: 'Rename' }]);
    electron_1.Menu.setApplicationMenu(menu);
}
setupMenu();
`;
  const patched = localizeDesktopShell('dist/menu.js', sampleMenu, 'zh-CN');
  assert.doesNotThrow(() => new Function('require', patched));

  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-menu-ext-'));
  const prevHome = process.env.GRAVMATE_HOME_DIR;
  process.env.GRAVMATE_HOME_DIR = tmpHome;

  try {
    const localesDir = path.join(tmpHome, 'locales');
    fs.mkdirSync(localesDir, { recursive: true });
    fs.writeFileSync(
      path.join(localesDir, 'manifest.json'),
      JSON.stringify({ schemaVersion: 1, generatedAt: '2099-01-01T00:00:00.000Z', locales: {} }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(localesDir, 'menu-labels.json'),
      JSON.stringify({
        'zh-CN': {
          menuLabels: {
            'New Remote Menu Item': '远程新菜单项',
          },
        },
      }),
      'utf8',
    );

    let capturedMenu: { items: Array<{ label: string }> } | null = null;
    const fakeElectron = {
      app: { name: 'Antigravity' },
      Menu: {
        buildFromTemplate(tpl: Array<{ label: string }>) {
          return { items: tpl.map((x) => ({ ...x })) };
        },
        setApplicationMenu(menu: { items: Array<{ label: string }> }) {
          capturedMenu = menu;
        },
      },
    };
    const sandboxGlobal: Record<string, unknown> = {
      require: (id: string) => (id === 'electron' ? fakeElectron : createRequire(import.meta.url)(id)),
      process,
    };
    vm.runInNewContext(patched, sandboxGlobal);

    assert.ok(capturedMenu);
    assert.deepEqual(
      Array.from((capturedMenu as { items: Array<{ label: string }> }).items.map((i) => i.label)),
      ['远程新菜单项', '重命名'],
    );
  } finally {
    if (prevHome === undefined) delete process.env.GRAVMATE_HOME_DIR;
    else process.env.GRAVMATE_HOME_DIR = prevHome;
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('signed payload replaces legacy five-locale IPC and keeps one synchronous reader', (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-pref-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const handlers = new Map<string, (...args: unknown[]) => unknown>();
  const ipcMain = Object.assign(new EventEmitter(), {
    handle(channel: string, fn: (...args: unknown[]) => unknown) {
      assert.equal(handlers.has(channel), false);
      handlers.set(channel, fn);
    },
    removeHandler(channel: string) { handlers.delete(channel); },
  });
  const get = 'gravmate:get-locale-pref';
  const set = 'gravmate:set-locale-pref';
  ipcMain.handle(get, () => 'en');
  ipcMain.handle(set, () => ({ ok: false }));
  ipcMain.on(get + '-sync', () => assert.fail('stale preference reader'));
  const context = vm.createContext({
    process: { env: { GRAVMATE_HOME_DIR: home }, pid: process.pid },
    require: (id: string) => id === 'electron' ? { ipcMain } : createRequire(import.meta.url)(id),
  });
  const snippet = buildLocalePreferenceIpcSnippet();
  vm.runInContext(snippet, context);
  vm.runInContext(snippet, context);
  assert.equal(ipcMain.listenerCount(get + '-sync'), 1);
  for (const locale of ['fr', 'pt-BR', 'en-XA', 'zh-CN']) {
    handlers.get(set)!({}, locale);
    const event = { returnValue: null };
    ipcMain.emit(get + '-sync', event);
    assert.equal(event.returnValue, locale);
    assert.equal(handlers.get(get)!(), locale);
  }
});
