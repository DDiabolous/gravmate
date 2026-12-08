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

  closest(_selector: string): Element | null {
    return null;
  }

  matches(_selector: string): boolean {
    return false;
  }

  getAttribute(_name: string): string | null {
    return null;
  }

  setAttribute(_name: string, _value: string): void {}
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
    createTreeWalker(root: FakeElement) {
      const list: FakeNode[] = [];
      const collect = (el: FakeElement) => {
        for (const child of el.childNodes) {
          if (child.nodeType === 1 || child.nodeType === 3) {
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
});
