import crypto from 'node:crypto';

/**
 * GravMate payload trust root.
 *
 * Remote payloads (runtime.js, main-process modules, shell rules, locales...) are described by a
 * `manifest.json` that is signed with Ed25519. The client embeds the public keys below (current
 * + spare, to allow rotation) and refuses any manifest that is not signed by one of them.
 *
 * Generate keys with `node scripts/payload-keygen.mjs`, then paste the printed PUBLIC key(s) here.
 * With an empty list verification always fails closed (the client then uses its baseline payload).
 */
export const PAYLOAD_PUBLIC_KEYS: string[] = [
  "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA0vAOyuw0TdMQnJCwTpdEmvLnMGkcQz05ExjPekgQEtE=\n-----END PUBLIC KEY-----\n",
  "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAeV4NqAAXglPc+m6dj7YJnFJaqAGMpcz0usSLE4XCvHs=\n-----END PUBLIC KEY-----\n"
];

export const PAYLOAD_SCHEMA_VERSION = 2;
export const PAYLOAD_SIG_ALG = 'ed25519';

export interface PayloadFileEntry {
  sha256: string;
  size: number;
  brotli?: { sha256: string; size: number };
  optionalAsset?: boolean;
}

export interface PayloadManifest {
  schemaVersion: number;
  payloadVersion: string;
  /** Monotonic counter; clients reject any manifest whose seq is lower than the one they know. */
  seq: number;
  generatedAt: string;
  requires: {
    /** Loader <-> payload contract, e.g. ">=1 <2". */
    bootstrapApi: string;
    /** Minimum GravMate client/npm version, e.g. ">=1.2.0". */
    client?: string;
  };
  antigravity?: { min?: string; tested?: string[] };
  files: Record<string, PayloadFileEntry>;
  killSwitch?: { disabled?: boolean; minSeq?: number };
}

export interface PayloadSignature {
  alg: typeof PAYLOAD_SIG_ALG;
  keyId: string;
  sig: string;
}

export type VerifyResult =
  | { ok: true; manifest: PayloadManifest; keyId: string }
  | { ok: false; reason: string };

export function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/** Stable short id for a public key (first 16 hex chars of sha256 over its SPKI DER). */
export function keyIdOf(publicKeyPem: string): string {
  const der = crypto.createPublicKey(publicKeyPem).export({ type: 'spki', format: 'der' });
  return sha256Hex(der).slice(0, 16);
}

export function generatePayloadKeyPair(): { publicKeyPem: string; privateKeyPem: string; keyId: string } {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  return { publicKeyPem, privateKeyPem, keyId: keyIdOf(publicKeyPem) };
}

/** Signs the exact manifest bytes; returns the text of `manifest.json.sig`. */
export function signManifestBytes(manifestBytes: Buffer, privateKeyPem: string): string {
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  const publicKeyPem = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString();
  const sig = crypto.sign(null, manifestBytes, privateKey).toString('base64');
  const body: PayloadSignature = { alg: PAYLOAD_SIG_ALG, keyId: keyIdOf(publicKeyPem), sig };
  return JSON.stringify(body) + '\n';
}

function parseManifest(bytes: Buffer): PayloadManifest | null {
  try {
    const m = JSON.parse(bytes.toString('utf8')) as PayloadManifest;
    if (
      !m ||
      m.schemaVersion !== PAYLOAD_SCHEMA_VERSION ||
      typeof m.payloadVersion !== 'string' ||
      !Number.isSafeInteger(m.seq) ||
      !m.requires ||
      typeof m.requires.bootstrapApi !== 'string' ||
      !m.files ||
      typeof m.files !== 'object'
    ) {
      return null;
    }
    return m;
  } catch {
    return null;
  }
}

