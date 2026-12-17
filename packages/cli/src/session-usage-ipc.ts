import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

export interface ContextBreakdownItem {
  label: string;
  tokens: number;
}

export interface ContextUsageSummary {
  conversationId: string;
  usedTokens: number;
  maxTokens: number;
  estimatedAfterCompaction: boolean;
  compactionCount: number;
  breakdown: ContextBreakdownItem[];
  modelName: string;
}

export interface TurnTokenSummary {
  turnIndex: number;
  startStepIndex: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  thinkingTokens: number;
  totalInputTokens: number;
  totalTokens: number;
  llmCalls: number;
  ttftMs: number | null;
  streamingMs: number;
  modelTimeMs: number;
  toolTimeMs: number;
  avgTps: number | null;
  retries: number;
  cacheDropped: boolean;
  resentTokens: number;
  estimatedCostUsd: number;
}

export interface ThroughputSummary {
  responseTps: number;
  turnCalls: number;
  latestTps: number;
  avgTps: number;
  latestTtftMs: number | null;
  latestStreamingMs: number;
  latestOutputTokens: number;
  sampleCount: number;
  sessionStreamTps?: number;
  sessionAvgTtftMs?: number | null;
  sessionOutputTokens?: number;
  sessionStreamingMs?: number;
  sessionCalls?: number;
}

// Serialized into the Electron handler below. Keep this function self-contained.
export function summarizeThroughput(
  generations: readonly Pick<DecodedGenRecord, 'outputTokens' | 'ttftMs' | 'streamingMs' | 'stepIndices'>[],
  turnStarts: number | readonly number[] | undefined,
): ThroughputSummary | null {
  const valid = generations.filter(({ outputTokens, ttftMs, streamingMs }) =>
    Number.isSafeInteger(outputTokens) && outputTokens > 0 &&
    ttftMs !== null && ttftMs >= 0 && streamingMs !== null && streamingMs > 0 &&
    Number.isFinite(ttftMs + streamingMs) && ttftMs + streamingMs >= 500);
  if (!valid.length) return null;
  const timed = new Set(valid);
  let turn: typeof generations[number][] = [];
  let current: typeof valid = [];
  if (Array.isArray(turnStarts) && turnStarts.length > 0) {
    for (let i = turnStarts.length - 1; i >= 0; i--) {
      const start = turnStarts[i]!;
      const end = i + 1 < turnStarts.length ? turnStarts[i + 1]! : Infinity;
      const inTurn = generations.filter(
        g => g.stepIndices.length > 0 && g.stepIndices.every(step => step >= start && step < end));
      const timedInTurn = inTurn.filter(g => timed.has(g));
      if (timedInTurn.length > 0) {
        turn = inTurn;
        current = timedInTurn;
        break;
      }
    }
    if (!current.length) {
      turn = valid;
      current = valid;
    }
  } else if (typeof turnStarts === 'number') {
    turn = generations.filter(
      g => g.stepIndices.length > 0 && g.stepIndices.every(step => step >= turnStarts));
    current = turn.filter(g => timed.has(g));
    if (!current.length) {
      turn = [valid[valid.length - 1]!];
      current = turn;
    }
  } else {
    turn = [...generations];
    current = valid;
  }
  const output = current.reduce((sum, g) => sum + g.outputTokens, 0);
  const streaming = current.reduce((sum, g) => sum + g.streamingMs!, 0);
  const sessionOutput = valid.reduce((sum, g) => sum + g.outputTokens, 0);
  const sessionStreaming = valid.reduce((sum, g) => sum + g.streamingMs!, 0);
  const sessionTtft = valid.reduce((sum, g) => sum + g.ttftMs!, 0);
  const rate = (samples: typeof valid) => {
    let tokens = 0, elapsed = 0;
    for (const sample of samples) {
      tokens += sample.outputTokens;
      elapsed += sample.ttftMs! + sample.streamingMs!;
    }
    return Number((tokens * 1000 / elapsed).toFixed(1));
  };
  return {
    responseTps: rate(current),
    turnCalls: turn.length,
    latestTps: Number((output * 1000 / streaming).toFixed(1)),
    avgTps: rate(valid),
    latestTtftMs: current[0]?.ttftMs ?? null,
    latestStreamingMs: streaming,
    latestOutputTokens: output,
    sampleCount: valid.length,
    sessionStreamTps: Number((sessionOutput * 1000 / sessionStreaming).toFixed(1)),
    sessionAvgTtftMs: Math.round(sessionTtft / valid.length),
    sessionOutputTokens: sessionOutput,
    sessionStreamingMs: sessionStreaming,
    sessionCalls: generations.length,
  };
}

export interface ActiveStreamProgress {
  stepIndex: number;
  estimatedTokens: number;
}

export interface SessionUsagePayload {
  conversationId: string;
  fullyIdle: boolean;
  contextUsage: ContextUsageSummary | null;
  speed: ThroughputSummary | null;
  activeStream?: ActiveStreamProgress | null;
  sessionCostUsd: number;
  turnSummaries: TurnTokenSummary[];
}

export interface GlobalModelStats {
  modelName: string;
  requests: number;
  uncachedTokens: number;
  totalTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
  cacheHitRate: number;
  avgTps: number | null;
  costUsd: number;
}

export interface GlobalUsagePayload {
  rangeDays: number;
  conversationCount: number;
  totalRequests: number;
  uncachedTokens: number;
  totalTokens: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  cacheHitRate: number;
  avgTps: number | null;
  totalCostUsd: number;
  cacheDropCount: number;
  models: GlobalModelStats[];
  updatedAt: number;
}

const VALID_CONVERSATION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const textDecoder = new TextDecoder('utf-8');

interface SqliteDbLike {
  exec(sql: string): void;
  prepare(sql: string): {
    all(...params: unknown[]): Array<Record<string, unknown>>;
    get(...params: unknown[]): Record<string, unknown> | undefined;
  };
  close(): void;
}

type DatabaseSyncCtor = new (
  location: string,
  options?: { readOnly?: boolean },
) => SqliteDbLike;

function getDatabaseSync(): DatabaseSyncCtor | null {
  try {
    const req = createRequire(import.meta.url);
    const mod = req('node:sqlite') as { DatabaseSync?: DatabaseSyncCtor };
    return mod.DatabaseSync ?? null;
  } catch {
    return null;
  }
}

function readVarint(bytes: Uint8Array, offset: number): { value: number; next: number } | null {
  let value = 0;
  let multiplier = 1;
  let pos = offset;
  while (pos < bytes.length) {
    const b = bytes[pos++]!;
    value += (b & 0x7f) * multiplier;
    if ((b & 0x80) === 0) return { value, next: pos };
    multiplier *= 128;
    if (pos - offset > 10) return null;
  }
  return null;
}

function readPackedVarints(bytes: Uint8Array): number[] {
  const out: number[] = [];
  let pos = 0;
  while (pos < bytes.length) {
    const v = readVarint(bytes, pos);
    if (!v) break;
    out.push(v.value);
    pos = v.next;
  }
  return out;
}

function skipField(bytes: Uint8Array, offset: number, wt: number): number | null {
  if (wt === 0) {
    const v = readVarint(bytes, offset);
    return v ? v.next : null;
  }
  if (wt === 1) return offset + 8 <= bytes.length ? offset + 8 : null;
  if (wt === 2) {
    const l = readVarint(bytes, offset);
    if (!l) return null;
    return l.next + l.value <= bytes.length ? l.next + l.value : null;
  }
  if (wt === 5) return offset + 4 <= bytes.length ? offset + 4 : null;
  return null;
}

function decodeDurationOrTimestampMs(bytes: Uint8Array): number | null {
  let pos = 0;
  let seconds = 0;
  let nanos = 0;
  let found = false;
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) return null;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (wt === 0 && (fn === 1 || fn === 2)) {
      const v = readVarint(bytes, pos);
      if (!v) return null;
      pos = v.next;
      found = true;
      if (fn === 1) seconds = v.value;
      else nanos = v.value;
      continue;
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) return null;
    pos = next;
  }
  return found ? seconds * 1000 + nanos / 1e6 : null;
}

function decodeStepTimes(bytes: Uint8Array): { startMs: number | null; endMs: number | null } {
  let pos = 0;
  let createdMs: number | null = null;
  let startedMs: number | null = null;
  let finishedMs: number | null = null;
  let completedMs: number | null = null;

  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) break;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (wt === 2 && (fn === 1 || fn === 7 || fn === 8 || fn === 32)) {
      const l = readVarint(bytes, pos);
      if (!l || l.next + l.value > bytes.length) break;
      pos = l.next + l.value;
      const ms = decodeDurationOrTimestampMs(bytes.subarray(l.next, pos));
      if (fn === 1) createdMs = ms;
      else if (fn === 7) finishedMs = ms;
      else if (fn === 8) completedMs = ms;
      else if (fn === 32) startedMs = ms;
      continue;
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) break;
    pos = next;
  }

  return {
    startMs: startedMs ?? createdMs,
    endMs: completedMs ?? finishedMs ?? createdMs,
  };
}

