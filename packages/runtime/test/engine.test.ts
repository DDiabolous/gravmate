import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { I18nEngine } from '../src/i18n/engine.ts';
import { TextMatcher } from '../src/i18n/matcher.ts';
import { zhCN } from '../src/locales/zh-CN/index.ts';
import { applyDynamicLocaleBundle, getLocaleBundle } from '../src/locales/index.ts';

// Minimal DOM stub to test composite text nodes & standalone-word guard in Node
class FakeNode {
  readonly nodeType: number;
  parentElement: FakeElement | null = null;
  nextSibling: FakeNode | null = null;
  isConnected = true;

  constructor(nodeType: number) {
    this.nodeType = nodeType;
  }
}

class FakeText extends FakeNode {
  nodeValue: string;
  constructor(value: string) {
    super(3);
    this.nodeValue = value;
  }
  get data(): string {
    return this.nodeValue;
  }
}

class FakeComment extends FakeNode {
  constructor() {
    super(8);
  }
}

class FakeElement extends FakeNode {
  readonly tagName: string;
  readonly childNodes: FakeNode[] = [];
  readonly attrs = new Map<string, string>();
  shadowRoot: FakeShadowRoot | null = null;

  constructor(tagName = 'DIV') {
    super(1);
    this.tagName = tagName;
  }

  get firstChild(): FakeNode | null {
    return this.childNodes[0] ?? null;
  }

  get textContent(): string {
    return this.childNodes
      .map((c) => (c instanceof FakeText ? c.nodeValue : c instanceof FakeElement ? c.textContent : ''))
      .join('');
  }

  append(...nodes: FakeNode[]): this {
    for (const node of nodes) {
      const prev = this.childNodes[this.childNodes.length - 1];
      if (prev) prev.nextSibling = node;
      node.parentElement = this;
      this.childNodes.push(node);
    }
    return this;
  }

  closest(selector: string): Element | null {
    let cur: FakeElement | null = this;
    while (cur) {
      if (cur.matches(selector)) return cur as unknown as Element;
      cur = cur.parentElement;
    }
    return null;
  }

  matches(selector: string): boolean {
    const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    for (const part of parts) {
      if (part === '[data-markdown-root]' && this.attrs.has('data-markdown-root')) return true;
      const eq = /^\[([^=\]]+)="([^"]*)"\]$/.exec(part);
      if (eq && this.attrs.get(eq[1]!) === eq[2]) return true;
      if (part.toUpperCase() === this.tagName) return true;
    }
    return false;
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }
}

class FakeShadowRoot extends FakeNode {
  readonly host: FakeElement;
  readonly childNodes: FakeNode[] = [];

  constructor(host: FakeElement) {
    super(11);
    this.host = host;
  }

  append(...nodes: FakeNode[]): this {
    for (const node of nodes) {
      const prev = this.childNodes[this.childNodes.length - 1];
      if (prev) prev.nextSibling = node;
      node.parentElement = null;
      this.childNodes.push(node);
    }
    return this;
  }
}

function installFakeDomGlobals() {
  const prev = {
    Node: (globalThis as Record<string, unknown>).Node,
    NodeFilter: (globalThis as Record<string, unknown>).NodeFilter,
    document: (globalThis as Record<string, unknown>).document,
  };

  (globalThis as Record<string, unknown>).Node = {
    ELEMENT_NODE: 1,
    TEXT_NODE: 3,
    COMMENT_NODE: 8,
    DOCUMENT_FRAGMENT_NODE: 11,
  };
  (globalThis as Record<string, unknown>).NodeFilter = {
    SHOW_ELEMENT: 1,
    SHOW_TEXT: 4,
    FILTER_ACCEPT: 1,
    FILTER_REJECT: 2,
  };
  (globalThis as Record<string, unknown>).document = {
    createTreeWalker(
      root: FakeElement | FakeShadowRoot,
      _whatToShow?: number,
      filter?: { acceptNode: (node: FakeNode) => number },
    ) {
      const list: FakeNode[] = [];
      const collect = (el: FakeElement | FakeShadowRoot) => {
        for (const child of el.childNodes) {
          if (child.nodeType === 1 || child.nodeType === 3) {
            if (filter && filter.acceptNode(child) === 2) continue;
            list.push(child);
            if (child instanceof FakeElement) collect(child);
          }
        }
      };
      collect(root);
      let idx = 0;
      return {
        nextNode() {
          return list[idx++] ?? null;
        },
      };
    },
  };

  return () => {
    (globalThis as Record<string, unknown>).Node = prev.Node;
    (globalThis as Record<string, unknown>).NodeFilter = prev.NodeFilter;
    (globalThis as Record<string, unknown>).document = prev.document;
  };
}

