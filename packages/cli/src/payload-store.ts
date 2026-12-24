import fs from 'node:fs';
import path from 'node:path';
import {
  PAYLOAD_PUBLIC_KEYS,
  PAYLOAD_SCHEMA_VERSION,
  checkPayloadCompat,
  isSafePayloadPath,
  sha256Hex,
  verifyManifest,
  verifyPayloadFile,
  type PayloadManifest,
} from './payload-crypto.ts';
import { getPayloadBaselineDir, getPayloadDir, getPayloadStatePath } from './paths.ts';

/** Loader <-> payload contract version baked into the Loader written to app.asar. */
export const BOOTSTRAP_API_VERSION = 1;

export interface PayloadState {
  current?: { version: string; seq: number } | null;
  previous?: { version: string; seq: number } | null;
  knownSeq?: number;
  minSeq?: number;
  useBaseline?: boolean;
  bad?: string[];
  boot?: { version: string; attempts: number } | null;
  lastCheck?: string;
  lastError?: string;
}

function resolveModuleDir(): string | null {
  if (typeof __dirname === 'string' && __dirname) return __dirname;
  try {
    const dir = (import.meta as { dirname?: string } | undefined)?.dirname;
    if (typeof dir === 'string' && dir) return dir;
  } catch {
    // ignore in CJS bundles
  }
  return null;
}

function hasManifest(dir: string): boolean {
  return fs.existsSync(path.join(dir, 'manifest.json'));
}

/**
 * Finds the baseline payload that ships with this client / npm package.
 *
 * Candidates (first hit wins):
 *   1. `<dir of the runtime.js passed by the caller>/baseline`  (desktop bundles; if the file
 *      exists this is the ONLY candidate)
 *   2. `<module dir>/../baseline`                                (npm: dist/index.js -> baseline/)
 *   3. `<module dir>/baseline`
 *   4. `<module dir>/../../baseline` / repo build output `packages/cli/baseline`
 */
export function findBundledBaselineDir(runtimeSourcePath?: string): string | null {
  const candidates: string[] = [];
  if (runtimeSourcePath && fs.existsSync(runtimeSourcePath)) {
    // An explicit runtime.js was supplied: only a baseline next to it counts (desktop bundles);
    // otherwise the caller synthesizes a dev baseline from that very file.
    const dir = path.dirname(path.resolve(runtimeSourcePath));
    if (hasManifest(dir)) return dir; // runtime.js lives inside a baseline dir (desktop bundles)
    const adjacent = path.join(dir, 'baseline');
    return hasManifest(adjacent) ? adjacent : null;
  }
  const base = resolveModuleDir();
  if (base) {
    candidates.push(
      path.resolve(base, '../baseline'),
      path.resolve(base, 'baseline'),
      path.resolve(base, '../../baseline'),
    );
  }
  for (const c of candidates) {
    if (hasManifest(c)) return c;
  }
  return null;
}

export interface BaselineCheck {
  ok: boolean;
  manifest?: PayloadManifest;
  signed: boolean;
  reason?: string;
}

/**
 * Validates a payload directory (manifest + every listed file).
 * With embedded public keys the manifest MUST be validly signed. With no keys embedded
 * (dev builds) only the per-file sha256 integrity is enforced (signed = false).
 */
