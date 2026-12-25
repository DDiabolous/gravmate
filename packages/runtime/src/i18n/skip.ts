const SKIP_TAG_NAMES = new Set([
  'HEAD',
  'TITLE',
  'META',
  'LINK',
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'CODE',
  'PRE',
  'KBD',
  'SAMP',
  'VAR',
  'SVG',
  'MATH',
  'CANVAS',
  'IFRAME',
]);

const SKIP_SELECTOR = [
  'code',
  'pre',
  '[contenteditable="true"]',
  '[data-ha-ignore="true"]',
  '[data-testid="user-message-content"]',
  '.monaco-editor',
  '.cm-editor',
  '.xterm',
].join(',');

// Antigravity renders toast titles/descriptions and ask_question options/summaries
// inside `[data-markdown-root]` while keeping action buttons (e.g. "Undo") outside
// it. Allow translating UI strings when `[data-markdown-root]` is nested inside
// these specific containers while still skipping ordinary chat markdown replies.
const MARKDOWN_TRANSLATABLE_CONTAINER_SELECTOR = [
  '[role="status"]',
  '[role="alert"]',
  '[data-sonner-toast]',
  '[data-toast-root]',
  '[data-toast-title]',
  '[data-toast-description]',
  '[data-base-ui-toast]',
  '[data-testid*="toast"]',
  '[data-testid="ask-question-option-text"]',
  '[data-testid="ask-question-option-hover-card"]',
  '[data-testid="ask-question-entry-readonly"]',
].join(',');

const URL_OR_PATH_RE = /^(https?:\/\/|file:\/\/|\/[\w.-]+\/|~\/|\.{1,2}\/|[a-zA-Z]:\\)/;
const CODE_LIKE_RE = /^[\w$]+\([\s\S]*\)$|^[a-z]+_[a-z0-9_]+$|^--[a-z0-9-]+$/i;
const HAS_ASCII_LETTER_RE = /[A-Za-z]/;
// Treat any supported target script as "already localized": Simplified/Traditional
// Han, Japanese kana, and Hangul. Han coverage includes the CJK Extension A block
// used by some traditional characters.
const HAS_TARGET_SCRIPT_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

const MODEL_MENU_SCOPE_SELECTOR = [
  '[data-model-label]',
  '[data-testid^="model-selector-"]',
  '[data-testid="sidecar-model-option"]',
  '[id^="orchestrator-picker-"]',
].join(',');
const ONBOARDING_DATA_NOTICE_SELECTOR =
  'span:has(> a[href="https://antigravity.google/terms"]):has(> a[href="https://policies.google.com/privacy"])';

export function resolveElementScope(el: Element | null): string | undefined {
  if (!el) return undefined;
  if (el.closest(MODEL_MENU_SCOPE_SELECTOR)) return 'model-selector';
  if (el.matches(ONBOARDING_DATA_NOTICE_SELECTOR)) return 'onboarding-data-notice';
  return undefined;
}

export function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  if (SKIP_TAG_NAMES.has(el.tagName)) return true;
  if (el.closest(SKIP_SELECTOR)) return true;
  const mdRoot = el.closest('[data-markdown-root]');
  if (mdRoot && !mdRoot.closest(MARKDOWN_TRANSLATABLE_CONTAINER_SELECTOR)) return true;
  return false;
}

export function shouldSkipText(raw: string, maxLength = 140): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  // Skip long paragraphs (likely chat body or documentation)
  if (trimmed.length > maxLength) return true;
  // Already localized in any supported target script -> never re-translate.
  if (HAS_TARGET_SCRIPT_RE.test(trimmed)) return true;
  // English UI labels must contain at least one ASCII letter. Pure CJK/Hangul text
  // is handled above; other scripts (e.g. symbols-only) stay noise.
  if (!HAS_ASCII_LETTER_RE.test(trimmed)) return true;
  // Skip URLs, file paths, CLI flags, snake_case identifiers, function calls
  if (URL_OR_PATH_RE.test(trimmed)) return true;
  if (CODE_LIKE_RE.test(trimmed)) return true;
  return false;
}