function decodeTopLevelTokenGroup(bytes: Uint8Array): ContextBreakdownItem | null {
  let pos = 0;
  let label = '';
  let tokens = 0;
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) return null;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (fn === 1 && wt === 2) {
      const l = readVarint(bytes, pos);
      if (!l || l.next + l.value > bytes.length) return null;
      pos = l.next + l.value;
      label = textDecoder.decode(bytes.subarray(l.next, pos));
      continue;
    }
    if (fn === 4 && wt === 0) {
      const v = readVarint(bytes, pos);
      if (!v) return null;
      pos = v.next;
      tokens = v.value;
      continue;
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) return null;
    pos = next;
  }
  return label && tokens > 0 ? { label, tokens } : null;
}

function decodeTokenBreakdown(bytes: Uint8Array): ContextBreakdownItem[] {
  let pos = 0;
  const items: ContextBreakdownItem[] = [];
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) break;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (fn === 1 && wt === 2) {
      const l = readVarint(bytes, pos);
      if (!l || l.next + l.value > bytes.length) break;
      pos = l.next + l.value;
      const item = decodeTopLevelTokenGroup(bytes.subarray(l.next, pos));
      if (item) items.push(item);
      continue;
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) break;
    pos = next;
  }
  return items;
}

function decodeContextWindowMetadata(
  bytes: Uint8Array,
): { usedTokens: number; maxTokens: number; breakdown: ContextBreakdownItem[] } | null {
  let pos = 0;
  let usedTokens = 0;
  let maxTokens = 0;
  let breakdown: ContextBreakdownItem[] = [];
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) return null;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (wt === 0 && (fn === 1 || fn === 4)) {
      const v = readVarint(bytes, pos);
      if (!v) return null;
      pos = v.next;
      if (fn === 1) usedTokens = v.value;
      else maxTokens = v.value;
      continue;
    }
    if (fn === 3 && wt === 2) {
      const l = readVarint(bytes, pos);
      if (!l || l.next + l.value > bytes.length) return null;
      pos = l.next + l.value;
      breakdown = decodeTokenBreakdown(bytes.subarray(l.next, pos));
      continue;
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) return null;
    pos = next;
  }
  return maxTokens > 0 ? { usedTokens, maxTokens, breakdown } : null;
}

function decodeChatStartMetadata(bytes: Uint8Array) {
  let pos = 0;
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) return null;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (fn === 10 && wt === 2) {
      const l = readVarint(bytes, pos);
      if (!l) return null;
      const end = l.next + l.value;
      if (end > bytes.length) return null;
      return decodeContextWindowMetadata(bytes.subarray(l.next, end));
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) return null;
    pos = next;
  }
  return null;
}

function decodeModelUsageStats(bytes: Uint8Array) {
  let pos = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheWriteTokens = 0;
  let cacheReadTokens = 0;
  let thinkingTokens = 0;
  let found = false;

  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) return null;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (wt === 0 && (fn === 2 || fn === 3 || fn === 4 || fn === 5 || fn === 9)) {
      const v = readVarint(bytes, pos);
      if (!v) return null;
      pos = v.next;
      found = true;
      if (fn === 2) inputTokens = v.value;
      else if (fn === 3) outputTokens = v.value;
      else if (fn === 4) cacheWriteTokens = v.value;
      else if (fn === 5) cacheReadTokens = v.value;
      else if (fn === 9) thinkingTokens = v.value;
      continue;
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) return null;
    pos = next;
  }

  if (!found || inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens <= 0) return null;
  return { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, thinkingTokens };
}

function decodeChatModel(bytes: Uint8Array) {
  let pos = 0;
  let usage: ReturnType<typeof decodeModelUsageStats> = null;
  let context: ReturnType<typeof decodeContextWindowMetadata> = null;
  let ttftMs: number | null = null;
  let streamingMs: number | null = null;
  let retries = 0;
  let responseModel = '';
  let modelDisplayName = '';

  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) break;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (fn === 14 && wt === 0) {
      const v = readVarint(bytes, pos);
      if (!v) break;
      pos = v.next;
      retries = v.value;
      continue;
    }
    if (wt === 2 && (fn === 4 || fn === 9 || fn === 11 || fn === 12 || fn === 19 || fn === 21)) {
      const l = readVarint(bytes, pos);
      if (!l) break;
      const end = l.next + l.value;
      if (end > bytes.length) break;
      pos = end;
      const sub = bytes.subarray(l.next, end);
      if (fn === 4) usage = decodeModelUsageStats(sub);
      else if (fn === 9) context = decodeChatStartMetadata(sub);
      else if (fn === 11) ttftMs = decodeDurationOrTimestampMs(sub);
      else if (fn === 12) streamingMs = decodeDurationOrTimestampMs(sub);
      else if (fn === 19) responseModel = textDecoder.decode(sub);
      else if (fn === 21) modelDisplayName = textDecoder.decode(sub);
      continue;
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) break;
    pos = next;
  }

  return {
    usage,
    context,
    ttftMs,
    streamingMs,
    retries,
    modelName: modelDisplayName || responseModel,
  };
}

/**
 * Reference API pricing (USD per 1M tokens: [input, cacheRead, cacheWrite, output]).
 */
export function estimateGenerationCostUsd(
  modelName: string,
  inputTokens: number,
  cacheReadTokens: number,
  cacheWriteTokens: number,
  outputTokens: number,
): number {
  const m = modelName.toLowerCase();
  let rates: [number, number, number, number];
  if (m.includes('opus')) {
    rates = [15, 1.5, 18.75, 75];
  } else if (m.includes('sonnet')) {
    rates = [3, 0.3, 3.75, 15];
  } else if (m.includes('haiku')) {
    rates = [0.8, 0.08, 1.0, 4];
  } else if (m.includes('flash-lite') || m.includes('flash lite')) {
    rates = [0.1, 0.025, 0.1, 0.4];
  } else if (m.includes('flash')) {
    rates = [0.3, 0.075, 0.3, 2.5];
  } else if (m.includes('gpt-5') || m.includes('o3') || m.includes('gpt-4')) {
    rates = [2.5, 0.625, 2.5, 10];
  } else {
    // Gemini Pro / Neon / Hydrogen reference tier (<=200k standard tier)
    rates = [1.25, 0.125, 1.25, 10];
  }

  return (
    (inputTokens * rates[0] +
      cacheReadTokens * rates[1] +
      cacheWriteTokens * rates[2] +
      outputTokens * rates[3]) /
    1_000_000
  );
}

interface DecodedGenRecord {
  stepIndices: number[];
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  thinkingTokens: number;
  ttftMs: number | null;
  streamingMs: number | null;
  retries: number;
  modelName: string;
  context: { usedTokens: number; maxTokens: number; breakdown: ContextBreakdownItem[] } | null;
}

export function decodeGenerationMetadataBlob(bytes: Uint8Array): DecodedGenRecord | null {
  let pos = 0;
  const stepIndices: number[] = [];
  let chat: ReturnType<typeof decodeChatModel> | null = null;

  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) break;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (fn === 1 && wt === 2) {
      const l = readVarint(bytes, pos);
      if (!l) break;
      const end = l.next + l.value;
      if (end > bytes.length) break;
      pos = end;
      chat = decodeChatModel(bytes.subarray(l.next, end));
      continue;
    }
    if (fn === 2 && wt === 0) {
      const v = readVarint(bytes, pos);
      if (!v) break;
      pos = v.next;
      stepIndices.push(v.value);
      continue;
    }
    if (fn === 2 && wt === 2) {
      const l = readVarint(bytes, pos);
      if (!l) break;
      const end = l.next + l.value;
      if (end > bytes.length) break;
      pos = end;
      stepIndices.push(...readPackedVarints(bytes.subarray(l.next, end)));
      continue;
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) break;
    pos = next;
  }

  if (!chat || (!chat.usage && !chat.context)) return null;
  return {
    stepIndices,
    inputTokens: chat.usage?.inputTokens ?? 0,
    outputTokens: chat.usage?.outputTokens ?? 0,
    cacheReadTokens: chat.usage?.cacheReadTokens ?? 0,
    cacheWriteTokens: chat.usage?.cacheWriteTokens ?? 0,
    thinkingTokens: chat.usage?.thinkingTokens ?? 0,
    ttftMs: chat.ttftMs,
    streamingMs: chat.streamingMs,
    retries: chat.retries,
    modelName: chat.modelName,
    context: chat.context,
  };
}

function estimateTextTokens(text: string): number {
  if (!text) return 0;
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk++;
    }
  }
  const other = text.length - cjk;
  return cjk * 1.15 + other / 3.8;
}

export function decodePlannerStepStreamTokens(bytes: Uint8Array): number {
  let pos = 0;
  let plannerSlice: Uint8Array | null = null;
  while (pos < bytes.length) {
    const tag = readVarint(bytes, pos);
    if (!tag) break;
    pos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (fn === 20 && wt === 2) {
      const l = readVarint(bytes, pos);
      if (!l || l.next + l.value > bytes.length) break;
      plannerSlice = bytes.subarray(l.next, l.next + l.value);
      break;
    }
    const next = skipField(bytes, pos, wt);
    if (next === null) break;
    pos = next;
  }
  if (!plannerSlice) return 0;

  let pPos = 0;
  let tokens = 0;
  while (pPos < plannerSlice.length) {
    const tag = readVarint(plannerSlice, pPos);
    if (!tag) break;
    pPos = tag.next;
    const fn = Math.floor(tag.value / 8);
    const wt = tag.value & 7;
    if (wt === 2 && (fn === 1 || fn === 3 || fn === 7)) {
      const l = readVarint(plannerSlice, pPos);
      if (!l || l.next + l.value > plannerSlice.length) break;
      pPos = l.next + l.value;
      tokens += estimateTextTokens(textDecoder.decode(plannerSlice.subarray(l.next, pPos)));
      continue;
    }
    const next = skipField(plannerSlice, pPos, wt);
    if (next === null) break;
    pPos = next;
  }
  return Math.round(tokens * 10) / 10;
}

