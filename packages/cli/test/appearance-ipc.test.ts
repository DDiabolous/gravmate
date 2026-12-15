import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import {
  APPEARANCE_IPC_MARKER,
  buildMainProcessAppearanceIpcSnippet,
  LOADING_OVERLAY_MARKER,
  patchLoadingOverlaySource,
} from '../src/appearance-ipc.ts';
import { isDesktopShellFile, localizeDesktopShell } from '../src/desktop-shell.ts';
import { createCodexPetSync } from '../src/codex-pet-sync.ts';
import { isWindowsProgramFilesPath } from '../src/windows-autostart.ts';

const SAMPLE_LOADING_OVERLAY = `"use strict";
function getLoadingHtml(foregroundColor, backgroundColor) {
  return '<html></html>';
}
function attachLoadingOverlay(win, foregroundColor, backgroundColor) {
  const view = { webContents: { loadURL() {}, loadFile() {}, on() {} } };
  const html = getLoadingHtml(foregroundColor, backgroundColor);
    void view.webContents.loadURL(\`data:text/html;charset=utf-8,\${encodeURIComponent(html)}\`);
  let cleanedUp = false;
  const cleanupOverlay = () => { cleanedUp = true; };
  hubContents?.once('did-finish-load', cleanupOverlay);
  win.once?.('closed', () => {
    hubContents?.off?.('did-finish-load', cleanupOverlay);
    cleanupOverlay();
  });
}
`;

test('patchLoadingOverlaySource patches loadingOverlay.js idempotently with valid JS', () => {
  const patched = patchLoadingOverlaySource(SAMPLE_LOADING_OVERLAY);
  assert.ok(patched.includes(LOADING_OVERLAY_MARKER));
  assert.ok(patched.includes('__haGetSplashHtml'));
  assert.ok(patched.includes('__haFinishOverlay'));

  // Syntactically valid JavaScript
  assert.doesNotThrow(() => new Function(patched));

  // Idempotent on second pass
  assert.equal(patchLoadingOverlaySource(patched), patched);
});

test('patchLoadingOverlaySource handles Antigravity 2.37+ 3-arg getLoadingHtml and never half-patches', () => {
  const sample237 = `"use strict";
function getLoadingHtml(foregroundColor, backgroundColor, controlsToken) {
  return '<html></html>';
}
function attachLoadingOverlay(win, foregroundColor, backgroundColor, options = {}) {
  const view = { webContents: { loadURL() {}, loadFile() {}, on() {}, off() {} } };
  const token = options.customWindowControls ? 'abc' : undefined;
  const html = getLoadingHtml(foregroundColor, backgroundColor, token);
  view.webContents.on?.('will-navigate', () => {});
  void view.webContents.loadURL(\`data:text/html;charset=utf-8,\${encodeURIComponent(html)}\`);
  let cleanedUp = false;
  const cleanupOverlay = () => { cleanedUp = true; };
  hubContents?.once('did-finish-load', cleanupOverlay);
  win.once?.('closed', () => {
    hubContents?.off?.('did-finish-load', cleanupOverlay);
    cleanupOverlay();
  });
}
`;
  const patched = patchLoadingOverlaySource(sample237);
  assert.ok(patched.includes('const __haSplashCfg = __haReadSplashConfig();'));
  assert.ok(patched.includes('__haFinishOverlay'));
  assert.doesNotThrow(() => new Function(patched));

  // If loadURL line is missing, must return source untouched instead of emitting half-patched code
  const incompatible = sample237.replace(
    'void view.webContents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);',
    'void view.webContents.loadFile("index.html");',
  );
  assert.equal(patchLoadingOverlaySource(incompatible), incompatible);
});

test('2.40 multiline loading overlay preserves window controls and survives repeated patching', () => {
  const source = SAMPLE_LOADING_OVERLAY.replace('void view.webContents.loadURL(',
    "view.webContents.on?.('will-navigate', onWillNavigate);\r\n  void view.webContents.loadURL(\r\n    // eslint-disable-next-line no-restricted-syntax -- window controls\r\n    ");
  for (const external of [true, false]) {
    const patched = patchLoadingOverlaySource(source, external);
    assert.ok(patched.includes(LOADING_OVERLAY_MARKER));
    assert.ok(patched.includes("view.webContents.on?.('will-navigate', onWillNavigate)"));
    assert.ok(patched.includes('__haFinishOverlay'));
    assert.doesNotThrow(() => new Function(patched));
    assert.equal(patchLoadingOverlaySource(patched, external), patched);
  }
  const unsupported = source.replace('encodeURIComponent(html)', 'encodeURIComponent(otherHtml)');
  assert.equal(patchLoadingOverlaySource(unsupported), unsupported);
});

