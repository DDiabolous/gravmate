import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkPatchDirectory } from '../../cli/src/write-check.ts';
import { macWriteIssue } from '../src/mac-write-check.ts';

test('write probe leaves the original archive and no temporary files', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-probe-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const file = path.join(dir, 'app.asar');
  fs.writeFileSync(file, 'original');
  checkPatchDirectory(file);
  assert.deepEqual(fs.readdirSync(dir), ['app.asar']);
  assert.equal(fs.readFileSync(file, 'utf8'), 'original');
  assert.throws(() => checkPatchDirectory(path.join(dir, 'missing', 'app.asar')), { code: 'ENOENT' });
});

test('only permission errors lead to App Management', () => {
  for (const code of ['EACCES', 'EPERM']) {
    assert.equal(macWriteIssue(`无权写入 app.asar（${code}）。`)?.needsAppManagement, true);
  }
  for (const code of ['EROFS', 'ENOSPC', 'EBUSY', 'ETXTBSY']) {
    const issue = macWriteIssue(code);
    assert.ok(issue?.error);
    assert.ok(!issue.needsAppManagement);
  }
  assert.equal(macWriteIssue('ENOENT'), undefined);
});
