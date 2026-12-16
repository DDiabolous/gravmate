import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPackage, createPackageWithOptions, extractFile, statFile } from '@electron/asar';
import {
  buildLoaderSnippet,
  injectHtml,
  injectPreloadJs,
  isHtmlPatched,
  isJsPatched,
  removeInjection,
  removeJsInjection,
} from '../src/injector.ts';
import {
  buildLinuxSystemdUnit,
  buildMacLaunchAgentPlist,
  checkAndAutoApply,
} from '../src/autostart.ts';
import { getPlatformAppCandidates, locateAntigravityApp } from '../src/locator.ts';
import { sha256File } from '../src/backup.ts';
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
    const once = injectPreloadJs(js);
    assert.equal(isJsPatched(once), true);
    // The runtime is not embedded any more: the Loader fetches it from the main process.
    assert.ok(once.includes('gravmate:payload-runtime'));
    assert.ok(once.length < js.length + 6000);
    assert.doesNotThrow(() => new Function('require', once));

    const twice = injectPreloadJs(once);
    assert.equal(twice, once);

    const removed = removeJsInjection(twice);
    assert.equal(isJsPatched(removed), false);
    assert.equal(removed, js);
  });
});

describe('Patcher end-to-end on mock Antigravity 2.0 app.asar (dist/preload.js + unpacked)', () => {
  it('keeps the native language when CLI apply omits --locale and restores it after an explicit translation', async (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-apply-locale-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const src = path.join(tmp, 'src', 'dist');
    const asar = path.join(tmp, 'app.asar');
    const runtime = path.join(tmp, 'runtime.js');
    const settings = path.join(tmp, 'settings');
    const menu = 'electron_1.Menu.setApplicationMenu(menu);';
    fs.mkdirSync(src, { recursive: true });
    fs.writeFileSync(path.join(src, 'menu.js'), menu);
    fs.writeFileSync(path.join(src, 'main.js'), "const quitDialog = { title: 'Confirm Quit', buttons: ['Cancel', 'Quit'] };");
    fs.writeFileSync(path.join(src, 'preload.js'), '// Upstream preload');
    fs.writeFileSync(runtime, '// GravMate runtime');
    await createPackage(path.dirname(src), asar);

    const apply = (...args: string[]) => execFileSync(process.execPath, [
      fileURLToPath(new URL('../src/index.ts', import.meta.url)),
      'apply', '--app-path', asar, '--runtime', runtime, ...args,
    ], { env: { ...process.env, GRAVMATE_HOME_DIR: settings, HA_HOME_DIR: path.join(tmp, 'legacy') } });
    const read = (file: string) => extractFile(asar, `dist/${file}.js`).toString();

    apply();
    assert.match(read('menu'), /gravmateLocalizeMenu/);
    assert.match(read('main'), /Confirm Quit/);
    assert.match(read('main'), /gravmate:get-locale-bundle/);
    assert.match(read('preload'), /__GRAVMATE_DEFAULT_LOCALE__ = 'en'/);

    apply('--locale', 'zh-CN');
    assert.match(read('menu'), /gravmateLocalizeMenu/);
    assert.match(read('main'), /确认退出/);
    assert.doesNotMatch(read('preload'), /__GRAVMATE_DEFAULT_LOCALE__/);

    apply();
    assert.match(read('menu'), /gravmateLocalizeMenu/);
    assert.match(read('main'), /Confirm Quit/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(settings, 'manifest.json'), 'utf8')).locale, 'en');
  });

  it('restores and reapplies using the original backup from HA_HOME_DIR', async (t) => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-legacy-test-'));
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    const currentHome = path.join(tmpRoot, 'gravmate');
    const legacyHome = path.join(tmpRoot, 'legacy');
    const previousHomes = {
      GRAVMATE_HOME_DIR: process.env.GRAVMATE_HOME_DIR,
      HA_HOME_DIR: process.env.HA_HOME_DIR,
    };
    t.after(() => {
      for (const [name, value] of Object.entries(previousHomes)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    });
    process.env.GRAVMATE_HOME_DIR = currentHome;
    process.env.HA_HOME_DIR = legacyHome;

    const srcDir = path.join(tmpRoot, 'app');
    const asarPath = path.join(tmpRoot, 'app.asar');
    const backupPath = path.join(legacyHome, 'original.asar');
    const runtime = path.join(tmpRoot, 'runtime.js');
    const preload = path.join(srcDir, 'dist', 'preload.js');
    const appVersion = '2.37.0';
    fs.mkdirSync(path.dirname(preload), { recursive: true });
    fs.mkdirSync(legacyHome);
    fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ version: appVersion }));
    fs.writeFileSync(runtime, '// GravMate runtime');
    fs.writeFileSync(preload, '// Original preload');
    await createPackage(srcDir, backupPath);
    fs.writeFileSync(preload, '// Original preload\n/* handsome-antigravity:start */\n// Old runtime\n/* handsome-antigravity:end */');
    await createPackage(srcDir, asarPath);

    const originalSha256 = sha256File(backupPath);
    const patchedSha256 = sha256File(asarPath);
    fs.writeFileSync(path.join(legacyHome, 'manifest.json'), JSON.stringify({
      asarPath, appVersion, backupPath, originalSha256, patchedSha256,
    }));
    const legacyPatched = fs.readFileSync(asarPath);

    assert.equal(getStatus({ appPath: asarPath }).isPatched, true);
    restorePatch();
    assert.equal(sha256File(asarPath), originalSha256);

    fs.rmSync(currentHome, { recursive: true });
    fs.writeFileSync(asarPath, legacyPatched);
    await applyPatch({ appPath: asarPath, runtimeSourcePath: runtime });
    const newPreload = extractFile(asarPath, 'dist/preload.js').toString('utf8');
    assert.ok(isJsPatched(newPreload));
    assert.ok(!newPreload.includes('handsome-antigravity:start'));

    // Simulate a previous upgrade that used the old patched archive as its backup.
    fs.writeFileSync(path.join(currentHome, 'manifest.json'), JSON.stringify({
      asarPath, appVersion,
      originalSha256: patchedSha256,
      patchedSha256: sha256File(asarPath),
      backupPath: path.join(currentHome, 'incorrect.asar'),
    }));
    restorePatch({ appPath: asarPath });
    assert.equal(sha256File(asarPath), originalSha256);
  });

  it('backs up, patches dist/preload.js without touching app.asar.unpacked, and restores cleanly', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-cli-test-'));
    const haHome = path.join(tmpRoot, 'ha-home');
    const mockSrc = path.join(tmpRoot, 'mock-app-src');
    const mockAsar = path.join(tmpRoot, 'app.asar');
    const mockRuntime = path.join(tmpRoot, 'runtime.js');

    const prevHome = process.env.GRAVMATE_HOME_DIR;
    process.env.GRAVMATE_HOME_DIR = haHome;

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

      const staged = () => fs.readdirSync(tmpRoot).some(name => name.startsWith('app.asar.') && name.endsWith('.tmp'));
      let prepared = false;
      const applied = await applyPatch({
        appPath: mockAsar,
        runtimeSourcePath: mockRuntime,
        beforeReplace() {
          assert.ok(staged());
          prepared = true;
        },
      });
      assert.ok(prepared && !staged());
      assert.deepEqual(applied.patchedFiles, ['dist/main.js', 'dist/preload.js']);

      const patchedJs = extractFile(mockAsar, 'dist/preload.js').toString('utf8');
      assert.equal(isJsPatched(patchedJs), true);
      const patchedMain = extractFile(mockAsar, 'dist/main.js').toString('utf8');
      assert.ok(patchedMain.includes("const quitDialog = { title: '确认退出', buttons: ['取消', '退出'] };\n"));
      assert.ok(patchedMain.includes('gravmate:get-session-usage'));
      assert.equal(extractFile(mockAsar, 'dist/updater.js').toString('utf8'), '// No recognized update labels');
      assert.equal(extractFile(mockAsar, 'other.txt').toString('utf8'), 'keep me intact');
      const unpackedStat = statFile(mockAsar, 'native/addon.node') as { unpacked?: boolean };
      assert.equal(unpackedStat.unpacked, true);

      const statusPatched = getStatus({ appPath: mockAsar });
      assert.equal(statusPatched.isPatched, true);
      assert.equal(statusPatched.hasBackup, true);
      assert.equal(statusPatched.runtimeSynced, true);

      let disabled = false;
      const afterRestore = () => {
        assert.equal(getStatus({ appPath: mockAsar }).isPatched, false);
        disabled = true;
      };
      assert.throws(() => restorePatch({
        appPath: mockAsar,
        beforeReplace() { throw new Error('still running'); },
        afterRestore,
      }), /still running/);
      assert.equal(disabled, false);
      assert.equal(getStatus({ appPath: mockAsar }).isPatched, true);
      assert.equal(staged(), false);
      restorePatch({ appPath: mockAsar, beforeReplace() { assert.ok(staged()); }, afterRestore });
      assert.ok(disabled);
      const restoredJs = extractFile(mockAsar, 'dist/preload.js').toString('utf8');
      assert.equal(restoredJs, originalPreload);
      assert.equal(extractFile(mockAsar, 'dist/main.js').toString('utf8'), originalMain);

      const statusRestored = getStatus({ appPath: mockAsar });
      assert.equal(statusRestored.isPatched, false);
    } finally {
      if (prevHome === undefined) {
        delete process.env.GRAVMATE_HOME_DIR;
      } else {
        process.env.GRAVMATE_HOME_DIR = prevHome;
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

  it('localizes the native menu helper dynamically from locale-pref.json or system locale', (t) => {
    const menuSource = 'electron_1.Menu.setApplicationMenu(menu);';
    const patched = localizeDesktopShell('dist/menu.js', menuSource, 'en');
    assert.ok(patched.includes('function gravmateLocalizeMenu(menu, overrideLocale)'));
    assert.ok(patched.includes('文件'));
    assert.ok(patched.includes('ファイル'));
    assert.ok(patched.includes('파일'));

    const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-menu-locale-'));
    const prevHome = process.env.GRAVMATE_HOME_DIR;
    process.env.GRAVMATE_HOME_DIR = tmpHome;
    t.after(() => {
      if (prevHome === undefined) delete process.env.GRAVMATE_HOME_DIR;
      else process.env.GRAVMATE_HOME_DIR = prevHome;
      delete (globalThis as Record<string, unknown>).__GRAVMATE_REFRESH_MENU__;
      fs.rmSync(tmpHome, { recursive: true, force: true });
    });

    let sysLocale = 'zh-CN';
    let appliedMenu: { items: Array<{ label: string }> } | null = null;
    const electron_1 = {
      app: { name: 'Antigravity', getLocale: () => sysLocale },
      Menu: {
        setApplicationMenu(m: { items: Array<{ label: string }> }) { appliedMenu = m; },
        getApplicationMenu() { return appliedMenu; },
        buildFromTemplate(tpl: unknown) { return tpl; },
      },
    };
    const cjsRequire = createRequire(import.meta.url);
    const run = new Function('require', 'electron_1', 'menu', patched);

    // 1. Without locale-pref.json: follows system language (zh-CN)
    const menu1 = { items: [{ label: 'File' }, { label: 'Edit' }, { label: 'About Antigravity' }] };
    run(cjsRequire, electron_1, menu1);
    assert.deepEqual(menu1.items.map((i) => i.label), ['文件', '编辑', '关于 Antigravity']);

    // 2. Without locale-pref.json on an English OS: keeps English
    sysLocale = 'en-US';
    const menu2 = { items: [{ label: 'File' }, { label: 'Edit' }] };
    run(cjsRequire, electron_1, menu2);
    assert.deepEqual(menu2.items.map((i) => i.label), ['File', 'Edit']);

    // 3. With locale-pref.json set to ja-JP: overrides system language
    fs.writeFileSync(path.join(tmpHome, 'locale-pref.json'), JSON.stringify({ locale: 'ja-JP' }), 'utf8');
    const menu3 = { items: [{ label: 'File' }, { label: 'View' }] };
    run(cjsRequire, electron_1, menu3);
    assert.deepEqual(menu3.items.map((i) => i.label), ['ファイル', '表示']);

    // 4. Live refresh via __GRAVMATE_REFRESH_MENU__ switches to zh-CN and back to en
    const refresh = (globalThis as Record<string, unknown>).__GRAVMATE_REFRESH_MENU__ as (loc: string) => void;
    refresh('zh-CN');
    assert.deepEqual(menu3.items.map((i) => i.label), ['文件', '显示']);
    refresh('en');
    assert.deepEqual(menu3.items.map((i) => i.label), ['File', 'View']);
  });
});

