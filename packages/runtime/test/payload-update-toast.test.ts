import assert from 'node:assert/strict';
import test from 'node:test';
import { PLUGIN_UI_LOCALES } from '../src/locales/plugin-ui.ts';
import {
  extractPendingRestartVersion,
  formatPayloadVersionLabel,
  parsePayloadUpdatedEvent,
} from '../src/ui/payload-update-toast.ts';

test('formatPayloadVersionLabel prefixes v for semver strings and preserves others', () => {
  assert.equal(formatPayloadVersionLabel('1.2.3'), 'v1.2.3');
  assert.equal(formatPayloadVersionLabel('  1.2.3 '), 'v1.2.3');
  assert.equal(formatPayloadVersionLabel('v1.2.3'), 'v1.2.3');
  assert.equal(formatPayloadVersionLabel('baseline'), 'baseline');
  assert.equal(formatPayloadVersionLabel('   '), '');
});

test('parsePayloadUpdatedEvent supports 1-arg and 2-arg IPC callbacks and filters invalid events', () => {
  assert.deepEqual(
    parsePayloadUpdatedEvent({ version: '1.2.4', seq: 5, requiresRestart: true }),
    { version: '1.2.4', requiresRestart: true },
  );
  assert.deepEqual(
    parsePayloadUpdatedEvent({}, { version: 'v1.2.5' }),
    { version: 'v1.2.5', requiresRestart: true },
  );
  assert.equal(parsePayloadUpdatedEvent({ version: '1.2.4', requiresRestart: false }), null);
  assert.equal(parsePayloadUpdatedEvent({ version: '   ' }), null);
  assert.equal(parsePayloadUpdatedEvent(null), null);
});

test('extractPendingRestartVersion extracts pendingVersion only when pendingRestart is true', () => {
  assert.equal(
    extractPendingRestartVersion({ pendingRestart: true, pendingVersion: '1.2.6' }),
    '1.2.6',
  );
  assert.equal(
    extractPendingRestartVersion({ pendingRestart: false, pendingVersion: '1.2.6' }),
    null,
  );
  assert.equal(
    extractPendingRestartVersion({ pendingRestart: true, pendingVersion: '  ' }),
    null,
  );
  assert.equal(extractPendingRestartVersion(null), null);
});

test('all 5 plugin-ui locales contain every payloadUpdate.* key', () => {
  const keys = ['payloadUpdate.bubble', 'payloadUpdate.bubble.named', 'payloadUpdate.restarting'];
  for (const [locale, dict] of Object.entries(PLUGIN_UI_LOCALES)) {
    for (const key of keys) {
      assert.ok(
        typeof dict[key] === 'string' && dict[key]!.length > 0,
        `Missing plugin-ui key "${key}" in locale "${locale}"`,
      );
    }
  }
});
