#!/usr/bin/env node
/**
 * Zero-dependency validator & ZIP packager for GravMate pet packs.
 * Works on macOS, Windows, and Linux with Node.js >= 18.
 *
 * Usage:
 *   node pack-pet.mjs <pet-dir> [output.zip]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const MAX_SHEET_BYTES = 15 * 1024 * 1024;
const MAX_ACTION_BYTES = 8 * 1024 * 1024;
const MAX_PACK_BYTES = 40 * 1024 * 1024;
const MAX_ACTIONS = 16;
const SHEET_EXTS = new Set(['.png', '.webp']);
const VALID_FACING = new Set(['right', 'left', 'front']);
const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', '__MACOSX', 'preview-grid.png']);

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
    if (IGNORED_NAMES.has(item.name) || item.name.startsWith('._') || item.name === 'raw') continue;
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
    console.error('Usage: node pack-pet.mjs <pet-dir> [output.zip]');
    process.exit(1);
  }
  const petDir = path.resolve(rawDir);
  const manifestPath = path.join(petDir, 'pet.json');
  if (!fs.existsSync(manifestPath)) {
    console.error(`Error: pet.json not found in ${petDir}`);
    process.exit(1);
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    console.error(`Error: invalid JSON in pet.json: ${err.message}`);
    process.exit(1);
  }

  const errors = [];
  const outPath = path.resolve(rawOut || path.join(path.dirname(petDir), `${manifest.id}-pet.zip`));
  const files = collectFiles(petDir).filter((file) => file.abs !== outPath);
  const filesByName = new Map(files.map((file) => [file.rel, file.abs]));
  if (typeof manifest.id !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(manifest.id) ||
      manifest.id === '.' || manifest.id === '..') {
    errors.push('pet.json "id" must match /^[a-zA-Z0-9._-]{1,64}$/ and use a non-reserved name');
  }
  if (typeof manifest.displayName !== 'string' || !manifest.displayName.trim()) {
    errors.push('pet.json "displayName" is required');
  }
  if (manifest.defaultFacing && !VALID_FACING.has(manifest.defaultFacing)) {
    errors.push(`Invalid defaultFacing "${manifest.defaultFacing}" (use right | left | front)`);
  }

  const checkSheet = (relPath, label, maxBytes, atRoot = false) => {
    if (typeof relPath !== 'string' || !relPath.trim()) {
      errors.push(`${label} is required`);
      return;
    }
    const name = relPath.replace(/\\/g, '/');
    const abs = filesByName.get(name);
    if (!abs || name.includes('..') || (atRoot && name.includes('/'))) {
      errors.push(`${label} must match a packaged file${atRoot ? ' at the root' : ''}: ${relPath}`);
      return;
    }
    const ext = path.extname(abs).toLowerCase();
    if (!SHEET_EXTS.has(ext)) {
      errors.push(`${label} must be .png or .webp (got "${ext}"): ${relPath}`);
    }
    const stat = fs.statSync(abs);
    if (stat.size > maxBytes) {
      errors.push(`${label} exceeds ${maxBytes / (1024 * 1024)} MB limit: ${relPath}`);
    }
  };

  checkSheet(manifest.spritesheetPath, 'spritesheetPath', MAX_SHEET_BYTES, true);

  if (Array.isArray(manifest.actions)) {
    if (manifest.actions.length > MAX_ACTIONS) {
      errors.push(`actions may contain at most ${MAX_ACTIONS} items`);
    }
    for (const [idx, act] of manifest.actions.entries()) {
      if (!act || typeof act !== 'object') {
        errors.push(`actions[${idx}] must be an object`);
        continue;
      }
      if (!act.id || typeof act.id !== 'string') errors.push(`actions[${idx}].id is required`);
      if (!act.label || typeof act.label !== 'string') errors.push(`actions[${idx}].label is required`);
      if (!Number.isInteger(act.frames) || act.frames < 1 || act.frames > 24) {
        errors.push(`actions[${idx}].frames must be an integer between 1 and 24`);
      }
      if (act.facing && !VALID_FACING.has(act.facing)) {
        errors.push(`actions[${idx}].facing must be right | left | front`);
      }
      checkSheet(act.file, `actions[${idx}].file`, MAX_ACTION_BYTES);
    }
  }

  if (errors.length > 0) {
    console.error('Pet validation failed:');
    for (const e of errors) console.error(`  - ${e}`);
    process.exit(1);
  }

  const totalBytes = files.reduce((total, file) => total + fs.statSync(file.abs).size, 0);
  if (totalBytes > MAX_PACK_BYTES) {
    console.error('Pet validation failed: uncompressed pack exceeds 40 MB limit.');
    process.exit(1);
  }
  const entries = files.map((f) => ({ name: f.rel, data: fs.readFileSync(f.abs) }));
  const zipBuf = createZipBuffer(entries);
  if (zipBuf.length > MAX_PACK_BYTES) {
    console.error('Pet validation failed: ZIP exceeds 40 MB limit.');
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, zipBuf);
  console.log(`OK: packaged ${entries.length} files -> ${outPath} (${(zipBuf.length / 1024).toFixed(1)} KB)`);
}

main();