export function checkPayloadDir(
  dir: string,
  trustedKeys: string[] = PAYLOAD_PUBLIC_KEYS,
  allowDeferredAssets = false,
): BaselineCheck {
  let manifestBytes: Buffer;
  try {
    manifestBytes = fs.readFileSync(path.join(dir, 'manifest.json'));
  } catch {
    return { ok: false, signed: false, reason: 'no-manifest' };
  }

  let manifest: PayloadManifest;
  let signed = false;
  if (trustedKeys.length > 0) {
    let sigText = '';
    try {
      sigText = fs.readFileSync(path.join(dir, 'manifest.json.sig'), 'utf8');
    } catch {
      return { ok: false, signed: false, reason: 'unsigned' };
    }
    const res = verifyManifest(manifestBytes, sigText, trustedKeys);
    if (!res.ok) return { ok: false, signed: false, reason: res.reason };
    manifest = res.manifest;
    signed = true;
  } else {
    try {
      manifest = JSON.parse(manifestBytes.toString('utf8')) as PayloadManifest;
    } catch {
      return { ok: false, signed: false, reason: 'invalid-manifest' };
    }
    if (manifest.schemaVersion !== PAYLOAD_SCHEMA_VERSION || !manifest.files) {
      return { ok: false, signed: false, reason: 'invalid-manifest' };
    }
  }

  for (const [rel, entry] of Object.entries(manifest.files)) {
    if (!isSafePayloadPath(rel)) return { ok: false, signed, reason: 'unsafe-path' };
    let data: Buffer;
    try {
      data = fs.readFileSync(path.join(dir, ...rel.split('/')));
    } catch (error) {
      if (allowDeferredAssets && entry.optionalAsset === true &&
          /^assets\/gemini-(?:pet|theme)[.]json$/.test(rel) && (error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      return { ok: false, signed, reason: `missing:${rel}` };
    }
    if (!verifyPayloadFile(data, entry)) return { ok: false, signed, reason: `hash-mismatch:${rel}` };
  }
  if (!manifest.files['runtime.js']) return { ok: false, signed, reason: 'no-runtime' };
  return { ok: true, manifest, signed };
}

/** Builds a hash-only (unsigned) payload dir from a bare runtime.js; dev / legacy callers only. */
function synthesizeDevBaseline(runtimeSourcePath: string, destDir: string): void {
  const runtime = fs.readFileSync(runtimeSourcePath);
  fs.mkdirSync(destDir, { recursive: true });
  fs.writeFileSync(path.join(destDir, 'runtime.js'), runtime);
  const manifest: PayloadManifest = {
    schemaVersion: PAYLOAD_SCHEMA_VERSION,
    payloadVersion: `dev-${sha256Hex(runtime).slice(0, 8)}`,
    seq: 0,
    generatedAt: new Date().toISOString(),
    requires: { bootstrapApi: `>=${BOOTSTRAP_API_VERSION} <${BOOTSTRAP_API_VERSION + 1}` },
    files: { 'runtime.js': { sha256: sha256Hex(runtime), size: runtime.length } },
  };
  fs.writeFileSync(path.join(destDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

export interface InstallBaselineResult {
  baselineDir: string;
  payloadVersion: string;
  seq: number;
  signed: boolean;
  manifestSha256: string;
  externalMain: boolean;
  externalAssets: boolean;
  source: 'bundled' | 'installed-baseline' | 'dev-runtime';
}

/**
 * Copies the bundled baseline payload into `~/.gravmate/payload/baseline/` (atomic swap).
 * This is what the main-process Loader falls back to when no (valid) cloud payload exists, so it
 * must be refreshed on every `apply`.
 */
export function installBaseline(runtimeSourcePath?: string, target?: {
  clientVersion: string; antigravityVersion: string;
}): InstallBaselineResult {
  const dest = getPayloadBaselineDir();
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const staging = fs.mkdtempSync(`${dest}.staging-`);
  const previous = `${staging}.previous`;
  try {
    let source: InstallBaselineResult['source'];
    const bundled = findBundledBaselineDir(runtimeSourcePath);
    if (bundled) {
      fs.cpSync(bundled, staging, { recursive: true });
      source = 'bundled';
    } else if (runtimeSourcePath && fs.existsSync(runtimeSourcePath)) {
      synthesizeDevBaseline(runtimeSourcePath, staging);
      source = 'dev-runtime';
    } else {
      throw new Error('未找到内置的补丁基线 (baseline/)，请先运行 npm run build:payload -- --baseline。');
    }

    // A local build can use an unsigned baseline. Its manifest digest is pinned in the
    // ASAR loader. Signed baselines must verify against the embedded public keys.
    const signed = fs.existsSync(path.join(staging, 'manifest.json.sig'));
    const check = checkPayloadDir(staging, signed ? PAYLOAD_PUBLIC_KEYS : []);
    if (!check.ok || !check.manifest || (signed && !check.signed)) {
      throw new Error(`内置补丁基线校验失败: ${check.reason || 'untrusted-signature'}`);
    }
    // Keep the selected cloud payload usable even when the desktop's build-time
    // baseline has a later timestamp than that release.
    const state = readPayloadState();
    if (target && signed && source === 'bundled') {
      const local = checkPayloadDir(dest);
      const keepForSelectedCloud = local.manifest && state?.current && !state.useBaseline &&
        local.manifest.seq <= state.current.seq && state.current.seq < check.manifest.seq &&
        isUsableSelectedCloud(state.current, state, target);
      if (local.ok && local.signed && local.manifest &&
          (local.manifest.seq > check.manifest.seq || keepForSelectedCloud) &&
          !state?.bad?.includes(local.manifest.payloadVersion) &&
          checkPayloadCompat(local.manifest, { ...target, bootstrapApi: BOOTSTRAP_API_VERSION,
            knownSeq: state?.minSeq ?? 0 }).ok) {
        fs.rmSync(staging, { recursive: true, force: true });
        fs.cpSync(dest, staging, { recursive: true });
        check.manifest = local.manifest;
        source = 'installed-baseline';
      }
    }
    const manifestSha256 = sha256Hex(fs.readFileSync(path.join(staging, 'manifest.json')));
    const hadBaseline = fs.existsSync(dest);
    if (hadBaseline) fs.renameSync(dest, previous);
    try {
      fs.renameSync(staging, dest);
    } catch (error) {
      if (hadBaseline) fs.renameSync(previous, dest);
      throw error;
    }
    if (hadBaseline) fs.rmSync(previous, { recursive: true, force: true });
    pruneStaleCloudStateForBaseline(check.manifest.seq);
    if (target && signed && source !== 'dev-runtime') recoverCachedPayload(check.manifest.seq, target);
    return {
      baselineDir: dest,
      payloadVersion: check.manifest.payloadVersion,
      seq: check.manifest.seq,
      signed: check.signed,
      manifestSha256,
      externalAssets: ['gemini-pet', 'gemini-theme'].every(
        (name) => Boolean(check.manifest?.files[`assets/${name}.json`]),
      ),
      externalMain: ['proxy', 'account', 'usage', 'appearance'].every(
        (name) => Boolean(check.manifest?.files[`main/${name}.cjs`]),
      ),
      source,
    };
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

function isUsableSelectedCloud(slot: { version: string; seq: number }, state: PayloadState, target: {
  clientVersion: string; antigravityVersion: string;
}): boolean {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(slot.version) || !Number.isSafeInteger(slot.seq) ||
      state.bad?.includes(slot.version) || slot.seq < (state.minSeq ?? 0)) return false;
  const cached = checkPayloadDir(path.join(getPayloadDir(), 'versions', slot.version), PAYLOAD_PUBLIC_KEYS, true);
  return Boolean(cached.ok && cached.signed && cached.manifest && cached.manifest.payloadVersion === slot.version &&
    cached.manifest.seq === slot.seq && checkPayloadCompat(cached.manifest, {
      ...target, bootstrapApi: BOOTSTRAP_API_VERSION, knownSeq: state.minSeq ?? 0,
    }).ok);
}

export function readPayloadState(): PayloadState | null {
  try {
    const raw = fs.readFileSync(getPayloadStatePath(), 'utf8');
    const parsed = JSON.parse(raw) as PayloadState;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writePayloadState(state: PayloadState): void {
  const statePath = getPayloadStatePath();
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  const tmp = `${statePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(tmp, statePath);
}

function recoverCachedPayload(baselineSeq: number, target: {
  clientVersion: string; antigravityVersion: string;
}): void {
  const state = readPayloadState() ?? {};
  // An explicit baseline selection or rollback must remain in effect.
  if (state.useBaseline || state.current) return;
  try {
    const versionsDir = path.join(getPayloadDir(), 'versions');
    const minSeq = Math.max(baselineSeq, state.minSeq ?? 0, state.knownSeq ?? 0);
    const candidates = fs.readdirSync(versionsDir, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(entry.name) && !state.bad?.includes(entry.name))
      .flatMap(entry => {
        try {
          const manifest = JSON.parse(fs.readFileSync(path.join(versionsDir, entry.name, 'manifest.json'), 'utf8')) as PayloadManifest;
          return manifest.payloadVersion === entry.name && Number.isSafeInteger(manifest.seq) && manifest.seq > baselineSeq && manifest.seq >= minSeq
            ? [{ version: entry.name, seq: manifest.seq }] : [];
        } catch { return []; }
      })
      .sort((a, b) => b.seq - a.seq);
    for (const candidate of candidates) {
      const cached = checkPayloadDir(path.join(versionsDir, candidate.version), PAYLOAD_PUBLIC_KEYS, true);
      if (!cached.ok || !cached.signed || !cached.manifest || cached.manifest.payloadVersion !== candidate.version ||
          cached.manifest.seq !== candidate.seq ||
          !checkPayloadCompat(cached.manifest, { ...target, bootstrapApi: BOOTSTRAP_API_VERSION, knownSeq: minSeq }).ok) continue;
      state.current = candidate;
      state.knownSeq = candidate.seq;
      state.useBaseline = false;
      state.boot = null;
      writePayloadState(state);
      return;
    }
  } catch {
    // Keep the bundled baseline if the cached version cannot be recovered.
  }
}

function pruneStaleCloudStateForBaseline(baselineSeq: number): void {
  if (!Number.isSafeInteger(baselineSeq) || baselineSeq <= 0) return;
  const state = readPayloadState();
  if (!state) return;
  let changed = false;
  if (state.current && state.current.seq < baselineSeq) {
    delete state.current;
    changed = true;
  }
  if (state.previous && state.previous.seq < baselineSeq) {
    delete state.previous;
    changed = true;
  }
  if (!changed) return;
  state.knownSeq = Math.max(state.knownSeq ?? 0, baselineSeq);
  state.boot = null;
  writePayloadState(state);
}

export interface PayloadSummary {
  baselineVersion?: string;
  cloudVersion?: string;
  runningVersion?: string;
  pendingVersion?: string;
  knownSeq?: number;
  lastCheck?: string;
  lastError?: string;
}

export function getPayloadSummary(): PayloadSummary {
  const out: PayloadSummary = {};
  let baselineSeq = 0;
  try {
    const m = JSON.parse(
      fs.readFileSync(path.join(getPayloadBaselineDir(), 'manifest.json'), 'utf8'),
    ) as PayloadManifest;
    out.baselineVersion = m.payloadVersion;
    if (Number.isSafeInteger(m.seq) && m.seq > 0) baselineSeq = m.seq;
  } catch {
    // no baseline installed yet
  }
  const state = readPayloadState();
  if (state) {
    const minAllowedSeq = Math.max(state.minSeq ?? 0, baselineSeq);
    if (!state.useBaseline && process.env.GRAVMATE_DISABLE_PAYLOAD_UPDATE !== '1') {
      out.cloudVersion = [state.current, state.previous].find((slot) => slot &&
        !state.bad?.includes(slot.version) && slot.seq >= minAllowedSeq)?.version;
    }
    out.knownSeq = state.knownSeq;
    out.lastCheck = state.lastCheck;
    out.lastError = state.lastError;
  }
  try {
    const running = JSON.parse(fs.readFileSync(path.join(getPayloadDir(), 'running.json'), 'utf8'));
    if (Number.isSafeInteger(running.pid) && running.pid > 0 && typeof running.version === 'string') {
      process.kill(running.pid, 0);
      out.runningVersion = running.version;
    }
  } catch {
    // Antigravity is closed or has not acknowledged initialization.
  }
  out.pendingVersion = out.cloudVersion ?? out.baselineVersion;
  return out;
}

export function readPayloadShellRules(antigravityVersion: string, clientVersion: string) {
  const state = readPayloadState();
  if (!state || state.useBaseline || process.env.GRAVMATE_DISABLE_PAYLOAD_UPDATE === '1') return null;
  let baselineSeq = 0;
  try {
    const m = JSON.parse(
      fs.readFileSync(path.join(getPayloadBaselineDir(), 'manifest.json'), 'utf8'),
    ) as PayloadManifest;
    if (Number.isSafeInteger(m.seq) && m.seq > 0) baselineSeq = m.seq;
  } catch {
    // no baseline installed yet
  }
  const minAllowedSeq = Math.max(state.minSeq ?? 0, baselineSeq);
  for (const slot of [state.current, state.previous]) {
    if (!slot || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(slot.version) || state.bad?.includes(slot.version) ||
        slot.seq < minAllowedSeq) continue;
    const dir = path.join(getPayloadDir(), 'versions', slot.version);
    const { ok, signed, manifest } = checkPayloadDir(dir, PAYLOAD_PUBLIC_KEYS, true);
    if (!ok || !signed || !manifest || manifest.payloadVersion !== slot.version ||
        !manifest.files['shell-rules.json'] ||
        !checkPayloadCompat(manifest, { bootstrapApi: BOOTSTRAP_API_VERSION, clientVersion,
          antigravityVersion, knownSeq: state.minSeq ?? 0 }).ok) continue;
    try {
      const bytes = fs.readFileSync(path.join(dir, 'shell-rules.json'));
      if (!verifyPayloadFile(bytes, manifest.files['shell-rules.json'])) continue;
      const pack = JSON.parse(bytes.toString('utf8'));
      if (pack?.schemaVersion !== 1 || !pack.locales || typeof pack.locales !== 'object') continue;
      return { version: slot.version, locales: pack.locales as Record<string, Record<string, Record<string, string>>> };
    } catch {
      // Continue with the previous verified candidate.
    }
  }
  return null;
}
