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
  resentTokens?: number;
  estimatedCostUsd: number;
}

export interface ThroughputSummary {
  responseTps?: number;
  turnCalls?: number;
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

export interface GlobalUsageDayBucket {
  date: string;
  requests: number;
  uncachedTokens: number;
  totalTokens: number;
  costUsd: number;
}

export interface GlobalUsageHourBucket {
  hour: number;
  requests: number;
  uncachedTokens: number;
  totalTokens: number;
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
  daily?: GlobalUsageDayBucket[];
  hourly?: GlobalUsageHourBucket[];
  updatedAt: number;
}

export function formatTokenCount(tokens: number): string {
  const safe = Math.max(0, Math.round(tokens));
  if (safe >= 1_000_000) {
    const m = safe / 1_000_000;
    return `${Number(m.toFixed(m >= 10 ? 0 : 1))}M`;
  }
  if (safe >= 1_000) {
    const k = safe / 1_000;
    return `${Number(k.toFixed(k >= 100 ? 0 : 1))}k`;
  }
  return String(safe);
}

export function formatUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '$0.00';
  if (usd < 0.001) return '<$0.001';
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  if (usd < 1) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}
