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
const fr = {
  a: { message: 'Ouvrir' },
  c: { message: 'Discussion' },
};
const path = '/app/i18n/en.json?v=42';
const zhPath = '/app/i18n/zh-CN.json?v=42';

function setup(
  selected = () => Response.json(zh),
  origin = 'http://127.0.0.1:1234',
  settingsByLocale: Record<string, Record<string, string>> = {},
  termsByLocale: Record<string, Record<string, string>> = { 'zh-CN': { Conversation: '会话' } },
  anchors: string[] = ['Open', 'Conversation'],
) {
  const calls: string[] = [];
  const original = async (input: string, _init?: RequestInit) => {
    calls.push(input);
    if (input.includes('/zh-CN.json')) return selected();
    if (input.includes('/fr.json')) return Response.json(fr);
    return Response.json(en);
  };
  const window = { fetch: original, chrome: { i18n: { getUILanguage: () => 'en' } } };
  const documentElement = { dataset: {} as Record<string, string>, lang: 'en' };
  // Electron serializes the function into a separate world without imports.
  runInNewContext(
    '(' + installCatalog.toString() + ')(termsByLocale, anchors, settingsByLocale)',
    {
      termsByLocale,
      anchors,
      settingsByLocale,
      window,
      location: new URL(origin),
      document: { documentElement },
      URL,
      Response,
      AbortSignal,
    },
  );
  return { calls, window, original, documentElement };
}

test('native catalog preserves IDs, terms and compatible substitutions without overriding host language APIs', async () => {
  const { window, original, calls, documentElement } = setup();
  const result = await (await window.fetch(zhPath)).json();
  assert.deepEqual(calls.sort(), [
    zhPath,
    'http://127.0.0.1:1234/app/i18n/en.json?v=42',
  ]);
  assert.deepEqual(result, { ...en, a: zh.a, b: zh.b, c: { message: '会话' }, d: zh.d, e: zh.e });
  assert.notEqual(window.fetch, original);
  assert.equal(window.chrome.i18n.getUILanguage(), 'en');
  assert.equal(documentElement.lang, 'en');
  assert.equal(documentElement.dataset.gravmateCatalog, 'zh-CN');
  assert.deepEqual(JSON.parse(documentElement.dataset.gravmateLabels!), { Open: ['打开', '开启'] });
});

test('explicit English request passes through and clears prior host labels', async () => {
  const { window, calls, documentElement } = setup();
  await window.fetch('/i18n/zh-CN.json');
  assert.equal(documentElement.dataset.gravmateCatalog, 'zh-CN');
  assert.ok(documentElement.dataset.gravmateLabels);
  calls.length = 0;

  const result = await (await window.fetch('/i18n/en.json')).json();
  assert.deepEqual(result, en);
  assert.deepEqual(calls, ['/i18n/en.json']);
  assert.equal(documentElement.dataset.gravmateCatalog, 'en');
  assert.equal(documentElement.dataset.gravmateLabels, undefined);
});

test('dynamic host language switches keep working without expiring', async () => {
  const { window, documentElement } = setup();
  await window.fetch('/i18n/zh-CN.json');
  assert.equal(documentElement.dataset.gravmateCatalog, 'zh-CN');
  assert.deepEqual(JSON.parse(documentElement.dataset.gravmateLabels!), { Open: ['打开', '开启'] });

  await window.fetch('/i18n/en.json');
  assert.equal(documentElement.dataset.gravmateCatalog, 'en');
  assert.equal(documentElement.dataset.gravmateLabels, undefined);

  const frResult = await (await window.fetch('/i18n/fr.json')).json();
  assert.equal(frResult.a.message, 'Ouvrir');
  assert.equal(frResult.c.message, 'Discussion');
  assert.equal(documentElement.dataset.gravmateCatalog, 'fr');
  assert.deepEqual(JSON.parse(documentElement.dataset.gravmateLabels!), {
    Open: ['Ouvrir'],
    Conversation: ['Discussion'],
  });
});

test('unrelated requests pass through and non-localhost origins are not wrapped', async () => {
  const { window, original, calls } = setup();
  const captured = window.fetch;
  const external = 'https://example.org/i18n/en.json';
  await captured(external);
  await captured('/api/chat');
  await captured(path, { method: 'POST' });
  assert.equal(window.fetch, captured);
  assert.deepEqual(calls, [external, '/api/chat', path]);
  const remote = setup(undefined, 'https://example.org');
  assert.equal(remote.window.fetch, remote.original);
});

test('unavailable or malformed translated catalogs retain English without setting host locale', async () => {
  for (const failure of [
    () => new Response(null, { status: 404 }),
    () => new Response('invalid'),
    () => Response.json({}),
    () => { throw new Error('timeout'); },
  ]) {
    const { window, documentElement } = setup(failure);
    assert.deepEqual(await (await window.fetch(zhPath)).json(), en);
    assert.equal(documentElement.dataset.gravmateCatalog, undefined);
    assert.equal(window.chrome.i18n.getUILanguage(), 'en');
    assert.equal(documentElement.lang, 'en');
  }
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
  const { window } = setup(undefined, undefined, {
    'zh-CN': { a: '开启文件', e: '从 $FROM$ 到 $TO$', f: '缺少参数' },
  });
  const result = await (await window.fetch(zhPath)).json();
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