describe('I18nEngine composite text & standalone guard', () => {
  it('translates execution errors and preserves the full ID across text nodes', () => {
    const cleanup = installFakeDomGlobals();
    try {
      const message = 'Agent execution terminated due to error.';
      const id = 'A1234567-1234-4abc-8def-123456789abc-2934';
      const title = new FakeElement('BUTTON').append(new FakeText('Error'), new FakeText(` ${message}`));
      const detail = new FakeElement('DIV').append(new FakeText(message));
      const reference = new FakeElement('DIV').append(new FakeText('Error ID: '), new FakeText(id));
      const separateReference = new FakeElement('DIV').append(
        new FakeElement('SPAN').append(new FakeText('Error ID:')),
        new FakeElement('SPAN').append(new FakeText(` ${id}`)),
      );
      const root = new FakeElement('DIV').append(title, detail, reference, separateReference);
      const engine = new I18nEngine(new TextMatcher(zhCN));
      engine.rescan(root as unknown as Node);

      assert.equal(title.textContent, '错误：智能体执行出错，已停止。');
      assert.equal(detail.textContent, '智能体执行出错，已停止。');
      assert.equal(reference.textContent, `错误 ID：${id}`);
      assert.equal(separateReference.textContent, `错误 ID： ${id}`);
    } finally {
      cleanup();
    }
  });

  it('translates React-split "No automations yet" as a whole sentence and restores cleanly', () => {
    const cleanup = installFakeDomGlobals();
    try {
      const root = new FakeElement('DIV');
      const heading = new FakeElement('DIV').append(
        new FakeText('No'),
        new FakeComment(),
        new FakeText(' '),
        new FakeText('automations'),
        new FakeComment(),
        new FakeText(' yet'),
      );
      root.append(heading);

      const engine = new I18nEngine(new TextMatcher(zhCN));
      engine.rescan(root as unknown as Node);
      assert.equal(heading.textContent, '暂无自动化任务');

      // Disabling restores every original text node verbatim
      engine.setEnabled(false);
      assert.equal(heading.textContent, 'No automations yet');
    } finally {
      cleanup();
    }
  });

  it('guards standalone words like "No" inside untranslated sentences while translating standalone buttons', () => {
    const cleanup = installFakeDomGlobals();
    try {
      const root = new FakeElement('DIV');
      const unknownSentence = new FakeElement('DIV').append(
        new FakeText('No'),
        new FakeText(' custom widgets yet'),
      );
      const noButton = new FakeElement('BUTTON').append(new FakeText('No'));
      root.append(unknownSentence, noButton);

      const engine = new I18nEngine(new TextMatcher(zhCN));
      engine.rescan(root as unknown as Node);

      assert.equal(unknownSentence.textContent, 'No custom widgets yet');
      assert.equal(noButton.textContent, '否');
    } finally {
      cleanup();
    }
  });

  it('hot-reloads updated locale entries via updateBundle and applyDynamicLocaleBundle', () => {
    const cleanup = installFakeDomGlobals();
    try {
      const root = new FakeElement('DIV');
      const label = new FakeElement('SPAN').append(new FakeText('Brand New Remote Label'));
      root.append(label);

      const engine = new I18nEngine(new TextMatcher(zhCN));
      engine.rescan(root as unknown as Node);
      assert.equal(label.textContent, 'Brand New Remote Label');

      const merged = applyDynamicLocaleBundle('zh-CN', {
        locale: 'zh-CN',
        exact: { 'Brand New Remote Label': '全新远程词条' },
        patterns: [],
      });
      assert.ok(merged);
      engine.updateBundle(merged);

      assert.equal(label.textContent, '全新远程词条');
      assert.equal(getLocaleBundle('zh-CN')?.exact['Brand New Remote Label'], '全新远程词条');
    } finally {
      cleanup();
    }
  });

  it('translates per-character shimmer span animations like "Working" and restores cleanly', () => {
    const cleanup = installFakeDomGlobals();
    try {
      const root = new FakeElement('DIV');
      const shimmer = new FakeElement('DIV');
      for (const ch of 'Working') {
        shimmer.append(new FakeElement('SPAN').append(new FakeText(ch)));
      }
      root.append(shimmer);

      const engine = new I18nEngine(new TextMatcher(zhCN));
      engine.rescan(root as unknown as Node);
      assert.equal(shimmer.textContent, '处理中');

      engine.setEnabled(false);
      assert.equal(shimmer.textContent, 'Working');
    } finally {
      cleanup();
    }
  });

  it('translates archived-conversation toasts mounted outside body or inside open shadow roots while skipping head', () => {
    const cleanup = installFakeDomGlobals();
    try {
      const html = new FakeElement('HTML');
      const head = new FakeElement('HEAD').append(
        new FakeElement('TITLE').append(new FakeText('Conversation Archived')),
      );
      const body = new FakeElement('BODY');

      const portalToast = new FakeElement('DIV');
      const portalTitle = new FakeElement('DIV').append(new FakeText('Conversation Archived'));
      const portalBody = new FakeElement('DIV').append(
        new FakeText('View archived in the sidebar ('),
        new FakeElement('SVG'),
        new FakeText(' Customize Sidebar).'),
      );
      const portalUndo = new FakeElement('BUTTON').append(new FakeText('Undo'));
      portalToast.append(portalTitle, portalBody, portalUndo);

      const shadowHost = new FakeElement('DIV');
      const shadowRoot = new FakeShadowRoot(shadowHost);
      const shadowTitle = new FakeElement('DIV').append(new FakeText('Conversation Archived'));
      const shadowUndo = new FakeElement('BUTTON').append(new FakeText('Undo'));
      shadowRoot.append(shadowTitle, shadowUndo);
      shadowHost.shadowRoot = shadowRoot;
      body.append(shadowHost);

      html.append(head, body, portalToast);

      const engine = new I18nEngine(new TextMatcher(zhCN));
      engine.rescan(html as unknown as Node);

      assert.equal(head.textContent, 'Conversation Archived');
      assert.equal(portalTitle.textContent, '会话已归档');
      assert.equal(portalBody.textContent, '在侧边栏中查看已归档会话（ 自定义侧边栏）。');
      assert.equal(portalUndo.textContent, '撤销');
      assert.equal(shadowTitle.textContent, '会话已归档');
      assert.equal(shadowUndo.textContent, '撤销');

      engine.setEnabled(false);
      assert.equal(portalTitle.textContent, 'Conversation Archived');
      assert.equal(portalBody.textContent, 'View archived in the sidebar ( Customize Sidebar).');
      assert.equal(portalUndo.textContent, 'Undo');
      assert.equal(shadowTitle.textContent, 'Conversation Archived');
      assert.equal(shadowUndo.textContent, 'Undo');
    } finally {
      cleanup();
    }
  });

  it('translates [data-markdown-root] inside toasts while still skipping chat markdown replies', () => {
    const cleanup = installFakeDomGlobals();
    try {
      const root = new FakeElement('DIV');

      const toast = new FakeElement('DIV');
      toast.setAttribute('role', 'status');
      const toastTitleMd = new FakeElement('DIV');
      toastTitleMd.setAttribute('data-markdown-root', '');
      toastTitleMd.append(new FakeText('Project deleted'));
      const toastDescMd = new FakeElement('DIV');
      toastDescMd.setAttribute('data-markdown-root', '');
      toastDescMd.append(new FakeText('Conversation Archived'));
      toast.append(toastTitleMd, toastDescMd);

      const chatMd = new FakeElement('DIV');
      chatMd.setAttribute('data-markdown-root', '');
      chatMd.append(new FakeText('Conversation Archived'));

      root.append(toast, chatMd);

      const engine = new I18nEngine(new TextMatcher(zhCN));
      engine.rescan(root as unknown as Node);

      assert.equal(toastTitleMd.textContent, '项目已删除');
      assert.equal(toastDescMd.textContent, '会话已归档');
      assert.equal(chatMd.textContent, 'Conversation Archived');
    } finally {
      cleanup();
    }
  });

  it('translates (Recommended) inside ask_question markdown containers while skipping chat replies', () => {
    const cleanup = installFakeDomGlobals();
    try {
      const root = new FakeElement('DIV');

      const readonlyCard = new FakeElement('DIV');
      readonlyCard.setAttribute('data-testid', 'ask-question-entry-readonly');
      const readonlyMd = new FakeElement('DIV');
      readonlyMd.setAttribute('data-markdown-root', '');
      readonlyMd.append(new FakeText('(Recommended) 跟随官方语言 + 保留补译'));
      readonlyCard.append(readonlyMd);

      const optionWrap = new FakeElement('DIV');
      optionWrap.setAttribute('data-testid', 'ask-question-option-text');
      const optionMd = new FakeElement('DIV');
      optionMd.setAttribute('data-markdown-root', '');
      optionMd.append(new FakeText('(Recommended) Keep current behavior'));
      optionWrap.append(optionMd);

      const hoverCard = new FakeElement('DIV');
      hoverCard.setAttribute('data-testid', 'ask-question-option-hover-card');
      const hoverMd = new FakeElement('DIV');
      hoverMd.setAttribute('data-markdown-root', '');
      hoverMd.append(new FakeText('(Recommended) Use default option'));
      hoverCard.append(hoverMd);

      const chatMd = new FakeElement('DIV');
      chatMd.setAttribute('data-markdown-root', '');
      chatMd.append(new FakeText('(Recommended) Keep current behavior'));

      root.append(readonlyCard, optionWrap, hoverCard, chatMd);

      const engine = new I18nEngine(new TextMatcher(zhCN));
      engine.rescan(root as unknown as Node);

      assert.equal(readonlyMd.textContent, '（推荐）跟随官方语言 + 保留补译');
      assert.equal(optionMd.textContent, '（推荐）Keep current behavior');
      assert.equal(hoverMd.textContent, '（推荐）Use default option');
      assert.equal(chatMd.textContent, '(Recommended) Keep current behavior');
    } finally {
      cleanup();
    }
  });
});
