import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { brotliCompressSync } from 'node:zlib';
import { buildPreloadSnippet } from '../src/injector.ts';
import {
  PAYLOAD_LOADER_MARKER,
  buildMainProcessPayloadLoaderSnippet,
} from '../src/payload-loader-ipc.ts';
import {
  generatePayloadKeyPair,
  sha256Hex,
  signManifestBytes,
  type PayloadManifest,
} from '../src/payload-crypto.ts';

const ROOT = 'https://mirror.test';

interface BuiltPayload {
  version: string;
  seq: number;
  files: Record<string, Buffer>;
  manifestBytes: Buffer;
  sigText: string;
}

function buildPayload(
  privateKeyPem: string,
  version: string,
  seq: number,
  runtime: string,
  extra: Partial<PayloadManifest> = {},
): BuiltPayload {
  const files: Record<string, Buffer> = {
    'runtime.js': Buffer.from(runtime),
    'locales/zh-CN.json': Buffer.from('{"locale":"zh-CN"}'),
  };
  files['locales/menu-labels.json'] = Buffer.from(JSON.stringify({ 'zh-CN': { menuLabels: { File: version } } }));
  const manifest: PayloadManifest = {
    schemaVersion: 2,
    payloadVersion: version,
    seq,
    generatedAt: new Date().toISOString(),
    requires: { bootstrapApi: '>=1 <2', client: '>=1.0.0' },
    files: Object.fromEntries(
      Object.entries(files).map(([k, v]) => [k, { sha256: sha256Hex(v), size: v.length }]),
    ),
    ...extra,
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n');
  return { version, seq, files, manifestBytes, sigText: signManifestBytes(manifestBytes, privateKeyPem) };
}

function writeDir(dir: string, p: BuiltPayload): void {
  for (const [rel, data] of Object.entries(p.files)) {
    const full = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, data);
  }
  fs.writeFileSync(path.join(dir, 'manifest.json'), p.manifestBytes);
  fs.writeFileSync(path.join(dir, 'manifest.json.sig'), p.sigText);
}

function publish(map: Map<string, Buffer>, p: BuiltPayload, tag: string): void {
  map.set(`${ROOT}/payload-latest/latest-manifest.json`, p.manifestBytes);
  map.set(`${ROOT}/payload-latest/latest-manifest.json.sig`, Buffer.from(p.sigText));
  map.set(`${ROOT}/payload-latest/latest.json`, Buffer.from(JSON.stringify({ tag })));
  for (const [rel, data] of Object.entries(p.files)) {
    map.set(`${ROOT}/${tag}/${rel.split('/').join('__')}`, data);
  }
}

