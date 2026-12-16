import assert from 'node:assert/strict';
import test from 'node:test';
import { withWindowsPatch } from '../src/windows-patch.ts';

const target = { appPath: 'Antigravity', asarPath: 'Antigravity/resources/app.asar', version: '1' };

function mockLifecycle(running = true) {
  const events: string[] = [];
  let archive = 'original';
  return {
    events,
    check() { events.push('check'); },
    hash() { return archive; },
    replace() { archive = 'replaced'; },
    stop() { events.push('stop'); return { stopped: running }; },
    reopen() { events.push('open'); },
  };
}

test('Windows denied access or preparation failure leaves the app running', async () => {
  for (const operation of ['apply', 'restore'] as const) {
    const io = mockLifecycle();
    await assert.rejects(withWindowsPatch(target, operation, () => assert.fail(), {
      ...io, check() { throw new Error('EACCES'); },
    }), /EACCES/);
    assert.deepEqual(io.events, []);
    await assert.rejects(withWindowsPatch(target, operation, () => { throw new Error('bad archive'); }, io), /bad archive/);
    assert.deepEqual(io.events, ['check']);
  }
});

test('Windows prepares before exit and only reopens a previously running app after installation', async () => {
  for (const running of [true, false]) {
    for (const operation of ['apply', 'restore'] as const) {
      const io = mockLifecycle(running);
      await withWindowsPatch(target, operation, (ready) => {
        io.events.push('prepare');
        ready();
        io.replace();
        io.events.push('verified');
      }, io);
      assert.deepEqual(io.events, ['check', 'prepare', 'stop', 'verified',
        ...(running && operation === 'apply' ? ['open'] : [])]);
    }
  }
});

test('Windows recovers an interrupted session only when its original archive is intact', async () => {
  for (const changed of [true, false]) {
    const io = mockLifecycle();
    await assert.rejects(withWindowsPatch(target, 'apply', (ready) => {
      ready();
      if (changed) io.replace();
      throw new Error('write failed');
    }, io), /write failed/);
    assert.deepEqual(io.events, changed ? ['check', 'stop'] : ['check', 'stop', 'open']);
  }
});

test('Windows does not close an app that updated during preparation', async () => {
  const io = mockLifecycle();
  await assert.rejects(withWindowsPatch(target, 'apply', (ready) => {
    io.replace();
    ready();
  }, io), /已更新/);
  assert.deepEqual(io.events, ['check']);
});
