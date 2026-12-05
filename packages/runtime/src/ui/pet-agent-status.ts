import { LOCALE_BUNDLES } from '../locales/index.ts';

export type PetAgentActivityCategory =
  | 'thinking'
  | 'reading'
  | 'searching'
  | 'editing'
  | 'running'
  | 'browsing'
  | 'delegating'
  | 'waiting'
  | 'working';

export type PetAgentEndCategory = 'cancelled' | 'error';

const CATEGORY_EXACT_LABELS: Record<PetAgentActivityCategory, readonly string[]> = {
  thinking: ['Thinking', 'Thinking...'],
  reading: ['Viewing', 'Viewing Diff', 'Reading', 'Analyzing', 'Inspecting', 'Checking'],
  searching: ['Searching', 'Listing', 'Researching'],
  editing: ['Editing', 'Writing', 'Creating', 'Deleting', 'Updating'],
  running: ['Running', 'Connecting to terminal...'],
  browsing: ['Browser actions', 'Browser Subagent'],
  delegating: ['Subagents', 'Toggle Swarm'],
  waiting: ['Allow', 'Allow once', 'Approve', 'Proceed'],
  working: ['Working', 'Processing', 'Agent working'],
};

const exactLookup = new Map<string, PetAgentActivityCategory>();
for (const [category, labels] of Object.entries(CATEGORY_EXACT_LABELS) as Array<
  [PetAgentActivityCategory, readonly string[]]
>) {
  for (const label of labels) {
    exactLookup.set(label.toLowerCase(), category);
  }
  for (const { exact } of Object.values(LOCALE_BUNDLES)) {
    for (const label of labels) {
      if (exact[label]) {
        exactLookup.set(exact[label].toLowerCase(), category);
      }
    }
  }
}

const END_EXACT_LABELS: Record<PetAgentEndCategory, readonly string[]> = {
  cancelled: ['User cancelled agent execution.'],
  error: [
    'Agent execution terminated due to error.',
    'Agent terminated due to error',
    'Error Agent execution terminated due to error.',
  ],
};

const endExactLookup = new Map<string, PetAgentEndCategory>();
for (const [category, labels] of Object.entries(END_EXACT_LABELS) as Array<
  [PetAgentEndCategory, readonly string[]]
>) {
  for (const label of labels) {
    endExactLookup.set(label.toLowerCase(), category);
  }
  for (const { exact } of Object.values(LOCALE_BUNDLES)) {
    for (const label of labels) {
      if (exact[label]) {
        endExactLookup.set(exact[label].toLowerCase(), category);
      }
    }
  }
}

const PREFIX_RULES: ReadonlyArray<{ category: PetAgentActivityCategory; re: RegExp }> = [
  {
    category: 'thinking',
    re: /^(?:(?:thinking|still thinking)(?=$|[\s,:：·.…])|思考中|正在思考|考え中|생각 중)/i,
  },
  {
    category: 'browsing',
    re: /^(?:(?:browsing|browser\s+action|browser\s+subagent)(?=$|[\s:：·.…])|浏览器操作|瀏覽器操作|正在操作浏览器|ブラウザ操作|브라우저 작업)/i,
  },
  {
    category: 'delegating',
    re: /^(?:(?:delegating|spawning\s+subagent|subagent|swarm)(?=$|[\s:：·.…])|子智能体|子代理|群组协作|サブエージェント|서브에이전트)/i,
  },
  {
    category: 'running',
    re: /^(?:(?:running|executing|connecting to terminal)(?=$|[\s:：·.…])|正在[运運]行|正在[执執]行|正在连接终端|実行中|실행 중)/i,
  },
  {
    category: 'editing',
    re: /^(?:(?:editing|writing|creating|deleting|updating)(?=$|[\s:：·.…])|[编編][辑輯]中|正在(?:[编編][辑輯]|[写寫]入|[创創]建|[删刪]除|更新)|編集中|作成中|削除中|편집 중|작성 중)/i,
  },
  {
    category: 'searching',
    re: /^(?:(?:searching|listing|researching)(?=$|[\s:：·.…])|正在(?:搜[索尋]|列出|研究|查找)|検索中|검색 중)/i,
  },
  {
    category: 'reading',
    re: /^(?:(?:viewing|inspecting|checking|reading|analyzing)(?=$|[\s:：·.…])|(?:查看中?|檢視中?)(?=$|[\s:：·.…])|正在(?:查看|檢視|[读讀]取|[检檢]查|分析)|確認中|分析中|확인 중|분석 중)/i,
  },
  {
    category: 'working',
    re: /^(?:(?:working|processing|agent working)(?=$|[\s:：·.…])|[处處]理中|智能体正在处理|処理中|처리 중)/i,
  },
];

