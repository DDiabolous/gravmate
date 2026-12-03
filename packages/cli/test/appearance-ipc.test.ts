import assert from 'node:assert/strict';
import test from 'node:test';
import {
  APPEARANCE_IPC_MARKER,
  buildMainProcessAppearanceIpcSnippet,
  LOADING_OVERLAY_MARKER,
  patchLoadingOverlaySource,
} from '../src/appearance-ipc.ts';
import { isDesktopShellFile, localizeDesktopShell } from '../src/desktop-shell.ts';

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
  assert.ok(snippet.includes('gravmate:get-pet-sheet'));
  assert.ok(snippet.includes('gravmate:desktop-pet-get-init'));
  assert.ok(snippet.includes('gravmate:pet-sync-state'));
  assert.doesNotThrow(() => new Function(snippet));
});
