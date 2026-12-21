import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatPluginText,
  localizeBreakdownLabel,
  PLUGIN_UI_LOCALES,
} from '../src/locales/plugin-ui.ts';
import { groupClientModelsIntoFamilies } from '../src/bridge/main-world.ts';
import { formatTokenCount } from '../src/ui/context-usage-parser.ts';
import { isHideableModelFooterText } from '../src/ui/model-selector.ts';
import {
  formatCompactCountdown,
  parseQuotaLines,
  parseResetDurationMs,
  shortenPlanName,
  SidebarFooterInjector,
} from '../src/ui/sidebar-footer.ts';

describe('sidebar quota settings navigation', () => {
  it('selects the renamed Models & Usage tab in built-in and native-only locales', () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
    try {
      for (const [locale, label] of [
        ['en', 'Models & Usage'], ['zh-CN', '模型与用量'], ['zh-TW', '模型與用量'],
        ['ja-JP', 'モデルと使用量'], ['ko-KR', '모델 및 사용량'], ['de', 'Modelle und Nutzung'],
        ['zh-CN', '模型'],
      ]) {
        let selected = false;
        const tab = { textContent: label, closest: () => null, click: () => { selected = true; } };
        const dialog = { closest: () => null, hasAttribute: () => false, querySelectorAll: () => [tab] };
        Object.defineProperty(globalThis, 'document', {
          configurable: true,
          value: {
            documentElement: { dataset: { gravmateLabels: locale === 'de' ? JSON.stringify({ 'Models & Usage': [label] }) : undefined } },
            querySelector: () => ({}),
            querySelectorAll: () => [dialog],
          },
        });
        const injector = Object.assign(Object.create(SidebarFooterInjector.prototype), { config: { locale } });
        injector.openSettings('models');
        assert.equal(selected, true, `${locale}: ${label}`);
      }
    } finally {
      if (previous) Object.defineProperty(globalThis, 'document', previous);
      else Reflect.deleteProperty(globalThis, 'document');
    }
  });
});