function startLoader(opts: { home: string; publicKeys: string[]; net: Map<string, Buffer> }) {
  process.env.GRAVMATE_HOME_DIR = opts.home;
  delete process.env.GRAVMATE_DEV_RUNTIME_PATH;
  delete process.env.GRAVMATE_DISABLE_PAYLOAD_UPDATE;
  const on = new Map<string, (...a: unknown[]) => void>();
  const handle = new Map<string, (...a: unknown[]) => unknown>();
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const requested: string[] = [];
  let startupCheck: (() => void) | undefined;
  const fakeElectron = {
    ipcMain: {
      on: (c: string, fn: (...a: unknown[]) => void) => on.set(c, fn),
      handle: (c: string, fn: (...a: unknown[]) => unknown) => handle.set(c, fn),
    },
    webContents: {
      getAllWebContents: () => [
        { isDestroyed: () => false, send: (channel: string, payload: unknown) => sent.push({ channel, payload: JSON.parse(JSON.stringify(payload)) }) },
      ],
    },
    app: { relaunch() {}, quit() {} },
  };
  const sandbox: Record<string, unknown> = {
    require: (id: string) => (id === 'electron' ? fakeElectron : createRequire(import.meta.url)(id)),
    process,
    Buffer,
    URL,
    AbortController,
    setTimeout: (fn: () => void, ms: number) => {
      if (ms === 20_000) startupCheck ??= fn;
      return { unref() {} };
    },
    clearTimeout: () => {},
    setInterval: () => ({ unref() {} }),
    fetch: async (url: string) => {
      requested.push(url);
      const body = opts.net.get(url) ?? opts.net.get(url.split('?')[0]!);
      if (!body) return { ok: false };
      return { ok: true, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) };
    },
  };
  sandbox.globalThis = sandbox;
  const snippet = buildMainProcessPayloadLoaderSnippet({
    publicKeys: opts.publicKeys,
    releaseRoots: [ROOT],
    clientVersion: '1.2.0',
  });
  assert.ok(snippet.includes(PAYLOAD_LOADER_MARKER));
  vm.runInNewContext(snippet, sandbox);
  // The snippet resolves GRAVMATE_HOME_DIR lazily, so keep it pointing at opts.home until restore().
  return {
    runtime: () => {
      const ev: { returnValue?: unknown } = {};
      on.get('gravmate:payload-runtime')!(ev);
      return ev.returnValue as string | null;
    },
    payloadJson: (file: string) => (sandbox.__GRAVMATE_PAYLOAD_JSON__ as (rel: string) => unknown)(file),
    rollback: async () => await handle.get('gravmate:payload-rollback')!(),
    ready: () => on.get('gravmate:payload-ready')!({}),
    check: async () =>
      JSON.parse(JSON.stringify(await handle.get('gravmate:payload-check')!())) as { updated: boolean; reason?: string },
    startAutomaticCheck: () => startupCheck!(),
    status: () =>
      JSON.parse(JSON.stringify(handle.get('gravmate:payload-status')!())) as {
        running: { version: string; source: string } | null;
        pendingRestart: boolean;
        lastError: string | null;
      },
    sent,
    requested,
    restore: () => {
      delete process.env.GRAVMATE_HOME_DIR;
    },
  };
}

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-payload-'));
  const key = generatePayloadKeyPair();
  const base = buildPayload(key.privateKeyPem, 'baseline-1', 100, '/*baseline*/');
  writeDir(path.join(home, 'payload', 'baseline'), base);
  return { home, key, base, net: new Map<string, Buffer>() };
}

