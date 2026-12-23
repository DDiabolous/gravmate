import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { TextMatcher } from '../src/i18n/matcher.ts';
import { jaJP } from '../src/locales/ja-JP/index.ts';
import { koKR } from '../src/locales/ko-KR/index.ts';
import { zhCN } from '../src/locales/zh-CN/index.ts';
import { zhTW } from '../src/locales/zh-TW/index.ts';

it('translates conversation navigator turn counts while preserving localized dates', () => {
  const date = '12月21日周一, 9:23 – 15:18';
  for (const [bundle, suffix] of [[zhCN, ' 轮'], [zhTW, ' 輪'], [jaJP, ' ターン'], [koKR, '턴']] as const) {
    const matcher = new TextMatcher(bundle);
    assert.equal(matcher.translate('1 turn'), `1${suffix}`);
    assert.equal(matcher.translate(`${date} · 13 turns`), `${date} · 13${suffix}`);
    assert.equal(matcher.translate(`${date}，13 turns`), `${date}，13${suffix}`);
  }
});

describe('TextMatcher (zh-CN)', () => {
  const matcher = new TextMatcher(zhCN);

  it('translates exact sidebar and settings strings', () => {
    assert.equal(matcher.translate('New Conversation'), '新建会话');
    assert.equal(matcher.translate('Scheduled Tasks'), '定时任务');
    assert.equal(matcher.translate('Skills & Customizations'), '技能与自定义');
    assert.equal(matcher.translate('Terminal Sandbox'), '终端沙箱');
  });

  it('preserves leading and trailing whitespace', () => {
    assert.equal(matcher.translate('  Settings  '), '  设置  ');
    assert.equal(matcher.translate('\nCancel\n'), '\n取消\n');
  });

  it('translates known labels with keyboard hints and long settings descriptions', () => {
    assert.equal(matcher.translate('Close (Esc)'), '关闭（Esc）');
    assert.equal(
      matcher.translate('Controls whether terminal commands require your approval before running. Note: A change to this setting will only apply to new messages sent to the agent. In-progress responses will use the previous setting value.'),
      '控制终端命令执行前是否需要你批准。更改仅适用于之后发给智能体的新消息，正在生成的回复仍使用原设置。',
    );
    assert.equal(matcher.translate('xterm(1)'), null);
    assert.equal(matcher.translate('Save this as part of the conversation. '.repeat(5)), null);
  });

  it('translates dynamic regex patterns', () => {
    assert.equal(matcher.translate('3 files changed'), '已修改 3 个文件');
    assert.equal(matcher.translate('1 file changed'), '已修改 1 个文件');
    assert.equal(matcher.translate('5m ago'), '5 分钟前');
    assert.equal(matcher.translate('Thought for 12s'), '已思考 12 秒');
    assert.equal(matcher.translate('Version 2.0.1'), '版本 2.0.1');
    assert.equal(matcher.translate('Plan, 2 of 4 steps done'), '计划已完成 2 / 4 个步骤');
    assert.equal(matcher.translate('Waiting for command completion (up to 30 seconds)'), '等待命令完成（最多 30 秒）');
    assert.equal(matcher.translate('Load older messages, showing 77 of 4819'), '加载更早的消息（已显示 77 条，共 4819 条）');
    assert.equal(matcher.translate('Worked for 1m 30s'), '已处理 1 分 30 秒');
  });

  it('preserves project, file and model names inside translated controls', () => {
    assert.equal(matcher.translate('Project: deployer'), '项目：deployer');
    assert.equal(matcher.translate('Close index.css'), '关闭 index.css');
    assert.equal(matcher.translate('Editing App.tsx'), '正在编辑 App.tsx');
    assert.equal(
      matcher.translate('Select model, current: Gemini 4 Hydrogen High. Applies to /btw and messages sent after this turn'),
      '选择模型，当前为 Gemini 4 Hydrogen High。适用于 /btw 和本轮之后发送的消息。',
    );
    for (const name of ['deployer', 'index.css', 'App.tsx', 'Gemini 4 Hydrogen', '#3b3b38', 'Review Project Core Code']) {
      assert.equal(matcher.translate(name), null, name);
    }
  });

  it('localizes shortcut labels while preserving key combinations', () => {
    assert.equal(matcher.translate('Add shortcut for New Conversation'), '为「新建会话」添加快捷键');
    assert.equal(matcher.translate('Remove shortcut ⌘\\ for Split Terminal'), '移除「拆分终端」的快捷键 ⌘\\');
    assert.equal(matcher.translate('Shortcut ⇧⌘L for New Conversation'), '「新建会话」的快捷键 ⇧⌘L');
    assert.equal(matcher.translate('Send feedback as user@example.org'), '使用账号 user@example.org 提交反馈');
  });

  it('applies context-scoped overrides and model descriptions', () => {
    assert.equal(matcher.translate('New'), '新建');
    assert.equal(matcher.translate('New', 'model-selector'), '最新');
    assert.equal(matcher.translate('No automations yet'), '暂无自动化任务');
    assert.equal(
      matcher.translate('For speed and efficiency in execution tasks'),
      '适用于追求速度与效率的执行任务',
    );
    assert.equal(
      matcher.translate('For most deep reasoning and complex problems'),
      '适用于大多数深度推理与复杂问题',
    );
    assert.equal(
      matcher.translate('For your hardest, long-horizon tasks'),
      '适用于最复杂、长周期的深度任务',
    );
    assert.equal(
      matcher.translate('Offloads routine steps to a faster executor. Same quality, fewer tokens used.'),
      '将常规步骤交由更快的执行模型处理，保持同等质量的同时消耗更少 token。',
    );
    assert.equal(
      matcher.translate('The original Gemini 4 model for advanced workflows. Leaving on Nov 30.'),
      '面向高级工作流的初代 Gemini 4 模型，将于 Nov 30 下线。',
    );
    assert.equal(
      matcher.translate('Use Hydrogen for better quality with lower quota usage. Leaving on Nov 30.'),
      '建议使用 Hydrogen，质量更高且配额消耗更低，将于 Nov 30 下线。',
    );
    assert.equal(
      matcher.translate('GPT-OSS will be removed from Antigravity on November 30, 2026.'),
      'GPT-OSS 将于 November 30, 2026 从 Antigravity 中移除。',
    );
    assert.equal(
      matcher.translate('Best for fast everyday coding'),
      '最适合 fast everyday coding',
    );
    assert.equal(
      matcher.translate('For fast coding and reasoning'),
      '适用于 fast coding and reasoning',
    );
    assert.equal(
      matcher.translate('Models within this group: Claude Opus 5.5, Claude Sonnet 5.5, GPT-OSS 120B'),
      '此分组包含的模型：Claude Opus 5.5, Claude Sonnet 5.5, GPT-OSS 120B',
    );
    assert.equal(
      matcher.translate('You have used some of your 5-hour limit, it will fully refresh in 55 minutes.'),
      '你已使用部分 5 小时配额，将在 55 分钟后完全恢复。',
    );
    assert.equal(matcher.translate('Token Usage'), 'Token 用量');
    assert.equal(matcher.translate('Swarm'), null);
    assert.equal(matcher.translate('Unlock the power of agent swarms.'), '解锁智能体集群的强大能力。');
    assert.equal(
      matcher.translate('Confirming this undo action will make the following changes:'),
      '确认此撤销操作将进行以下更改：',
    );
    assert.equal(matcher.translate('Recent Files'), '最近文件');
    assert.equal(matcher.translate('Open in Remote Control'), '在远程控制中打开');
    assert.equal(
      matcher.translate(
        'Continue your work from another device with Remote Control. Scan the QR code or open the link below.',
      ),
      '使用远程控制在其他设备上继续你的工作。扫描二维码或打开下方链接。',
    );
    assert.equal(matcher.translate('Inspect element to comment'), '检查元素以添加评论');
    assert.equal(matcher.translate('Scroll to Top'), '滚动到顶部');
    assert.equal(matcher.translate('submit'), '提交');
    assert.equal(matcher.translate('Submit (↵)'), '提交 (↵)');
    assert.equal(matcher.translate('Other (write your answer)'), '其他（填写你的回答）');
    assert.equal(
      matcher.translate('(Recommended) 只改 responses_voice_client.py'),
      '（推荐）只改 responses_voice_client.py',
    );
    assert.equal(matcher.translate('Preview'), '预览');
    assert.equal(matcher.translate('Raw'), '源码');
    assert.equal(matcher.translate('Switch to RTL text direction'), '切换为从右到左文本方向');
    assert.equal(matcher.translate('Switch to LTR text direction'), '切换为从左到右文本方向');
    assert.equal(matcher.translate('Switch to default text direction'), '切换为默认文本方向');
    assert.equal(matcher.translate('Uncommitted'), '未提交');
    assert.equal(
      matcher.translate('Staged index changes and working tree changes'),
      '暂存区和工作区的更改',
    );
    assert.equal(
      matcher.translate('All changes since origin/master'),
      '自 origin/master 以来的所有更改',
    );
    assert.equal(
      matcher.translate('Files modified by the agent in this conversation'),
      '智能体在此会话中修改的文件',
    );
    assert.equal(matcher.translate('(single edit)'), '（单次编辑）');
    assert.equal(matcher.translate('(3 edits)'), '（3 次编辑）');
    assert.equal(matcher.translate('↩ Sends immediately'), '↩ 立即发送');
    assert.equal(matcher.translate('⌥↩ Queues after the turn'), '⌥↩ 排到本轮之后发送');
    assert.equal(
      matcher.translate('⌥↩ On empty prompt, sends next in queue'),
      '⌥↩ 输入框为空时，发送队列中的下一条',
    );
    assert.equal(matcher.translate('Network Permissions'), '网络权限');
    assert.equal(matcher.translate('Error Loading Models'), '加载模型出错');
    assert.equal(matcher.translate('No Model Selected'), '未选择模型');
    assert.equal(matcher.translate('Welcome to Antigravity'), '欢迎使用 Antigravity');
    assert.equal(matcher.translate('Use enterprise SSO'), '使用企业 SSO');
    assert.equal(matcher.translate('Workforce Identity Federation URL'), '员工身份联合 URL');
    assert.equal(matcher.translate('Sign in with SSO'), '使用 SSO 登录');
    assert.equal(matcher.translate('Having trouble? Let us know'), '遇到问题？告诉我们');
    assert.equal(matcher.translate('Side Panel'), '辅助面板');
    assert.equal(matcher.translate('Floating chat input'), '悬浮聊天输入框');
    assert.equal(matcher.translate('Mcp Tools'), 'MCP 工具');
    assert.equal(
      matcher.translate('Run commands in sandbox; ask before sensitive operations.'),
      '在沙箱中运行命令；敏感操作前需先询问。',
    );
    assert.equal(matcher.translate('Browsing data'), '浏览数据');
    assert.equal(matcher.translate('Cookies by Site'), '按网站管理 Cookie');
    assert.equal(matcher.translate('4 cookies'), '4 个 Cookie');
    assert.equal(matcher.translate('1 cookie'), '1 个 Cookie');
    assert.equal(matcher.translate('Cookies and other site data'), 'Cookie 及其他网站数据');
    assert.equal(matcher.translate('mxzx-noble-signal · Offline'), 'mxzx-noble-signal · 离线');
    assert.equal(matcher.translate('· Offline'), '· 离线');
    assert.equal(matcher.translate('Offline'), '离线');
    assert.equal(
      matcher.translate('Its projects appear when it reconnects.'),
      '重新连接后将显示其项目。',
    );
    assert.equal(
      matcher.translate(
        'Get "https://www.googleapis.com/oauth2/v2/userinfo": Post "https://oauth2.googleapis.com/token": context deadline exceeded',
      ),
      'Get "https://www.googleapis.com/oauth2/v2/userinfo": Post "https://oauth2.googleapis.com/token"：请求超时',
    );
    assert.equal(
      matcher.translate(
        'Get "https://www.googleapis.com/oauth2/v2/userinfo": Post "https://oauth2.googleapis.com/token": dial tcp 74.125.204.95:443: connectex: A connection attempt failed because the connected party did not properly respond after a period of time, or established connection failed because connected host has failed to respond.',
      ),
      'Get "https://www.googleapis.com/oauth2/v2/userinfo": Post "https://oauth2.googleapis.com/token"：连接 74.125.204.95:443 超时（目标主机未响应）',
    );
    assert.equal(matcher.translate('Upgrade to Antigravity 2.41.1'), '升级到 Antigravity 2.41.1');
    assert.equal(
      matcher.translate(
        'Antigravity is now available to Google Workspace accounts. Upgrade to 2.41.1 today to get all of the capabilities!',
      ),
      'Antigravity 现已向 Google Workspace 账号开放。立即升级到 2.41.1 以体验全部功能！',
    );
    assert.equal(
      matcher.translate('Your plan: Antigravity Starter Quota'),
      '你的方案：Antigravity 入门配额',
    );
    assert.equal(
      matcher.translate(
        'Free users and Google AI Plus users receive the minimum base limits on Antigravity. You can upgrade to Google AI Pro or above to receive higher rate limits.',
      ),
      '免费用户和 Google AI Plus 用户在 Antigravity 上享有最低基础限额。你可以升级到 Google AI Pro 或更高方案，以获得更高的速率上限。',
    );
    assert.equal(
      matcher.translate('Available on paid plans. Not included with your current plan.'),
      '仅限付费方案可用。当前方案未包含。',
    );
    assert.equal(matcher.translate('Paid plan'), '付费方案');
    assert.equal(matcher.translate('Your plans'), '你的方案');
    assert.equal(matcher.translate('Verify'), '验证');
    assert.equal(matcher.translate('Try again'), '重试');
    assert.equal(matcher.translate('Other plan options'), '其他方案选项');
    assert.equal(
      matcher.translate('I have a Gemini Enterprise plan or a Google Cloud project'),
      '我有 Gemini Enterprise 方案或 Google Cloud 项目',
    );
    assert.equal(matcher.translate('Gemini platform API'), 'Gemini 平台 API');
    assert.equal(matcher.translate('Provide Google Cloud Project'), '填写 Google Cloud 项目');
    assert.equal(matcher.translate('Limited usage at no cost'), '免费提供有限用量');
    assert.equal(matcher.translate('Projects (Archived)'), '项目（已归档）');
    assert.equal(matcher.translate('See all (10)'), '查看全部（10）');
    assert.equal(matcher.translate('Last 7 days'), '最近 7 天');
    assert.equal(matcher.translate('7 days'), '7 天');
    assert.equal(matcher.translate('14 days'), '14 天');
    assert.equal(matcher.translate('21 days'), '21 天');
    assert.equal(matcher.translate('Turbo'), '无限制');
    assert.equal(matcher.translate('Your This Computer setting'), '你的「此电脑」设置');
    assert.equal(matcher.translate('Quote'), '引用');
    assert.equal(matcher.translate('Updated 11月21日, 15:30'), '更新于 11月21日, 15:30');
    assert.equal(matcher.translate('1 active conversation'), '1 个活跃会话');
    assert.equal(
      matcher.translate('2 active conversations and 21 archived conversations.'),
      '2 个活跃会话和 21 个已归档会话。',
    );
    assert.equal(
      matcher.translate('1 active conversation and 1 archived conversation'),
      '1 个活跃会话和 1 个已归档会话',
    );
    assert.equal(
      matcher.translate('Hey 张张张, what should we build today?'),
      '你好 张张张，今天想做点什么？',
    );
    assert.equal(
      matcher.translate('Welcome back, 张张张. Where should we pick up?'),
      '欢迎回来，张张张。我们从哪里继续？',
    );
    assert.equal(
      matcher.translate("Good to see you, 张张张. What's next?"),
      '很高兴见到你，张张张。接下来做什么？',
    );
    assert.equal(matcher.translate('See 4 more'), '再显示 4 项');
    assert.equal(matcher.translate('See more in Developer Tools'), '在「开发者工具」中查看更多');
    assert.equal(matcher.translate('Install Chrome DevTools'), '安装 Chrome DevTools');
    assert.equal(matcher.translate('Add Stripe'), '添加 Stripe');
    assert.equal(matcher.translate('Details for Context7'), 'Context7 详情');
    assert.equal(matcher.translate('1mo'), null);
    assert.equal(matcher.translate('No hosts in ~/.ssh/config yet'), '~/.ssh/config 中尚无主机');
    assert.equal(matcher.translate('+10 more lines'), '展开其余 10 行');
    assert.equal(matcher.translate('Line 17 → 18'), '第 17 → 18 行');
    assert.equal(matcher.translate('Open image.png'), '打开 image.png');
    assert.equal(matcher.translate('Remove image.png'), '移除 image.png');
    assert.equal(matcher.translate('Stripe'), null);
  });

  it('skips code-like strings, paths, URLs, and already-Chinese text', () => {
    assert.equal(matcher.translate('https://antigravity.google'), null);
    assert.equal(matcher.translate('/Users/zzw/project/app.ts'), null);
    assert.equal(matcher.translate('snake_case_identifier'), null);
    assert.equal(matcher.translate('新建会话'), null);
    assert.equal(matcher.translate('   '), null);
  });
});

