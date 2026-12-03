import { getLocaleBundle } from '../locales/index.ts';
import type { RuntimeConfig } from '../types.ts';

const THEME_LABELS = ['Theme', '主题', 'Color Mode', '颜色模式', '顏色模式', 'カラーモード', '색상 모드'];
const CONTRAST_LABELS = ['Contrast', '对比度'];
const FONT_LABELS = ['Font', '字体'];

/** Extend a set of known anchor texts with the active locale's dictionary translations. */
function withLocaleAnchors(config: RuntimeConfig, keys: readonly string[]): Set<string> {
  const texts = new Set(keys);
  const bundle = getLocaleBundle(config.locale);
  if (bundle) {
    for (const key of keys) {
      const translated = bundle.exact[key];
      if (translated) texts.add(translated);
    }
  }
  return texts;
}

export function getDropdownTextStyle(trigger: HTMLElement): CSSStyleDeclaration {
  const walker = document.createTreeWalker(trigger, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const element = text.parentElement;
    if (!text.textContent?.trim() || !element || element.closest('svg, [hidden], [aria-hidden="true"]')) continue;
    if (element.checkVisibility({ visibilityProperty: true })) return getComputedStyle(element);
  }
  return getComputedStyle(trigger);
}

export interface NativeDropdown {
  row: HTMLElement;
  label: HTMLElement;
  trigger: HTMLElement;
}

interface AppearanceCardTarget {
  card: HTMLElement;
  firstRow: HTMLElement;
  heading: HTMLElement;
  nativeDropdown: NativeDropdown;
}

function findPrecedingSettingsHeading(
  start: HTMLElement,
  titles: Set<string>,
  appearanceCard: HTMLElement,
): { heading: HTMLElement; followingBranch: HTMLElement } | null {
  const semanticHeading = 'h1, h2, h3, h4, h5, h6, [role="heading"]';
  const selector = `${semanticHeading}, div, span, p`;
  for (let branch = start; branch.parentElement && branch.parentElement !== document.body; branch = branch.parentElement) {
    const parent = branch.parentElement;
    if (!parent.contains(appearanceCard) || getComputedStyle(parent).display === 'contents') continue;
    // A horizontal layout is the settings shell, outside the scrollable content column.
    if (!isSettingsColumn(parent)) return null;
    for (let sibling = branch.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
      const candidates = [sibling, ...sibling.querySelectorAll(selector)];
      const matches = candidates.filter((element): element is HTMLElement =>
        element instanceof HTMLElement &&
        titles.has(element.textContent?.trim() ?? '') &&
        !element.closest('button, a, nav, [role="tab"], [role="button"], [hidden], [aria-hidden="true"], [data-ha-ignore]') &&
        element.checkVisibility({ visibilityProperty: true }),
      );
      const heading = matches.find((element) => element.matches(semanticHeading)) ?? matches[0];
      if (heading) return { heading, followingBranch: branch };
    }
  }
  return null;
}

export function isSettingsColumn(element: HTMLElement): boolean {
  const style = getComputedStyle(element);
  if (style.display === 'flex' || style.display === 'inline-flex') return style.flexDirection === 'column';
  if (style.display === 'grid' || style.display === 'inline-grid') {
    return style.gridAutoFlow === 'row' && /^\d+(?:\.\d+)?px$/.test(style.gridTemplateColumns);
  }
  return /^(block|flow-root|list-item)$/.test(style.display) && !(Number(style.columnCount) > 1);
}

export interface AppearancePlacement {
  anchor: HTMLElement | null;
  afterTarget: HTMLElement | null;
  conversationHeading: HTMLElement;
}

export function findAppearancePlacement(
  config: RuntimeConfig,
  { heading, card }: AppearanceCardTarget,
): AppearancePlacement | null {
  const conversation = findPrecedingSettingsHeading(
    heading,
    withLocaleAnchors(config, ['Chat', 'Conversation', 'Conversations', '对话', '会话']),
    card,
  );
  if (conversation) {
    return {
      anchor: conversation.followingBranch,
      afterTarget: null,
      conversationHeading: conversation.heading,
    };
  }

  // Keep the controls available in versions without the Conversation section.
  if (card.parentElement && isSettingsColumn(card.parentElement)) {
    return { anchor: null, afterTarget: card, conversationHeading: heading };
  }
  return null;
}

function findNativeDropdown(config: RuntimeConfig, card: HTMLElement): NativeDropdown | null {
  const fontLabels = withLocaleAnchors(config, FONT_LABELS);
  for (const child of Array.from(card.children)) {
    if (!(child instanceof HTMLElement)) continue;
    const label = Array.from(child.querySelectorAll<HTMLElement>('div, span, p, label')).find(
      (leaf) => leaf.childElementCount === 0 && fontLabels.has(leaf.textContent?.trim() ?? ''),
    );
    if (!label) continue;
    const trigger = child.querySelector<HTMLElement>('button, [role="combobox"]');
    if (trigger) return { row: child, label, trigger };
  }
  return null;
}

export function findAppearanceGroupCard(config: RuntimeConfig): AppearanceCardTarget | null {
  const themeLabels = withLocaleAnchors(config, THEME_LABELS);
  const contrastLabels = withLocaleAnchors(config, CONTRAST_LABELS);
  const appearanceTitles = withLocaleAnchors(config, ['Appearance', '外观']);
  const labelSelector = 'div, span, p, label';

  for (const label of document.querySelectorAll<HTMLElement>(labelSelector)) {
    if (label.childElementCount || !themeLabels.has(label.textContent?.trim() ?? '')) continue;
    if (!label.checkVisibility({ visibilityProperty: true })) continue;

    for (let row = label; row.parentElement && row.parentElement !== document.body; row = row.parentElement) {
      const card = row.parentElement;
      if (!isSettingsColumn(card)) continue;

      const contrastRow = Array.from(card.children).find((child) =>
        child !== row && Array.from(child.querySelectorAll(labelSelector)).some((leaf) =>
          leaf.childElementCount === 0 && contrastLabels.has(leaf.textContent?.trim() ?? ''),
        ),
      );
      if (!contrastRow) continue;
      const nativeDropdown = findNativeDropdown(config, card);
      if (!nativeDropdown || nativeDropdown.row === row || nativeDropdown.row === contrastRow) continue;

      const appearance = findPrecedingSettingsHeading(card, appearanceTitles, card);
      if (appearance) return { card, firstRow: row, heading: appearance.heading, nativeDropdown };
    }
  }
  return null;
}
