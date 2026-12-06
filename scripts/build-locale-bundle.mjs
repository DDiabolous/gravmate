#!/usr/bin/env node
/**
 * Generates `locales-dist/` for remote hot-updates:
 * - locales-dist/manifest.json
 * - locales-dist/<locale>.json (zh-CN, zh-TW, ja-JP, ko-KR)
 * - locales-dist/menu-labels.json
 *
 * Uses esbuild to bundle the TypeScript locale modules in memory so the output
 * stays 100% identical to what `@gravmate/runtime` and `gravmate` CLI embed.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(ROOT_DIR, 'locales-dist');
const ROOT_PKG = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));

function sha256Text(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

async function loadTsModule(entryPath) {
  const tmpFile = path.join(
    os.tmpdir(),
    `gravmate-locale-gen-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`,
  );
  try {
    await esbuild.build({
      entryPoints: [entryPath],
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node22',
      outfile: tmpFile,
      logLevel: 'silent',
    });
    return await import(pathToFileURL(tmpFile).href);
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
}

async function main() {
  const [{ LOCALE_BUNDLES }, { DESKTOP_SHELL_DATA }] = await Promise.all([
    loadTsModule(path.join(ROOT_DIR, 'packages/runtime/src/locales/index.ts')),
    loadTsModule(path.join(ROOT_DIR, 'packages/cli/src/desktop-shell-data.ts')),
  ]);

  fs.mkdirSync(OUT_DIR, { recursive: true });

  const manifestPath = path.join(OUT_DIR, 'manifest.json');
  let prevManifest = null;
  if (fs.existsSync(manifestPath)) {
    try {
      prevManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    } catch {
      prevManifest = null;
    }
  }

  const nextLocales = {};
  let changed = false;

  for (const [locale, bundle] of Object.entries(LOCALE_BUNDLES)) {
    const content = JSON.stringify(bundle);
    const sha256 = sha256Text(content);
    const file = `${locale}.json`;
    const outPath = path.join(OUT_DIR, file);
    if (!fs.existsSync(outPath) || prevManifest?.locales?.[locale]?.sha256 !== sha256) {
      fs.writeFileSync(outPath, content, 'utf8');
      changed = true;
    }
    nextLocales[locale] = { sha256, file };
  }

  const menuLabelsPayload = {};
  for (const [locale, data] of Object.entries(DESKTOP_SHELL_DATA)) {
    menuLabelsPayload[locale] = {
      menuLabels: data.menuLabels ?? {},
      menuFragments: data.menuFragments ?? {},
    };
  }
  const menuContent = JSON.stringify(menuLabelsPayload);
  const menuSha256 = sha256Text(menuContent);
  const menuFile = 'menu-labels.json';
  const menuOutPath = path.join(OUT_DIR, menuFile);
  if (!fs.existsSync(menuOutPath) || prevManifest?.menuLabels?.sha256 !== menuSha256) {
    fs.writeFileSync(menuOutPath, menuContent, 'utf8');
    changed = true;
  }

  if (prevManifest && prevManifest.version !== ROOT_PKG.version) {
    changed = true;
  }

  const generatedAt =
    !changed && typeof prevManifest?.generatedAt === 'string'
      ? prevManifest.generatedAt
      : new Date().toISOString();

  const manifest = {
    schemaVersion: 1,
    version: ROOT_PKG.version,
    generatedAt,
    locales: nextLocales,
    menuLabels: {
      sha256: menuSha256,
      file: menuFile,
    },
  };

  const manifestText = JSON.stringify(manifest, null, 2) + '\n';
  if (!fs.existsSync(manifestPath) || fs.readFileSync(manifestPath, 'utf8') !== manifestText) {
    fs.writeFileSync(manifestPath, manifestText, 'utf8');
  }

  console.log(
    `[build-locale-bundle] Generated ${Object.keys(nextLocales).length} locale bundles + menu-labels.json (version=${manifest.version}, generatedAt=${generatedAt})`,
  );
}

main().catch((err) => {
  console.error('[build-locale-bundle] Failed:', err);
  process.exit(1);
});
