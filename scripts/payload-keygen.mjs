#!/usr/bin/env node
/**
 * Generates an Ed25519 key pair for signing GravMate payload manifests.
 *
 *   node scripts/payload-keygen.mjs [--out <private-key-file>]
 *
 * - The PRIVATE key is written to --out (default ./gravmate-payload-private.pem, mode 0600) and must
 *   NEVER be committed. Store it in the GitHub Actions secret `PAYLOAD_SIGNING_KEY` and keep an
 *   offline backup. Losing it means shipping a new client with a new public key.
 * - The PUBLIC key is printed; paste it into `PAYLOAD_PUBLIC_KEYS` in
 *   packages/cli/src/payload-crypto.ts. Generate a second (spare) pair the same way and embed both
 *   so the signing key can be rotated without breaking installed clients.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const outIdx = process.argv.indexOf('--out');
const outFile = path.resolve(outIdx > 0 ? process.argv[outIdx + 1] : 'gravmate-payload-private.pem');

if (fs.existsSync(outFile)) {
  console.error(`Refusing to overwrite existing file: ${outFile}`);
  process.exit(1);
}

const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const publicPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const keyId = crypto
  .createHash('sha256')
  .update(publicKey.export({ type: 'spki', format: 'der' }))
  .digest('hex')
  .slice(0, 16);

fs.writeFileSync(outFile, privatePem, { mode: 0o600 });

console.log(`Private key written to: ${outFile}  (keep secret, do not commit)`);
console.log(`Key id: ${keyId}\n`);
console.log('Public key (embed in PAYLOAD_PUBLIC_KEYS):\n');
console.log(publicPem);
