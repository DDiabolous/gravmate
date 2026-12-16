import cliPackage from '../package.json' with { type: 'json' };
import { PAYLOAD_PUBLIC_KEYS } from './payload-crypto.ts';
import { BOOTSTRAP_API_VERSION } from './payload-store.ts';

export const PAYLOAD_LOADER_MARKER = '__GRAVMATE_PAYLOAD_LOADER_INSTALLED__';
export const PAYLOAD_LOADER_BLOCK_RE =
  /\n?\/\* gravmate:payload-loader:start \*\/[\s\S]*?\/\* gravmate:payload-loader:end \*\/\n?/g;

export const PAYLOAD_RUNTIME_CHANNEL = 'gravmate:payload-runtime';
export const PAYLOAD_READY_CHANNEL = 'gravmate:payload-ready';
export const PAYLOAD_UPDATED_CHANNEL = 'gravmate:payload-updated';
export const PAYLOAD_STATUS_CHANNEL = 'gravmate:payload-status';
export const PAYLOAD_CHECK_CHANNEL = 'gravmate:payload-check';
export const PAYLOAD_ROLLBACK_CHANNEL = 'gravmate:payload-rollback';
export const PAYLOAD_RESTART_CHANNEL = 'gravmate:payload-restart';

export const DEFAULT_PAYLOAD_RELEASE_ROOTS = [
  'https://ddiabolous.github.io/gravmate',
  'https://github.com/DDiabolous/gravmate/releases/download',
];

export interface PayloadLoaderSnippetOptions {
  publicKeys?: string[];
  releaseRoots?: string[];
  clientVersion?: string;
  antigravityVersion?: string;
  baselineManifestSha256?: string;
  standalone?: boolean;
  externalMain?: boolean;
  externalAssets?: boolean;
}

/**
 * Main-process Loader for the cloud-updatable payload.
 *
 *  - Serves the verified renderer runtime to the (sandboxed) preload over a sync IPC channel.
 *    Sandboxed preloads cannot `require()` external files, so the preload fetches the source from
 *    here and evaluates it (verified to work under a strict page CSP).
 *  - Resolves the active payload: cloud version -> previous cloud version -> baseline, skipping
 *    versions that failed to boot 3 times in a row.
 *  - Background updater: fetches the signed manifest from GitHub Releases, verifies the Ed25519
 *    signature, anti-rollback seq and compatibility, downloads only changed files (sha256-checked),
 *    swaps atomically and notifies windows that a restart is required.
 */