const CANCEL_RE = /^(?:user cancelled|cancelled|已取消[执執]行|已取消|キャンセルされました|취소됨)/i;
const ERROR_RE = /^(?:agent (?:execution )?terminated due to error|error[：:\s]+agent|智能[体體](?:因出[错錯]而停止|[执執]行出[错錯])|[错錯][误誤][：:\s]+智能[体體]|エラー(?:が発生したため|により).*?(?:停止|終了)|오류(?:가 발생하여|로 인해).*?(?:중단|종료|중지))/i;

const ERROR_BANNER_BUTTON_LABELS = new Set<string>(['copy debug info']);
for (const { exact } of Object.values(LOCALE_BUNDLES)) {
  const localized = exact['Copy debug info'];
  if (localized) {
    ERROR_BANNER_BUTTON_LABELS.add(localized.toLowerCase());
  }
}

export function isPetErrorBannerButton(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  return normalized.length > 0 && ERROR_BANNER_BUTTON_LABELS.has(normalized);
}

export function classifyPetAgentCategory(text: string): PetAgentActivityCategory | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;
  const exact = exactLookup.get(normalized);
  if (exact) return exact;
  for (const rule of PREFIX_RULES) {
    if (rule.re.test(normalized)) return rule.category;
  }
  return null;
}

export function classifyPetEndCategory(text: string): PetAgentEndCategory | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;
  const exact = endExactLookup.get(normalized);
  if (exact) return exact;
  if (CANCEL_RE.test(normalized)) return 'cancelled';
  if (ERROR_RE.test(normalized)) return 'error';
  return null;
}

export function classifyPetAgentStatus(text: string): 'work' | 'think' | null {
  const cat = classifyPetAgentCategory(text);
  if (!cat || cat === 'waiting') return null;
  return cat === 'thinking' ? 'think' : 'work';
}

export type PetBusyTransition =
  | { kind: 'busy'; switched: boolean; newlyBusy: boolean; startedAt: number }
  | { kind: 'idle'; switched: boolean }
  | { kind: 'completed'; durationSec: number };

const BUSY_STALE_TTL_MS = 6 * 60 * 60 * 1000;

/**
 * Tracks per-conversation busy state so switching from a busy conversation
 * to an idle one silently syncs the pet instead of falsely triggering a
 * completion celebration, while preserving elapsed time when returning to
 * a still-running conversation.
 */
export class PetConversationBusyTracker {
  private activeConversationId: string | null = null;
  private wasBusy = false;
  private readonly busyStartedAtByConv = new Map<string, number>();

  update(conversationId: string, busy: boolean, now: number): PetBusyTransition {
    const isInitial = this.activeConversationId === null;
    const switched = !isInitial && conversationId !== this.activeConversationId;

    if (isInitial || switched) {
      this.activeConversationId = conversationId;
      this.pruneStale(now);
      if (busy) {
        const existingStart = this.busyStartedAtByConv.get(conversationId);
        const startedAt = existingStart ?? now;
        if (existingStart === undefined) {
          this.busyStartedAtByConv.set(conversationId, startedAt);
        }
        this.wasBusy = true;
        return { kind: 'busy', switched, newlyBusy: true, startedAt };
      }
      this.busyStartedAtByConv.delete(conversationId);
      this.wasBusy = false;
      return { kind: 'idle', switched };
    }

    if (busy) {
      const existingStart = this.busyStartedAtByConv.get(conversationId);
      const startedAt = existingStart ?? now;
      if (existingStart === undefined) {
        this.busyStartedAtByConv.set(conversationId, startedAt);
      }
      const newlyBusy = !this.wasBusy;
      this.wasBusy = true;
      return { kind: 'busy', switched: false, newlyBusy, startedAt };
    }

    if (this.wasBusy) {
      this.wasBusy = false;
      const startedAt = this.busyStartedAtByConv.get(conversationId) ?? now;
      this.busyStartedAtByConv.delete(conversationId);
      return {
        kind: 'completed',
        durationSec: Math.max(1, Math.round((now - startedAt) / 1000)),
      };
    }

    return { kind: 'idle', switched: false };
  }

  reset(): void {
    this.activeConversationId = null;
    this.wasBusy = false;
    this.busyStartedAtByConv.clear();
  }

  private pruneStale(now: number): void {
    for (const [id, startedAt] of this.busyStartedAtByConv) {
      if (now - startedAt > BUSY_STALE_TTL_MS) {
        this.busyStartedAtByConv.delete(id);
      }
    }
  }
}
