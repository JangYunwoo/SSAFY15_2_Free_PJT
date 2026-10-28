import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Value: protects=member login and logout can reset engine state without a runtime ReferenceError; fails_when=removed story-intro state leaves stale lifecycle references; why_new=build succeeds even when a free JavaScript identifier only fails at runtime; seam=engine.js; no_claim=network authentication
test('account lifecycle has no stale main story intro owner reference', async () => {
  const source = await readFile(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bmainStoryIntroOwner\b/);
});