describe('Cross-platform Antigravity locator (macOS / Windows / Linux)', () => {
  it('generates standard Windows and Linux candidate install paths', () => {
    const winCandidates = getPlatformAppCandidates(
      'win32',
      { LOCALAPPDATA: 'C:\\Users\\demo\\AppData\\Local', PROGRAMFILES: 'D:\\Programs' },
      'C:\\Users\\demo',
    );
    assert.ok(winCandidates.includes('C:\\Users\\demo\\AppData\\Local\\Programs\\Antigravity'));
    assert.ok(winCandidates.includes('D:\\Programs\\Antigravity'));

    const linuxCandidates = getPlatformAppCandidates('linux', {}, '/home/demo');
    assert.ok(linuxCandidates.includes('/opt/Antigravity'));
    assert.ok(linuxCandidates.includes('/usr/lib/antigravity'));
    assert.ok(linuxCandidates.includes('/home/demo/.local/share/Antigravity'));
  });

  it('locates Windows/Linux resources/app.asar and reads version from package.json', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-locator-test-'));
    try {
      const appDir = path.join(tmpRoot, 'Antigravity');
      const srcDir = path.join(tmpRoot, 'src');
      fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
      fs.mkdirSync(srcDir, { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ name: 'antigravity', version: '2.35.2' }));

      const asarPath = path.join(appDir, 'resources', 'app.asar');
      await createPackage(srcDir, asarPath);

      const loc = locateAntigravityApp(appDir);
      assert.equal(loc.appPath, appDir);
      assert.equal(loc.asarPath, asarPath);
      assert.equal(loc.version, '2.35.2');
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('auto-reapplies patch when app.asar changes and skips when up-to-date', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-autoapply-test-'));
    const prevHome = process.env.GRAVMATE_HOME_DIR;
    process.env.GRAVMATE_HOME_DIR = path.join(tmpRoot, 'ha-home');

    try {
      const srcDir = path.join(tmpRoot, 'asar-src');
      fs.mkdirSync(path.join(srcDir, 'dist'), { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ version: '2.35.2' }));
      fs.writeFileSync(path.join(srcDir, 'dist', 'preload.js'), '// preload\n');

      const mockAsar = path.join(tmpRoot, 'app.asar');
      await createPackage(srcDir, mockAsar);
      const mockRuntime = path.join(tmpRoot, 'runtime.js');
      fs.writeFileSync(mockRuntime, 'console.log("ha");\n');

      // 1. First run: unpatched -> applies patch
      const res1 = await checkAndAutoApply({
        appPath: mockAsar,
        runtimeSourcePath: mockRuntime,
        locale: 'zh-CN',
        forceWhenRunning: true,
      });
      assert.equal(res1.status, 'applied');

      // 2. Second run: unchanged -> up-to-date
      const res2 = await checkAndAutoApply({
        appPath: mockAsar,
        runtimeSourcePath: mockRuntime,
        forceWhenRunning: true,
      });
      assert.equal(res2.status, 'up-to-date');

      // 3. Simulate client update overwriting app.asar -> auto-reapplies!
      fs.writeFileSync(path.join(srcDir, 'package.json'), JSON.stringify({ version: '2.36.0' }));
      await createPackage(srcDir, mockAsar);
      const res3 = await checkAndAutoApply({
        appPath: mockAsar,
        runtimeSourcePath: mockRuntime,
        forceWhenRunning: true,
      });
      assert.equal(res3.status, 'applied');
      assert.equal(res3.version, '2.36.0');
      assert.equal(isJsPatched(extractFile(mockAsar, 'dist/preload.js').toString('utf8')), true);

      // 4. Sanity check macOS plist & Linux systemd unit generation
      const plist = buildMacLaunchAgentPlist({
        nodePath: '/usr/local/bin/node',
        cliEntryPath: '/path/to/index.js',
        locale: 'zh-CN',
        logPath: '/tmp/autostart.log',
      });
      assert.ok(plist.includes('<string>com.gravmate.watch</string>'));
      assert.ok(plist.includes('<string>watch</string>'));

      const unit = buildLinuxSystemdUnit({
        nodePath: '/usr/bin/node',
        cliEntryPath: '/path/to/index.js',
        locale: 'zh-CN',
      });
      assert.ok(unit.includes('ExecStart=/usr/bin/node /path/to/index.js watch --locale zh-CN'));
    } finally {
      if (prevHome === undefined) delete process.env.GRAVMATE_HOME_DIR;
      else process.env.GRAVMATE_HOME_DIR = prevHome;
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