describe('TextMatcher (all locales)', () => {
  it('exposes the active locale and translates basic labels in every bundle', () => {
    const cases: Array<[string, string, string, string]> = [
      [zhCN.locale, 'New Conversation', 'Cancel', '3 files changed'],
      [zhTW.locale, 'New Conversation', 'Cancel', '3 files changed'],
      [jaJP.locale, 'New Conversation', 'Cancel', '3 files changed'],
      [koKR.locale, 'New Conversation', 'Cancel', '3 files changed'],
    ];
    for (const [locale, conversation, cancel, files] of cases) {
      const bundle = { 'zh-CN': zhCN, 'zh-TW': zhTW, 'ja-JP': jaJP, 'ko-KR': koKR }[locale]!;
      const m = new TextMatcher(bundle);
      assert.equal(m.locale, locale);
      assert.ok(m.translate(conversation), locale);
      assert.ok(m.translate(cancel), locale);
      assert.ok(m.translate(files), locale);
    }
  });

  it('translates voice descriptions and Use <voice> buttons in every bundle', () => {
    const descriptions = [
      'Confident and clear',
      'Light and precise',
      'Deep and velvety',
      'Clear and friendly',
      'Warm and approachable',
    ];
    const useLabels: Record<string, string> = {
      'zh-CN': '使用 Tari',
      'zh-TW': '使用 Tari',
      'ja-JP': 'Tari を使用',
      'ko-KR': 'Tari 사용',
    };
    for (const bundle of [zhCN, zhTW, jaJP, koKR]) {
      const m = new TextMatcher(bundle);
      for (const text of descriptions) {
        const translated = m.translate(text);
        assert.ok(translated && translated !== text, `${bundle.locale}: ${text}`);
      }
      const useLabel = useLabels[bundle.locale]!;
      assert.equal(m.translate('Use Tari'), useLabel, bundle.locale);
      assert.equal(m.translate('Use Fola'), useLabel.replace('Tari', 'Fola'), bundle.locale);
      assert.equal(m.translate('Use Gemini'), null, bundle.locale);
    }
  });

  it('skips already-localized text in any target script', () => {
    const bundles = [zhTW, jaJP, koKR];
    const samples = ['測試', 'テスト', '테스트'];
    for (const bundle of bundles) {
      const m = new TextMatcher(bundle);
      for (const sample of samples) {
        assert.equal(m.translate(sample), null, `${bundle.locale}: ${sample}`);
      }
    }
  });
});