const cache = new Map<string, { stamp: string; value: SessionUsagePayload | null }>();

export function readConversationUsage(
  conversationId: string,
  appDataDir = process.env.ANTIGRAVITY_APP_DATA_DIR || path.join(os.homedir(), '.gemini', 'antigravity'),
): SessionUsagePayload | null {
  if (!conversationId || !VALID_CONVERSATION_ID_RE.test(conversationId)) return null;

  const dbPath = path.join(appDataDir, 'conversations', `${conversationId}.db`);
  if (!fs.existsSync(dbPath)) return null;

  const stamp = [dbPath, `${dbPath}-wal`]
    .map((p) => {
      try {
        const s = fs.statSync(p);
        return `${s.mtimeMs}:${s.size}`;
      } catch {
        return '';
      }
    })
    .join('|');

  const cached = cache.get(dbPath);
  if (cached && cached.stamp === stamp) {
    return cached.value;
  }

  const DatabaseSync = getDatabaseSync();
  if (!DatabaseSync) return null;

  let db: SqliteDbLike | null = null;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000;');

    const stepCols = db.prepare('PRAGMA table_info(steps)').all().map((c) => String(c.name));
    const hasMetadataCol = stepCols.includes('metadata');
    const hasStepPayloadCol = stepCols.includes('step_payload');

    const stepRows = db
      .prepare(
        hasMetadataCol
          ? 'SELECT idx, step_type, status, metadata FROM steps ORDER BY idx'
          : 'SELECT idx, step_type, status FROM steps ORDER BY idx',
      )
      .all();

    const turnStarts: number[] = [];
    const checkpointSteps: number[] = [];
    let activeSteps = 0;
    let activePlannerStepIdx = -1;
    const stepTimes = new Map<number, { startMs: number | null; endMs: number | null }>();

    for (const row of stepRows) {
      const idx = Number(row.idx) || 0;
      const stepType = Number(row.step_type) || 0;
      const status = Number(row.status) || 0;
      if (stepType === 14) turnStarts.push(idx);
      if (stepType === 23 && status === 3) checkpointSteps.push(idx);
      if (status === 1 || status === 2) {
        activeSteps++;
        if (stepType === 15) activePlannerStepIdx = idx;
      }
      if (hasMetadataCol && row.metadata instanceof Uint8Array && row.metadata.length > 0) {
        stepTimes.set(idx, decodeStepTimes(row.metadata));
      }
    }

    let activeStream: ActiveStreamProgress | null = null;
    if (activePlannerStepIdx >= 0 && hasStepPayloadCol) {
      const payloadRow = db
        .prepare('SELECT step_payload FROM steps WHERE idx = ?')
        .get(activePlannerStepIdx);
      if (payloadRow?.step_payload instanceof Uint8Array && payloadRow.step_payload.length > 0) {
        activeStream = {
          stepIndex: activePlannerStepIdx,
          estimatedTokens: decodePlannerStepStreamTokens(payloadRow.step_payload),
        };
      }
    }

    const latestCheckpointStep =
      checkpointSteps.length > 0 ? checkpointSteps[checkpointSteps.length - 1]! : -1;
    const compactionCount = checkpointSteps.length;
    const fullyIdle = activeSteps === 0;

    const genRows = db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx').all();
    const generations: DecodedGenRecord[] = [];
    for (const row of genRows) {
      const blob = row.data;
      if (!(blob instanceof Uint8Array)) continue;
      const decoded = decodeGenerationMetadataBlob(blob);
      if (decoded) generations.push(decoded);
    }

    // Aggregate per-turn token summaries, retries, cache-drop, and cost
    const summaries: TurnTokenSummary[] = turnStarts.map((startStepIndex, turnIndex) => ({
      turnIndex,
      startStepIndex,
      inputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      totalInputTokens: 0,
      totalTokens: 0,
      llmCalls: 0,
      ttftMs: null,
      streamingMs: 0,
      modelTimeMs: 0,
      toolTimeMs: 0,
      avgTps: null,
      retries: 0,
      cacheDropped: false,
      resentTokens: 0,
      estimatedCostUsd: 0,
    }));

    let sessionCostUsd = 0;
    let prevCacheRead = 0;
    let prevMaxStep = -1;
    let prevContextTotal = 0;

    for (const gen of generations) {
      const hasUsage =
        gen.inputTokens + gen.outputTokens + gen.cacheReadTokens + gen.cacheWriteTokens > 0;
      if (!hasUsage) continue;

      const genCost = estimateGenerationCostUsd(
        gen.modelName,
        gen.inputTokens,
        gen.cacheReadTokens,
        gen.cacheWriteTokens,
        gen.outputTokens,
      );
      sessionCostUsd += genCost;

      const minStep = gen.stepIndices.length > 0 ? Math.min(...gen.stepIndices) : -1;
      const maxStep = gen.stepIndices.length > 0 ? Math.max(...gen.stepIndices) : -1;

      const hadCheckpointBetween =
        prevMaxStep >= 0 &&
        minStep >= 0 &&
        checkpointSteps.some((cp) => cp > prevMaxStep && cp <= minStep);

      const uncachedRaw = gen.inputTokens + gen.cacheWriteTokens;
      const missedContext =
        !hadCheckpointBetween && prevContextTotal >= 10_000
          ? Math.max(0, prevContextTotal - gen.cacheReadTokens)
          : 0;

      const isCacheDrop =
        !hadCheckpointBetween &&
        ((prevCacheRead >= 20_000 &&
          gen.cacheReadTokens < prevCacheRead * 0.5 &&
          uncachedRaw >= 20_000) ||
          (missedContext >= 8_000 && uncachedRaw >= 10_000));

      // Strip re-sent historical context on full, consecutive, or partial cache miss
      const resent =
        isCacheDrop && missedContext > 0 ? Math.min(uncachedRaw, missedContext) : 0;
      const resentFromInput = Math.min(gen.inputTokens, resent);
      const resentFromCacheWrite = resent - resentFromInput;
      const netInputTokens = gen.inputTokens - resentFromInput;
      const netCacheWriteTokens = gen.cacheWriteTokens - resentFromCacheWrite;

      prevCacheRead = gen.cacheReadTokens;
      prevContextTotal =
        gen.inputTokens + gen.cacheReadTokens + gen.cacheWriteTokens + gen.outputTokens;
      if (maxStep >= 0) prevMaxStep = maxStep;

      if (minStep < 0 || turnStarts.length === 0) continue;
      let targetIdx = -1;
      for (let i = 0; i < turnStarts.length; i++) {
        if (turnStarts[i]! <= minStep) targetIdx = i;
        else break;
      }
      if (targetIdx < 0) continue;

      const bucket = summaries[targetIdx]!;
      bucket.inputTokens += netInputTokens;
      bucket.cacheReadTokens += gen.cacheReadTokens;
      bucket.cacheWriteTokens += netCacheWriteTokens;
      bucket.outputTokens += gen.outputTokens;
      bucket.thinkingTokens += gen.thinkingTokens;
      bucket.totalInputTokens += netInputTokens + gen.cacheReadTokens + netCacheWriteTokens;
      bucket.totalTokens +=
        netInputTokens + gen.cacheReadTokens + netCacheWriteTokens + gen.outputTokens;
      bucket.llmCalls += 1;
      bucket.retries += gen.retries;
      bucket.estimatedCostUsd += genCost;
      if (isCacheDrop) bucket.cacheDropped = true;
      if (resent > 0) bucket.resentTokens += resent;
      if (bucket.ttftMs === null && gen.ttftMs !== null && gen.ttftMs > 0) {
        bucket.ttftMs = gen.ttftMs;
      }
      if (gen.streamingMs !== null && gen.streamingMs > 0) {
        bucket.streamingMs += gen.streamingMs;
      }
      bucket.modelTimeMs += (gen.ttftMs ?? 0) + (gen.streamingMs ?? 0);
    }

    // Compute per-turn avg speed & wall-clock tool time split
    for (let i = 0; i < summaries.length; i++) {
      const bucket = summaries[i]!;
      if (bucket.outputTokens > 0 && bucket.streamingMs > 0) {
        bucket.avgTps = Number((bucket.outputTokens / (bucket.streamingMs / 1000)).toFixed(1));
      }
      const nextStart = i + 1 < turnStarts.length ? turnStarts[i + 1]! : Infinity;
      let turnMinMs: number | null = null;
      let turnMaxMs: number | null = null;
      for (const [stepIdx, tm] of stepTimes) {
        if (stepIdx < bucket.startStepIndex || stepIdx >= nextStart) continue;
        if (tm.startMs !== null && (turnMinMs === null || tm.startMs < turnMinMs)) {
          turnMinMs = tm.startMs;
        }
        if (tm.endMs !== null && (turnMaxMs === null || tm.endMs > turnMaxMs)) {
          turnMaxMs = tm.endMs;
        }
      }
      if (turnMinMs !== null && turnMaxMs !== null && turnMaxMs > turnMinMs) {
        const wallMs = turnMaxMs - turnMinMs;
        // Guard against idle/restart gaps (> 15 min) distorting tool time
        if (wallMs < 15 * 60 * 1000 && bucket.modelTimeMs > 0) {
          bucket.toolTimeMs = Math.max(0, Math.round(wallMs - bucket.modelTimeMs));
        }
      }
    }

    // Compute latest context window snapshot with breakdown
    let contextUsage: ContextUsageSummary | null = null;
    for (let i = generations.length - 1; i >= 0; i--) {
      const gen = generations[i]!;
      const maxTokens = gen.context?.maxTokens ?? 0;
      if (maxTokens <= 0) continue;
      const providerInput = gen.inputTokens + gen.cacheReadTokens + gen.cacheWriteTokens;
      const usedTokens = providerInput > 0 ? providerInput : (gen.context?.usedTokens ?? 0);
      const genMaxStep = gen.stepIndices.length > 0 ? Math.max(...gen.stepIndices) : -1;
      const estimatedAfterCompaction =
        latestCheckpointStep >= 0 && genMaxStep >= 0 && latestCheckpointStep > genMaxStep;
      const breakdown = [...(gen.context?.breakdown ?? [])].sort((a, b) => b.tokens - a.tokens);
      contextUsage = {
        conversationId,
        usedTokens,
        maxTokens,
        estimatedAfterCompaction,
        compactionCount,
        breakdown,
        modelName: gen.modelName,
      };
      break;
    }

    const speed = summarizeThroughput(generations, turnStarts);

    const result: SessionUsagePayload = {
      conversationId,
      fullyIdle,
      contextUsage,
      speed,
      activeStream,
      sessionCostUsd,
      turnSummaries: summaries.filter((s) => s.llmCalls > 0),
    };

    cache.set(dbPath, { stamp, value: result });
    if (cache.size > 16) {
      const firstKey = cache.keys().next().value;
      if (firstKey) cache.delete(firstKey);
    }
    return result;
  } catch {
    return null;
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close error
    }
  }
}

