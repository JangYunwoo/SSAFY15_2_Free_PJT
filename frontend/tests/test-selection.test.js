import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { changedFiles, declaredCoverage, junitTestCount, localDependencies, needsBuildOnly, relatedTests, run, testFiles } from '../scripts/run-tests.mjs';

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

test('CI config alone selects no frontend test; the selector itself selects the full suite', () => {
  assert.deepEqual(relatedTests(['.gitlab-ci.yml'], 'all'), []);
  // Only tests that read the pipeline file itself follow it.
  assert.deepEqual(
    relatedTests(['.gitlab/ci/pipeline.yml'], 'all').map((path) => basename(path)),
    ['casinoCutover.test.js', 'casinoCutoverRetry.test.js'],
  );
  assert.equal(relatedTests(['frontend/scripts/run-tests.mjs', '.gitlab-ci.yml'], 'all').length, testFiles('all').length);
});

test('build inputs (vite config, index.html) select the full requested suite', () => {
  for (const path of ['frontend/vite.config.js', 'frontend/vite.config.mjs', 'frontend/index.html', 'frontend/package.json']) {
    assert.equal(relatedTests([path], 'core').length, testFiles('core').length, path);
  }
  assert.ok(relatedTests(['frontend/public/index.html'], 'core').length < testFiles('core').length);
});

test('a source file with no direct importer still selects the source-wide safety test', () => {
  const changed = ['frontend/src/unimportedSourceFixture.js'];
  const selected = relatedTests(changed, 'all');
  assert.deepEqual(selected.map((path) => basename(path)), ['undeclaredNames.test.js']);
  assert.equal(needsBuildOnly(changed, selected), false);
  assert.equal(needsBuildOnly(['docs/x.md'], []), false);
  assert.equal(needsBuildOnly(['frontend/src/game/collision.js'], relatedTests(['frontend/src/game/collision.js'], 'core')), false);
  assert.equal(needsBuildOnly(null, []), false);
});

test('a test that lists a quoted folder covers every file below it', () => {
  const names = relatedTests(['backend/src/main/resources/db/migration/V20261101000000__x.sql'], 'all').map((path) => basename(path));
  assert.ok(names.includes('landmarkQuestTargets.test.js'));
  assert.ok(names.includes('vehicleModels.test.js'));
  assert.ok(names.length < testFiles('all').length);
});

test('// @covers declares paths a test reads through assembled paths', () => {
  const paddock = testFiles('core').find((path) => basename(path) === 'racingPaddock.test.js');
  assert.deepEqual(declaredCoverage(paddock), ['frontend/src/game/npcs.js']);
  assert.ok(relatedTests(['frontend/src/game/npcs.js'], 'core').some((path) => basename(path) === 'racingPaddock.test.js'));
});

// run() with a fake spawn that writes the JUnit report node --test would have written.
function fakeRun(junitXml, status = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'run-tests-'));
  const calls = [];
  const spawn = (_node, args) => {
    calls.push(args);
    const destination = args.find((arg, i) => args[i - 1] === '--test-reporter=junit' && arg.startsWith('--test-reporter-destination='));
    if (junitXml !== null) writeFileSync(destination.slice('--test-reporter-destination='.length), junitXml);
    return { status };
  };
  const original = console.error; const log = console.log;
  console.error = () => {}; console.log = () => {};
  try {
    const exit = run('all', 'battle', { CI_REPORT_DIR: dir }, spawn);
    const report = JSON.parse(readFileSync(join(dir, 'frontend.json'), 'utf8'));
    return { exit, report, calls };
  } finally {
    console.error = original; console.log = log;
    rmSync(dir, { recursive: true, force: true });
  }
}

test('test execution uses shorter relative arguments without dropping selected files', () => {
  const { calls } = fakeRun('<testsuites><testcase name="a"/></testsuites>');
  const paths = calls[0].filter(arg => arg.endsWith('.test.js'));
  assert.ok(paths.every(path => !isAbsolute(path) && path.startsWith(`tests${sep}`)));
  assert.deepEqual(paths.map(path => basename(path)), testFiles('battle').map(path => basename(path)));
});

test('selected test files that execute 0 tests fail the run instead of passing', () => {
  const { exit, report, calls } = fakeRun('<testsuites></testsuites>');
  assert.equal(calls.length, 1);
  assert.equal(exit, 1);
  assert.equal(report.reason, 'selected but 0 executed');
  assert.ok(report.selected >= 2);
});

test('a missing JUnit report also fails; executed tests pass and are counted', () => {
  assert.equal(fakeRun(null).exit, 1);
  const { exit, report } = fakeRun('<testsuites><testcase name="a"/><testsuite name="s"><testcase name="b"/></testsuite></testsuites>');
  assert.equal(exit, 0);
  assert.equal(report.executed, 2);
});

test('a failing run keeps its own exit status', () => {
  const { exit, report } = fakeRun('<testsuites><testcase name="a"><failure/></testcase></testsuites>', 1);
  assert.equal(exit, 1);
  assert.equal(report.reason, 'test run failed');
});

test('JUnit count ignores unreadable files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'junit-'));
  try {
    writeFileSync(join(dir, 'broken.xml'), 'garbage');
    assert.equal(junitTestCount(join(dir, 'broken.xml')), null);
    assert.equal(junitTestCount(join(dir, 'missing.xml')), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dependency traversal handles cycles and reads new imports on the next selection',()=>{
  const root=mkdtempSync(join(tmpdir(),'battle-selector-'));
  try{
    const a=join(root,'a.js'),b=join(root,'b.js'),c=join(root,'c.js');
    writeFileSync(a,"import './b.js';\n");writeFileSync(b,"import './a.js';\n");
    assert.deepEqual([...localDependencies(a)].sort(),[a,b].sort());
    writeFileSync(b,"import './a.js'; import './c.js';\n");writeFileSync(c,'export const added = true;\n');
    assert.deepEqual([...localDependencies(a)].sort(),[a,b,c].sort());
  }finally{
    assert.ok(resolve(root).startsWith(resolve(tmpdir())+sep)&&basename(root).startsWith('battle-selector-'));
    rmSync(root,{recursive:true,force:true});
  }
});
