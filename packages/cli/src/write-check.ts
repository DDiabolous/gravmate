import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

// Mirror replaceAsarFile's exclusive creation in the target directory. Never
// remove an existing file if creation fails, even on a name collision.
export function checkPatchDirectory(asarPath: string): void {
  const probe = `${asarPath}.${randomUUID()}.tmp`;
  const fd = fs.openSync(probe, 'wx', 0o600);
  try {
    fs.closeSync(fd);
  } finally {
    fs.unlinkSync(probe);
  }
}
