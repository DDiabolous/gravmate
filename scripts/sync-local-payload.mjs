#!/usr/bin/env node
/**
 * Builds the latest local GravMate payload (locales + runtime + main/*.cjs + assets)
 * and syncs it to the local Antigravity installation for fast dev testing.
 *
 * - When a local Ed25519 signing key is present (.payload-keys/primary.private.pem,
 *   ~/.gravmate/signing-keys/primary.pem, or PAYLOAD_SIGNING_KEY[_FILE]):
 *     Atomically installs the signed payload to ~/.gravmate/payload/baseline/ and sets
 *     `state.useBaseline = true` in ~/.gravmate/payload/state.json.
 *     Because the main-process Loader verifies Ed25519 signatures directly, no `apply`
 *     or `app.asar` repack is needed — just restart Antigravity.
 *     When a newer cloud payload is published later, the Loader automatically resets
 *     `useBaseline = false` on update.
 *
 * - When no signing key is available:
 *     Writes the unsigned baseline to packages/cli/baseline/ and marks `useBaseline = true`,
 *     then instructs the user to run `npm run gravmate -- apply` (or pass `--apply`) so
 *     the pinned `baselineManifestSha256` inside `app.asar` is refreshed.
 *
 * Options:
 *   --apply     Run `gravmate apply` automatically if unsigned (or forced).
 *   --restart   Restart Antigravity after syncing.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function getGravMateHome() {
  return process.env.GRAVMATE_HOME_DIR || path.join(os.homedir(), '.gravmate');
}

function runNode(scriptRelPath, args = []) {
  execFileSync(process.execPath, [path.join(ROOT, scriptRelPath), ...args], {
    cwd: ROOT,
    stdio: 'inherit',
    env: process.env,
  });
}

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, content);
  fs.renameSync(tmp, filePath);
}

function replaceDirAtomic(srcDir, destDir) {
  fs.mkdirSync(path.dirname(destDir), { recursive: true });
  const previous = `${destDir}.previous.${process.pid}.${Date.now()}`;
  const hadDest = fs.existsSync(destDir);
  if (hadDest) fs.renameSync(destDir, previous);
  try {
    fs.renameSync(srcDir, destDir);
  } catch (err) {
    if (hadDest && !fs.existsSync(destDir) && fs.existsSync(previous)) {
      fs.renameSync(previous, destDir);
    }
    throw err;
  }
  if (hadDest) fs.rmSync(previous, { recursive: true, force: true });
}

function enableLocalBaseline(payloadDir) {
  const statePath = path.join(payloadDir, 'state.json');
  let state = {};
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    if (parsed && typeof parsed === 'object') state = parsed;
  } catch {
    // fresh state
  }
  state.useBaseline = true;
  writeAtomic(statePath, JSON.stringify(state, null, 2) + '\n');
}

function installedShell(homeDir) {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(homeDir, 'manifest.json'), 'utf8'));
    return manifest;
  } catch {
    return false;
  }
}

function main() {
  const autoApply = process.argv.includes('--apply');
  const autoRestart = process.argv.includes('--restart');

  const homeDir = getGravMateHome();
  const payloadDir = path.join(homeDir, 'payload');
  const baselineDest = path.join(payloadDir, 'baseline');
  fs.mkdirSync(payloadDir, { recursive: true });

  // 1) Rebuild locale bundles
  runNode('scripts/build-locale-bundle.mjs');

  // 2) Build payload into a staging directory next to the target baseline (same filesystem for atomic rename)
  const stagingDir = fs.mkdtempSync(path.join(payloadDir, 'baseline.staging-'));
  try {
    runNode('scripts/build-payload.mjs', ['--baseline', '--out', stagingDir, '--out-baseline-in-place']);

    const manifest = JSON.parse(fs.readFileSync(path.join(stagingDir, 'manifest.json'), 'utf8'));
    const isSigned = fs.existsSync(path.join(stagingDir, 'manifest.json.sig'));

    if (isSigned) {
      replaceDirAtomic(stagingDir, baselineDest);
      enableLocalBaseline(payloadDir);

      // Also refresh legacy/dev runtime path so GRAVMATE_DEV_RUNTIME_PATH=~/.gravmate/dist/runtime.js stays in sync.
      const legacyRuntimeDest = path.join(homeDir, 'dist', 'runtime.js');
      writeAtomic(legacyRuntimeDest, fs.readFileSync(path.join(baselineDest, 'runtime.js')));

      const shell = installedShell(homeDir);
      const loaderReady = Number.isInteger(shell?.loaderVersion) && shell.loaderVersion >= 1;
      console.log(`[sync] 已同步签名本地补丁 (${manifest.payloadVersion}) -> ${baselineDest}`);
      console.log('[sync] 已切换为本地基线模式（后续发布新版云端补丁时会自动切回云端）');

      if (!loaderReady || autoApply) {
        const repoBaseline = path.join(ROOT, 'packages/cli/baseline');
        fs.rmSync(repoBaseline, { recursive: true, force: true });
        fs.cpSync(baselineDest, repoBaseline, { recursive: true });
      }

      if (!loaderReady) {
        if (autoApply) {
          runNode('packages/cli/dist/index.js', ['apply']);
        } else {
          console.log('[sync] 提示：检测到本机尚未安装新版补丁加载器，请先退出 Antigravity 后执行一次 `npm run gravmate -- apply`。');
        }
      } else if (autoApply) {
        runNode('packages/cli/dist/index.js', ['apply']);
      } else {
        if (shell.patchedHtmlFiles?.includes('dist/loadingOverlay.js')) {
          console.log('[sync] 无需重新 apply，重启 Antigravity 即可生效。');
        } else {
          console.warn('[sync] 当前安装未包含启动动画。请退出 Antigravity，执行 npm run build:cli && npm run sync -- --apply 一次。');
        }
      }
    } else {
      const repoBaseline = path.join(ROOT, 'packages/cli/baseline');
      fs.rmSync(repoBaseline, { recursive: true, force: true });
      fs.cpSync(stagingDir, repoBaseline, { recursive: true });
      enableLocalBaseline(payloadDir);

      console.log(`[sync] 未找到本地签名私钥，已生成无签名基线 (${manifest.payloadVersion}) -> ${path.relative(ROOT, repoBaseline)}`);
      if (autoApply) {
        runNode('packages/cli/dist/index.js', ['apply']);
      } else {
        console.log('[sync] 请完全退出 Antigravity 后执行 `npm run gravmate -- apply` 刷新 app.asar 校验。');
      }
    }

    if (autoRestart) {
      runNode('packages/cli/dist/index.js', ['restart']);
    }
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
}

try {
  main();
} catch (err) {
  console.error('[sync] Failed:', err instanceof Error ? err.message : err);
  process.exit(1);
}