test('desktop-shell recognizes and patches dist/loadingOverlay.js', () => {
  assert.equal(isDesktopShellFile('dist/loadingOverlay.js'), true);
  const patched = localizeDesktopShell('dist/loadingOverlay.js', SAMPLE_LOADING_OVERLAY, 'zh-CN');
  assert.ok(patched.includes(LOADING_OVERLAY_MARKER));
});

test('buildMainProcessAppearanceIpcSnippet produces valid JS with expected IPC channels', () => {
  const snippet = buildMainProcessAppearanceIpcSnippet();
  assert.ok(snippet.includes(APPEARANCE_IPC_MARKER));
  assert.ok(snippet.includes('gravmate:get-appearance-prefs'));
  assert.ok(snippet.includes('gravmate:save-appearance-prefs'));
  assert.ok(snippet.includes('gravmate:splash-ready'));
  assert.ok(snippet.includes('gravmate:list-themes'));
  assert.ok(snippet.includes('gravmate:get-theme-bundle'));
  assert.ok(snippet.includes('gravmate:import-ha-theme'));
  assert.ok(snippet.includes('gravmate:delete-theme'));
  assert.ok(snippet.includes('gravmate:list-pets'));
  assert.ok(snippet.includes('gravmate:import-codex-pet'));
  assert.ok(snippet.includes('gravmate:sync-codex-pets'));
  assert.ok(snippet.includes('gravmate:get-pet-sheet'));
  assert.ok(snippet.includes('gravmate:desktop-pet-get-init'));
  assert.ok(snippet.includes('gravmate:pet-sync-state'));
  assert.doesNotThrow(() => new Function(snippet));
});

test('resource imports enforce package IDs and bound archive inflation', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-appearance-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const home = path.join(root, 'home');
  fs.mkdirSync(home);
  const source = path.join(root, 'import');
  fs.mkdirSync(source);
  const codexHome = path.join(root, 'codex');
  fs.writeFileSync(path.join(source, 'spritesheet.webp'), 'sheet');
  let selectedPath = source;
  let inflationLimit: number | undefined;
  const handlers = new Map<string, (_event: object, id?: string) => unknown>();
  const electron = {
    BrowserWindow: { fromWebContents: () => null, getFocusedWindow: () => null },
    dialog: { showOpenDialog: async () => ({ filePaths: [selectedPath] }) },
    ipcMain: {
      handle: (name: string, handler: (_event: object, id?: string) => unknown) => handlers.set(name, handler),
      on: () => {},
    },
  };
  const require = createRequire(import.meta.url);
  vm.runInNewContext(buildMainProcessAppearanceIpcSnippet(), {
    Buffer,
    process: { platform: process.platform, env: { GRAVMATE_HOME_DIR: home, CODEX_HOME: codexHome } },
    require: (name: string) => {
      if (name === 'electron') return electron;
      if (name === 'node:os') return { homedir: () => root };
      if (name === 'node:child_process') return { execFileSync: () => '' };
      if (name === 'node:zlib') return {
        inflateRawSync: (_data: Buffer, options: { maxOutputLength?: number } = {}) => {
          inflationLimit = options.maxOutputLength;
          throw Object.assign(new Error('output exceeds capacity'), { code: 'ERR_BUFFER_TOO_LARGE' });
        },
      };
      return require(name);
    },
  });

  const importPet = handlers.get('gravmate:import-codex-pet')!;
  const importTheme = handlers.get('gravmate:import-ha-theme')!;
  const deletePet = handlers.get('gravmate:delete-pet')!;
  const deleteTheme = handlers.get('gravmate:delete-theme')!;
  fs.writeFileSync(path.join(source, 'theme.json'), JSON.stringify({ id: '.' }));
  fs.writeFileSync(path.join(source, 'pet.json'), JSON.stringify({ id: '..' }));
  assert.equal((await importTheme({}) as { error: string }).error, 'invalid-theme-id');
  assert.equal((await importPet({}) as { error: string }).error, 'invalid-pet-id');
  assert.equal((deleteTheme({}, '.') as { ok: boolean }).ok, false);
  assert.equal((deletePet({}, '..') as { ok: boolean }).ok, false);
  assert.deepEqual(fs.readdirSync(home), []);

  fs.writeFileSync(path.join(source, 'pet.json'), JSON.stringify({ id: 'gemini' }));
  const imported = await importPet({}) as { pet: { id: string } };
  assert.equal(imported.pet.id, 'gemini_custom');
  const getSheet = handlers.get('gravmate:get-pet-sheet')!;
  assert.equal((getSheet({}, imported.pet.id) as { dataUrl: string }).dataUrl, 'data:image/webp;base64,c2hlZXQ=');
  assert.equal((deletePet({}, imported.pet.id) as { ok: boolean }).ok, true);

  const oldGeminiDir = path.join(home, 'pets', 'gemini');
  fs.cpSync(source, oldGeminiDir, { recursive: true });
  const listPets = handlers.get('gravmate:list-pets')!;
  const recovered = listPets({}) as { id: string }[];
  assert.equal(recovered[0]?.id, 'gemini_custom');
  assert.equal(fs.existsSync(oldGeminiDir), false);

  selectedPath = fileURLToPath(new URL('../../../assets/gemini/gemini-pet.zip', import.meta.url));
  assert.equal((await importPet({}) as { error: string }).error, 'zip-too-large');
  assert.equal(inflationLimit, 40 * 1024 * 1024);

  assert.equal((deletePet({}, 'gemini_custom') as { ok: boolean }).ok, true);
  fs.cpSync(source, path.join(codexHome, 'pets', 'gemini-source'), { recursive: true });
  const sync = handlers.get('gravmate:sync-codex-pets')!;
  const first = sync({}) as { imported: Array<{ id: string }> };
  assert.equal(first.imported[0]?.id, 'gemini_custom');
  const second = sync({}) as { imported: unknown[]; skipped: Array<{ id: string }> };
  assert.equal(second.imported.length, 0);
  assert.equal(second.skipped[0]?.id, 'gemini_custom');
});