interface GlobalGenRecord {
  timestampMs: number;
  modelName: string;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  streamingMs: number;
  costUsd: number;
  cacheDropped: boolean;
}

const globalFileCache = new Map<string, { stamp: string; records: GlobalGenRecord[] }>();

function getRangeCutoffMs(rangeDays: number, nowMs: number): number {
  if (!rangeDays || rangeDays <= 0) return 0;
  if (rangeDays === 1) {
    const d = new Date(nowMs);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  return nowMs - rangeDays * 24 * 60 * 60 * 1000;
}

function readDbGlobalRecords(
  dbPath: string,
  DatabaseSync: DatabaseSyncCtor,
  fallbackMtimeMs: number,
): GlobalGenRecord[] {
  const stamp = [dbPath, `${dbPath}-wal`]
    .map((p) => {
      try {
        const s = fs.statSync(p);
        return `${s.mtimeMs}:${s.size}`;
      } catch {
        return '';
      }
    })
    .join('|');

  const cached = globalFileCache.get(dbPath);
  if (cached && cached.stamp === stamp) return cached.records;

  let db: SqliteDbLike | null = null;
  const records: GlobalGenRecord[] = [];
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000;');

    const stepCols = db.prepare('PRAGMA table_info(steps)').all().map((c) => String(c.name));
    const hasMetadata = stepCols.includes('metadata');
    const stepTimes = new Map<number, number>();
    const checkpointSteps: number[] = [];

    const stepRows = db
      .prepare(
        hasMetadata
          ? 'SELECT idx, step_type, status, metadata FROM steps ORDER BY idx'
          : 'SELECT idx, step_type, status FROM steps ORDER BY idx',
      )
      .all();

    for (const row of stepRows) {
      const idx = Number(row.idx) || 0;
      const stepType = Number(row.step_type) || 0;
      const status = Number(row.status) || 0;
      if (stepType === 23 && status === 3) checkpointSteps.push(idx);
      if (hasMetadata && row.metadata instanceof Uint8Array && row.metadata.length > 0) {
        const tm = decodeStepTimes(row.metadata);
        const ts = tm.endMs ?? tm.startMs;
        if (ts !== null && ts > 0) stepTimes.set(idx, ts);
      }
    }

    let prevCacheRead = 0;
    let prevMaxStep = -1;
    for (const row of db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx').all()) {
      if (!(row.data instanceof Uint8Array)) continue;
      const gen = decodeGenerationMetadataBlob(row.data);
      if (!gen) continue;
      if (gen.inputTokens + gen.outputTokens + gen.cacheReadTokens + gen.cacheWriteTokens <= 0) {
        continue;
      }

      const minStep = gen.stepIndices.length > 0 ? Math.min(...gen.stepIndices) : -1;
      const maxStep = gen.stepIndices.length > 0 ? Math.max(...gen.stepIndices) : -1;
      const hadCp =
        prevMaxStep >= 0 &&
        minStep >= 0 &&
        checkpointSteps.some((cp) => cp > prevMaxStep && cp <= minStep);
      const cacheDropped =
        prevCacheRead >= 20_000 &&
        !hadCp &&
        gen.cacheReadTokens < prevCacheRead * 0.5 &&
        gen.inputTokens >= 20_000;

      prevCacheRead = gen.cacheReadTokens;
      if (maxStep >= 0) prevMaxStep = maxStep;

      const timestampMs =
        (minStep >= 0 ? stepTimes.get(minStep) : undefined) ??
        (maxStep >= 0 ? stepTimes.get(maxStep) : undefined) ??
        fallbackMtimeMs;

      records.push({
        timestampMs,
        modelName: gen.modelName || 'Unknown',
        inputTokens: gen.inputTokens,
        cacheReadTokens: gen.cacheReadTokens,
        cacheWriteTokens: gen.cacheWriteTokens,
        outputTokens: gen.outputTokens,
        streamingMs: gen.streamingMs ?? 0,
        costUsd: estimateGenerationCostUsd(
          gen.modelName,
          gen.inputTokens,
          gen.cacheReadTokens,
          gen.cacheWriteTokens,
          gen.outputTokens,
        ),
        cacheDropped,
      });
    }

    globalFileCache.set(dbPath, { stamp, records });
    if (globalFileCache.size > 128) {
      const firstKey = globalFileCache.keys().next().value;
      if (firstKey) globalFileCache.delete(firstKey);
    }
    return records;
  } catch {
    return [];
  } finally {
    try {
      db?.close();
    } catch {
      // Ignore close error
    }
  }
}

