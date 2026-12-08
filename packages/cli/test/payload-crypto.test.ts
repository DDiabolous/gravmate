import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkPayloadCompat,
  generatePayloadKeyPair,
  isSafePayloadPath,
  satisfiesRange,
  sha256Hex,
  signManifestBytes,
  verifyManifest,
  verifyPayloadFile,
  type PayloadManifest,
} from '../src/payload-crypto.ts';

function makeManifest(overrides: Partial<PayloadManifest> = {}): PayloadManifest {
  const runtime = Buffer.from('console.log(1)');
  return {
    schemaVersion: 2,
    payloadVersion: '2026.12.08-1',
    seq: 100,
    generatedAt: '2026-12-08T00:00:00.000Z',
    requires: { bootstrapApi: '>=1 <2', client: '>=1.2.0' },
    files: { 'runtime.js': { sha256: sha256Hex(runtime), size: runtime.length } },
    ...overrides,
  };
}

test('signed manifest verifies and tampering is rejected', () => {
  const key = generatePayloadKeyPair();
  const bytes = Buffer.from(JSON.stringify(makeManifest()));
  const sig = signManifestBytes(bytes, key.privateKeyPem);

  const ok = verifyManifest(bytes, sig, [key.publicKeyPem]);
  assert.equal(ok.ok, true);

  const tampered = Buffer.from(JSON.stringify(makeManifest({ seq: 101 })));
  const bad = verifyManifest(tampered, sig, [key.publicKeyPem]);
  assert.deepEqual(bad, { ok: false, reason: 'bad-signature' });
});

test('signature from an untrusted key is rejected; spare key works (rotation)', () => {
  const trusted = generatePayloadKeyPair();
  const spare = generatePayloadKeyPair();
  const attacker = generatePayloadKeyPair();
  const bytes = Buffer.from(JSON.stringify(makeManifest()));

  const evil = signManifestBytes(bytes, attacker.privateKeyPem);
  assert.equal(verifyManifest(bytes, evil, [trusted.publicKeyPem, spare.publicKeyPem]).ok, false);

  const viaSpare = signManifestBytes(bytes, spare.privateKeyPem);
  assert.equal(verifyManifest(bytes, viaSpare, [trusted.publicKeyPem, spare.publicKeyPem]).ok, true);
});

test('fails closed with no trusted keys or malformed signature file', () => {
  const key = generatePayloadKeyPair();
  const bytes = Buffer.from(JSON.stringify(makeManifest()));
  const sig = signManifestBytes(bytes, key.privateKeyPem);
  assert.deepEqual(verifyManifest(bytes, sig, []), { ok: false, reason: 'no-trusted-keys' });
  assert.deepEqual(verifyManifest(bytes, 'not json', [key.publicKeyPem]), {
    ok: false,
    reason: 'invalid-signature-file',
  });
});

test('verifyPayloadFile checks sha256 and size', () => {
  const data = Buffer.from('hello');
  const entry = { sha256: sha256Hex(data), size: data.length };
  assert.equal(verifyPayloadFile(data, entry), true);
  assert.equal(verifyPayloadFile(Buffer.from('hellp'), entry), false);
  assert.equal(verifyPayloadFile(data, { ...entry, size: 99 }), false);
  assert.equal(verifyPayloadFile(data, undefined), false);
});

test('satisfiesRange and path safety', () => {
  assert.equal(satisfiesRange('1', '>=1 <2'), true);
  assert.equal(satisfiesRange('2', '>=1 <2'), false);
  assert.equal(satisfiesRange('1.2.0', '>=1.2.0'), true);
  assert.equal(satisfiesRange('1.1.9', '>=1.2.0'), false);
  assert.equal(isSafePayloadPath('main/account.js'), true);
  assert.equal(isSafePayloadPath('../evil.js'), false);
  assert.equal(isSafePayloadPath('/etc/passwd'), false);
  assert.equal(isSafePayloadPath('a\\b'), false);
});

test('checkPayloadCompat enforces anti-rollback, kill switch and requirements', () => {
  const ctx = { bootstrapApi: 1, clientVersion: '1.2.0', knownSeq: 100 };
  assert.deepEqual(checkPayloadCompat(makeManifest(), ctx), { ok: true });
  assert.deepEqual(checkPayloadCompat(makeManifest({ seq: 99 }), ctx), { ok: false, reason: 'rollback-rejected' });
  assert.deepEqual(checkPayloadCompat(makeManifest({ killSwitch: { disabled: true } }), ctx), {
    ok: false,
    reason: 'kill-switch',
  });
  assert.deepEqual(checkPayloadCompat(makeManifest(), { ...ctx, bootstrapApi: 2 }), {
    ok: false,
    reason: 'bootstrap-api-mismatch',
  });
  assert.deepEqual(checkPayloadCompat(makeManifest(), { ...ctx, clientVersion: '1.1.2' }), {
    ok: false,
    reason: 'client-too-old',
  });
  const evil = makeManifest({ files: { '../x.js': { sha256: 'a', size: 1 } } });
  assert.deepEqual(checkPayloadCompat(evil, ctx), { ok: false, reason: 'unsafe-path' });
});