test('syncCodexPetsToGravMate discovers pets from ~/.codex/pets and global npm packages idempotently', async (t) => {
  const { syncCodexPetsToGravMate, listGravMatePets } = await import('../src/codex-pet-sync.ts');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-codex-sync-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const codexHome = path.join(root, '.codex');
  const codexNezu = path.join(codexHome, 'pets', 'nezu');
  fs.mkdirSync(codexNezu, { recursive: true });
  fs.writeFileSync(
    path.join(codexNezu, 'pet.json'),
    JSON.stringify({ id: 'gemini', displayName: 'Nezuko', spritesheetPath: 'spritesheet.webp', actions: [{ file: 'wave.webp' }] }),
  );
  fs.writeFileSync(path.join(codexNezu, 'spritesheet.webp'), 'nezu-sheet');
  fs.writeFileSync(path.join(codexNezu, 'wave.webp'), 'wave-one');

  const npmRoot = path.join(root, 'node_modules');
  const npmPetPkg = path.join(npmRoot, '@community', 'codex-pet-mochi');
  fs.mkdirSync(npmPetPkg, { recursive: true });
  fs.writeFileSync(
    path.join(npmPetPkg, 'pet.json'),
    JSON.stringify({ id: 'mochi', displayName: 'Mochi Cat', spritesheetPath: 'spritesheet.png' }),
  );
  fs.writeFileSync(path.join(npmPetPkg, 'spritesheet.png'), 'mochi-sheet');

  const gravmateHome = path.join(root, '.gravmate');
  const syncOptions = {
    gravmateHomeDir: gravmateHome,
    codexHomeDirs: [codexHome],
    npmRoots: [npmRoot],
  };
  const first = syncCodexPetsToGravMate(syncOptions);
  assert.equal(first.totalFound, 2);
  assert.equal(first.imported.length, 2);
  assert.equal(first.skipped.length, 0);
  assert.deepEqual(
    listGravMatePets(gravmateHome)
      .map((p) => p.id)
      .sort(),
    ['gemini_custom', 'mochi'],
  );

  const second = syncCodexPetsToGravMate(syncOptions);
  assert.equal(second.imported.length, 0);
  assert.equal(second.skipped.length, 2);

  const installed = path.join(gravmateHome, 'pets', 'gemini_custom');
  fs.writeFileSync(path.join(codexNezu, 'wave.webp'), 'wave-two');
  assert.equal(syncCodexPetsToGravMate(syncOptions).imported[0]?.id, 'gemini_custom');
  assert.equal(fs.readFileSync(path.join(installed, 'wave.webp'), 'utf8'), 'wave-two');
  fs.writeFileSync(path.join(codexNezu, 'spritesheet.webp'), 'next-sheet');
  assert.equal(syncCodexPetsToGravMate(syncOptions).imported[0]?.id, 'gemini_custom');
  assert.equal(fs.readFileSync(path.join(installed, 'spritesheet.webp'), 'utf8'), 'next-sheet');
  const manifest = path.join(codexNezu, 'pet.json');
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('Nezuko', 'New Name'));
  assert.equal(syncCodexPetsToGravMate(syncOptions).imported[0]?.displayName, 'New Name');
  assert.equal(listGravMatePets(gravmateHome).length, 2);
});

