import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, isAbsolute, join, resolve, sep } from 'node:path';
import { changedFiles, declaredCoverage, describeChange, junitTestCount, localDependencies, localeGuard, nameParts, needsBuildOnly, parseModule, relatedTests, run, shapesOf, testFiles } from '../scripts/run-tests.mjs';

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

test('a source file with no direct importer still selects source-wide safety tests', () => {
  const changed = ['frontend/src/unimportedSourceFixture.js'];
  const selected = relatedTests(changed, 'all');
  assert.deepEqual(selected.map((path) => basename(path)), ['fishingRodCare.test.js', 'undeclaredNames.test.js']);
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

// ---- Name-level refinement (2026-11-09): CI bottleneck — locale keys and API endpoints no longer select ~210 files.
const readRepo = (path) => readFileSync(resolve(import.meta.dirname, '..', '..', path), 'utf8').replace(/\r\n/g, '\n');
const withHead = (path, edit) => ({ readBase: (p) => readRepo(p), readHead: (p) => (p === path ? edit(readRepo(p)) : readRepo(p)) });
const names = (list) => list.map((path) => basename(path));

test('describeChange: added or changed object properties are named; anything else is not refined', () => {
  const base = "import { call } from './v1.js';\nexport const api = Object.freeze({\n  a: () => call('GET', '/a'),\n});\nfunction helper() { return 1; }\n";
  const added = describeChange('x.js', base, base.replace('  a: () =>', "  b: () => call('GET', '/b'),\n  a: () =>"));
  assert.deepEqual([...added.tokens], ['b']);
  assert.deepEqual([...added.owners.get('api').exports], ['api']);
  assert.deepEqual([...describeChange('x.js', base, base.replace('return 1', 'return 2')).moduleNames.keys()], ['helper']);
  // Comments between statements change nothing.
  assert.equal(describeChange('x.js', base, `// note\n${base}`).tokens.size, 0);
  // A new import, a side-effect statement, a spread, an object that escapes its module, or broken code: whole graph.
  assert.equal(describeChange('x.js', base, `import './y.js';\n${base}`), null);
  assert.equal(describeChange('x.js', base, `${base}console.log(1);\n`), null);
  assert.equal(describeChange('x.js', base, base.replace('  a:', '  ...extra,\n  a:')), null);
  assert.equal(describeChange('x.js', base, `${base.replace('  a:', '  b: 1,\n  a:')}export const keys = Object.keys(api);\n`), null);
  assert.equal(describeChange('x.js', base, `${base}export const loaded = load();\n`), null);
  assert.equal(describeChange('x.js', 'export const a = {', 'export const a = {}'), null);
});

test('name pieces split on camelCase, snake_case and digits; shapes need static text', () => {
  assert.deepEqual([...nameParts('questLogAbandon')].sort(), ['abandon', 'logabandon', 'quest', 'questlog', 'questlogabandon']);
  assert.ok(nameParts('casinoRule3').has('casinorule'));
  assert.ok(nameParts('OUTSTANDING_LOAN').has('outstanding'));
  assert.ok(!nameParts('withdraw').has('draw'));
  const shapes = shapesOf(parseModule('const a = `casinoLounge${k}Name`; const b = `${x}${y}`; const c = `w${t}`; const d = "quest" + n; const e = [p, "Title"].join("");'));
  const matches = (token) => shapes.patterns.some((pattern) => pattern.test(token));
  assert.ok(matches('casinoLoungeSlotName'));
  assert.ok(matches('questLogAbandon'));
  assert.ok(matches('shopTitle'));
  assert.ok(!matches('withdraw'), 'a 1-character shape is not evidence');
  assert.ok(!matches('anything'), 'a shape without static text is not evidence');
});

test('the locale catalogs are still consumed only by key lookups (guard), and a changed guard disables refinement', () => {
  assert.equal(localeGuard(), true);
  const catalog = readRepo('frontend/src/i18n/catalog.js');
  const runtime = readRepo('frontend/src/i18n.js');
  const read = (catalogCode, runtimeCode) => (path) => (path.endsWith('catalog.js') ? catalogCode : runtimeCode);
  assert.equal(localeGuard(read(`${catalog}\nexport const KO_KEYS = Object.keys(ko);\n`, runtime)), false);
  assert.equal(localeGuard(read(catalog, `${runtime}\nexport const all = () => Object.keys(LOCALES.ko.messages);\n`)), false);
});

test('a new locale key selects catalog readers, not every module that translates', () => {
  const path = 'frontend/src/i18n/locales/ko.js';
  const graph = relatedTests([path], 'all');
  const selected = relatedTests([path], 'all', withHead(path, (code) => code.replace('Object.freeze({', "Object.freeze({\n  ciSelectorProbeOnly: '확인',")));
  assert.ok(selected.length < graph.length / 2, `${selected.length} of ${graph.length}`);
  // Tests that enumerate catalogs (LOCALES / auditCatalogs) stay selected; a test that only reads `ko.someKey`
  // cannot see a new key (blackjack.test.js) and is dropped — changing a key it reads keeps it (next test).
  for (const test of graph) {
    if (/\b(?:LOCALES|auditCatalogs)\b/.test(readFileSync(test, 'utf8'))) assert.ok(selected.includes(test), basename(test));
  }
  assert.ok(!names(selected).includes('blackjack.test.js'));
  const blackjack = relatedTests([path], 'all', withHead(path, (code) => code.replace(/(\bblackjackPlaySolo: ['"])/, '$1변경 ')));
  assert.ok(names(blackjack).includes('blackjack.test.js'));
});

test('changing an existing locale value keeps the tests that look that key up', () => {
  const path = 'frontend/src/i18n/locales/ko.js';
  const code = readRepo(path);
  const graph = relatedTests([path], 'all');
  const keys = [...code.matchAll(/^\s+([A-Za-z][A-Za-z0-9]{5,}): '/gm)].map((match) => match[1]);
  let found = null;
  for (const test of graph) {
    const source = readFileSync(test, 'utf8');
    const key = keys.find((candidate) => source.includes(`'${candidate}'`));
    if (key) { found = { test, key }; break; }
  }
  assert.ok(found, 'some test names a catalog key');
  const selected = relatedTests([path], 'all', withHead(path, (text) => text.replace(new RegExp(`(\\b${found.key}: ')`), '$1변경 ')));
  assert.ok(selected.includes(found.test), `${basename(found.test)} looks up ${found.key}`);
});

test('a new API endpoint selects its callers and tests that expose the API object, not every API user', () => {
  const path = 'frontend/src/api/questApi.js';
  const graph = relatedTests([path], 'all');
  const added = relatedTests([path], 'all', withHead(path, (code) => code.replace('export const questApi = {', "export const questApi = {\n  ciProbeOnly: () => call('GET', '/ci-probe'),")));
  assert.ok(added.length < graph.length, `${added.length} of ${graph.length}`);
  // Changing an existing endpoint keeps every test that names it.
  const changed = relatedTests([path], 'all', withHead(path, (code) => code.replace(/(\n\s+claim: \(runId, key\) =>)/, '$1 /* changed */')));
  for (const test of graph) {
    if (/\bclaim\b/.test(readFileSync(test, 'utf8'))) assert.ok(changed.includes(test), basename(test));
  }
});

test('changes the analysis cannot bound select the whole import graph', () => {
  const path = 'frontend/src/api/questApi.js';
  const graph = names(relatedTests([path], 'all'));
  assert.deepEqual(names(relatedTests([path], 'all', withHead(path, (code) => `import './v1.js';\n${code}`))), graph);
  assert.deepEqual(names(relatedTests([path], 'all', withHead(path, (code) => `${code}\nquestApi.ready = true;\n`))), graph);
  assert.deepEqual(names(relatedTests([path], 'all', withHead(path, (code) => `${code}\n{`))), graph, 'unparseable');
  assert.deepEqual(names(relatedTests([path], 'all', { readBase: () => { throw Error('new file'); } })), graph);
});

test('stylesheets: an import statement is not a dependency under node; reading the file is', () => {
  const root = mkdtempSync(join(tmpdir(), 'css-selector-'));
  try {
    const imports = join(root, 'imports.js');
    const reads = join(root, 'reads.js');
    const css = join(root, 'x.css');
    writeFileSync(css, '.a{}\n');
    writeFileSync(imports, "import './x.css';\nexport const a = 1;\n");
    writeFileSync(reads, "import { readFileSync } from 'node:fs';\nexport const text = readFileSync(new URL('./x.css', import.meta.url), 'utf8');\n");
    assert.ok(![...localDependencies(imports)].includes(css));
    assert.ok([...localDependencies(reads)].includes(css));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  // style.css selects the style tests, not the source-wide JS name check (@covers frontend/src/ .js .jsx .mjs).
  const selected = names(relatedTests(['frontend/src/styles/style.css'], 'all'));
  assert.ok(selected.length > 0);
  assert.ok(!selected.includes('undeclaredNames.test.js'));
  assert.ok(names(relatedTests(['frontend/src/components/Phone.jsx'], 'all')).includes('undeclaredNames.test.js'));
  const undeclared = testFiles('all').find((path) => basename(path) === 'undeclaredNames.test.js');
  assert.deepEqual(declaredCoverage(undeclared), ['frontend/src/**/*.js', 'frontend/src/**/*.jsx', 'frontend/src/**/*.mjs']);
});