/** Verifies signature (against trusted keys) and structure of a manifest. */
export function verifyManifest(
  manifestBytes: Buffer,
  sigText: string,
  trustedPublicKeys: string[] = PAYLOAD_PUBLIC_KEYS,
): VerifyResult {
  if (trustedPublicKeys.length === 0) return { ok: false, reason: 'no-trusted-keys' };

  let sigBody: PayloadSignature;
  try {
    sigBody = JSON.parse(sigText) as PayloadSignature;
  } catch {
    return { ok: false, reason: 'invalid-signature-file' };
  }
  if (!sigBody || sigBody.alg !== PAYLOAD_SIG_ALG || typeof sigBody.sig !== 'string') {
    return { ok: false, reason: 'invalid-signature-file' };
  }

  let sigBuf: Buffer;
  try {
    sigBuf = Buffer.from(sigBody.sig, 'base64');
  } catch {
    return { ok: false, reason: 'invalid-signature-file' };
  }

  for (const pem of trustedPublicKeys) {
    let keyId: string;
    try {
      keyId = keyIdOf(pem);
    } catch {
      continue;
    }
    if (sigBody.keyId && sigBody.keyId !== keyId) continue;
    let valid = false;
    try {
      valid = crypto.verify(null, manifestBytes, crypto.createPublicKey(pem), sigBuf);
    } catch {
      valid = false;
    }
    if (!valid) continue;
    const manifest = parseManifest(manifestBytes);
    if (!manifest) return { ok: false, reason: 'invalid-manifest' };
    return { ok: true, manifest, keyId };
  }
  return { ok: false, reason: 'bad-signature' };
}

/** Checks a downloaded file against its manifest entry. */
export function verifyPayloadFile(data: Buffer, entry: PayloadFileEntry | undefined): boolean {
  if (!entry || typeof entry.sha256 !== 'string') return false;
  if (typeof entry.size === 'number' && entry.size !== data.length) return false;
  return sha256Hex(data) === entry.sha256;
}

/** Rejects path traversal / absolute paths in manifest file names. */
export function isSafePayloadPath(rel: string): boolean {
  if (!rel || rel.includes('\0') || rel.includes('\\') || rel.startsWith('/')) return false;
  return rel.split('/').every((seg) => /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(seg) &&
    !seg.endsWith('.') && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[.]|$)/i.test(seg));
}

function parseVersion(v: string): number[] {
  return v
    .trim()
    .replace(/^v/, '')
    .split('-')[0]!
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
}

function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return 0;
}

/** Minimal range check supporting space-separated comparators: `>=1 <2`, `>=1.2.0`, `=3`. */
export function satisfiesRange(version: string, range: string): boolean {
  const comparators = range.trim().split(/\s+/).filter(Boolean);
  if (comparators.length === 0) return true;
  for (const c of comparators) {
    const m = /^(>=|<=|>|<|=)?(\d+(?:\.\d+){0,2})$/.exec(c);
    if (!m) return false;
    const cmp = compareVersions(version, m[2]!);
    const op = m[1] ?? '=';
    const ok =
      (op === '>=' && cmp >= 0) ||
      (op === '<=' && cmp <= 0) ||
      (op === '>' && cmp > 0) ||
      (op === '<' && cmp < 0) ||
      (op === '=' && cmp === 0);
    if (!ok) return false;
  }
  return true;
}

export interface PayloadCompatContext {
  bootstrapApi: number;
  clientVersion: string;
  antigravityVersion?: string;
  /** Highest `seq` the client has ever accepted (anti-rollback). */
  knownSeq: number;
}

export type CompatResult = { ok: true } | { ok: false; reason: string };

export function checkPayloadCompat(manifest: PayloadManifest, ctx: PayloadCompatContext): CompatResult {
  if (manifest.killSwitch?.disabled) return { ok: false, reason: 'kill-switch' };
  if (manifest.seq < ctx.knownSeq) return { ok: false, reason: 'rollback-rejected' };
  if (typeof manifest.killSwitch?.minSeq === 'number' && manifest.seq < manifest.killSwitch.minSeq) {
    return { ok: false, reason: 'below-min-seq' };
  }
  if (!satisfiesRange(String(ctx.bootstrapApi), manifest.requires.bootstrapApi)) {
    return { ok: false, reason: 'bootstrap-api-mismatch' };
  }
  if (manifest.requires.client && !satisfiesRange(ctx.clientVersion, manifest.requires.client)) {
    return { ok: false, reason: 'client-too-old' };
  }
  if (ctx.antigravityVersion && manifest.antigravity?.min && compareVersions(ctx.antigravityVersion, manifest.antigravity.min) < 0) {
    return { ok: false, reason: 'antigravity-too-old' };
  }
  for (const rel of Object.keys(manifest.files)) {
    if (!isSafePayloadPath(rel)) return { ok: false, reason: 'unsafe-path' };
  }
  return { ok: true };
}