test('Codex sync preserves linked destination directories and rejects reserved IDs', async (t) => {
  const { syncCodexPetsToGravMate } = await import('../src/codex-pet-sync.ts');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-codex-boundary-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  const pets = path.join(root, 'gravmate', 'pets');
  const outside = path.join(root, 'unrelated');
  fs.mkdirSync(source);
  fs.mkdirSync(pets, { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(source, 'spritesheet.webp'), 'sheet');
  const manifest = path.join(source, 'pet.json');
  const syncOptions = { gravmateHomeDir: path.dirname(pets), codexHomeDirs: [], npmRoots: [], extraDirs: [source] };
  fs.writeFileSync(manifest, JSON.stringify({ id: '..' }));
  assert.equal(syncCodexPetsToGravMate(syncOptions).imported.length, 0);
  assert.deepEqual(fs.readdirSync(path.dirname(pets)), ['pets']);

  fs.symlinkSync(outside, path.join(pets, 'example'), process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(manifest, JSON.stringify({ id: 'example' }));
  assert.equal(syncCodexPetsToGravMate(syncOptions).imported[0]?.id, 'example_2');
  assert.deepEqual(fs.readdirSync(outside), []);
});

test('Windows npm discovery uses the command interpreter and detects protected app paths', (t) => {
  const npmRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-npm-root-'));
  t.after(() => fs.rmSync(npmRoot, { recursive: true, force: true }));
  const exec = ((file: string, args: string[]) => {
    assert.equal(file, 'cmd.exe');
    assert.deepEqual(args, ['/d', '/s', '/c', 'npm.cmd root -g']);
    return npmRoot + '\r\n';
  }) as typeof execFileSync;
  const { collectGlobalNpmRoots } = createCodexPetSync(fs, os, path, crypto, exec, {
    platform: 'win32', env: {}, execPath: process.execPath,
  });
  assert.deepEqual(collectGlobalNpmRoots(), [npmRoot]);
  const env = { ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'D:\\Program Files (x86)' };
  assert(isWindowsProgramFilesPath('c:\\program files\\Antigravity\\resources\\app.asar', env));
  assert(isWindowsProgramFilesPath('D:\\Program Files (x86)\\Antigravity', env));
  assert(!isWindowsProgramFilesPath('C:\\Program Files Backup\\Antigravity', env));
  assert(!isWindowsProgramFilesPath('E:\\Antigravity', env));
});

test('pet packager enforces per-action and total archive budgets', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-pack-limits-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('../../../.agents/skills/gravmate-pet-creator/scripts/pack-pet.mjs', import.meta.url));
  const sourceZip = fileURLToPath(new URL('../../../assets/gemini/gemini-pet.zip', import.meta.url));
  const pet = path.join(root, 'pet');
  const output = path.join(root, 'pet.zip');
  fs.mkdirSync(pet, { recursive: true });
  if (process.platform === 'win32') {
    execFileSync('tar', ['-xf', sourceZip, '-C', pet]);
  } else {
    execFileSync('unzip', ['-q', sourceZip, '-d', pet]);
  }
  const pack = () => spawnSync(process.execPath, [script, pet, output], { encoding: 'utf8' });
  assert.equal(pack().status, 0);
  const validZip = fs.readFileSync(output);
  const action = path.join(pet, 'actions', 'drink-cola.webp');
  const originalAction = fs.readFileSync(action);
  fs.truncateSync(action, 8 * 1024 * 1024 + 1);
  assert.match(pack().stderr, /actions\[0\]\.file exceeds 8 MB/);
  fs.writeFileSync(action, originalAction);
  const extra = path.join(pet, 'extra.dat');
  fs.writeFileSync(extra, '');
  fs.truncateSync(extra, 40 * 1024 * 1024);
  assert.match(pack().stderr, /uncompressed pack exceeds 40 MB/);
  assert.deepEqual(fs.readFileSync(output), validZip);
});