test('main loader serves the verified baseline runtime when there is no cloud payload', () => {
  const { home, key } = setup();
  const loader = startLoader({ home, publicKeys: [key.publicKeyPem], net: new Map() });
  try {
    assert.equal(loader.runtime(), '/*baseline*/');
    assert.equal(loader.status().running?.source, 'baseline');
    assert.equal(loader.status().pendingRestart, false);
  } finally {
    loader.restore();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('tampered baseline is refused (no runtime served)', () => {
  const { home, key } = setup();
  fs.writeFileSync(path.join(home, 'payload', 'baseline', 'runtime.js'), '/*evil*/');
  const loader = startLoader({ home, publicKeys: [key.publicKeyPem], net: new Map() });
  try {
    assert.equal(loader.runtime(), null);
  } finally {
    loader.restore();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('updater downloads a signed payload, switches on next start and asks for a restart', async () => {
  const { home, key, net } = setup();
  const next = buildPayload(key.privateKeyPem, '2026.12.09.1000', 200, '/*cloud-v2*/');
  publish(net, next, 'payload-v2026.12.09.1000');

  const loader = startLoader({ home, publicKeys: [key.publicKeyPem], net });
  try {
    assert.equal(loader.runtime(), '/*baseline*/');
    const res = await loader.check();
    assert.equal(res.updated, true);

    // running payload is unchanged until restart, but a restart is now pending + windows notified
    assert.equal(loader.runtime(), '/*baseline*/');
    assert.equal(loader.status().pendingRestart, true);
    assert.equal(loader.sent.length, 1);
    assert.equal(loader.sent[0]!.channel, 'gravmate:payload-updated');
    assert.deepEqual(loader.sent[0]!.payload, { version: '2026.12.09.1000', seq: 200, requiresRestart: true });

    // "restart": a fresh loader instance now serves the cloud version
    const second = startLoader({ home, publicKeys: [key.publicKeyPem], net });
    assert.equal(second.runtime(), '/*cloud-v2*/');
    assert.equal(second.status().running?.source, 'cloud');
    assert.equal(second.status().pendingRestart, false);

    // already up to date -> no new download
    const again = await second.check();
    assert.deepEqual(again, { updated: false, reason: 'up-to-date' });
  } finally {
    loader.restore();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('updater reuses unchanged files instead of re-downloading them', async () => {
  const { home, key, net } = setup();
  const next = buildPayload(key.privateKeyPem, 'v2', 200, '/*cloud-v2*/');
  // locales file identical to baseline's -> must not be requested
  publish(net, next, 'payload-vv2');
  const loader = startLoader({ home, publicKeys: [key.publicKeyPem], net });
  try {
    await loader.check();
    assert.ok(!loader.requested.some((u) => u.endsWith('locales__zh-CN.json')));
    assert.ok(loader.requested.some((u) => u.endsWith('runtime.js')));
  } finally {
    loader.restore();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('updater rejects forged signatures, tampered files, rollbacks and kill switch', async () => {
  const { home, key, net } = setup();
  const attacker = generatePayloadKeyPair();
  const loader = startLoader({ home, publicKeys: [key.publicKeyPem], net });
  try {
    // forged signature
    publish(net, buildPayload(attacker.privateKeyPem, 'evil', 999, '/*evil*/'), 'payload-vevil');
    assert.equal((await loader.check()).reason, 'bad-signature');

    // valid signature but downloaded file does not match manifest hash
    const good = buildPayload(key.privateKeyPem, 'v3', 300, '/*good*/');
    publish(net, good, 'payload-vv3');
    net.set(`${ROOT}/payload-vv3/runtime.js`, Buffer.from('/*swapped*/'));
    assert.equal((await loader.check()).updated, false);
    assert.equal(loader.status().running?.version, 'baseline-1');
    assert.equal(fs.existsSync(path.join(home, 'payload', 'versions', 'v3')), false);

    // rollback (seq below baseline) is not an update
    publish(net, buildPayload(key.privateKeyPem, 'old', 50, '/*old*/'), 'payload-vold');
    assert.equal((await loader.check()).reason, 'older-than-seen');

    // kill switch
    publish(net, buildPayload(key.privateKeyPem, 'kill', 400, '/*kill*/', { killSwitch: { disabled: true } }), 'payload-vkill');
    assert.equal((await loader.check()).reason, 'kill-switch');

    // incompatible loader API
    publish(
      net,
      buildPayload(key.privateKeyPem, 'api2', 500, '/*api2*/', { requires: { bootstrapApi: '>=2 <3' } }),
      'payload-vapi2',
    );
    assert.equal((await loader.check()).reason, 'bootstrap-api-mismatch');
  } finally {
    loader.restore();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('a cloud payload that never signals ready is rolled back to baseline after 3 boots', async () => {
  const { home, key, net } = setup();
  publish(net, buildPayload(key.privateKeyPem, 'v2', 200, '/*cloud-v2*/'), 'payload-vv2');
  const first = startLoader({ home, publicKeys: [key.publicKeyPem], net });
  await first.check();

  const boots: Array<string | null> = [];
  for (let i = 0; i < 4; i++) {
    const l = startLoader({ home, publicKeys: [key.publicKeyPem], net: new Map() });
    boots.push(l.runtime()); // never calls ready()
  }
  first.restore();
  try {
    assert.deepEqual(boots, ['/*cloud-v2*/', '/*cloud-v2*/', '/*cloud-v2*/', '/*baseline*/']);
    const state = JSON.parse(fs.readFileSync(path.join(home, 'payload', 'state.json'), 'utf8'));
    assert.deepEqual(state.bad, ['v2']);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('signalling ready resets the boot counter so a healthy payload is never rolled back', async () => {
  const { home, key, net } = setup();
  publish(net, buildPayload(key.privateKeyPem, 'v2', 200, '/*cloud-v2*/'), 'payload-vv2');
  await startLoader({ home, publicKeys: [key.publicKeyPem], net }).check();
  try {
    for (let i = 0; i < 6; i++) {
      const l = startLoader({ home, publicKeys: [key.publicKeyPem], net: new Map() });
      assert.equal(l.runtime(), '/*cloud-v2*/');
      l.ready();
    }
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('updates are disabled when no public keys are embedded', async () => {
  const { home, net } = setup();
  const loader = startLoader({ home, publicKeys: [], net });
  try {
    assert.deepEqual(await loader.check(), { updated: false, reason: 'no-trusted-keys' });
  } finally {
    loader.restore();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('atomic update and manual rollback switch runtime and native menu together', async () => {
  const { home, key, base, net } = setup();
  const update = buildPayload(key.privateKeyPem, '200', 200, '/* cloud */');
  const tag = 'payload-v' + update.version;
  net.set(`${ROOT}/payload-latest/latest.json`, Buffer.from(JSON.stringify({
    tag, manifest: update.manifestBytes.toString('base64'), signature: update.sigText,
  })));
  for (const [rel, data] of Object.entries(update.files)) net.set(`${ROOT}/${tag}/${rel.replaceAll('/', '__')}`, data);
  const start = () => startLoader({ home, publicKeys: [key.publicKeyPem], net });
  try {
    const a = start();
    assert.equal(a.runtime(), '/*baseline*/');
    assert.equal((await a.check()).updated, true);
    assert.equal(a.runtime(), '/*baseline*/');
    assert.equal(JSON.stringify(a.payloadJson('locales/menu-labels.json')),
      base.files['locales/menu-labels.json']!.toString());
    a.restore();

    const b = start();
    assert.equal(b.runtime(), '/* cloud */');
    assert.equal(JSON.stringify(b.payloadJson('locales/menu-labels.json')),
      update.files['locales/menu-labels.json']!.toString());
    b.ready();
    assert.equal((await b.rollback() as { updated: boolean }).updated, true);
    assert.equal(b.runtime(), '/* cloud */');
    b.restore();

    const fallback = start();
    assert.equal(fallback.runtime(), '/*baseline*/');
    assert.equal(JSON.stringify(fallback.payloadJson('locales/menu-labels.json')),
      base.files['locales/menu-labels.json']!.toString());
    fallback.startAutomaticCheck();
    // A manual check while the background check is in flight can re-enable this exact release.
    assert.equal((await fallback.check()).updated, true);
    assert.equal(fallback.runtime(), '/*baseline*/');
    assert.equal(fallback.status().pendingRestart, true);
    assert.deepEqual(fallback.requested.map((u) => u.split('?')[0]), [
      `${ROOT}/payload-latest/latest.json`,
      `${ROOT}/payload-latest/latest.json`,
    ]);
    assert.ok(fallback.requested.every((u) => /\?t=\d+$/.test(u)));
    assert.deepEqual(await fallback.check(), { updated: false, reason: 'up-to-date' });
    fallback.restore();
  } finally {
    delete process.env.GRAVMATE_HOME_DIR;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('downloader verifies and expands a Brotli asset to its signed contents', async () => {
  const { home, key, net } = setup();
  const runtime = '/* cloud */'.repeat(1024);
  const update = buildPayload(key.privateKeyPem, 'compressed', 200, runtime);
  const data = update.files['runtime.js']!;
  const br = brotliCompressSync(data);
  const manifest = JSON.parse(update.manifestBytes.toString()) as PayloadManifest;
  manifest.files['runtime.js']!.brotli = { sha256: sha256Hex(br), size: br.length };
  update.manifestBytes = Buffer.from(JSON.stringify(manifest));
  update.sigText = signManifestBytes(update.manifestBytes, key.privateKeyPem);
  const tag = 'payload-vcompressed';
  publish(net, update, tag);
  net.set(`${ROOT}/${tag}/runtime.js.br`, br);
  net.delete(`${ROOT}/${tag}/runtime.js`);
  const loader = startLoader({ home, publicKeys: [key.publicKeyPem], net });
  try {
    assert.equal((await loader.check()).updated, true);
    assert.ok(loader.requested.includes(`${ROOT}/${tag}/runtime.js.br`));
    assert.equal(fs.readFileSync(path.join(home, 'payload', 'versions', 'compressed', 'runtime.js'), 'utf8'), runtime);
  } finally {
    loader.restore();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('a changed signed media asset downloads only after the active payload requests it', async () => {
  const { home, key, net } = setup();
  const update = buildPayload(key.privateKeyPem, '300', 300, '/* cloud */');
  const rel = 'assets/gemini-pet.json';
  const asset = Buffer.from('{"sheet":"new-pet"}');
  const manifest = JSON.parse(update.manifestBytes.toString()) as PayloadManifest;
  manifest.files[rel] = { sha256: sha256Hex(asset), size: asset.length, optionalAsset: true };
  update.manifestBytes = Buffer.from(JSON.stringify(manifest));
  update.sigText = signManifestBytes(update.manifestBytes, key.privateKeyPem);
  update.files[rel] = asset;
  const tag = 'payload-v300';
  publish(net, update, tag);
  const assetUrl = `${ROOT}/${tag}/assets__gemini-pet.json`;
  const options = { home, publicKeys: [key.publicKeyPem], net };
  try {
    const before = startLoader(options);
    assert.equal((await before.check()).updated, true);
    assert(!before.requested.includes(assetUrl));
    before.restore();

    const after = startLoader(options);
    assert.equal(after.runtime(), '/* cloud */');
    assert.equal(after.payloadJson(rel), null);
    const cached = path.join(home, 'payload', 'versions', '300', rel);
    for (let attempt = 0; attempt < 30 && !fs.existsSync(cached); attempt++) {
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    assert(after.requested.includes(assetUrl));
    assert.equal(fs.readFileSync(cached, 'utf8'), asset.toString());
    assert.equal(JSON.stringify(after.payloadJson(rel)), asset.toString());
    after.restore();
  } finally {
    delete process.env.GRAVMATE_HOME_DIR;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('preload Loader evaluates the runtime served by the main process and reports ready', () => {
  const snippet = buildPreloadSnippet();
  const calls: string[] = [];
  const fakeElectron = {
    ipcRenderer: {
      invoke: () => Promise.resolve(),
      on: () => {},
      removeListener: () => {},
      sendSync: (c: string) => {
        calls.push(`sendSync:${c}`);
        return 'globalThis.__RUNTIME_RAN__ = true;';
      },
      send: (c: string) => calls.push(`send:${c}`),
    },
    webFrame: { executeJavaScript: () => Promise.resolve() },
  };
  const g: Record<string, unknown> = {};
  g.globalThis = g;
  new Function('require', 'globalThis', 'console', snippet)(
    (id: string) => (id === 'electron' ? fakeElectron : (() => { throw new Error('module not found: ' + id); })()),
    g,
    console,
  );
  assert.deepEqual(calls, ['sendSync:gravmate:get-locale-pref-sync', 'sendSync:gravmate:payload-runtime']);
  (g.__GRAVMATE_PAYLOAD_READY__ as () => void)();
  assert.deepEqual(calls, ['sendSync:gravmate:get-locale-pref-sync', 'sendSync:gravmate:payload-runtime', 'send:gravmate:payload-ready']);
  assert.equal(typeof g.__GRAVMATE_IPC_INVOKE__, 'function');
});

test('preload Loader is a no-op (and never throws) when the main process has no payload', () => {
  const snippet = buildPreloadSnippet();
  const fakeElectron = { ipcRenderer: { sendSync: () => null, send: () => { throw new Error('unexpected'); } } };
  const g: Record<string, unknown> = {};
  g.globalThis = g;
  assert.doesNotThrow(() => new Function('require', 'globalThis', snippet)(() => fakeElectron, g));
});

test('newer baseline takes precedence over stale cached cloud payload and refuses downgrade', async () => {
  const { home, key, net } = setup();
  try {
    // 1. Download cloud payload v2 (seq=200)
    const cloudOld = buildPayload(key.privateKeyPem, '2026.12.09.0234', 200, '/* old cloud */');
    publish(net, cloudOld, 'payload-v2026.12.09.0234');
    const first = startLoader({ home, publicKeys: [key.publicKeyPem], net });
    const updateRes = await first.check();
    assert.equal(updateRes.updated, true);
    first.restore();

    // 2. Replace baseline with a newer local/bundled baseline (seq=500)
    const newerBaseline = buildPayload(key.privateKeyPem, '2026.12.09.1436', 500, '/* newer baseline */');
    writeDir(path.join(home, 'payload', 'baseline'), newerBaseline);

    // 3. Restarting should load the newer baseline instead of the stale cloud payload
    const second = startLoader({ home, publicKeys: [key.publicKeyPem], net });
    try {
      assert.equal(second.runtime(), '/* newer baseline */');
      assert.equal(second.status().running?.version, '2026.12.09.1436');

      // 4. Checking against the older cloud feed refuses downgrade
      const checkOld = await second.check();
      assert.equal(checkOld.updated, false);
      assert.equal(checkOld.reason, 'older-than-seen');
    } finally {
      second.restore();
    }
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test('standalone updater emits checking -> found -> downloading -> applying progress phases', async () => {
  const { home, key, net } = setup();
  try {
    process.env.GRAVMATE_HOME_DIR = home;
    delete process.env.GRAVMATE_DEV_RUNTIME_PATH;
    delete process.env.GRAVMATE_DISABLE_PAYLOAD_UPDATE;
    const update = buildPayload(key.privateKeyPem, '2026.12.15.1815', 400, '/* progress */');
    publish(net, update, 'payload-v2026.12.15.1815');

    const sandbox: Record<string, unknown> = {
      require: createRequire(import.meta.url),
      process,
      Buffer,
      URL,
      AbortController,
      setTimeout,
      clearTimeout,
      fetch: async (url: string) => {
        const body = net.get(url) ?? net.get(url.split('?')[0]!);
        if (!body) return { ok: false };
        return { ok: true, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) };
      },
    };
    sandbox.globalThis = sandbox;
    const snippet = buildMainProcessPayloadLoaderSnippet({
      standalone: true,
      publicKeys: [key.publicKeyPem],
      releaseRoots: [ROOT],
      clientVersion: '1.2.0',
    });
    vm.runInNewContext(snippet, sandbox);
    const service = sandbox.__GRAVMATE_PAYLOAD_SERVICE__ as {
      update: (onProgress?: (ev: { phase: string; version?: string; done?: number; total?: number }) => void) => Promise<{ updated: boolean }>;
    };
    const events: Array<{ phase: string; version?: string; done?: number; total?: number }> = [];
    const res = await service.update((ev) => events.push(JSON.parse(JSON.stringify(ev))));
    assert.equal(res.updated, true);
    assert.deepEqual(events, [
      { phase: 'checking' },
      { phase: 'found', version: '2026.12.15.1815' },
      { phase: 'downloading', version: '2026.12.15.1815', done: 0, total: 2 },
      { phase: 'downloading', version: '2026.12.15.1815', done: 1, total: 2 },
      { phase: 'downloading', version: '2026.12.15.1815', done: 2, total: 2 },
      { phase: 'applying', version: '2026.12.15.1815' },
    ]);
  } finally {
    delete process.env.GRAVMATE_HOME_DIR;
    fs.rmSync(home, { recursive: true, force: true });
  }
});
