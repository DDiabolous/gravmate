import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { Worker, type WorkerOptions } from 'node:worker_threads';
import {
  buildMainProcessUsageIpcSnippet,
  decodeGenerationMetadataBlob,
  decodePlannerStepStreamTokens,
  readConversationUsage,
  summarizeThroughput,
} from '../src/session-usage-ipc.ts';

function encodeVarint(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  while (v >= 0x80) {
    out.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  out.push(v);
  return out;
}

function encodeTag(fieldNumber: number, wireType: number): number[] {
  return encodeVarint(fieldNumber * 8 + wireType);
}

function encodeBytesField(fieldNumber: number, payload: Uint8Array): Uint8Array {
  const tag = encodeTag(fieldNumber, 2);
  const len = encodeVarint(payload.length);
  const out = new Uint8Array(tag.length + len.length + payload.length);
  out.set(tag, 0);
  out.set(len, tag.length);
  out.set(payload, tag.length + len.length);
  return out;
}

function encodeVarintField(fieldNumber: number, value: number): Uint8Array {
  return new Uint8Array([...encodeTag(fieldNumber, 0), ...encodeVarint(value)]);
}

function encodePackedVarintsField(fieldNumber: number, values: number[]): Uint8Array {
  const bytes: number[] = [];
  for (const v of values) bytes.push(...encodeVarint(v));
  return encodeBytesField(fieldNumber, new Uint8Array(bytes));
}

function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function buildGenMetadataBlob(opts: {
  stepIndices: number[];
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  thinkingTokens?: number;
  contextUsed?: number;
  contextMax?: number;
  ttftSeconds?: number;
  streamingSeconds?: number;
}): Uint8Array {
  const usageStats = concatBytes(
    encodeVarintField(2, opts.inputTokens),
    encodeVarintField(3, opts.outputTokens),
    ...(opts.cacheWriteTokens ? [encodeVarintField(4, opts.cacheWriteTokens)] : []),
    ...(opts.cacheReadTokens ? [encodeVarintField(5, opts.cacheReadTokens)] : []),
    ...(opts.thinkingTokens ? [encodeVarintField(9, opts.thinkingTokens)] : []),
  );
  const ctxMeta =
    opts.contextMax && opts.contextMax > 0
      ? concatBytes(
          encodeVarintField(1, opts.contextUsed ?? 0),
          encodeVarintField(4, opts.contextMax),
        )
      : new Uint8Array(0);
  const chatStartMeta = ctxMeta.length > 0 ? encodeBytesField(10, ctxMeta) : new Uint8Array(0);
  const chatModel = concatBytes(
    encodeBytesField(4, usageStats),
    ...(chatStartMeta.length > 0 ? [encodeBytesField(9, chatStartMeta)] : []),
    ...(opts.ttftSeconds ? [encodeBytesField(11, encodeVarintField(1, opts.ttftSeconds))] : []),
    ...(opts.streamingSeconds
      ? [encodeBytesField(12, encodeVarintField(1, opts.streamingSeconds))]
      : []),
  );
  return concatBytes(
    encodeBytesField(1, chatModel),
    encodePackedVarintsField(2, opts.stepIndices),
  );
}

describe('Local SQLite conversation usage reader & main-process IPC', () => {
  it('decodes CortexStepGeneratorMetadata blobs and aggregates turns from SQLite DB', async () => {
    const req = createRequire(import.meta.url);
    const { DatabaseSync } = req('node:sqlite') as {
      DatabaseSync: new (p: string) => {
        exec(sql: string): void;
        prepare(sql: string): { run(...args: unknown[]): void };
        close(): void;
      };
    };

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-usage-test-'));
    try {
      const convDir = path.join(tmpDir, 'conversations');
      fs.mkdirSync(convDir, { recursive: true });
      const convId = '11111111-2222-3333-4444-555555555555';
      const dbPath = path.join(convDir, `${convId}.db`);

      const db = new DatabaseSync(dbPath);
      db.exec(`
        CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, status INTEGER);
        CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      `);
      const insertStep = db.prepare('INSERT INTO steps (idx, step_type, status) VALUES (?, ?, ?)');
      insertStep.run(0, 14, 3); // Turn 0 USER_INPUT
      insertStep.run(1, 20, 3);
      insertStep.run(4, 14, 3); // Turn 1 USER_INPUT
      insertStep.run(5, 20, 3);

      const blob0 = buildGenMetadataBlob({
        stepIndices: [1, 2],
        inputTokens: 2_731,
        cacheReadTokens: 42_344,
        outputTokens: 278,
        thinkingTokens: 120,
        contextUsed: 45_000,
        contextMax: 1_000_000,
      });
      const blob1 = buildGenMetadataBlob({
        stepIndices: [5],
        inputTokens: 1_100,
        cacheReadTokens: 45_000,
        cacheWriteTokens: 300,
        outputTokens: 520,
        contextUsed: 46_000,
        contextMax: 1_000_000,
        ttftSeconds: 2,
        streamingSeconds: 4,
      });

      const decoded0 = decodeGenerationMetadataBlob(blob0);
      assert.equal(decoded0?.inputTokens, 2_731);
      assert.equal(decoded0?.context?.maxTokens, 1_000_000);

      const insertGen = db.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)');
      insertGen.run(0, blob0);
      insertGen.run(1, blob1);
      db.close();

      const usage = readConversationUsage(convId, tmpDir);
      assert.ok(usage);
      assert.equal(usage.fullyIdle, true);
      assert.deepEqual(usage.contextUsage, {
        conversationId: convId,
        usedTokens: 46_400,
        maxTokens: 1_000_000,
        estimatedAfterCompaction: false,
        compactionCount: 0,
        breakdown: [],
        modelName: '',
      });
      assert.ok(usage.sessionCostUsd > 0);
      assert.deepEqual(usage.speed, {
        responseTps: 86.7,
        turnCalls: 1,
        latestTps: 130,
        avgTps: 86.7,
        latestTtftMs: 2000,
        latestStreamingMs: 4000,
        latestOutputTokens: 520,
        sampleCount: 1,
        sessionStreamTps: 130,
        sessionAvgTtftMs: 2000,
        sessionOutputTokens: 520,
        sessionStreamingMs: 4000,
        sessionCalls: 2,
      });
      assert.equal(usage.turnSummaries.length, 2);
      assert.equal(usage.turnSummaries[0]?.inputTokens, 2_731);
      assert.equal(usage.turnSummaries[0]?.cacheReadTokens, 42_344);
      assert.equal(usage.turnSummaries[0]?.outputTokens, 278);
      assert.equal(usage.turnSummaries[0]?.thinkingTokens, 120);
      assert.equal(usage.turnSummaries[0]?.ttftMs, null);
      assert.equal(usage.turnSummaries[0]?.cacheDropped, false);
      assert.ok((usage.turnSummaries[0]?.estimatedCostUsd ?? 0) > 0);

      assert.equal(usage.turnSummaries[1]?.inputTokens, 1_100);
      assert.equal(usage.turnSummaries[1]?.cacheReadTokens, 45_000);
      assert.equal(usage.turnSummaries[1]?.cacheWriteTokens, 300);
      assert.equal(usage.turnSummaries[1]?.outputTokens, 520);
      assert.equal(usage.turnSummaries[1]?.ttftMs, 2000);
      assert.equal(usage.turnSummaries[1]?.streamingMs, 4000);
      assert.equal(usage.turnSummaries[1]?.modelTimeMs, 6000);
      assert.equal(usage.turnSummaries[1]?.avgTps, 130);
      assert.equal(usage.turnSummaries[1]?.cacheDropped, false);

      // Run the generated IPC against the same fixture, without changing the host's database path.
      const handlers = new Map<string, (event: null, arg: string | number) => Promise<unknown>>();
      let workerCount = 0;
      class UsageWorker extends Worker {
        constructor(source: string, options: WorkerOptions) {
          super(source, { ...options, env: { ...process.env, ANTIGRAVITY_APP_DATA_DIR: tmpDir } });
          workerCount++;
        }
      }
      const install = new Function('require', 'globalThis', buildMainProcessUsageIpcSnippet());
      install((name: string) => {
        if (name === 'electron') return { ipcMain: { handle: handlers.set.bind(handlers) } };
        if (name === 'node:worker_threads') return { Worker: UsageWorker };
        throw new Error('SQLite reads should stay off the main thread');
      }, {});
      const session = handlers.get('gravmate:get-session-usage')!;
      const first = session(null, convId);
      assert.ok(first instanceof Promise);
      assert.equal(session(null, convId), first);
      const globalUsage = handlers.get('gravmate:get-global-usage')!(null, 7);
      assert.deepEqual(await first, usage);
      assert.equal((await globalUsage as { totalRequests: number }).totalRequests, 2);
      assert.equal(await session(null, '../invalid'), null);
      assert.equal(workerCount, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('estimates active thinking and tool-call tokens from streaming PLANNER_RESPONSE step_payload', () => {
    const encoder = new TextEncoder();
    const thinking = encoder.encode('Analyzing the codebase architecture carefully before editing.');
    const toolCall = encoder.encode('read_file {"Path":"/tmp/demo.ts"}');
    const binarySig = new Uint8Array(4096).fill(0xab);
    const plannerPayload = concatBytes(
      encodeBytesField(3, thinking),
      encodeBytesField(7, toolCall),
      encodeBytesField(14, binarySig), // encrypted thought signature must be ignored
    );
    const stepPayload = concatBytes(
      encodeVarintField(1, 15),
      encodeVarintField(4, 2),
      encodeBytesField(20, plannerPayload),
    );

    const est = decodePlannerStepStreamTokens(stepPayload);
    // ~94 ASCII chars / 3.8 ≈ 24.7 tokens (should NOT include the 4096-byte signature)
    assert.ok(est > 20 && est < 35, `expected ~25 tokens, got ${est}`);
  });

  it('excludes re-sent historical context from turn inputTokens when cache drops', () => {
    const req = createRequire(import.meta.url);
    const { DatabaseSync } = req('node:sqlite') as {
      DatabaseSync: new (p: string) => {
        exec(sql: string): void;
        prepare(sql: string): { run(...args: unknown[]): void };
        close(): void;
      };
    };

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ha-resent-test-'));
    try {
      const convDir = path.join(tmpDir, 'conversations');
      fs.mkdirSync(convDir, { recursive: true });
      const convId = '22222222-3333-4444-5555-666666666666';
      const db = new DatabaseSync(path.join(convDir, `${convId}.db`));
      db.exec(`
        CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER, status INTEGER);
        CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB);
      `);
      const insertStep = db.prepare('INSERT INTO steps (idx, step_type, status) VALUES (?, ?, ?)');
      insertStep.run(0, 14, 3);
      insertStep.run(1, 20, 3);
      insertStep.run(2, 14, 3);
      insertStep.run(3, 20, 3);

      // Turn 0: total context = 2_000 + 97_000 + 1_000 = 100_000
      const blob0 = buildGenMetadataBlob({
        stepIndices: [1],
        inputTokens: 2_000,
        cacheReadTokens: 97_000,
        outputTokens: 1_000,
      });
      // Turn 1 call 1: full cache miss! 100_000 re-sent + 3_000 net new input -> 103_000 inputTokens
      const blob1 = buildGenMetadataBlob({
        stepIndices: [3],
        inputTokens: 103_000,
        cacheReadTokens: 0,
        outputTokens: 500,
      });
      // Turn 1 call 2: consecutive cold cache! prevContext = 103_500, re-sent + 2_500 new -> 106_000 inputTokens
      const blob2 = buildGenMetadataBlob({
        stepIndices: [4],
        inputTokens: 106_000,
        cacheReadTokens: 0,
        outputTokens: 500,
      });
      // Turn 1 call 3: partial cache miss! prevContext = 106_500, cacheRead = 70_000 (36_500 missed) + 1_500 new -> 38_000 inputTokens
      const blob3 = buildGenMetadataBlob({
        stepIndices: [5],
        inputTokens: 38_000,
        cacheReadTokens: 70_000,
        outputTokens: 500,
      });

      const insertGen = db.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)');
      insertGen.run(0, blob0);
      insertGen.run(1, blob1);
      insertGen.run(2, blob2);
      insertGen.run(3, blob3);
      db.close();

      const usage = readConversationUsage(convId, tmpDir);
      assert.ok(usage);
      assert.equal(usage.turnSummaries[1]?.cacheDropped, true);
      assert.equal(usage.turnSummaries[1]?.resentTokens, 100_000 + 103_500 + 36_500);
      assert.equal(usage.turnSummaries[1]?.inputTokens, 3_000 + 2_500 + 1_500);
      assert.equal(usage.turnSummaries[1]?.outputTokens, 1_500);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

it('weights only the current turn including TTFT, keeps session metrics, and falls back during processing', () => {
  const burst = { stepIndices: [1], outputTokens: 2615, ttftMs: 62918.970042, streamingMs: 1371.751542 };
  const sample = summarizeThroughput([burst], [1])!;
  assert.equal(sample.responseTps, 40.7);
  assert.equal(Math.round(sample.latestTps), 1906);
  const regular = { stepIndices: [3], outputTokens: 100, ttftMs: 500, streamingMs: 500 };
  const invalid = [{ ...regular, ttftMs: null }, { ...regular, ttftMs: 0, streamingMs: 100 }];
  assert.equal(summarizeThroughput(invalid, [3]), null);
  const allGens = [burst, regular, regular, regular, regular, regular, { ...regular, streamingMs: 1500 }, ...invalid];
  const result = summarizeThroughput(allGens, [1, 3])!;
  assert.equal(result.responseTps, 85.7);
  assert.equal(result.turnCalls, 8);
  assert.equal(result.latestOutputTokens, 600);
  assert.equal(result.latestTps, 150);
  assert.equal(result.sampleCount, 7);
  assert.equal(result.sessionCalls, 9);
  assert.equal(result.sessionOutputTokens, 3215);
  assert.ok(Math.abs(result.sessionStreamingMs! - 5371.75) < 0.1);
  // While turn 5 is still processing (no completed generation yet), keep showing turn 1 instead of hiding
  const processing = summarizeThroughput([burst, ...invalid], [1, 3])!;
  assert.equal(processing.responseTps, 40.7);
  assert.equal(processing.sessionCalls, 3);
  const fallbackNumber = summarizeThroughput([burst], 3)!;
  assert.equal(fallbackNumber.responseTps, 40.7);
});
