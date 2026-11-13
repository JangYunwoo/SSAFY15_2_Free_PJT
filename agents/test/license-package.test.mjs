import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

test('the production agents-only archive can import the headless exam', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-license-package-'));
  t.after(() => { if (!resolve(dir).startsWith(resolve(tmpdir()) + '\\') && !resolve(dir).startsWith(resolve(tmpdir()) + '/')) throw new Error('unsafe temp path'); rmSync(dir, { recursive: true, force: true }); });
  for (const name of ['license-driver.mjs', 'license-run.mjs', 'license']) cpSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), join(dir, name), { recursive: true });
  assert.equal(typeof (await import(pathToFileURL(join(dir, 'license-run.mjs')).href)).runLicenseExam, 'function');
});