export function readGlobalUsage(
  rangeDays = 7,
  appDataDir = process.env.ANTIGRAVITY_APP_DATA_DIR || path.join(os.homedir(), '.gemini', 'antigravity'),
  nowMs = Date.now(),
): GlobalUsagePayload {
  const cutoffMs = getRangeCutoffMs(rangeDays, nowMs);
  const convDir = path.join(appDataDir, 'conversations');

  const empty: GlobalUsagePayload = {
    rangeDays,
    conversationCount: 0,
    totalRequests: 0,
    uncachedTokens: 0,
    totalTokens: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0,
    cacheHitRate: 0,
    avgTps: null,
    totalCostUsd: 0,
    cacheDropCount: 0,
    models: [],
    updatedAt: nowMs,
  };

  const DatabaseSync = getDatabaseSync();
  if (!DatabaseSync || !fs.existsSync(convDir)) return empty;

  let files: string[];
  try {
    files = fs.readdirSync(convDir).filter((f) => f.endsWith('.db'));
  } catch {
    return empty;
  }

  let conversationCount = 0;
  let totalRequests = 0;
  let inputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let outputTokens = 0;
  let totalSpeedTokens = 0;
  let totalSpeedMs = 0;
  let totalCostUsd = 0;
  let cacheDropCount = 0;

  const byModel = new Map<
    string,
    {
      modelName: string;
      requests: number;
      inputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
      outputTokens: number;
      speedTokens: number;
      speedMs: number;
      costUsd: number;
    }
  >();

  for (const file of files) {
    const dbPath = path.join(convDir, file);
    let mtimeMs = 0;
    try {
      const s = fs.statSync(dbPath);
      mtimeMs = s.mtimeMs;
      try {
        const wal = fs.statSync(`${dbPath}-wal`);
        if (wal.mtimeMs > mtimeMs) mtimeMs = wal.mtimeMs;
      } catch {
        // No WAL file
      }
    } catch {
      continue;
    }

    // Fast skip: DB hasn't been touched since before the requested window
    if (cutoffMs > 0 && mtimeMs < cutoffMs) continue;

    const records = readDbGlobalRecords(dbPath, DatabaseSync, mtimeMs);
    let matchedInConv = false;

    for (const r of records) {
      if (cutoffMs > 0 && r.timestampMs < cutoffMs) continue;
      matchedInConv = true;
      totalRequests += 1;
      inputTokens += r.inputTokens;
      cacheReadTokens += r.cacheReadTokens;
      cacheWriteTokens += r.cacheWriteTokens;
      outputTokens += r.outputTokens;
      totalCostUsd += r.costUsd;
      if (r.cacheDropped) cacheDropCount += 1;
      if (r.outputTokens > 0 && r.streamingMs > 0) {
        totalSpeedTokens += r.outputTokens;
        totalSpeedMs += r.streamingMs;
      }

      let m = byModel.get(r.modelName);
      if (!m) {
        m = {
          modelName: r.modelName,
          requests: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          outputTokens: 0,
          speedTokens: 0,
          speedMs: 0,
          costUsd: 0,
        };
        byModel.set(r.modelName, m);
      }
      m.requests += 1;
      m.inputTokens += r.inputTokens;
      m.cacheReadTokens += r.cacheReadTokens;
      m.cacheWriteTokens += r.cacheWriteTokens;
      m.outputTokens += r.outputTokens;
      m.costUsd += r.costUsd;
      if (r.outputTokens > 0 && r.streamingMs > 0) {
        m.speedTokens += r.outputTokens;
        m.speedMs += r.streamingMs;
      }
    }

    if (matchedInConv) conversationCount += 1;
  }

  const totalInput = inputTokens + cacheReadTokens + cacheWriteTokens;
  const uncachedTokens = inputTokens + cacheWriteTokens + outputTokens;
  const totalTokens = totalInput + outputTokens;
  const cacheHitRate = totalInput > 0 ? Number(((cacheReadTokens / totalInput) * 100).toFixed(1)) : 0;
  const avgTps =
    totalSpeedTokens > 0 && totalSpeedMs > 0
      ? Number((totalSpeedTokens / (totalSpeedMs / 1000)).toFixed(1))
      : null;

  const models: GlobalModelStats[] = [...byModel.values()]
    .map((m) => {
      const mInput = m.inputTokens + m.cacheReadTokens + m.cacheWriteTokens;
      return {
        modelName: m.modelName,
        requests: m.requests,
        uncachedTokens: m.inputTokens + m.cacheWriteTokens + m.outputTokens,
        totalTokens: mInput + m.outputTokens,
        inputTokens: m.inputTokens,
        cacheReadTokens: m.cacheReadTokens,
        outputTokens: m.outputTokens,
        cacheHitRate: mInput > 0 ? Number(((m.cacheReadTokens / mInput) * 100).toFixed(1)) : 0,
        avgTps:
          m.speedTokens > 0 && m.speedMs > 0
            ? Number((m.speedTokens / (m.speedMs / 1000)).toFixed(1))
            : null,
        costUsd: m.costUsd,
      };
    })
    .sort((a, b) => b.uncachedTokens - a.uncachedTokens || b.requests - a.requests);

  return {
    rangeDays,
    conversationCount,
    totalRequests,
    uncachedTokens,
    totalTokens,
    inputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    outputTokens,
    cacheHitRate,
    avgTps,
    totalCostUsd,
    cacheDropCount,
    models,
    updatedAt: nowMs,
  };
}

/**
 * Self-contained CommonJS snippet injected into Electron's `dist/main.js`.
 */