export function buildMainProcessPayloadLoaderSnippet(options: PayloadLoaderSnippetOptions = {}): string {
  const cfg = {
    publicKeys: options.publicKeys ?? PAYLOAD_PUBLIC_KEYS,
    releaseRoots: options.releaseRoots ?? DEFAULT_PAYLOAD_RELEASE_ROOTS,
    clientVersion: options.clientVersion ?? cliPackage.version,
    bootstrapApi: BOOTSTRAP_API_VERSION,
    antigravityVersion: options.antigravityVersion,
    baselineManifestSha256: options.baselineManifestSha256,
    standalone: options.standalone === true,
    externalMain: options.externalMain === true,
    externalAssets: options.externalAssets === true,
  };
  return `
/* gravmate:payload-loader:start */
;(function __gravmateInstallPayloadLoader__() {
  try {
    if (globalThis.${PAYLOAD_LOADER_MARKER}) return;
    globalThis.${PAYLOAD_LOADER_MARKER} = true;
    const CFG = ${JSON.stringify(cfg)};
    const electronMod = CFG.standalone ? null : require('electron');
    const fsMod = require('node:fs');
    const osMod = require('node:os');
    const pathMod = require('node:path');
    const cryptoMod = require('node:crypto');
    const zlibMod = require('node:zlib');
    if (!CFG.standalone && !electronMod?.ipcMain) return;
    const MAX_MANIFEST_BYTES = 256 * 1024;
    const MAX_FILE_BYTES = 24 * 1024 * 1024;
    const MAX_PAYLOAD_BYTES = 64 * 1024 * 1024;
    const MAX_BOOT_ATTEMPTS = 3;
    const MANIFEST_TIMEOUT_MS = 10000;
    const FILE_TIMEOUT_MS = 90000;
    const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
    const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
    const ASSETS = ['gemini-pet', 'gemini-theme'];
    const isAsset = (rel) => ASSETS.some(name => rel === 'assets/' + name + '.json');
    const MAIN_MODULES = ['proxy', 'account', 'usage', 'appearance'];
    const TAG_RE = /^payload-v[A-Za-z0-9._-]+$/;

    function getHome() {
      return process.env.GRAVMATE_HOME_DIR || pathMod.join(osMod.homedir(), '.gravmate');
    }
    function payloadRoot() { return pathMod.join(getHome(), 'payload'); }
    function baselineDir() { return pathMod.join(payloadRoot(), 'baseline'); }
    function versionsDir() { return pathMod.join(payloadRoot(), 'versions'); }
    function statePath() { return pathMod.join(payloadRoot(), 'state.json'); }
    function runningPath() { return pathMod.join(payloadRoot(), 'running.json'); }
    function runningStatus() {
      const data = readJson(runningPath());
      if (!data || !Number.isSafeInteger(data.pid) || data.pid <= 0) return null;
      try { process.kill(data.pid, 0); } catch { return null; }
      return { version: data.version, source: data.source, seq: data.seq };
    }

    function sha256(buf) { return cryptoMod.createHash('sha256').update(buf).digest('hex'); }
    function readJson(p) {
      try { return JSON.parse(fsMod.readFileSync(p, 'utf8')); } catch { return null; }
    }
    function writeAtomic(p, data) {
      fsMod.mkdirSync(pathMod.dirname(p), { recursive: true });
      const tmp = p + '.tmp.' + process.pid + '.' + Date.now();
      fsMod.writeFileSync(tmp, data);
      fsMod.renameSync(tmp, p);
    }

    // ---- state ------------------------------------------------------------------------------
    let state = readJson(statePath()) || {};
    if (!state || typeof state !== 'object') state = {};
    function saveState() {
      try { writeAtomic(statePath(), JSON.stringify(state, null, 2) + '\\n'); } catch {}
    }

    // ---- verification (mirrors payload-crypto.ts) --------------------------------------------
    function keyIdOf(pem) {
      const der = cryptoMod.createPublicKey(pem).export({ type: 'spki', format: 'der' });
      return sha256(der).slice(0, 16);
    }
    function verifyManifestBytes(bytes, sigText) {
      if (!CFG.publicKeys.length) return { ok: false, reason: 'no-trusted-keys' };
      let sigBody;
      try { sigBody = JSON.parse(sigText); } catch { return { ok: false, reason: 'invalid-signature-file' }; }
      if (!sigBody || sigBody.alg !== 'ed25519' || typeof sigBody.sig !== 'string') {
        return { ok: false, reason: 'invalid-signature-file' };
      }
      const sigBuf = Buffer.from(sigBody.sig, 'base64');
      for (const pem of CFG.publicKeys) {
        let id;
        try { id = keyIdOf(pem); } catch { continue; }
        if (sigBody.keyId && sigBody.keyId !== id) continue;
        let valid = false;
        try { valid = cryptoMod.verify(null, bytes, cryptoMod.createPublicKey(pem), sigBuf); } catch {}
        if (!valid) continue;
        const manifest = parseManifest(bytes);
        return manifest ? { ok: true, manifest } : { ok: false, reason: 'invalid-manifest' };
      }
      return { ok: false, reason: 'bad-signature' };
    }
    function parseManifest(bytes) {
      try {
        const m = JSON.parse(bytes.toString('utf8'));
        if (!m || m.schemaVersion !== 2 || typeof m.payloadVersion !== 'string' || !VERSION_RE.test(m.payloadVersion) ||
            !Number.isSafeInteger(m.seq) || m.seq < 0 || !m.requires || typeof m.requires.bootstrapApi !== 'string' ||
            !m.files || typeof m.files !== 'object') return null;
        return m;
      } catch { return null; }
    }
    function isSafePath(rel) {
      if (!rel || rel.includes('\\0') || rel.includes('\\\\') || rel.startsWith('/')) return false;
      return rel.split('/').every((s) =>  /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(s) &&
        !s.endsWith('.') && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[.]|$)/i.test(s));
    }
    function cmpVer(a, b) {
      const pa = String(a).replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
      const pb = String(b).replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
      for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (pa[i] || 0) - (pb[i] || 0);
        if (d !== 0) return d < 0 ? -1 : 1;
      }
      return 0;
    }
    function satisfies(version, range) {
      const parts = String(range).trim().split(/\\s+/).filter(Boolean);
      for (const c of parts) {
        const m = /^(>=|<=|>|<|=)?(\\d+(?:\\.\\d+){0,2})$/.exec(c);
        if (!m) return false;
        const cmp = cmpVer(version, m[2]);
        const op = m[1] || '=';
        const ok = (op === '>=' && cmp >= 0) || (op === '<=' && cmp <= 0) || (op === '>' && cmp > 0) ||
                   (op === '<' && cmp < 0) || (op === '=' && cmp === 0);
        if (!ok) return false;
      }
      return true;
    }
    function compatReason(manifest) {
      if (manifest.killSwitch && manifest.killSwitch.disabled) return 'kill-switch';
      if (manifest.killSwitch && typeof manifest.killSwitch.minSeq === 'number' && manifest.seq < manifest.killSwitch.minSeq) return 'below-min-seq';
      if (!satisfies(String(CFG.bootstrapApi), manifest.requires.bootstrapApi)) return 'bootstrap-api-mismatch';
      if (CFG.antigravityVersion && manifest.antigravity?.min &&
          cmpVer(CFG.antigravityVersion, manifest.antigravity.min) < 0) return 'antigravity-too-old';
      if (manifest.requires.client && !satisfies(CFG.clientVersion, manifest.requires.client)) return 'client-too-old';
      let total = 0;
      for (const [rel, entry] of Object.entries(manifest.files)) {
        if (!isSafePath(rel)) return 'unsafe-path';
        if (entry?.optionalAsset && !isAsset(rel)) return 'invalid-optional-asset';
        if (!entry || !/^[0-9a-f]{64}$/.test(entry.sha256) ||
            !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > MAX_FILE_BYTES) return 'invalid-file';
        total += entry.size;
      }
      if (total > MAX_PAYLOAD_BYTES) return 'payload-too-large';
      return null;
    }

    // Loads + fully verifies a payload directory. Signature is mandatory once keys are embedded.
    function loadDir(dir, baseline = false) {
      try {
        const manifestBytes = fsMod.readFileSync(pathMod.join(dir, 'manifest.json'));
        let manifest;
        if (baseline && CFG.baselineManifestSha256 && sha256(manifestBytes) === CFG.baselineManifestSha256) {
          manifest = parseManifest(manifestBytes);
          if (!manifest) return null;
        } else if (CFG.publicKeys.length) {
          const sigText = fsMod.readFileSync(pathMod.join(dir, 'manifest.json.sig'), 'utf8');
          const res = verifyManifestBytes(manifestBytes, sigText);
          if (!res.ok) return null;
          manifest = res.manifest;
        } else if (baseline) {
          manifest = parseManifest(manifestBytes);
          if (!manifest) return null;
        } else return null;
        if (compatReason(manifest)) return null;
        let runtimeSource = null;
        const json = Object.create(null);
        const main = Object.create(null);
        for (const rel of Object.keys(manifest.files)) {
          const entry = manifest.files[rel];
          let data;
          try {
            data = fsMod.readFileSync(pathMod.join(dir, ...rel.split('/')));
          } catch (error) {
            if (!baseline && entry.optionalAsset === true && isAsset(rel) && error?.code === 'ENOENT') continue;
            throw error;
          }
          if (data.length !== entry.size || sha256(data) !== entry.sha256) return null;
          if (CFG.externalMain && MAIN_MODULES.some(name => rel === 'main/' + name + '.cjs')) {
            main[rel.slice(5, -4)] = new Function('require', data.toString('utf8'));
          }
          if (rel === 'runtime.js') runtimeSource = data.toString('utf8');
          if (isAsset(rel)) json[rel] = data;
          if (rel.startsWith('locales/') && /^[A-Za-z-]+[.]json$/.test(rel.slice(8))) json[rel] = JSON.parse(data.toString('utf8'));
        }
        if (runtimeSource === null || (CFG.externalMain && MAIN_MODULES.some(name => !main[name])) ||
            (CFG.externalAssets && ASSETS.some(name => !manifest.files['assets/' + name + '.json']))) return null;
        return { manifest, runtimeSource, json, main, dir };
      } catch { return null; }
    }

    // ---- active payload resolution -----------------------------------------------------------
    let active = null;
    let verifiedBaseline;
    function getVerifiedBaseline() {
      if (verifiedBaseline === undefined) verifiedBaseline = loadDir(baselineDir(), true);
      return verifiedBaseline;
    }
    function isBad(version) { return Array.isArray(state.bad) && state.bad.includes(version); }

    function resolveActive() {
      const devPath = process.env.GRAVMATE_DEV_RUNTIME_PATH;
      if (devPath) {
        try {
          const base = getVerifiedBaseline();
          if (!CFG.externalMain || base) {
            return { version: 'dev', source: 'dev', seq: 0, runtimeSource: fsMod.readFileSync(devPath, 'utf8'),
              main: base?.main, json: base?.json };
          }
        } catch {}
      }
      const candidates = [];
      const disabled = process.env.GRAVMATE_DISABLE_PAYLOAD_UPDATE === '1';
      for (const slot of disabled || state.useBaseline ? [] : [state.current, state.previous]) {
        if (slot && typeof slot.version === 'string' && VERSION_RE.test(slot.version) &&
            !isBad(slot.version) && !candidates.some((c) => c.version === slot.version)) {
          candidates.push({ version: slot.version, dir: pathMod.join(versionsDir(), slot.version), source: 'cloud' });
        }
      }
      const base = getVerifiedBaseline();
      const minAllowedSeq = Math.max(state.minSeq || 0, base?.manifest.seq || 0);
      for (const cand of candidates) {
        const loaded = loadDir(cand.dir);
        if (!loaded || loaded.manifest.payloadVersion !== cand.version ||
            loaded.manifest.seq < minAllowedSeq) continue;
        if (!state.boot || state.boot.version !== cand.version) state.boot = { version: cand.version, attempts: 0 };
        if (state.boot.attempts >= MAX_BOOT_ATTEMPTS) {
          state.bad = (state.bad || []).concat(cand.version);
          state.boot = null;
          saveState();
          continue;
        }
        state.boot.attempts += 1;
        saveState();
        return { version: cand.version, source: 'cloud', seq: loaded.manifest.seq, runtimeSource: loaded.runtimeSource, json: loaded.json, main: loaded.main, dir: loaded.dir, manifest: loaded.manifest };
      }
      if (base) {
        return { version: base.manifest.payloadVersion, source: 'baseline', seq: base.manifest.seq, runtimeSource: base.runtimeSource, json: base.json, main: base.main };
      }
      return null;
    }
    function getActive() {
      if (active === null) active = resolveActive() || false;
      return active || null;
    }

    function trustedSender(event) {
      const frame = event?.senderFrame;
      if (!frame) return !electronMod?.app?.isPackaged;
      if (frame.parent) return false;
      try {
        const url = new URL(frame.url);
        return (url.protocol === 'https:' || url.protocol === 'http:') &&
          (url.hostname === '127.0.0.1' || url.hostname === 'localhost' || url.hostname === '[::1]') &&
          url.port !== '';
      } catch { return false; }
    }
    function readAssetJson(files, rel) {
      const data = files?.[rel];
      if (!Buffer.isBuffer(data)) return data ?? null;
      try {
        const parsed = JSON.parse(data.toString('utf8'));
        files[rel] = parsed;
        return parsed;
      } catch { return null; }
    }

    const assetRequests = new Map();
    const assetRetryAfter = new Map();
    function requestAsset(payload, rel, entry) {
      if (!payload.dir || assetRequests.has(rel) || (assetRetryAfter.get(rel) || 0) > Date.now() ||
          process.env.GRAVMATE_DISABLE_PAYLOAD_UPDATE === '1') return;
      assetRequests.set(rel, (async () => {
        const data = await fetchAsset('payload-v' + payload.version, rel, entry);
        if (!data || data.length !== entry.size || payload !== active) {
          assetRetryAfter.set(rel, Date.now() + 60000);
          return;
        }
        const parsed = JSON.parse(data.toString('utf8'));
        if (fsMod.existsSync(pathMod.join(payload.dir, 'manifest.json'))) {
          writeAtomic(pathMod.join(payload.dir, ...rel.split('/')), data);
        }
        payload.json[rel] = parsed;
      })().catch(() => { assetRetryAfter.set(rel, Date.now() + 60000); })
        .finally(() => assetRequests.delete(rel)));
    }

    function getPayloadAsset(rel) {
      const payload = getActive();
      const data = readAssetJson(payload?.json, rel);
      if (data) return { value: data, temporary: false };
      const entry = payload?.manifest?.files?.[rel];
      if (entry?.optionalAsset === true) requestAsset(payload, rel, entry);
      return { value: readAssetJson(getVerifiedBaseline()?.json, rel), temporary: Boolean(entry?.optionalAsset) };
    }

    function getPayloadJson(rel) {
      if (isAsset(rel)) return getPayloadAsset(rel).value;
      return readAssetJson(getActive()?.json, rel);
    }

    if (!CFG.standalone) {
      globalThis.__GRAVMATE_PAYLOAD_JSON__ = getPayloadJson;
      globalThis.__GRAVMATE_LOAD_PAYLOAD_MAIN__ = (phase) => {
        const modules = getActive()?.main;
        if (!modules) return;
        try {
          const names = phase === 'early' ? MAIN_MODULES.slice(0, 1) : MAIN_MODULES.slice(1);
          for (const name of names) modules[name]?.(require);
        } catch (error) {
          console.error('[gravmate] payload main initialization failed:', error);
          active = false;
        }
      };
    }
    if (!CFG.standalone) electronMod.ipcMain.on('gravmate:payload-asset', (event, name) => {
      event.returnValue = trustedSender(event) && ASSETS.includes(name)
        ? getPayloadAsset('assets/' + name + '.json') : null;
    });

    if (!CFG.standalone) electronMod.ipcMain.on('${PAYLOAD_RUNTIME_CHANNEL}', (event) => {
      try {
        if (!trustedSender(event)) { event.returnValue = null; return; }
        const a = getActive();
        event.returnValue = a ? a.runtimeSource : null;
      } catch {
        event.returnValue = null;
      }
    });

    if (!CFG.standalone) electronMod.ipcMain.on('${PAYLOAD_READY_CHANNEL}', (event) => {
      if (!trustedSender(event)) return;
      try {
        state = readJson(statePath()) || state;
        const a = getActive();
        if (a) writeAtomic(runningPath(), JSON.stringify({ pid: process.pid, version: a.version, source: a.source, seq: a.seq }));
        if (a && a.source === 'cloud' && state.boot && state.boot.version === a.version && state.boot.attempts !== 0) {
          state.boot.attempts = 0;
          saveState();
        }
      } catch {}
    });

    // ---- updater ------------------------------------------------------------------------------
    function getRoots() {
      const custom = process.env.GRAVMATE_PAYLOAD_BASE_URLS;
      if (typeof custom === 'string' && custom.trim()) {
        return custom.split(',').map((s) => s.trim().replace(/\\/+$/, '')).filter((value) => {
          try {
            const url = new URL(value);
            return url.protocol === 'https:' && !url.username && !url.password;
          } catch { return false; }
        });
      }
      return CFG.releaseRoots;
    }
    async function fetchBuf(url, maxBytes, timeoutMs) {
      if (typeof fetch !== 'function') return null;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      if (typeof timer.unref === 'function') timer.unref();
      try {
        const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) return null;
        if (Number(res.headers?.get('content-length') || 0) > maxBytes) return null;
        if (!res.body?.getReader) {
          const buf = Buffer.from(await res.arrayBuffer());
          return buf.length > maxBytes ? null : buf;
        }
        const reader = res.body.getReader();
        const chunks = [];
        let size = 0;
        while (true) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > maxBytes) { await reader.cancel(); return null; }
          chunks.push(Buffer.from(chunk.value));
        }
        return Buffer.concat(chunks, size);
      } catch { return null; } finally { clearTimeout(timer); }
    }
    async function fetchFromRoots(rel, maxBytes, timeoutMs, expectedSha) {
      for (const root of getRoots()) {
        const buf = await fetchBuf(root + '/' + rel, maxBytes, timeoutMs);
        if (!buf) continue;
        if (expectedSha && sha256(buf) !== expectedSha) continue;
        return buf;
      }
      return null;
    }
    async function fetchAsset(tag, rel, entry) {
      const asset = tag + '/' + rel.split('/').join('__');
      const compressed = entry.brotli;
      if (compressed && Number.isSafeInteger(compressed.size) && compressed.size > 0 &&
          compressed.size < entry.size && /^[0-9a-f]{64}$/.test(compressed.sha256)) {
        const bytes = await fetchFromRoots(asset + '.br', compressed.size, FILE_TIMEOUT_MS, compressed.sha256);
        if (bytes) try {
          const decoded = zlibMod.brotliDecompressSync(bytes, { maxOutputLength: entry.size });
          if (decoded.length === entry.size && sha256(decoded) === entry.sha256) return decoded;
        } catch {}
      }
      return fetchFromRoots(asset, entry.size, FILE_TIMEOUT_MS, entry.sha256);
    }
    function findReusable(rel, entry) {
      const dirs = [];
      if (state.current && VERSION_RE.test(state.current.version)) dirs.push(pathMod.join(versionsDir(), state.current.version));
      dirs.push(baselineDir());
      for (const d of dirs) {
        try {
          const data = fsMod.readFileSync(pathMod.join(d, ...rel.split('/')));
          if (data.length === entry.size && sha256(data) === entry.sha256) return data;
        } catch {}
      }
      return null;
    }
    function prune() {
      try {
        const keep = new Set();
        if (state.current) keep.add(state.current.version);
        if (state.previous) keep.add(state.previous.version);
        const running = active || runningStatus();
        if (running?.source === 'cloud') keep.add(running.version);
        for (const name of fsMod.readdirSync(versionsDir())) {
          if (!keep.has(name)) fsMod.rmSync(pathMod.join(versionsDir(), name), { recursive: true, force: true });
        }
      } catch {}
    }
    function notifyUpdated(info) {
      try {
        const wcs = electronMod?.webContents && electronMod.webContents.getAllWebContents
          ? electronMod.webContents.getAllWebContents() : [];
        for (const wc of wcs) {
          try { if (!wc.isDestroyed()) wc.send('${PAYLOAD_UPDATED_CHANNEL}', info); } catch {}
        }
      } catch {}
    }
    function fail(reason) {
      state.lastCheck = new Date().toISOString();
      state.lastError = reason;
      saveState();
      return { updated: false, reason };
    }

    async function withUpdateLock(operation) {
      const lock = pathMod.join(payloadRoot(), 'update.lock');
      fsMod.mkdirSync(payloadRoot(), { recursive: true });
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          fsMod.writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 });
        } catch (error) {
          if (error?.code !== 'EEXIST') throw error;
          const owner = Number(fsMod.readFileSync(lock, 'utf8'));
          if (!Number.isSafeInteger(owner) || owner <= 0) return { updated: false, reason: 'busy' };
          try { process.kill(owner, 0); } catch (signalError) {
            if (signalError?.code === 'ESRCH') {
              fsMod.rmSync(lock, { force: true });
              continue;
            }
          }
          return { updated: false, reason: 'busy' };
        }
        try {
          return await operation();
        } finally {
          fsMod.rmSync(lock, { force: true });
        }
      }
      return { updated: false, reason: 'busy' };
    }

    let inFlight = null;
    function checkForUpdate(manual = false, onProgress = null) {
      if (process.env.GRAVMATE_DISABLE_PAYLOAD_UPDATE === '1') return Promise.resolve({ updated: false, reason: 'disabled' });
      if (!CFG.publicKeys.length) return Promise.resolve({ updated: false, reason: 'no-trusted-keys' });
      const emitProgress = (ev) => {
        if (typeof onProgress === 'function') {
          try { onProgress(ev); } catch {}
        }
      };
      if (inFlight) return manual
        ? inFlight.then((result) => result.reason === 'already-seen' ? checkForUpdate(true, onProgress) : result)
        : inFlight;
      inFlight = withUpdateLock(async () => {
        try {
          emitProgress({ phase: 'checking' });
          state = readJson(statePath()) || state;
          const cacheBuster = '?t=' + Date.now();
          const pointerBuf = await fetchFromRoots('payload-latest/latest.json' + cacheBuster, MAX_MANIFEST_BYTES * 2, MANIFEST_TIMEOUT_MS);
          let pointer;
          try { pointer = JSON.parse(pointerBuf.toString('utf8')); } catch {}
          const tag = pointer?.tag;
          if (typeof tag !== 'string' || !TAG_RE.test(tag)) return fail(pointerBuf ? 'invalid-pointer' : 'fetch-failed');
          // Older feeds published manifest and signature as separate assets.
          const manifestBytes = typeof pointer.manifest === 'string' ? Buffer.from(pointer.manifest, 'base64')
            : await fetchFromRoots('payload-latest/latest-manifest.json' + cacheBuster, MAX_MANIFEST_BYTES, MANIFEST_TIMEOUT_MS);
          const sigText = typeof pointer.signature === 'string' ? pointer.signature
            : (await fetchFromRoots('payload-latest/latest-manifest.json.sig' + cacheBuster, 8192, MANIFEST_TIMEOUT_MS))?.toString('utf8');
          if (!manifestBytes || !sigText || manifestBytes.length > MAX_MANIFEST_BYTES || sigText.length > 8192) return fail('fetch-failed');
          const res = verifyManifestBytes(manifestBytes, sigText);
          if (!res.ok) return fail(res.reason);
          const manifest = res.manifest;
          if (typeof pointer.manifest === 'string' && tag !== 'payload-v' + manifest.payloadVersion) return fail('invalid-pointer');

          const baseline = readJson(pathMod.join(baselineDir(), 'manifest.json'));
          const desired = state.useBaseline ? null : state.current;
          const selectedVersion = desired?.version ?? baseline?.payloadVersion;
          const selectedSeq = desired?.seq ?? baseline?.seq ?? 0;
          const highestSeq = Math.max(state.knownSeq || 0, baseline?.seq || 0, state.current?.seq || 0);
          if (manifest.seq < (state.minSeq || 0)) return fail('below-min-seq');
          if (manifest.seq < highestSeq) return fail('older-than-seen');
          if (isBad(manifest.payloadVersion)) return fail('failed-to-start');
          const sameRelease = manifest.seq === selectedSeq && manifest.payloadVersion === selectedVersion;
          const alreadySeen = manifest.seq === highestSeq;
          if (sameRelease || (alreadySeen && !manual)) {
            state.lastCheck = new Date().toISOString();
            state.lastError = undefined;
            saveState();
            return { updated: false, reason: sameRelease ? 'up-to-date' : 'already-seen' };
          }
          if (alreadySeen && manifest.killSwitch?.disabled) return fail('kill-switch');
          const minSeq = manifest.killSwitch?.minSeq;
          if (Number.isSafeInteger(minSeq) && minSeq > (state.minSeq || 0)) state.minSeq = minSeq;
          if (manifest.killSwitch?.disabled) {
            state.useBaseline = true;
            state.knownSeq = manifest.seq;
            state.boot = null;
            state.lastCheck = new Date().toISOString();
            state.lastError = 'kill-switch';
            saveState();
            const baseline = loadDir(baselineDir(), true);
            const info = { version: baseline?.manifest.payloadVersion ?? 'baseline', requiresRestart: true };
            notifyUpdated(info);
            return { updated: false, reason: 'kill-switch', ...info };
          }
          const incompatible = compatReason(manifest);
          if (incompatible) return fail(incompatible);
          emitProgress({ phase: 'found', version: manifest.payloadVersion });

          const target = pathMod.join(versionsDir(), manifest.payloadVersion);
          if (fsMod.existsSync(target)) {
            const existing = loadDir(target);
            if (!existing || existing.manifest.seq !== manifest.seq ||
                !fsMod.readFileSync(pathMod.join(target, 'manifest.json')).equals(manifestBytes)) {
              return fail('version-already-exists');
            }
            emitProgress({ phase: 'applying', version: manifest.payloadVersion });
          } else {
            // A manual update can re-enable the same signed release after rollback.
            if (alreadySeen) return fail('release-recorded');
            const stagingDir = pathMod.join(versionsDir(), '.staging-' + process.pid + '-' + Date.now());
            fsMod.mkdirSync(stagingDir, { recursive: true });
            try {
              const reusable = [];
              const toFetch = [];
              for (const rel of Object.keys(manifest.files)) {
                const entry = manifest.files[rel];
                const data = findReusable(rel, entry);
                if (data) {
                  reusable.push({ rel, data });
                } else if (entry.optionalAsset !== true) {
                  toFetch.push({ rel, entry });
                }
              }
              const total = toFetch.length;
              let done = 0;
              emitProgress({ phase: 'downloading', version: manifest.payloadVersion, done, total });
              for (const item of reusable) {
                writeAtomic(pathMod.join(stagingDir, ...item.rel.split('/')), item.data);
              }
              for (const item of toFetch) {
                const data = await fetchAsset(tag, item.rel, item.entry);
                if (!data || data.length !== item.entry.size) throw new Error('download-failed:' + item.rel);
                writeAtomic(pathMod.join(stagingDir, ...item.rel.split('/')), data);
                done += 1;
                emitProgress({ phase: 'downloading', version: manifest.payloadVersion, done, total });
              }
              emitProgress({ phase: 'applying', version: manifest.payloadVersion });
              writeAtomic(pathMod.join(stagingDir, 'manifest.json'), manifestBytes);
              writeAtomic(pathMod.join(stagingDir, 'manifest.json.sig'), sigText);
              if (!loadDir(stagingDir)) throw new Error('verify-failed');
              fsMod.renameSync(stagingDir, target);
            } catch (err) {
              fsMod.rmSync(stagingDir, { recursive: true, force: true });
              return fail(String(err && err.message || err).slice(0, 120));
            }
          }

          state = readJson(statePath()) || state;
          if (state.current && state.current.version !== manifest.payloadVersion &&
              !isBad(state.current.version)) state.previous = state.current;
          state.minSeq = Math.max(state.minSeq || 0, Number.isSafeInteger(minSeq) ? minSeq : 0);
          state.useBaseline = false;
          state.current = { version: manifest.payloadVersion, seq: manifest.seq };
          state.knownSeq = manifest.seq;
          state.boot = null;
          state.lastCheck = new Date().toISOString();
          state.lastError = undefined;
          saveState();
          prune();

          const info = { version: manifest.payloadVersion, seq: manifest.seq, requiresRestart: true };
          notifyUpdated(info);
          return Object.assign({ updated: true }, info);
        } catch (err) {
          return fail('error');
        }
      }).finally(() => { inFlight = null; });
      return inFlight;
    }

    function statusSnapshot() {
      state = readJson(statePath()) || state;
      const a = CFG.standalone ? runningStatus() : getActive();
      const desired = state.useBaseline ? null : state.current;
      return {
        running: a ? { version: a.version, source: a.source, seq: a.seq } : null,
        current: desired || null,
        baselineVersion: readJson(pathMod.join(baselineDir(), 'manifest.json'))?.payloadVersion ?? null,
        previous: state.previous || null,
        pendingVersion: desired?.version ?? readJson(pathMod.join(baselineDir(), 'manifest.json'))?.payloadVersion ?? null,
        pendingRestart: !a ? !!desired : desired
          ? a.version !== desired.version && !isBad(desired.version)
          : a.source === 'cloud',
        lastCheck: state.lastCheck || null,
        lastError: state.lastError || null,
        updatesEnabled: process.env.GRAVMATE_DISABLE_PAYLOAD_UPDATE !== '1' && CFG.publicKeys.length > 0,
      };
    }

    function rollback() {
      return withUpdateLock(() => {
        state = readJson(statePath()) || state;
        if (state.useBaseline || !state.current) return { updated: false, reason: 'no-rollback' };
        const previous = state.previous && VERSION_RE.test(state.previous.version) &&
          !isBad(state.previous.version) && loadDir(pathMod.join(versionsDir(), state.previous.version));
        if (previous && previous.manifest.seq >= (state.minSeq || 0)) {
          state.current = state.previous;
          state.previous = null;
        } else {
          state.current = null;
          state.previous = null;
          state.useBaseline = true;
        }
        state.boot = null;
        saveState();
        const version = state.current?.version ?? loadDir(baselineDir(), true)?.manifest.payloadVersion ?? 'baseline';
        const info = { version, requiresRestart: true };
        notifyUpdated(info);
        return { updated: true, ...info };
      });
    }

    if (CFG.standalone) {
      globalThis.__GRAVMATE_PAYLOAD_SERVICE__ = {
        update: (onProgress) => checkForUpdate(true, onProgress),
        status: statusSnapshot,
        rollback,
      };
      return;
    }

    electronMod.ipcMain.handle('${PAYLOAD_STATUS_CHANNEL}', (event) => trustedSender(event) ? statusSnapshot() : null);
    electronMod.ipcMain.handle('${PAYLOAD_CHECK_CHANNEL}', (event) => trustedSender(event) ? checkForUpdate(true) : { updated: false });
    electronMod.ipcMain.handle('${PAYLOAD_ROLLBACK_CHANNEL}', (event) => trustedSender(event) ? rollback() : { updated: false });
    electronMod.ipcMain.handle('${PAYLOAD_RESTART_CHANNEL}', (event) => {
      if (!trustedSender(event)) return false;
      try {
        electronMod.app.relaunch();
        electronMod.app.quit();
        return true;
      } catch { return false; }
    });

    const firstTimer = setTimeout(() => { checkForUpdate().catch(() => {}); }, 20000);
    if (typeof firstTimer.unref === 'function') firstTimer.unref();
    const interval = setInterval(() => { checkForUpdate().catch(() => {}); }, CHECK_INTERVAL_MS);
    if (typeof interval.unref === 'function') interval.unref();
  } catch {
    // Never break host app startup
  }
})();
/* gravmate:payload-loader:end */
`;
}
