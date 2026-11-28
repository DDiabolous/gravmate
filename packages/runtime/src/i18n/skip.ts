const SKIP_TAG_NAMES = new Set([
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
  '[data-markdown-root]',
  '[data-testid="user-message-content"]',
  '.monaco-editor',
  '.cm-editor',
  '.xterm',
].join(',');

const CONVERSATION_ROW = '[data-testid^="conversation-row-"][data-cascade-id]';
const PROJECT_TRIGGER = '[data-testid="project-selector-trigger"]';
const MODEL_LABEL_SELECTOR = [
  '[data-testid="model-selector-trigger"] > span.text-ellipsis',
  '[data-testid="model-selector-effort-group"]',
  '[data-testid="model-selector-effort-group"] + span',
  '[data-testid="model-selector-effort-option"]',
  '[data-testid="model-selector-orchestrator-model"]',
  '[data-testid="orchestrator-picker-effort"]',
  '[id^="orchestrator-picker-value-"]',
  '[data-testid="sidecar-model-option"]',
].join(',');

const SCAN_DATA_TEXT_SELECTOR = [
  '[data-line-tokens]',
  '[data-testid="trigger-cel-tokens"]',
  `${PROJECT_TRIGGER} .truncate`,
  `${CONVERSATION_ROW} .truncate.inline-block`,
  '[data-testid="breadcrumb-segment"]',
  '[data-testid="file-tree-node-icon"] + div',
  'nav[aria-label="File path breadcrumbs"] [data-uri]',
  'nav[aria-label="文件路径导航"] [data-uri]',
  '[data-testid="changed-file-row"] .truncate',
  '[data-testid="file-title-name"]',
  '[data-testid="conversation-navigator-group-card-header"] [data-titled="true"]',
  '[data-testid="conversation-navigator-card"] .line-clamp-3',
  '[data-testid="permissions-selector-trigger"] > span',
  MODEL_LABEL_SELECTOR,
].join(',');

const SCAN_NAME_ARIA_SELECTOR = [
  `${CONVERSATION_ROW} > a`,
  PROJECT_TRIGGER,
  '[data-testid="breadcrumb-segment"]',
].join(',');

const URL_OR_PATH_RE = /^(https?:\/\/|file:\/\/|\/[\w.-]+\/|~\/|\.{1,2}\/|[a-zA-Z]:\\)/;
const CODE_LIKE_RE = /^[\w$]+\([\s\S]*\)$|^[a-z]+_[a-z0-9_]+$|^--[a-z0-9-]+$/i;
const STANDALONE_PATH_RE = /^(?:[\w./~@-]+\/)+[\w.@-]+$|^\.[\w.-]+$|^\S+\.[a-z][\w-]{0,15}$/i;
const IDENTIFIER_RE = /^(?:[$_][a-z\d_$]+|[a-z\d]+(?:-[a-z\d]+)+)$/i;
const MIXED_CASE_IDENTIFIER_RE = /^(?=[a-zA-Z\d]*[a-z\d][A-Z])[a-zA-Z][a-zA-Z\d]*$/;
const CSS_VALUE_RE = /^#[\da-f]{3,8}$|^-?\d+(?:\.\d+)?(?:px|rem|em|vh|vw|vmin|vmax|ch|pt|ms)$/i;
const CODE_FRAGMENT_RE = /^(?:[:.#][\w-]+(?:[\s,\[.:#]|$)|(?:(?:const|let|var)\s+)?[\w$]+\s*=(?!=))/;
const GEMINI_MODEL_NAME_RE = /^Gemini \d+(?:\.\d+)?(?: [A-Z][A-Za-z\d-]*){1,4}$/;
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

export function resolveElementScope(el: Element | null): string | undefined {
  if (!el) return undefined;
  if (el.closest(MODEL_MENU_SCOPE_SELECTOR)) return 'model-selector';
  return undefined;
}

export function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  if (SKIP_TAG_NAMES.has(el.tagName)) return true;
  if (el.closest(SKIP_SELECTOR)) return true;
  return false;
}

function isProjectName(el: Element | null, value: string): boolean {
  const project = el?.closest('[data-project-label], [data-project-name]');
  const name = value.trim();
  return name === project?.getAttribute('data-project-label') ||
    name === project?.getAttribute('data-project-name');
}

function isPickerName(el: Element | null, value: string): boolean {
  const label = value.trim();
  return label === el?.closest('[data-model-label]')?.getAttribute('data-model-label') ||
    (label === 'Turbo' && Boolean(el?.closest('[data-testid^="permissions-preset-option-"]')));
}

export function shouldSkipCollectedText(el: Element | null, value: string): boolean {
  return Boolean(el?.closest(SCAN_DATA_TEXT_SELECTOR)) || isProjectName(el, value) || isPickerName(el, value);
}

export function shouldSkipCollectedAttribute(el: Element, attr: string, value: string, displayed = value): boolean {
  if (attr === 'aria-label' && el.matches(SCAN_NAME_ARIA_SELECTOR)) return true;
  if (isProjectName(el, value) || isPickerName(el, value)) return true;
  if (!el.closest(SCAN_DATA_TEXT_SELECTOR)) return false;

  const text = el.textContent?.trim();
  return value.trim() === text || displayed.trim() === text;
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

export function isCollectableCandidate(raw: string, maxLength = 80): boolean {
  const trimmed = raw.trim();
  if (shouldSkipText(trimmed, maxLength)) return false;
  if (STANDALONE_PATH_RE.test(trimmed) || IDENTIFIER_RE.test(trimmed) ||
    MIXED_CASE_IDENTIFIER_RE.test(trimmed) || CSS_VALUE_RE.test(trimmed) ||
    CODE_FRAGMENT_RE.test(trimmed) || GEMINI_MODEL_NAME_RE.test(trimmed)) return false;
  // Skip single-character or mostly-symbol strings
  const letters = trimmed.match(/[A-Za-z]/g)?.length ?? 0;
  if (letters < 2) return false;
  // Skip email addresses
  if (trimmed.includes('@') && !trimmed.includes(' ')) return false;
  return true;
}