export function buildMainProcessUsageIpcSnippet(): string {
  return `
/* gravmate:usage-ipc:start */
;(function __haInstallUsageIpc__() {
  if (globalThis.__GRAVMATE_USAGE_IPC_INSTALLED__) return;
  globalThis.__GRAVMATE_USAGE_IPC_INSTALLED__ = true;
  try {
    const electronMod = require('electron');
    if (!electronMod || !electronMod.ipcMain) return;

    // Keep the reader self-contained: the same source runs in a Node worker
    // and on older hosts that do not provide worker_threads.
    function createReaders(require) {
    const summarizeThroughput = (${summarizeThroughput.toString()});
    const fsMod = require('fs');
    const osMod = require('os');
    const pathMod = require('path');

    let DatabaseSync = null;
    try {
      const sqliteMod = require('node:sqlite');
      DatabaseSync = sqliteMod && sqliteMod.DatabaseSync ? sqliteMod.DatabaseSync : null;
    } catch (_) {}

    const VALID_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
    const cache = new Map();
    const decoder = new TextDecoder('utf-8');

    function readVarint(bytes, offset) {
      let value = 0, mult = 1, pos = offset;
      while (pos < bytes.length) {
        const b = bytes[pos++];
        value += (b & 0x7f) * mult;
        if ((b & 0x80) === 0) return { value, next: pos };
        mult *= 128;
        if (pos - offset > 10) return null;
      }
      return null;
    }

    function readPackedVarints(bytes) {
      const out = [];
      let pos = 0;
      while (pos < bytes.length) {
        const v = readVarint(bytes, pos);
        if (!v) break;
        out.push(v.value);
        pos = v.next;
      }
      return out;
    }

    function skipField(bytes, offset, wt) {
      if (wt === 0) { const v = readVarint(bytes, offset); return v ? v.next : null; }
      if (wt === 1) return offset + 8 <= bytes.length ? offset + 8 : null;
      if (wt === 2) {
        const l = readVarint(bytes, offset);
        if (!l) return null;
        return l.next + l.value <= bytes.length ? l.next + l.value : null;
      }
      if (wt === 5) return offset + 4 <= bytes.length ? offset + 4 : null;
      return null;
    }

    function decodeDurationMs(bytes) {
      let pos = 0, seconds = 0, nanos = 0, found = false;
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) return null;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (wt === 0 && (fn === 1 || fn === 2)) {
          const v = readVarint(bytes, pos);
          if (!v) return null;
          pos = v.next;
          found = true;
          if (fn === 1) seconds = v.value;
          else nanos = v.value;
          continue;
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) return null;
        pos = next;
      }
      return found ? seconds * 1000 + nanos / 1e6 : null;
    }

    function decodeStepTimes(bytes) {
      let pos = 0, createdMs = null, startedMs = null, finishedMs = null, completedMs = null;
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) break;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (wt === 2 && (fn === 1 || fn === 7 || fn === 8 || fn === 32)) {
          const l = readVarint(bytes, pos);
          if (!l || l.next + l.value > bytes.length) break;
          pos = l.next + l.value;
          const ms = decodeDurationMs(bytes.subarray(l.next, pos));
          if (fn === 1) createdMs = ms;
          else if (fn === 7) finishedMs = ms;
          else if (fn === 8) completedMs = ms;
          else if (fn === 32) startedMs = ms;
          continue;
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) break;
        pos = next;
      }
      return { startMs: startedMs != null ? startedMs : createdMs, endMs: completedMs != null ? completedMs : (finishedMs != null ? finishedMs : createdMs) };
    }

    function decodeTokenGroup(bytes) {
      let pos = 0, label = '', tokens = 0;
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) return null;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (fn === 1 && wt === 2) {
          const l = readVarint(bytes, pos);
          if (!l || l.next + l.value > bytes.length) return null;
          pos = l.next + l.value;
          label = decoder.decode(bytes.subarray(l.next, pos));
          continue;
        }
        if (fn === 4 && wt === 0) {
          const v = readVarint(bytes, pos);
          if (!v) return null;
          pos = v.next;
          tokens = v.value;
          continue;
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) return null;
        pos = next;
      }
      return label && tokens > 0 ? { label, tokens } : null;
    }

    function decodeTokenBreakdown(bytes) {
      let pos = 0;
      const items = [];
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) break;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (fn === 1 && wt === 2) {
          const l = readVarint(bytes, pos);
          if (!l || l.next + l.value > bytes.length) break;
          pos = l.next + l.value;
          const item = decodeTokenGroup(bytes.subarray(l.next, pos));
          if (item) items.push(item);
          continue;
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) break;
        pos = next;
      }
      return items;
    }

    function decodeContextWindowMetadata(bytes) {
      let pos = 0, usedTokens = 0, maxTokens = 0, breakdown = [];
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) return null;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (wt === 0 && (fn === 1 || fn === 4)) {
          const v = readVarint(bytes, pos);
          if (!v) return null;
          pos = v.next;
          if (fn === 1) usedTokens = v.value;
          else maxTokens = v.value;
          continue;
        }
        if (fn === 3 && wt === 2) {
          const l = readVarint(bytes, pos);
          if (!l || l.next + l.value > bytes.length) return null;
          pos = l.next + l.value;
          breakdown = decodeTokenBreakdown(bytes.subarray(l.next, pos));
          continue;
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) return null;
        pos = next;
      }
      return maxTokens > 0 ? { usedTokens, maxTokens, breakdown } : null;
    }

    function decodeChatStartMetadata(bytes) {
      let pos = 0;
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) return null;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (fn === 10 && wt === 2) {
          const l = readVarint(bytes, pos);
          if (!l || l.next + l.value > bytes.length) return null;
          return decodeContextWindowMetadata(bytes.subarray(l.next, l.next + l.value));
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) return null;
        pos = next;
      }
      return null;
    }

    function decodeModelUsageStats(bytes) {
      let pos = 0, inputTokens = 0, outputTokens = 0, cacheWriteTokens = 0, cacheReadTokens = 0, thinkingTokens = 0, found = false;
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) return null;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (wt === 0 && (fn === 2 || fn === 3 || fn === 4 || fn === 5 || fn === 9)) {
          const v = readVarint(bytes, pos);
          if (!v) return null;
          pos = v.next;
          found = true;
          if (fn === 2) inputTokens = v.value;
          else if (fn === 3) outputTokens = v.value;
          else if (fn === 4) cacheWriteTokens = v.value;
          else if (fn === 5) cacheReadTokens = v.value;
          else if (fn === 9) thinkingTokens = v.value;
          continue;
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) return null;
        pos = next;
      }
      if (!found || inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens <= 0) return null;
      return { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, thinkingTokens };
    }

    function decodeChatModel(bytes) {
      let pos = 0, usage = null, context = null, ttftMs = null, streamingMs = null, retries = 0, responseModel = '', modelDisplayName = '';
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) break;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (fn === 14 && wt === 0) {
          const v = readVarint(bytes, pos);
          if (!v) break;
          pos = v.next;
          retries = v.value;
          continue;
        }
        if (wt === 2 && (fn === 4 || fn === 9 || fn === 11 || fn === 12 || fn === 19 || fn === 21)) {
          const l = readVarint(bytes, pos);
          if (!l || l.next + l.value > bytes.length) break;
          pos = l.next + l.value;
          const sub = bytes.subarray(l.next, pos);
          if (fn === 4) usage = decodeModelUsageStats(sub);
          else if (fn === 9) context = decodeChatStartMetadata(sub);
          else if (fn === 11) ttftMs = decodeDurationMs(sub);
          else if (fn === 12) streamingMs = decodeDurationMs(sub);
          else if (fn === 19) responseModel = decoder.decode(sub);
          else if (fn === 21) modelDisplayName = decoder.decode(sub);
          continue;
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) break;
        pos = next;
      }
      return { usage, context, ttftMs, streamingMs, retries, modelName: modelDisplayName || responseModel };
    }

    function estimateCost(modelName, inp, cr, cw, out) {
      const m = String(modelName || '').toLowerCase();
      let r;
      if (m.includes('opus')) r = [15, 1.5, 18.75, 75];
      else if (m.includes('sonnet')) r = [3, 0.3, 3.75, 15];
      else if (m.includes('haiku')) r = [0.8, 0.08, 1.0, 4];
      else if (m.includes('flash-lite') || m.includes('flash lite')) r = [0.1, 0.025, 0.1, 0.4];
      else if (m.includes('flash')) r = [0.3, 0.075, 0.3, 2.5];
      else if (m.includes('gpt-5') || m.includes('o3') || m.includes('gpt-4')) r = [2.5, 0.625, 2.5, 10];
      else r = [1.25, 0.125, 1.25, 10];
      return (inp * r[0] + cr * r[1] + cw * r[2] + out * r[3]) / 1e6;
    }

    function decodeGeneration(bytes) {
      let pos = 0, chat = null;
      const stepIndices = [];
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) break;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (fn === 1 && wt === 2) {
          const l = readVarint(bytes, pos);
          if (!l || l.next + l.value > bytes.length) break;
          pos = l.next + l.value;
          chat = decodeChatModel(bytes.subarray(l.next, pos));
          continue;
        }
        if (fn === 2 && wt === 0) {
          const v = readVarint(bytes, pos);
          if (!v) break;
          pos = v.next;
          stepIndices.push(v.value);
          continue;
        }
        if (fn === 2 && wt === 2) {
          const l = readVarint(bytes, pos);
          if (!l || l.next + l.value > bytes.length) break;
          pos = l.next + l.value;
          for (const s of readPackedVarints(bytes.subarray(l.next, pos))) stepIndices.push(s);
          continue;
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) break;
        pos = next;
      }
      if (!chat || (!chat.usage && !chat.context)) return null;
      return {
        stepIndices,
        inputTokens: chat.usage ? chat.usage.inputTokens : 0,
        outputTokens: chat.usage ? chat.usage.outputTokens : 0,
        cacheReadTokens: chat.usage ? chat.usage.cacheReadTokens : 0,
        cacheWriteTokens: chat.usage ? chat.usage.cacheWriteTokens : 0,
        thinkingTokens: chat.usage ? chat.usage.thinkingTokens : 0,
        ttftMs: chat.ttftMs,
        streamingMs: chat.streamingMs,
        retries: chat.retries,
        modelName: chat.modelName,
        context: chat.context
      };
    }

    function estimateTextTokens(text) {
      if (!text) return 0;
      let cjk = 0;
      for (let i = 0; i < text.length; i++) {
        const code = text.charCodeAt(i);
        if ((code >= 0x4e00 && code <= 0x9fff) || (code >= 0x3400 && code <= 0x4dbf) || (code >= 0x3000 && code <= 0x303f) || (code >= 0xff00 && code <= 0xffef)) {
          cjk++;
        }
      }
      return cjk * 1.15 + (text.length - cjk) / 3.8;
    }

    function decodePlannerStepStreamTokens(bytes) {
      let pos = 0, plannerSlice = null;
      while (pos < bytes.length) {
        const tag = readVarint(bytes, pos);
        if (!tag) break;
        pos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (fn === 20 && wt === 2) {
          const l = readVarint(bytes, pos);
          if (!l || l.next + l.value > bytes.length) break;
          plannerSlice = bytes.subarray(l.next, l.next + l.value);
          break;
        }
        const next = skipField(bytes, pos, wt);
        if (next === null) break;
        pos = next;
      }
      if (!plannerSlice) return 0;
      let pPos = 0, tokens = 0;
      while (pPos < plannerSlice.length) {
        const tag = readVarint(plannerSlice, pPos);
        if (!tag) break;
        pPos = tag.next;
        const fn = Math.floor(tag.value / 8), wt = tag.value & 7;
        if (wt === 2 && (fn === 1 || fn === 3 || fn === 7)) {
          const l = readVarint(plannerSlice, pPos);
          if (!l || l.next + l.value > plannerSlice.length) break;
          pPos = l.next + l.value;
          tokens += estimateTextTokens(decoder.decode(plannerSlice.subarray(l.next, pPos)));
          continue;
        }
        const next = skipField(plannerSlice, pPos, wt);
        if (next === null) break;
        pPos = next;
      }
      return Math.round(tokens * 10) / 10;
    }

    function readUsage(conversationId) {
      if (!DatabaseSync || typeof conversationId !== 'string' || !VALID_ID_RE.test(conversationId)) {
        return null;
      }
      const appDataDir = process.env.ANTIGRAVITY_APP_DATA_DIR || pathMod.join(osMod.homedir(), '.gemini', 'antigravity');
      const dbPath = pathMod.join(appDataDir, 'conversations', conversationId + '.db');
      if (!fsMod.existsSync(dbPath)) return null;

      const stamp = [dbPath, dbPath + '-wal'].map((p) => {
        try { const s = fsMod.statSync(p); return s.mtimeMs + ':' + s.size; } catch (_) { return ''; }
      }).join('|');

      const cached = cache.get(dbPath);
      if (cached && cached.stamp === stamp) return cached.value;

      let db = null;
      try {
        db = new DatabaseSync(dbPath, { readOnly: true });
        db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000;');

        const stepCols = db.prepare('PRAGMA table_info(steps)').all().map((c) => String(c.name));
        const hasMetadata = stepCols.includes('metadata');
        const hasStepPayload = stepCols.includes('step_payload');
        const stepRows = db.prepare(hasMetadata
          ? 'SELECT idx, step_type, status, metadata FROM steps ORDER BY idx'
          : 'SELECT idx, step_type, status FROM steps ORDER BY idx').all();

        const turnStarts = [];
        const checkpointSteps = [];
        let activeSteps = 0;
        let activePlannerStepIdx = -1;
        const stepTimes = new Map();

        for (const row of stepRows) {
          const idx = Number(row.idx) || 0;
          const stepType = Number(row.step_type) || 0;
          const status = Number(row.status) || 0;
          if (stepType === 14) turnStarts.push(idx);
          if (stepType === 23 && status === 3) checkpointSteps.push(idx);
          if (status === 1 || status === 2) {
            activeSteps++;
            if (stepType === 15) activePlannerStepIdx = idx;
          }
          if (hasMetadata && row.metadata instanceof Uint8Array && row.metadata.length > 0) {
            stepTimes.set(idx, decodeStepTimes(row.metadata));
          }
        }

        let activeStream = null;
        if (activePlannerStepIdx >= 0 && hasStepPayload) {
          const payloadRow = db.prepare('SELECT step_payload FROM steps WHERE idx = ?').get(activePlannerStepIdx);
          if (payloadRow && payloadRow.step_payload instanceof Uint8Array && payloadRow.step_payload.length > 0) {
            activeStream = {
              stepIndex: activePlannerStepIdx,
              estimatedTokens: decodePlannerStepStreamTokens(payloadRow.step_payload)
            };
          }
        }

        const latestCp = checkpointSteps.length ? checkpointSteps[checkpointSteps.length - 1] : -1;
        const compactionCount = checkpointSteps.length;
        const fullyIdle = activeSteps === 0;

        const generations = [];
        for (const row of db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx').all()) {
          if (!(row.data instanceof Uint8Array)) continue;
          const decoded = decodeGeneration(row.data);
          if (decoded) generations.push(decoded);
        }

        const summaries = turnStarts.map((startStepIndex, turnIndex) => ({
          turnIndex, startStepIndex,
          inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0,
          outputTokens: 0, thinkingTokens: 0, totalInputTokens: 0, totalTokens: 0, llmCalls: 0,
          ttftMs: null, streamingMs: 0, modelTimeMs: 0, toolTimeMs: 0, avgTps: null,
          retries: 0, cacheDropped: false, resentTokens: 0, estimatedCostUsd: 0
        }));

        let sessionCostUsd = 0, prevCacheRead = 0, prevMaxStep = -1, prevContextTotal = 0;
        for (const gen of generations) {
          if (gen.inputTokens + gen.outputTokens + gen.cacheReadTokens + gen.cacheWriteTokens <= 0) continue;
          const genCost = estimateCost(gen.modelName, gen.inputTokens, gen.cacheReadTokens, gen.cacheWriteTokens, gen.outputTokens);
          sessionCostUsd += genCost;

          const minStep = gen.stepIndices.length ? Math.min(...gen.stepIndices) : -1;
          const maxStep = gen.stepIndices.length ? Math.max(...gen.stepIndices) : -1;
          const hadCp = prevMaxStep >= 0 && minStep >= 0 && checkpointSteps.some((cp) => cp > prevMaxStep && cp <= minStep);
          const uncachedRaw = gen.inputTokens + gen.cacheWriteTokens;
          const missedCtx = !hadCp && prevContextTotal >= 10000 ? Math.max(0, prevContextTotal - gen.cacheReadTokens) : 0;
          const isDrop = !hadCp && (
            (prevCacheRead >= 20000 && gen.cacheReadTokens < prevCacheRead * 0.5 && uncachedRaw >= 20000) ||
            (missedCtx >= 8000 && uncachedRaw >= 10000)
          );
          const resent = isDrop && missedCtx > 0 ? Math.min(uncachedRaw, missedCtx) : 0;
          const resentIn = Math.min(gen.inputTokens, resent);
          const resentCw = resent - resentIn;
          const netInput = gen.inputTokens - resentIn;
          const netCw = gen.cacheWriteTokens - resentCw;
          prevCacheRead = gen.cacheReadTokens;
          prevContextTotal = gen.inputTokens + gen.cacheReadTokens + gen.cacheWriteTokens + gen.outputTokens;
          if (maxStep >= 0) prevMaxStep = maxStep;

          if (minStep < 0 || !turnStarts.length) continue;
          let targetIdx = -1;
          for (let i = 0; i < turnStarts.length; i++) {
            if (turnStarts[i] <= minStep) targetIdx = i;
            else break;
          }
          if (targetIdx < 0) continue;
          const b = summaries[targetIdx];
          b.inputTokens += netInput;
          b.cacheReadTokens += gen.cacheReadTokens;
          b.cacheWriteTokens += netCw;
          b.outputTokens += gen.outputTokens;
          b.thinkingTokens += gen.thinkingTokens;
          b.totalInputTokens += netInput + gen.cacheReadTokens + netCw;
          b.totalTokens += netInput + gen.cacheReadTokens + netCw + gen.outputTokens;
          b.llmCalls += 1;
          b.retries += gen.retries;
          b.estimatedCostUsd += genCost;
          if (isDrop) b.cacheDropped = true;
          if (resent > 0) b.resentTokens += resent;
          if (b.ttftMs === null && gen.ttftMs != null && gen.ttftMs > 0) b.ttftMs = gen.ttftMs;
          if (gen.streamingMs != null && gen.streamingMs > 0) b.streamingMs += gen.streamingMs;
          b.modelTimeMs += (gen.ttftMs || 0) + (gen.streamingMs || 0);
        }

        for (let i = 0; i < summaries.length; i++) {
          const b = summaries[i];
          if (b.outputTokens > 0 && b.streamingMs > 0) {
            b.avgTps = Number((b.outputTokens / (b.streamingMs / 1000)).toFixed(1));
          }
          const nextStart = i + 1 < turnStarts.length ? turnStarts[i + 1] : Infinity;
          let tMin = null, tMax = null;
          for (const [sIdx, tm] of stepTimes) {
            if (sIdx < b.startStepIndex || sIdx >= nextStart) continue;
            if (tm.startMs != null && (tMin === null || tm.startMs < tMin)) tMin = tm.startMs;
            if (tm.endMs != null && (tMax === null || tm.endMs > tMax)) tMax = tm.endMs;
          }
          if (tMin !== null && tMax !== null && tMax > tMin) {
            const wall = tMax - tMin;
            if (wall < 15 * 60 * 1000 && b.modelTimeMs > 0) {
              b.toolTimeMs = Math.max(0, Math.round(wall - b.modelTimeMs));
            }
          }
        }

        let contextUsage = null;
        for (let i = generations.length - 1; i >= 0; i--) {
          const gen = generations[i];
          const maxTokens = gen.context ? gen.context.maxTokens : 0;
          if (maxTokens <= 0) continue;
          const providerInput = gen.inputTokens + gen.cacheReadTokens + gen.cacheWriteTokens;
          const usedTokens = providerInput > 0 ? providerInput : (gen.context ? gen.context.usedTokens : 0);
          const genMaxStep = gen.stepIndices.length ? Math.max(...gen.stepIndices) : -1;
          contextUsage = {
            conversationId,
            usedTokens,
            maxTokens,
            estimatedAfterCompaction: latestCp >= 0 && genMaxStep >= 0 && latestCp > genMaxStep,
            compactionCount,
            breakdown: gen.context && gen.context.breakdown ? [...gen.context.breakdown].sort((a, b) => b.tokens - a.tokens) : [],
            modelName: gen.modelName
          };
          break;
        }

        const speed = summarizeThroughput(generations, turnStarts);

        const value = {
          conversationId,
          fullyIdle,
          contextUsage,
          speed,
          activeStream,
          sessionCostUsd,
          turnSummaries: summaries.filter((s) => s.llmCalls > 0)
        };
        cache.set(dbPath, { stamp, value });
        if (cache.size > 16) cache.delete(cache.keys().next().value);
        return value;
      } catch (_) {
        return null;
      } finally {
        try { if (db) db.close(); } catch (_) {}
      }
    }

    const globalFileCache = new Map();

    function getRangeCutoffMs(rangeDays, nowMs) {
      if (!rangeDays || rangeDays <= 0) return 0;
      if (rangeDays === 1) {
        const d = new Date(nowMs);
        d.setHours(0, 0, 0, 0);
        return d.getTime();
      }
      return nowMs - rangeDays * 24 * 60 * 60 * 1000;
    }

    function toLocalDateKey(tsMs) {
      const d = new Date(tsMs);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return y + '-' + m + '-' + day;
    }

    function getHeatmapCutoffMs(nowMs, totalDays) {
      const d = new Date(nowMs);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - (totalDays - 1));
      return d.getTime();
    }

    function readDbGlobalRecords(dbPath, fallbackMtimeMs) {
      const stamp = [dbPath, dbPath + '-wal'].map((p) => {
        try { const s = fsMod.statSync(p); return s.mtimeMs + ':' + s.size; } catch (_) { return ''; }
      }).join('|');
      const cached = globalFileCache.get(dbPath);
      if (cached && cached.stamp === stamp) return cached.records;

      let db = null;
      const records = [];
      try {
        db = new DatabaseSync(dbPath, { readOnly: true });
        db.exec('PRAGMA query_only=ON; PRAGMA busy_timeout=1000;');
        const stepCols = db.prepare('PRAGMA table_info(steps)').all().map((c) => String(c.name));
        const hasMetadata = stepCols.includes('metadata');
        const stepTimes = new Map();
        const checkpointSteps = [];
        for (const row of db.prepare(hasMetadata ? 'SELECT idx, step_type, status, metadata FROM steps ORDER BY idx' : 'SELECT idx, step_type, status FROM steps ORDER BY idx').all()) {
          const idx = Number(row.idx) || 0;
          if (Number(row.step_type) === 23 && Number(row.status) === 3) checkpointSteps.push(idx);
          if (hasMetadata && row.metadata instanceof Uint8Array && row.metadata.length > 0) {
            const tm = decodeStepTimes(row.metadata);
            const ts = tm.endMs != null ? tm.endMs : tm.startMs;
            if (ts != null && ts > 0) stepTimes.set(idx, ts);
          }
        }
        let prevCacheRead = 0, prevMaxStep = -1;
        for (const row of db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx').all()) {
          if (!(row.data instanceof Uint8Array)) continue;
          const gen = decodeGeneration(row.data);
          if (!gen || gen.inputTokens + gen.outputTokens + gen.cacheReadTokens + gen.cacheWriteTokens <= 0) continue;
          const minStep = gen.stepIndices.length ? Math.min(...gen.stepIndices) : -1;
          const maxStep = gen.stepIndices.length ? Math.max(...gen.stepIndices) : -1;
          const hadCp = prevMaxStep >= 0 && minStep >= 0 && checkpointSteps.some((cp) => cp > prevMaxStep && cp <= minStep);
          const cacheDropped = prevCacheRead >= 20000 && !hadCp && gen.cacheReadTokens < prevCacheRead * 0.5 && gen.inputTokens >= 20000;
          prevCacheRead = gen.cacheReadTokens;
          if (maxStep >= 0) prevMaxStep = maxStep;
          const timestampMs = (minStep >= 0 ? stepTimes.get(minStep) : undefined) || (maxStep >= 0 ? stepTimes.get(maxStep) : undefined) || fallbackMtimeMs;
          records.push({
            timestampMs,
            modelName: gen.modelName || 'Unknown',
            inputTokens: gen.inputTokens,
            cacheReadTokens: gen.cacheReadTokens,
            cacheWriteTokens: gen.cacheWriteTokens,
            outputTokens: gen.outputTokens,
            streamingMs: gen.streamingMs || 0,
            costUsd: estimateCost(gen.modelName, gen.inputTokens, gen.cacheReadTokens, gen.cacheWriteTokens, gen.outputTokens),
            cacheDropped
          });
        }
        globalFileCache.set(dbPath, { stamp, records });
        if (globalFileCache.size > 128) globalFileCache.delete(globalFileCache.keys().next().value);
        return records;
      } catch (_) {
        return [];
      } finally {
        try { if (db) db.close(); } catch (_) {}
      }
    }

    function readGlobalUsage(rangeDays) {
      const days = typeof rangeDays === 'number' && Number.isFinite(rangeDays) ? rangeDays : 7;
      const nowMs = Date.now();
      const cutoffMs = getRangeCutoffMs(days, nowMs);
      const heatmapCutoffMs = getHeatmapCutoffMs(nowMs, 189);
      const scanCutoffMs = cutoffMs > 0 ? Math.min(cutoffMs, heatmapCutoffMs) : 0;
      const appDataDir = process.env.ANTIGRAVITY_APP_DATA_DIR || pathMod.join(osMod.homedir(), '.gemini', 'antigravity');
      const convDir = pathMod.join(appDataDir, 'conversations');
      if (!DatabaseSync || !fsMod.existsSync(convDir)) {
        return { rangeDays: days, conversationCount: 0, totalRequests: 0, uncachedTokens: 0, totalTokens: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, cacheHitRate: 0, avgTps: null, totalCostUsd: 0, cacheDropCount: 0, models: [], daily: [], hourly: days === 1 ? [] : undefined, updatedAt: nowMs };
      }
      let files = [];
      try { files = fsMod.readdirSync(convDir).filter((f) => f.endsWith('.db')); } catch (_) {}
      let conversationCount = 0, totalRequests = 0, inputTokens = 0, cacheReadTokens = 0, cacheWriteTokens = 0, outputTokens = 0, totalSpeedTokens = 0, totalSpeedMs = 0, totalCostUsd = 0, cacheDropCount = 0;
      const byModel = new Map();
      const byDay = new Map();
      const hourly = days === 1 ? Array.from({ length: 24 }, (_, hour) => ({ hour, requests: 0, uncachedTokens: 0, totalTokens: 0, costUsd: 0 })) : null;
      for (const file of files) {
        const dbPath = pathMod.join(convDir, file);
        let mtimeMs = 0;
        try {
          mtimeMs = fsMod.statSync(dbPath).mtimeMs;
          try { const w = fsMod.statSync(dbPath + '-wal'); if (w.mtimeMs > mtimeMs) mtimeMs = w.mtimeMs; } catch (_) {}
        } catch (_) { continue; }
        if (scanCutoffMs > 0 && mtimeMs < scanCutoffMs) continue;
        const records = readDbGlobalRecords(dbPath, mtimeMs);
        let matched = false;
        for (const r of records) {
          const rUncached = r.inputTokens + r.cacheWriteTokens + r.outputTokens;
          const rTotal = r.inputTokens + r.cacheReadTokens + r.cacheWriteTokens + r.outputTokens;
          if (r.timestampMs >= heatmapCutoffMs) {
            const dk = toLocalDateKey(r.timestampMs);
            let dayBucket = byDay.get(dk);
            if (!dayBucket) { dayBucket = { date: dk, requests: 0, uncachedTokens: 0, totalTokens: 0, costUsd: 0 }; byDay.set(dk, dayBucket); }
            dayBucket.requests += 1;
            dayBucket.uncachedTokens += rUncached;
            dayBucket.totalTokens += rTotal;
            dayBucket.costUsd += r.costUsd;
          }
          if (cutoffMs > 0 && r.timestampMs < cutoffMs) continue;
          matched = true;
          if (hourly) {
            const hr = new Date(r.timestampMs).getHours();
            if (hr >= 0 && hr < 24) {
              hourly[hr].requests += 1;
              hourly[hr].uncachedTokens += rUncached;
              hourly[hr].totalTokens += rTotal;
              hourly[hr].costUsd += r.costUsd;
            }
          }
          totalRequests += 1;
          inputTokens += r.inputTokens;
          cacheReadTokens += r.cacheReadTokens;
          cacheWriteTokens += r.cacheWriteTokens;
          outputTokens += r.outputTokens;
          totalCostUsd += r.costUsd;
          if (r.cacheDropped) cacheDropCount += 1;
          if (r.outputTokens > 0 && r.streamingMs > 0) { totalSpeedTokens += r.outputTokens; totalSpeedMs += r.streamingMs; }
          let m = byModel.get(r.modelName);
          if (!m) { m = { modelName: r.modelName, requests: 0, inputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, speedTokens: 0, speedMs: 0, costUsd: 0 }; byModel.set(r.modelName, m); }
          m.requests += 1;
          m.inputTokens += r.inputTokens;
          m.cacheReadTokens += r.cacheReadTokens;
          m.cacheWriteTokens += r.cacheWriteTokens;
          m.outputTokens += r.outputTokens;
          m.costUsd += r.costUsd;
          if (r.outputTokens > 0 && r.streamingMs > 0) { m.speedTokens += r.outputTokens; m.speedMs += r.streamingMs; }
        }
        if (matched) conversationCount += 1;
      }
      const totalInput = inputTokens + cacheReadTokens + cacheWriteTokens;
      const uncachedTokens = inputTokens + cacheWriteTokens + outputTokens;
      const totalTokens = totalInput + outputTokens;
      const cacheHitRate = totalInput > 0 ? Number(((cacheReadTokens / totalInput) * 100).toFixed(1)) : 0;
      const avgTps = totalSpeedTokens > 0 && totalSpeedMs > 0 ? Number((totalSpeedTokens / (totalSpeedMs / 1000)).toFixed(1)) : null;
      const models = [...byModel.values()].map((m) => {
        const mIn = m.inputTokens + m.cacheReadTokens + m.cacheWriteTokens;
        return {
          modelName: m.modelName,
          requests: m.requests,
          uncachedTokens: m.inputTokens + m.cacheWriteTokens + m.outputTokens,
          totalTokens: mIn + m.outputTokens,
          inputTokens: m.inputTokens,
          cacheReadTokens: m.cacheReadTokens,
          outputTokens: m.outputTokens,
          cacheHitRate: mIn > 0 ? Number(((m.cacheReadTokens / mIn) * 100).toFixed(1)) : 0,
          avgTps: m.speedTokens > 0 && m.speedMs > 0 ? Number((m.speedTokens / (m.speedMs / 1000)).toFixed(1)) : null,
          costUsd: m.costUsd
        };
      }).sort((a, b) => b.uncachedTokens - a.uncachedTokens || b.requests - a.requests);
      const daily = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
      return { rangeDays: days, conversationCount, totalRequests, uncachedTokens, totalTokens, inputTokens, cacheReadTokens, cacheWriteTokens, outputTokens, cacheHitRate, avgTps, totalCostUsd, cacheDropCount, models, daily, hourly: hourly || undefined, updatedAt: nowMs };
    }

    return { session: readUsage, global: readGlobalUsage };
    }

    function serve(create) {
      const { parentPort } = require('node:worker_threads');
      const readers = create(require);
      parentPort.on('message', ({ key, kind, arg }) => {
        let value = null;
        try { value = readers[kind](arg); } catch (_) {}
        parentPort.postMessage({ key, value });
      });
    }

    // A single lazy worker retains both SQLite caches across polls. No chat
    // content or renderer input is interpolated into its executable source.
    let worker = null;
    let fallback = null;
    const pending = new Map();
    function useFallback() {
      if (fallback) return;
      fallback = createReaders(require);
      if (worker) worker.terminate();
      worker = null;
      for (const { kind, arg, resolve } of pending.values()) {
        try { resolve(fallback[kind](arg)); } catch (_) { resolve(null); }
      }
      pending.clear();
    }
    function request(kind, arg) {
      if (!worker && !fallback) {
        try {
          const { Worker } = require('node:worker_threads');
          worker = new Worker('(' + serve.toString() + ')(' + createReaders.toString() + ')', {
            eval: true, execArgv: [], name: 'gravmate-usage'
          });
          worker.on('message', ({ key, value }) => {
            const job = pending.get(key);
            if (!job) return;
            pending.delete(key);
            job.resolve(value);
            if (!pending.size) worker.unref();
          });
          worker.once('error', useFallback);
          worker.once('exit', useFallback);
        } catch (_) { useFallback(); }
      }
      if (fallback) return fallback[kind](arg);
      const key = kind + ':' + arg;
      const existing = pending.get(key);
      if (existing) return existing.promise;
      let resolve;
      const promise = new Promise(done => { resolve = done; });
      pending.set(key, { kind, arg, resolve, promise });
      worker.ref();
      worker.postMessage({ key, kind, arg });
      return promise;
    }
    electronMod.ipcMain.handle('gravmate:get-session-usage', (_event, conversationId) =>
      typeof conversationId === 'string' ? request('session', conversationId) : null);
    electronMod.ipcMain.handle('gravmate:get-global-usage', (_event, rangeDays) =>
      request('global', Number(rangeDays)));
  } catch (_) {}
})();
/* gravmate:usage-ipc:end */
`;
}
