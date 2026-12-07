import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { parseMacPsPids, resolveLinuxExecutable } from '../src/app-restart.ts';

test('parseMacPsPids matches only processes inside the target .app bundle', () => {
  const sample = [
    '  101 /Applications/Antigravity.app/Contents/MacOS/Antigravity',
    '  102 /Applications/Antigravity.app/Contents/Frameworks/Antigravity Helper.app/Contents/MacOS/Antigravity Helper',
    '  103 /Applications/Other.app/Contents/MacOS/Antigravity',
    '  104 /Applications/Antigravity.app/Contents/MacOS/Antigravity --type=renderer',
  ].join('\n');

  assert.deepEqual(parseMacPsPids(sample, '/Applications/Antigravity.app'), [101, 104]);
});

test('resolveLinuxExecutable locates antigravity binary next to resources/app.asar', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gravmate-linux-restart-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const resourcesDir = path.join(root, 'resources');
  fs.mkdirSync(resourcesDir, { recursive: true });
  const asarPath = path.join(resourcesDir, 'app.asar');
  const exePath = path.join(root, 'antigravity');
  fs.writeFileSync(asarPath, '');
  fs.writeFileSync(exePath, '');

  assert.equal(resolveLinuxExecutable(asarPath), fs.realpathSync(exePath));
});