describe('formatTokenCount & plugin-ui locale dictionary', () => {
  it('formats token counts compactly', () => {
    assert.equal(formatTokenCount(0), '0');
    assert.equal(formatTokenCount(512), '512');
    assert.equal(formatTokenCount(45_230), '45.2k');
    assert.equal(formatTokenCount(200_000), '200k');
    assert.equal(formatTokenCount(1_000_000), '1M');
    assert.equal(formatTokenCount(1_250_000), '1.3M');
  });

  it('keeps all plugin-ui locale keys in sync and interpolates placeholders', () => {
    const enKeys = Object.keys(PLUGIN_UI_LOCALES.en!).sort();
    for (const locale of ['zh-CN', 'zh-TW', 'ja-JP', 'ko-KR']) {
      assert.deepEqual(Object.keys(PLUGIN_UI_LOCALES[locale]!).sort(), enKeys, locale);
    }

    assert.equal(
      formatPluginText({ enabled: true }, 'context.left', { amount: '70.2k' }),
      '剩余 70.2k',
    );
    assert.equal(
      formatPluginText({ enabled: false }, 'context.left', { amount: '70.2k' }),
      '70.2k left',
    );
    assert.equal(localizeBreakdownLabel({ enabled: true }, 'Chat Messages'), '对话历史');
    assert.equal(localizeBreakdownLabel({ enabled: false }, 'Chat Messages'), 'Chat Messages');
  });

  it('parses 5h and weekly quota lines from localized Usage / Settings panels', () => {
    const groups = parseQuotaLines([
      '用量',
      'Gemini 模型',
      '每周限额',
      '剩余 61%',
      '5 天 21 小时后重置',
      '5 小时限额',
      '剩余 95%',
      '4 小时 43 分钟后重置',
      'Claude 和 GPT 模型',
      '每周限额',
      '剩余 100%',
      '5 小时限额',
      '剩余 100%',
    ]);
    assert.equal(groups.length, 2);
    assert.equal(groups[0]?.id, 'gemini');
    assert.equal(groups[0]?.weekly?.pctLeft, 61);
    assert.equal(groups[0]?.weekly?.resetText, '5 天 21 小时后重置');
    assert.equal(groups[0]?.fiveHour?.pctLeft, 95);
    assert.equal(groups[0]?.fiveHour?.resetText, '4 小时 43 分钟后重置');
    assert.equal(groups[1]?.id, 'claude-gpt');
    assert.equal(groups[1]?.weekly?.pctLeft, 100);
    assert.equal(groups[1]?.fiveHour?.pctLeft, 100);
    assert.equal(
      formatCompactCountdown(parseResetDurationMs('4 小时 43 分钟后重置') ?? 0),
      '4h 43m',
    );
    assert.equal(formatCompactCountdown(parseResetDurationMs('Resets in 5d 21h') ?? 0), '5d 21h');
    assert.equal(shortenPlanName('Google AI Pro'), 'Pro');
    assert.equal(shortenPlanName('Antigravity Starter Quota'), '');
    assert.equal(shortenPlanName('Free'), '');

    // Settings -> Models exact layout ("每周剩余配额", "5 小时剩余配额", standalone "59%")
    const settingsGroups = parseQuotaLines([
      'Gemini 模型',
      '每周剩余配额',
      '你已使用部分每周配额，将在 5 天 20 小时后完全恢复。',
      '59%',
      '5 小时剩余配额',
      '你已使用部分 5 小时配额，将在 4 小时 17 分钟后完全恢复。',
      '87%',
      'Claude 和 GPT 模型',
      '每周剩余配额',
      '100%',
      '5 小时剩余配额',
      '100%',
    ]);
    assert.equal(settingsGroups.length, 2);
    assert.equal(settingsGroups[0]?.weekly?.pctLeft, 59);
    assert.equal(settingsGroups[0]?.fiveHour?.pctLeft, 87);
    assert.equal(settingsGroups[1]?.weekly?.pctLeft, 100);
    assert.equal(settingsGroups[1]?.fiveHour?.pctLeft, 100);
  });

  it('never hides model list containers that also contain footer text', () => {
    assert.equal(isHideableModelFooterText('查看用量', false), true);
    assert.equal(isHideableModelFooterText('View Usage', false), true);
    assert.equal(isHideableModelFooterText('Google AI Pro 升级', false), true);
    assert.equal(isHideableModelFooterText('Google AI Pro 升级', true), false);
    assert.equal(
      isHideableModelFooterText('Gemini 4 Carbon 中 最新 Claude Opus 5.5 Google AI Pro 升级', false),
      false,
    );
  });

  it('groups clientModelConfigs into exact per-model effort stops (including XHigh and excluding Orchestrator)', () => {
    const families = groupClientModelsIntoFamilies([
      { label: 'Gemini 4 Neon (Low)', modelId: 'gemini-4-neon-low' },
      { label: 'Gemini 4 Neon (Medium)', modelId: 'gemini-4-neon-medium' },
      { label: 'Gemini 4 Neon (High)', modelId: 'gemini-4-neon-high' },
      { label: 'Gemini 4 Neon (XHigh)', modelId: 'gemini-4-neon-xhigh' },
      { label: 'Orchestrator (Neon)', modelId: 'gemini-pro-orchestrator-neon' },
      { label: 'Orchestrator (Carbon)', modelId: 'gemini-pro-orchestrator' },
      { label: 'Claude Opus 5.5 (Low)', modelId: 'claude-opus-5-5-low' },
      { label: 'Claude Opus 5.5 (Medium)', modelId: 'claude-opus-5-5-medium' },
      { label: 'Claude Opus 5.5 (High)', modelId: 'claude-opus-5-5-high' },
      { label: 'GPT-OSS 120B (Medium)', modelId: 'gpt-oss-120b-medium' },
    ]);

    const neon = families.find((f) => f.familyKey === 'gemini 4 neon');
    const opus = families.find((f) => f.familyKey === 'claude opus 5.5');
    const gpt = families.find((f) => f.familyKey === 'gpt-oss 120b');
    const orch = families.find((f) => f.familyKey.includes('orchestrator'));

    assert.deepEqual(
      neon?.variants.map((v) => v.effort),
      ['low', 'medium', 'high', 'max'],
    );
    assert.deepEqual(
      opus?.variants.map((v) => v.effort),
      ['low', 'medium', 'high'],
    );
    assert.equal(gpt?.variants.length, 1);
    assert.equal(orch, undefined);
  });
});
