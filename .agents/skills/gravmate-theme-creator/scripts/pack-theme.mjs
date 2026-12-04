#!/usr/bin/env node
/**
 * Zero-dependency validator & ZIP packager for GravMate theme packs.
 * Works on macOS, Windows, and Linux with Node.js >= 18.
 *
 * Usage:
 *   node pack-theme.mjs <theme-dir> [output.zip]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_SPLASH_BYTES = 50 * 1024 * 1024;
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.svg']);
const SPLASH_EXTS = new Set(['.mp4', '.webm', '.gif', '.webp', '.png', '.jpg', '.jpeg', '.avif']);
const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', '__MACOSX']);

const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[i] = c >>> 0;
}
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function createZipBuffer(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name.replace(/\\/g, '/'), 'utf8');
    const compressed = zlib.deflateRawSync(data, { level: 6 });
    const useStore = compressed.length >= data.length;
    const payload = useStore ? data : compressed;
    const method = useStore ? 0 : 8;
    const crc = crc32(data);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);
    locals.push(local, payload);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(payload.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);

    offset += local.length + payload.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

function collectFiles(dir, relBase = '') {
  const out = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_NAMES.has(item.name) || item.name.startsWith('._')) continue;
    const abs = path.join(dir, item.name);
    const rel = relBase ? `${relBase}/${item.name}` : item.name;
    if (item.isDirectory()) out.push(...collectFiles(abs, rel));
    else if (item.isFile()) out.push({ abs, rel });
  }
  return out;
}

function main() {
  const [, , rawDir, rawOut] = process.argv;
  if (!rawDir) {
    console.error('Usage: node pack-theme.mjs <theme-dir> [output.zip]');
    process.exit(1);
  }
  const themeDir = path.resolve(rawDir);
  const manifestPath = path.join(themeDir, 'theme.json');
  if (!fs.existsSync(manifestPath)) {
    console.error(`Error: theme.json not found in ${themeDir}`);
    process.exit(1);
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    console.error(`Error: invalid JSON in theme.json: ${err.message}`);
    process.exit(1);
  }

  const errors = [];
  if (typeof manifest.id !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(manifest.id)) {
    errors.push('theme.json "id" must match /^[a-zA-Z0-9._-]{1,64}$/');
  }
  if (typeof manifest.displayName !== 'string' || !manifest.displayName.trim()) {
    errors.push('theme.json "displayName" is required');
  }

  const checkAsset = (relPath, label, allowedExts, maxBytes) => {
    if (!relPath) return;
    const abs = path.resolve(themeDir, relPath);
    if (!abs.startsWith(themeDir + path.sep) && abs !== themeDir) {
      errors.push(`${label} escapes theme directory: ${relPath}`);
      return;
    }
    if (!fs.existsSync(abs)) {
      errors.push(`${label} file not found: ${relPath}`);
      return;
    }
    const ext = path.extname(abs).toLowerCase();
    if (!allowedExts.has(ext)) {
      errors.push(`${label} unsupported extension "${ext}": ${relPath}`);
    }
    const stat = fs.statSync(abs);
    if (stat.size > maxBytes) {
      errors.push(`${label} exceeds limit (${(stat.size / 1048576).toFixed(1)} MB > ${maxBytes / 1048576} MB): ${relPath}`);
    }
  };

  if (manifest.splash?.type === 'media') {
    checkAsset(manifest.splash.file, 'splash.file', SPLASH_EXTS, MAX_SPLASH_BYTES);
  }
  if (manifest.background?.type === 'image') {
    checkAsset(manifest.background.file, 'background.file', IMAGE_EXTS, MAX_IMAGE_BYTES);
    checkAsset(manifest.background.lightFile, 'background.lightFile', IMAGE_EXTS, MAX_IMAGE_BYTES);
    checkAsset(manifest.background.darkFile, 'background.darkFile', IMAGE_EXTS, MAX_IMAGE_BYTES);
  }
  checkAsset(manifest.composer?.frameImage, 'composer.frameImage', IMAGE_EXTS, MAX_IMAGE_BYTES);
  if (manifest.composer?.corners) {
    for (const k of ['tl', 'tr', 'bl', 'br']) {
      checkAsset(manifest.composer.corners[k], `composer.corners.${k}`, IMAGE_EXTS, MAX_IMAGE_BYTES);
    }
  }
  checkAsset(manifest.bubble?.frameImage, 'bubble.frameImage', IMAGE_EXTS, MAX_IMAGE_BYTES);
  checkAsset(manifest.bubble?.badgeImage, 'bubble.badgeImage', IMAGE_EXTS, MAX_IMAGE_BYTES);

  if (errors.length > 0) {
    console.error('Theme validation failed:');
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  const files = collectFiles(themeDir);
  const entries = files.map((f) => ({ name: f.rel, data: fs.readFileSync(f.abs) }));
  const zipBuf = createZipBuffer(entries);
  const outPath = path.resolve(rawOut || path.join(path.dirname(themeDir), `${manifest.id}-theme.zip`));
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, zipBuf);
  console.log(`OK: packaged ${entries.length} files -> ${outPath} (${(zipBuf.length / 1024).toFixed(1)} KB)`);
}

main();
