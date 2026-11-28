import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createPackageWithOptions, extractFile, statFile } from '@electron/asar';
import {
  buildLoaderSnippet,
  injectHtml,
  injectPreloadJs,
  isHtmlPatched,
  isJsPatched,
  removeInjection,
  removeJsInjection,
} from '../src/injector.ts';
import { applyPatch, getStatus, restorePatch } from '../src/patcher.ts';
import { localizeDesktopShell } from '../src/desktop-shell.ts';

describe('HTML & Preload JS injectors', () => {
  it('injects HTML idempotently and removes cleanly', () => {
    const html = '<!doctype html><html><head><title>App</title></head><body><div id="root"></div></body></html>';
    const snippet = buildLoaderSnippet('/tmp/runtime.js');

    const once = injectHtml(html, snippet);
    assert.equal(isHtmlPatched(once), true);
    assert.ok(once.includes('file:///tmp/runtime.js'));

    const twice = injectHtml(once, snippet);
    assert.equal(twice, once);

    const removed = removeInjection(twice);
    assert.equal(isHtmlPatched(removed), false);
    assert.equal(removed, html);
  });

  it('injects preload JS idempotently and removes cleanly', () => {
    const js = 'console.log("original preload");';
    const once = injectPreloadJs(js, '/tmp/runtime.js', 'console.log("ha");');
    assert.equal(isJsPatched(once), true);
    assert.ok(once.includes('console.log("ha");'));

    const twice = injectPreloadJs(once, '/tmp/runtime.js', 'console.log("ha");');
    assert.equal(twice, once);

    const removed = removeJsInjection(twice);
    assert.equal(isJsPatched(removed), false);
    assert.equal(removed, js);
  });
});

describe('Patcher end-to-end on mock Antigravity 2.0 app.asar (dist/preload.js + unpacked)', () => {
  it('backs up, patches dist/preload.js without touching app.asar.unpacked, and restores cleanly', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-cli-test-'));
    const haHome = path.join(tmpRoot, 'ha-home');
    const mockSrc = path.join(tmpRoot, 'mock-app-src');
    const mockAsar = path.join(tmpRoot, 'app.asar');
    const mockRuntime = path.join(tmpRoot, 'runtime.js');

    const prevHome = process.env.HA_HOME_DIR;
    process.env.HA_HOME_DIR = haHome;

    try {
      fs.mkdirSync(path.join(mockSrc, 'dist'), { recursive: true });
      fs.mkdirSync(path.join(mockSrc, 'native'), { recursive: true });
      const originalPreload = 'const { contextBridge } = require("electron");\n';
      const originalMain = "const quitDialog = { title: 'Confirm Quit', buttons: ['Cancel', 'Quit'] };\n";
      fs.writeFileSync(path.join(mockSrc, 'dist', 'preload.js'), originalPreload, 'utf8');
      fs.writeFileSync(path.join(mockSrc, 'dist', 'main.js'), originalMain, 'utf8');
      fs.writeFileSync(path.join(mockSrc, 'dist', 'updater.js'), '// No recognized update labels', 'utf8');
      fs.writeFileSync(path.join(mockSrc, 'other.txt'), 'keep me intact', 'utf8');
      fs.writeFileSync(path.join(mockSrc, 'native', 'addon.node'), 'fake-native-binary', 'utf8');
      fs.writeFileSync(mockRuntime, 'console.log("ha runtime");', 'utf8');

      await createPackageWithOptions(mockSrc, mockAsar, {
        unpack: '*.node',
      });

      const applied = await applyPatch({
        appPath: mockAsar,
        runtimeSourcePath: mockRuntime,
      });
      assert.deepEqual(applied.patchedFiles, ['dist/main.js', 'dist/preload.js']);

      const patchedJs = extractFile(mockAsar, 'dist/preload.js').toString('utf8');
      assert.equal(isJsPatched(patchedJs), true);
      const patchedMain = extractFile(mockAsar, 'dist/main.js').toString('utf8');
      assert.ok(patchedMain.startsWith("const quitDialog = { title: '确认退出', buttons: ['取消', '退出'] };\n"));
      assert.ok(patchedMain.includes('ha:get-session-usage'));
      assert.equal(extractFile(mockAsar, 'dist/updater.js').toString('utf8'), '// No recognized update labels');
      assert.equal(extractFile(mockAsar, 'other.txt').toString('utf8'), 'keep me intact');
      const unpackedStat = statFile(mockAsar, 'native/addon.node') as { unpacked?: boolean };
      assert.equal(unpackedStat.unpacked, true);

      const statusPatched = getStatus({ appPath: mockAsar });
      assert.equal(statusPatched.isPatched, true);
      assert.equal(statusPatched.hasBackup, true);
      assert.equal(statusPatched.runtimeSynced, true);

      restorePatch({ appPath: mockAsar });
      const restoredJs = extractFile(mockAsar, 'dist/preload.js').toString('utf8');
      assert.equal(restoredJs, originalPreload);
      assert.equal(extractFile(mockAsar, 'dist/main.js').toString('utf8'), originalMain);

      const statusRestored = getStatus({ appPath: mockAsar });
      assert.equal(statusRestored.isPatched, false);
    } finally {
      if (prevHome === undefined) {
        delete process.env.HA_HOME_DIR;
      } else {
        process.env.HA_HOME_DIR = prevHome;
      }
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});

describe('Desktop shell locale patches', () => {
  const mainSource = "const quitDialog = { title: 'Confirm Quit', buttons: ['Cancel', 'Quit'] };\n";

  it('localizes to zh-CN by default and supports explicit locales', () => {
    assert.ok(localizeDesktopShell('dist/main.js', mainSource).includes('确认退出'));
    assert.ok(localizeDesktopShell('dist/main.js', mainSource, 'zh-TW').includes('確認退出'));
    assert.ok(localizeDesktopShell('dist/main.js', mainSource, 'ja-JP').includes('終了の確認'));
    assert.ok(localizeDesktopShell('dist/main.js', mainSource, 'ko-KR').includes('종료 확인'));
  });

  it('localizes the native menu helper per locale', () => {
    const menuSource = 'electron_1.Menu.setApplicationMenu(menu);';
    for (const [locale, label] of [
      ['zh-CN', '文件'],
      ['ja-JP', 'ファイル'],
      ['ko-KR', '파일'],
    ] as const) {
      const patched = localizeDesktopShell('dist/menu.js', menuSource, locale);
      assert.ok(patched.includes('function haLocalizeMenu(menu)'), locale);
      assert.ok(patched.includes(label), locale);
    }
  });
});
