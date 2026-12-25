import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import vm from 'node:vm';
import { fetchMainWorldSnapshot, nativeAccount } from '../src/bridge/main-world.ts';
import { SettingsUsageInjector } from '../src/ui/settings-usage.ts';

describe('main-world quota bridge (Antigravity 2.39+)', () => {
  it('resolves core.cloudCodeService.retrieveUserQuotaSummary past forkConversation provider and passes boolean forceRefresh', async () => {
    const calls: unknown[] = [];
    let backend = 'old@example.com';
    const authCalls: string[] = [];
    const fiberChain = {
      tag: 10,
      memoizedProps: {
        // AgentService provider sits closer to the leaf and only exposes forkConversation
        value: {
          forkConversation: () => Promise.resolve({}),
          getUserStatus: async (opts: { forceRefresh: boolean }) => {
            assert.equal(opts.forceRefresh, true);
            return { userStatus: { email: backend } };
          },
        },
      },
      return: {
        tag: 10,
        memoizedProps: {
          // AgentManagerServicesContextProvider exposes core.cloudCodeService
          value: {
            core: {
              authService: {
                supportsUnifiedLogin: true,
                loginWithRedirect: async (options: { unified: boolean }) => {
                  assert.equal(options.unified, true);
                  authCalls.push('redirect');
                },
                checkCurrentAuthStatus: async () => authCalls.push('refresh'),
                logout: async () => authCalls.push('logout'),
                showLoginFlow: async () => authCalls.push('open'),
              },
              cloudCodeService: {
                retrieveUserQuotaSummary: async (forceRefresh: unknown) => {
                  calls.push(forceRefresh);
                  return {
                    response: {
                      groups: [
                        {
                          displayName: 'Gemini Models',
                          buckets: [
                            {
                              bucketId: 'gemini_5h',
                              displayName: '5h limit',
                              remaining: { case: 'remainingFraction', value: 0.82 },
                              resetTime: { seconds: 1800000000, nanos: 0 },
                              description: 'Resets in 3h',
                            },
                            {
                              bucketId: 'gemini_weekly',
                              displayName: 'Weekly limit',
                              remaining: { case: 'remainingFraction', value: 0.64 },
                              resetTime: { seconds: 1800500000, nanos: 0 },
                              description: 'Resets in 5d',
                            },
                          ],
                        },
                      ],
                    },
                  };
                },
              },
            },
          },
        },
        return: {
          tag: 10,
          memoizedProps: {
            value: {
              store: {
                getState: () => ({
                  userStatus: {
                    email: 'alice@example.com',
                    name: 'Alice',
                    profilePictureUrl: '',
                    userTier: { name: 'Google AI Pro', id: 'pro' },
                    cascadeModelConfigData: { clientModelConfigs: [] },
                  },
                }),
              },
            },
          },
          return: null,
        },
      },
    };

    const fakeEl: Record<string, unknown> = { __reactFiber$test: fiberChain };
    const sandboxWindow: Record<string, unknown> = {};
    const context = vm.createContext({
      window: sandboxWindow,
      document: {
        querySelector: (sel: string) => (sel === '[data-testid="settings-button"]' ? fakeEl : null),
        querySelectorAll: () => [],
      },
      MutationObserver: class {
        observe() {}
        disconnect() {}
      },
      Date,
      Promise,
      Object,
      Array,
      Number,
      String,
      Boolean,
      Math,
      RegExp,
      Set,
      Map,
      setTimeout,
      clearTimeout,
    });
    sandboxWindow.window = sandboxWindow;

    const prevExec = (globalThis as Record<string, unknown>).__GRAVMATE_EXEC_MAIN_WORLD__;
    (globalThis as Record<string, unknown>).__GRAVMATE_EXEC_MAIN_WORLD__ = async (code: string) =>
      vm.runInContext(code, context);

    try {
      const snap = await fetchMainWorldSnapshot(false, true);
      assert.ok(snap);
      assert.equal(snap.ready, true);
      assert.equal(snap.serviceReady, true);
      assert.equal(snap.user?.email, 'alice@example.com');
      assert.equal(snap.quotaGroups.length, 1);
      assert.equal(snap.quotaGroups[0]?.id, 'gemini');
      assert.equal(snap.quotaGroups[0]?.fiveHour?.pctLeft, 82);
      assert.equal(snap.quotaGroups[0]?.weekly?.pctLeft, 64);
      assert.deepEqual(calls, [false]);

      const forced = await fetchMainWorldSnapshot(true, true);
      assert.ok(forced);
      assert.deepEqual(calls, [false, true]);
      assert.equal(await nativeAccount('identity'), null);
      backend = 'Alice@example.com';
      assert.equal(await nativeAccount('identity'), 'alice@example.com');
      assert.deepEqual(authCalls, []);
      assert.equal(await nativeAccount('refresh'), 'alice@example.com');
      assert.deepEqual(authCalls, ['refresh']);
      assert.equal(await nativeAccount('login'), 'alice@example.com');
      assert.deepEqual(authCalls, ['refresh', 'redirect', 'refresh']);
    } finally {
      if (prevExec === undefined) {
        delete (globalThis as Record<string, unknown>).__GRAVMATE_EXEC_MAIN_WORLD__;
      } else {
        (globalThis as Record<string, unknown>).__GRAVMATE_EXEC_MAIN_WORLD__ = prevExec;
      }
    }
  });
});

