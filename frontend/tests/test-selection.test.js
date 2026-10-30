import test from 'node:test';
import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { changedFiles, localDependencies, relatedTests, testFiles } from '../scripts/run-tests.mjs';

test('a fetched shallow MR base compares trees without requiring ancestor history',()=>{
  const calls=[];
  const selected=changedFiles({CI:'true',TEST_BASE_SHA:'base'},args=>{
    calls.push(args);assert.equal(args.at(-1),'base..HEAD');
    return ['frontend/src/game/coopRules.js'];
  });
  assert.deepEqual(selected,['frontend/src/game/coopRules.js']);assert.equal(calls.length,1);
});

test('an already merged MR selects no tests; unreadable history still fails safe',()=>{
  assert.deepEqual(changedFiles({CI:'true',TEST_BASE_SHA:'base'},()=>[]),[]);
  assert.equal(changedFiles({CI:'true',TEST_BASE_SHA:'missing'},()=>{throw Error('missing object');}),null);
  assert.equal(changedFiles({CI:'true'},()=>[]),null);
});

test('local selection keeps unstaged and untracked work and resolves the default merge base',()=>{
  const responses=[['base'],['frontend/src/a.js'],['frontend/src/b.js'],['frontend/tests/c.test.js']];
  assert.deepEqual(changedFiles({},()=>responses.shift()),['frontend/src/a.js','frontend/src/b.js','frontend/tests/c.test.js']);
});

test('battle and core suites are disjoint and together form the full suite', () => {
  const all = testFiles('all');
  const battle = testFiles('battle');
  const core = testFiles('core');
  assert.equal(new Set([...battle, ...core]).size, all.length);
  assert.equal(battle.every((path) => basename(path).includes('battle-')), true);
  assert.equal(core.every((path) => !basename(path).includes('battle-')), true);
});

test('an imported source change selects its test without selecting the full core suite', () => {
  const selected = relatedTests(['frontend/src/game/collision.js'], 'core');
  assert.ok(selected.some((path) => path.endsWith('vehicle-soft-obstacles.regression-1.test.js')));
  assert.ok(selected.length < testFiles('core').length);
});

test('unknown production changes do not expand to the full requested suite', () => {
  assert.equal(relatedTests(['frontend/src/game/minigames/battleNew.js'], 'battle').length, 0);
});

test('shared catalog changes select only tests that depend on that catalog', () => {
  const selected = relatedTests(['shared/customization.json'], 'core');
  assert.ok(selected.some((path) => path.endsWith('wearSlots.test.js')));
  assert.ok(selected.length > 0);
  assert.ok(selected.length < testFiles('core').length);
});

test('a battle-only change limits core coverage to tests that import its integration path', () => {
  const selected = relatedTests(['frontend/src/game/minigames/battleRoyale.js'], 'core');
  assert.ok(selected.length > 0);
  assert.ok(selected.length < testFiles('core').length);
});

test('dependency scanning includes source files referenced through relative URLs', () => {
  const testPath = testFiles('core').find((path) => path.endsWith('vehicle-soft-obstacles.regression-1.test.js'));
  assert.ok([...localDependencies(testPath)].some((path) => path.endsWith('src\\game\\railway.js') || path.endsWith('src/game/railway.js')));
});

test('selector or CI changes run only the selector tests instead of the full suite', () => {
  const selected = relatedTests(['frontend/scripts/run-tests.mjs', '.gitlab-ci.yml'], 'all');
  assert.deepEqual(selected.map((path) => basename(path)), ['test-selection.test.js']);
});
