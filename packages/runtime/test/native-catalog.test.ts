import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { SELECTABLE_LOCALES, getMatcherBundle, isLocalizationEnabled, normalizeLocale } from '../src/locales/index.ts';
import { hostLocale } from '../src/locales/options.ts';
import { resolvePluginLocale } from '../src/locales/plugin-ui.ts';
import { installCatalog, SETTINGS_MESSAGES } from '../src/i18n/native-catalog.ts';

const en = {
  a: { message: 'Open' }, b: { message: 'Open' },
  c: { message: 'Conversation' }, d: { message: 'New' },
  e: { message: '$FROM$ to $TO$', placeholders: { FROM: { content: '$1' }, TO: { content: '$2' } } },
  f: { message: 'Hello $1' }, g: { message: 'Missing' },
};
const zh = {
  a: { message: '打开' }, b: { message: '开启' },
  c: { message: '对话' }, d: { message: '新' },
  e: { message: '到 $TO$，从 $FROM$', placeholders: en.e.placeholders },
  f: { message: '你好 $2' },
};
const path = '/app/i18n/en.json?v=42';

function setup(selected = () => Response.json(zh), locale = 'zh-CN', origin = 'http://127.0.0.1:1234', settings = {}) {
  const calls: string[] = [];
  const original = async (input: string, _init?: RequestInit) => {
    calls.push(input);
    return input.includes('/zh-CN.json') ? selected() : Response.json(en);
  };
  const window = { fetch: original, chrome: { i18n: { getUILanguage: () => 'en' } } };
  const documentElement = { dataset: {} as Record<string, string>, lang: 'en' };
  let expire = () => {};
  // Electron serializes the function into a separate world without imports.
  runInNewContext('(' + installCatalog.toString() + ')(locale, {Conversation:"会话"}, [], settings)', {
    settings,
    window, locale, location: new URL(origin), document: { documentElement },
    URL, Response, AbortSignal,
    setTimeout(fn: () => void) { expire = fn; return 1; }, clearTimeout() {},
  });
  return { calls, window, original, documentElement, expire };
}

test('native catalog preserves IDs, terms and compatible substitutions', async () => {
  const { window, original, calls, documentElement } = setup();
  const result = await (await window.fetch(path)).json();
  assert.deepEqual(calls, [path, 'http://127.0.0.1:1234/app/i18n/zh-CN.json?v=42']);
  assert.deepEqual(result, { ...en, a: zh.a, b: zh.b, c: { message: '会话' }, d: zh.d, e: zh.e });
  assert.equal(window.fetch, original);
  assert.equal(window.chrome.i18n.getUILanguage(), 'zh-CN');
  assert.equal(documentElement.dataset.gravmateCatalog, 'zh-CN');
  assert.equal(documentElement.lang, 'zh-CN');
});

test('unrelated requests pass through and captured hooks expire', async () => {
  const { window, original, calls, expire } = setup();
  const captured = window.fetch;
  const external = 'https://example.org/i18n/en.json';
  await captured(external);
  await captured('/api/chat');
  await captured(path, { method: 'POST' });
  assert.equal(window.fetch, captured);
  expire();
  assert.equal(window.fetch, original);
  await captured(path);
  assert.deepEqual(calls, [external, '/api/chat', path, path]);
  const remote = setup(undefined, 'zh-CN', 'https://example.org');
  assert.equal(remote.window.fetch, remote.original);
});

test('unavailable or malformed catalogs retain English for the DOM translator', async () => {
  for (const failure of [
    () => new Response(null, { status: 404 }),
    () => new Response('invalid'),
    () => Response.json({}),
    () => { throw new Error('timeout'); },
  ]) {
    const { window, original, documentElement } = setup(failure);
    assert.deepEqual(await (await window.fetch(path)).json(), en);
    assert.equal(window.fetch, original);
    assert.equal(documentElement.dataset.gravmateCatalog, undefined);
    assert.equal(window.chrome.i18n.getUILanguage(), 'en');
  }
});

test('explicit English overrides a different host preference', async () => {
  const { window, calls, documentElement } = setup(undefined, 'en');
  assert.deepEqual(await (await window.fetch('/i18n/zh-CN.json')).json(), en);
  assert.deepEqual(calls, ['http://127.0.0.1:1234/i18n/en.json']);
  assert.equal(documentElement.dataset.gravmateCatalog, 'en');
});

test('all host catalogs are selectable without enabling extra plugin dictionaries', () => {
  const expected = 'en en-XA fr de it zh-CN zh-TW vi ko ja pt-BR es ru id th tr hi es-419 bn pl nl fil uk ms ro sv si cs fi uz kk'.split(' ');
  assert.deepEqual(SELECTABLE_LOCALES.map(({ locale }) => hostLocale(locale)).sort(), expected.sort());
  for (const { locale } of SELECTABLE_LOCALES) {
    const enabled = isLocalizationEnabled(locale);
    assert.equal(enabled, ['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR'].includes(locale));
    assert.equal(getMatcherBundle(locale).locale, locale);
    assert.equal(resolvePluginLocale({ locale, enabled }), enabled ? locale : 'en');
    assert.equal(normalizeLocale(hostLocale(locale)), locale);
    if (!enabled) assert.deepEqual(getMatcherBundle(locale).exact, {});
  }
  assert.equal(normalizeLocale('fr-CA'), 'fr');
  assert.equal(normalizeLocale('pt_BR'), 'pt-BR');
  assert.equal(normalizeLocale('en-US'), 'en');
});

test('settings messages only override their own IDs and retain host placeholder metadata', async () => {
  const { window } = setup(undefined, undefined, undefined, {
    a: '开启文件', e: '从 $FROM$ 到 $TO$', f: '缺少参数',
  });
  const result = await (await window.fetch(path)).json();
  assert.equal(result.a.message, '开启文件');
  assert.deepEqual(result.b, zh.b);
  assert.deepEqual(result.e, { ...en.e, message: '从 $FROM$ 到 $TO$' });
  assert.deepEqual(result.f, en.f);
});

test('settings translations cover the same IDs and variables in all four locales', () => {
  const reference = SETTINGS_MESSAGES['zh-CN']!;
  const vars = (text: string) => (text.match(/\$\w+\$|\{\w+\}|\{COUNT, plural,|#/g) ?? []).sort();
  for (const [locale, messages] of Object.entries(SETTINGS_MESSAGES)) {
    assert.deepEqual(Object.keys(messages).sort(), Object.keys(reference).sort());
    if (locale.startsWith('zh')) assert.notEqual(messages['329859610175317771'], getMatcherBundle(locale).exact.System);
    for (const id of Object.keys(reference) as (keyof typeof reference)[]) {
      assert.ok(messages[id].trim());
      assert.deepEqual(vars(messages[id]), vars(reference[id]), locale + ' ' + id);
    }
  }
});
