import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  classifyPetAgentCategory,
  classifyPetAgentStatus,
  classifyPetEndCategory,
  isPetErrorBannerButton,
  PetConversationBusyTracker,
} from '../src/ui/pet-agent-status.ts';

test('recognizes processing and tool activity shown by the client', () => {
  for (const label of [
    '处理中', '处理中 · 53 秒', '编辑中', '正在编辑 model.ts', '查看', '正在查看 Diff',
    'Working · 53s', 'Processing…', 'Viewing model.ts', '正在檢視', '編集中', '조회 중',
  ]) {
    assert.equal(classifyPetAgentStatus(label), 'work', label);
  }
});

test('distinguishes thinking from tool activity and completed steps', () => {
  for (const label of ['思考中', '正在思考…', 'Still thinking, 53 seconds']) {
    assert.equal(classifyPetAgentStatus(label), 'think', label);
  }
  for (const label of ['Edited model.ts', 'Viewed model.ts', '查看全部', '已编辑', 'EditingTools']) {
    assert.equal(classifyPetAgentStatus(label), null, label);
  }
});

test('classifies fine-grained semantic tool categories and end states', () => {
  assert.equal(classifyPetAgentCategory('正在编辑 app.ts'), 'editing');
  assert.equal(classifyPetAgentCategory('正在创建 foo.ts'), 'editing');
  assert.equal(classifyPetAgentCategory('正在查看 Diff'), 'reading');
  assert.equal(classifyPetAgentCategory('正在搜索关键词'), 'searching');
  assert.equal(classifyPetAgentCategory('正在运行 npm test'), 'running');
  assert.equal(classifyPetAgentCategory('浏览器操作'), 'browsing');
  assert.equal(classifyPetAgentCategory('子智能体'), 'delegating');
  assert.equal(classifyPetAgentCategory('允许'), 'waiting');
  assert.equal(classifyPetAgentCategory('处理中'), 'working');
  assert.equal(classifyPetEndCategory('已取消执行。'), 'cancelled');
  assert.equal(classifyPetEndCategory('智能体执行出错，已停止。'), 'error');
  assert.equal(classifyPetEndCategory('错误 智能体执行出错，已停止。'), 'error');
  assert.equal(classifyPetEndCategory('智能体因出错而停止'), 'error');
  assert.equal(classifyPetEndCategory('錯誤 智能體執行出錯，已停止。'), 'error');
  assert.equal(classifyPetEndCategory('エラーによりエージェントが終了しました'), 'error');
  assert.equal(classifyPetEndCategory('오류로 인해 에이전트가 종료되었습니다'), 'error');
  assert.equal(isPetErrorBannerButton('Copy debug info'), true);
  assert.equal(isPetErrorBannerButton('复制调试信息'), true);
  assert.equal(isPetErrorBannerButton('デバッグ情報をコピー'), true);
  assert.equal(isPetErrorBannerButton('디버그 정보 복사'), true);
  assert.equal(isPetErrorBannerButton('Retry'), false);
});

test('PetConversationBusyTracker suppresses false completion when switching conversations and preserves elapsed time', () => {
  const tracker = new PetConversationBusyTracker();

  // Start busy in conversation A at t=1000
  assert.deepEqual(tracker.update('conv-a', true, 1000), {
    kind: 'busy',
    switched: false,
    newlyBusy: true,
    startedAt: 1000,
  });

  // Switch to idle conversation B at t=6000 -> silent idle, NOT completed
  assert.deepEqual(tracker.update('conv-b', false, 6000), {
    kind: 'idle',
    switched: true,
  });

  // Stay idle in B -> still idle
  assert.deepEqual(tracker.update('conv-b', false, 7000), {
    kind: 'idle',
    switched: false,
  });

  // Switch back to still-busy conversation A at t=11000 -> resumes with original startedAt=1000
  assert.deepEqual(tracker.update('conv-a', true, 11000), {
    kind: 'busy',
    switched: true,
    newlyBusy: true,
    startedAt: 1000,
  });

  // Switch to new-conversation page ('', idle) -> silent idle, NOT completed
  assert.deepEqual(tracker.update('', false, 15000), {
    kind: 'idle',
    switched: true,
  });

  // Return to conv-a while still busy, then finish in conv-a at t=21000 -> genuine completion of 20s
  assert.deepEqual(tracker.update('conv-a', true, 18000), {
    kind: 'busy',
    switched: true,
    newlyBusy: true,
    startedAt: 1000,
  });
  assert.deepEqual(tracker.update('conv-a', false, 21000), {
    kind: 'completed',
    durationSec: 20,
  });
});