describe('SettingsUsageInjector Models page layout pinning (Antigravity 2.39+)', () => {
  it('walks past single-child wrapper around models-quota-section to pin Usage Stats and Quota at top of content column', () => {
    class MockEl {
      tagName: string;
      id = '';
      attrs = new Map<string, string>();
      children: MockEl[] = [];
      parentElement: MockEl | null = null;
      textContentValue = '';
      rect = { width: 640, height: 400 };
      computedDisplay = 'flex';
      styleProps = new Map<string, string>();
      style = {
        setProperty: (k: string, v: string) => this.styleProps.set(k, v),
        removeProperty: (k: string) => this.styleProps.delete(k),
      };

      constructor(tagName = 'DIV', attrs?: Record<string, string>, text = '') {
        this.tagName = tagName.toUpperCase();
        if (attrs) {
          for (const [k, v] of Object.entries(attrs)) {
            if (k === 'id') this.id = v;
            this.attrs.set(k, v);
          }
        }
        this.textContentValue = text;
      }

      get childElementCount(): number {
        return this.children.length;
      }

      get textContent(): string {
        if (this.children.length === 0) return this.textContentValue;
        return this.children.map((c) => c.textContent).join('');
      }

      set textContent(val: string) {
        this.children = [];
        this.textContentValue = val;
      }

      get isConnected(): boolean {
        return true;
      }

      append(...nodes: MockEl[]): void {
        for (const n of nodes) this.appendChild(n);
      }

      appendChild(node: MockEl): MockEl {
        if (node.parentElement) node.remove();
        node.parentElement = this;
        this.children.push(node);
        return node;
      }

      replaceChildren(...nodes: MockEl[]): void {
        for (const c of this.children) c.parentElement = null;
        this.children = [];
        this.append(...nodes);
      }

      remove(): void {
        if (!this.parentElement) return;
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
        this.parentElement = null;
      }

      setAttribute(name: string, val: string): void {
        if (name === 'id') this.id = val;
        this.attrs.set(name, val);
      }

      getAttribute(name: string): string | null {
        if (name === 'id') return this.id || null;
        return this.attrs.get(name) ?? null;
      }

      removeAttribute(name: string): void {
        if (name === 'id') this.id = '';
        this.attrs.delete(name);
      }

      hasAttribute(name: string): boolean {
        return name === 'id' ? Boolean(this.id) : this.attrs.has(name);
      }

      contains(other: MockEl | null): boolean {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentElement;
        }
        return false;
      }

      getBoundingClientRect() {
        return this.rect;
      }

      checkVisibility(): boolean {
        return true;
      }

      matches(selector: string): boolean {
        return selector
          .split(',')
          .map((s) => s.trim())
          .some((part) => {
            if (part === 'dialog[open]') return this.tagName === 'DIALOG' && this.hasAttribute('open');
            if (part === '[role="dialog"]') return this.getAttribute('role') === 'dialog';
            if (part === '[aria-modal="true"]') return this.getAttribute('aria-modal') === 'true';
            if (part === '[role="tabpanel"]') return this.getAttribute('role') === 'tabpanel';
            if (part === '[data-testid="models-quota-section"]') {
              return this.getAttribute('data-testid') === 'models-quota-section';
            }
            if (part === '[hidden]') return this.hasAttribute('hidden');
            if (part === '[aria-hidden="true"]') return this.getAttribute('aria-hidden') === 'true';
            if (part === '[data-ha-ignore]') return this.hasAttribute('data-ha-ignore');
            if (part === '[role="heading"]') return this.getAttribute('role') === 'heading';
            if (/^[a-z0-9]+$/i.test(part)) return this.tagName === part.toUpperCase();
            return false;
          });
      }

      closest(selector: string): MockEl | null {
        let cur: MockEl | null = this;
        while (cur) {
          if (cur.matches(selector)) return cur;
          cur = cur.parentElement;
        }
        return null;
      }

      querySelectorAll(selector: string): MockEl[] {
        const out: MockEl[] = [];
        const walk = (el: MockEl) => {
          for (const child of el.children) {
            if (child.matches(selector)) out.push(child);
            walk(child);
          }
        };
        walk(this);
        return out;
      }

      addEventListener(): void {}
    }

    // Build Antigravity 2.39.0 Models & Usage DOM tree:
    // dialog > pageRoot (BT) > [header, contentCol > [plan, apiKeys, quotaWrapper > models-quota-section]]
    const dialog = new MockEl('DIV', { role: 'dialog' });
    const pageRoot = new MockEl('DIV');
    const header = new MockEl('DIV');
    header.rect = { width: 640, height: 60 };
    const title = new MockEl('H2', undefined, 'Models & Usage');
    const subtitle = new MockEl('DIV', undefined, 'Manage your model quota and credits.');
    header.append(title, subtitle);

    const contentCol = new MockEl('DIV');
    contentCol.computedDisplay = 'flex';
    const planSection = new MockEl('DIV');
    planSection.append(new MockEl('H3', undefined, 'Plan'));
    const apiKeysSection = new MockEl('DIV');
    apiKeysSection.append(new MockEl('H3', undefined, 'API Keys'));

    // New in 2.39.0: single-child <div class="w-full"> wrapping [data-testid="models-quota-section"]
    const quotaWrapper = new MockEl('DIV');
    quotaWrapper.computedDisplay = 'block';
    const nativeQuota = new MockEl('DIV', {
      id: 'models-quota',
      'data-testid': 'models-quota-section',
    });
    nativeQuota.append(new MockEl('H3', undefined, 'Gemini Models'));
    quotaWrapper.append(nativeQuota);

    contentCol.append(planSection, apiKeysSection, quotaWrapper);
    pageRoot.append(header, contentCol);
    dialog.append(pageRoot);

    const prevDocument = (globalThis as Record<string, unknown>).document;
    const prevGetComputedStyle = (globalThis as Record<string, unknown>).getComputedStyle;
    const prevHTMLElement = (globalThis as Record<string, unknown>).HTMLElement;

    (globalThis as Record<string, unknown>).HTMLElement = MockEl;
    (globalThis as Record<string, unknown>).getComputedStyle = (el: MockEl) => ({
      display: el.computedDisplay,
      flexDirection: 'column',
      marginTop: '0px',
    });
    (globalThis as Record<string, unknown>).document = {
      querySelectorAll: (sel: string) => (dialog.matches(sel) ? [dialog] : []),
      createElement: (tag: string) => new MockEl(tag),
      getElementById: () => null,
    };

    try {
      const injector = new SettingsUsageInjector({ enabled: true, debug: false, locale: 'zh-CN' });
      (injector as unknown as { ensureMounted: () => void }).ensureMounted();

      // Must mount inside contentCol (NOT inside quotaWrapper!)
      const usageSection = contentCol.children.find((c) => c.id === 'ha-settings-usage-section');
      assert.ok(usageSection, 'Usage section should be mounted directly in contentCol');
      assert.equal(
        quotaWrapper.children.find((c) => c.id === 'ha-settings-usage-section'),
        undefined,
        'Usage section must NOT be trapped inside the single-child quota wrapper',
      );
      assert.equal(contentCol.getAttribute('data-ha-usage-layout'), 'native');
      assert.equal(quotaWrapper.getAttribute('data-ha-usage-order'), 'quota');
      assert.equal(planSection.getAttribute('data-ha-usage-order'), null);
      assert.equal(apiKeysSection.getAttribute('data-ha-usage-order'), null);
    } finally {
      (globalThis as Record<string, unknown>).document = prevDocument;
      (globalThis as Record<string, unknown>).getComputedStyle = prevGetComputedStyle;
      (globalThis as Record<string, unknown>).HTMLElement = prevHTMLElement;
    }
  });

  it('mounts on Antigravity 2.43 Usage page across built-in and unrecognized locales', () => {
    class MockEl {
      readonly tagName: string;
      id = '';
      textContent = '';
      children: MockEl[] = [];
      parentElement: MockEl | null = null;
      attrs = new Map<string, string>();
      style = { setProperty() {}, removeProperty() {} };
      rect = { width: 640, height: 120 };
      computedDisplay = 'flex';

      constructor(tagName: string, attrs?: Record<string, string>, text = '') {
        this.tagName = tagName.toUpperCase();
        this.textContent = text;
        if (attrs) {
          for (const [k, v] of Object.entries(attrs)) {
            if (k === 'id') this.id = v;
            this.attrs.set(k, v);
          }
        }
      }

      get childElementCount(): number {
        return this.children.length;
      }

      append(...nodes: MockEl[]): void {
        for (const node of nodes) {
          node.parentElement = this;
          this.children.push(node);
        }
      }

      appendChild(node: MockEl): MockEl {
        if (node.parentElement) node.remove();
        node.parentElement = this;
        this.children.push(node);
        return node;
      }

      replaceChildren(...nodes: MockEl[]): void {
        for (const c of this.children) c.parentElement = null;
        this.children = [];
        this.append(...nodes);
      }

      remove(): void {
        if (!this.parentElement) return;
        const idx = this.parentElement.children.indexOf(this);
        if (idx >= 0) this.parentElement.children.splice(idx, 1);
        this.parentElement = null;
      }

      setAttribute(name: string, val: string): void {
        if (name === 'id') this.id = val;
        this.attrs.set(name, val);
      }

      getAttribute(name: string): string | null {
        if (name === 'id') return this.id || null;
        return this.attrs.get(name) ?? null;
      }

      removeAttribute(name: string): void {
        if (name === 'id') this.id = '';
        this.attrs.delete(name);
      }

      hasAttribute(name: string): boolean {
        return name === 'id' ? Boolean(this.id) : this.attrs.has(name);
      }

      contains(other: MockEl | null): boolean {
        let cur = other;
        while (cur) {
          if (cur === this) return true;
          cur = cur.parentElement;
        }
        return false;
      }

      getBoundingClientRect() {
        return this.rect;
      }

      checkVisibility(): boolean {
        return true;
      }

      matches(selector: string): boolean {
        return selector
          .split(',')
          .map((s) => s.trim())
          .some((part) => {
            if (part === 'dialog[open]') return this.tagName === 'DIALOG' && this.hasAttribute('open');
            if (part === '[role="dialog"]') return this.getAttribute('role') === 'dialog';
            if (part === '[aria-modal="true"]') return this.getAttribute('aria-modal') === 'true';
            if (part === '[role="tabpanel"]') return this.getAttribute('role') === 'tabpanel';
            if (part === '[data-testid="models-quota-section"]') {
              return this.getAttribute('data-testid') === 'models-quota-section';
            }
            if (part === '[hidden]') return this.hasAttribute('hidden');
            if (part === '[aria-hidden="true"]') return this.getAttribute('aria-hidden') === 'true';
            if (part === '[data-ha-ignore]') return this.hasAttribute('data-ha-ignore');
            if (part === '[role="heading"]') return this.getAttribute('role') === 'heading';
            if (/^[a-z0-9]+$/i.test(part)) return this.tagName === part.toUpperCase();
            return false;
          });
      }

      closest(selector: string): MockEl | null {
        let cur: MockEl | null = this;
        while (cur) {
          if (cur.matches(selector)) return cur;
          cur = cur.parentElement;
        }
        return null;
      }

      querySelectorAll(selector: string): MockEl[] {
        const out: MockEl[] = [];
        const walk = (el: MockEl) => {
          for (const child of el.children) {
            if (child.matches(selector)) out.push(child);
            walk(child);
          }
        };
        walk(this);
        return out;
      }

      addEventListener(): void {}
    }

    const cases: Array<{ locale: string; subtitle: string }> = [
      { locale: 'en', subtitle: 'Manage your plan, model quota, and credits.' },
      { locale: 'zh-TW', subtitle: '管理方案、模型配額和點數。' },
      { locale: 'ja-JP', subtitle: 'プラン、モデルの割り当て、クレジットを管理します。' },
      { locale: 'ko-KR', subtitle: '요금제, 모델 할당량 및 크레딧을 관리하세요.' },
      { locale: 'fr', subtitle: 'Gérez votre forfait, votre quota de modèles et vos crédits.' },
    ];

    const prevDocument = (globalThis as Record<string, unknown>).document;
    const prevGetComputedStyle = (globalThis as Record<string, unknown>).getComputedStyle;
    const prevHTMLElement = (globalThis as Record<string, unknown>).HTMLElement;

    try {
      for (const { locale, subtitle } of cases) {
        const dialog = new MockEl('DIV', { role: 'dialog' });
        const pageRoot = new MockEl('DIV');
        const header = new MockEl('DIV');
        header.append(new MockEl('H2', undefined, 'Usage'), new MockEl('DIV', undefined, subtitle));
        const contentCol = new MockEl('DIV');
        contentCol.computedDisplay = 'flex';
        const creditsSection = new MockEl('DIV');
        creditsSection.append(new MockEl('H3', undefined, 'AI Credits'));
        const quotaWrapper = new MockEl('DIV');
        quotaWrapper.computedDisplay = 'block';
        const nativeQuota = new MockEl('DIV', {
          id: 'models-quota',
          'data-testid': 'models-quota-section',
        });
        quotaWrapper.append(nativeQuota);
        contentCol.append(creditsSection, quotaWrapper);
        pageRoot.append(header, contentCol);
        dialog.append(pageRoot);

        (globalThis as Record<string, unknown>).HTMLElement = MockEl;
        (globalThis as Record<string, unknown>).getComputedStyle = (el: MockEl) => ({
          display: el.computedDisplay,
          flexDirection: 'column',
          marginTop: '0px',
        });
        (globalThis as Record<string, unknown>).document = {
          querySelectorAll: (sel: string) => (dialog.matches(sel) ? [dialog] : []),
          createElement: (tag: string) => new MockEl(tag),
          getElementById: () => null,
        };

        const injector = new SettingsUsageInjector({
          enabled: locale.startsWith('zh') || locale === 'ja-JP' || locale === 'ko-KR',
          debug: false,
          locale,
        });
        (injector as unknown as { ensureMounted: () => void }).ensureMounted();

        assert.ok(
          contentCol.children.some((c) => c.id === 'ha-settings-usage-section'),
          `Usage section should mount for locale=${locale}`,
        );
        assert.equal(quotaWrapper.getAttribute('data-ha-usage-order'), 'quota');
      }
    } finally {
      (globalThis as Record<string, unknown>).document = prevDocument;
      (globalThis as Record<string, unknown>).getComputedStyle = prevGetComputedStyle;
      (globalThis as Record<string, unknown>).HTMLElement = prevHTMLElement;
    }
  });
});
