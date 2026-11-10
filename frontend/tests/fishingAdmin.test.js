import test from 'node:test';
import assert from 'node:assert/strict';
import { dexRows, fishingAdminApi, mixSum, mixValid, paceSummary } from '../admin/fishingAdmin.js';

test('grade mix is saveable only with five grades in range summing to 100', () => {
  const ok = { 'S+': 0, S: 0.5, A: 5.5, B: 22, C: 72 };
  assert.equal(mixSum(ok), 100);
  assert.equal(mixValid(ok), true);
  assert.equal(mixValid({ ...ok, C: 71 }), false, 'sum 99');
  assert.equal(mixValid({ ...ok, S: '' }), false, 'empty cell');
  assert.equal(mixValid({ ...ok, A: -1, C: 78.5 }), false, 'negative');
  assert.equal(mixValid({ 'S+': '0', S: '0.5', A: '5.5', B: '22', C: '72' }), true, 'string inputs from the form');
  assert.equal(mixSum({ 'S+': 0.1, S: 0.2, A: 0, B: 0, C: 0 }), 0.3);
  assert.equal(mixValid(null), false);
});

test('admin fishing api sends reasons and idempotency keys to the admin endpoints', async () => {
  const calls = [];
  const api = fishingAdminApi(async (...args) => { calls.push(args); return {}; }, () => 'k1');
  await api.overview();
  await api.updateMix('SHORE', { 'S+': '0', S: '0.5', A: '5.5', B: '22', C: '72' }, '조정');
  await api.updateSpecies('GOBY', { visible: false, reason: '숨김' });
  await api.setFlag('BOAT_FISHING', false, '점검');
  await api.forceRegister('p 1', 'MINNOW', 'QA');
  await api.resetCollection('p1', 'QA 초기화');
  assert.deepEqual(calls[0], ['GET', '/admin/fishing']);
  assert.deepEqual(calls[1], ['PUT', '/admin/fishing/grade-mix', { access: 'SHORE', percents: { 'S+': 0, S: 0.5, A: 5.5, B: 22, C: 72 }, reason: '조정' }, 'k1']);
  assert.deepEqual(calls[2], ['PUT', '/admin/fishing/species/GOBY', { visible: false, reason: '숨김' }, 'k1']);
  assert.deepEqual(calls[3], ['PUT', '/admin/fishing/flags/BOAT_FISHING', { enabled: false, reason: '점검' }, 'k1']);
  assert.equal(calls[4][1], '/admin/fishing/players/p%201/collection/MINNOW');
  assert.equal(calls[5][0], 'DELETE');
  assert.match(calls[5][1], /reason=QA%20%EC%B4%88%EA%B8%B0%ED%99%94$/);
});

test('unlock-all posts a reason with a key and player search reuses /admin/players', async () => {
  const calls = [];
  const api = fishingAdminApi(async (...args) => { calls.push(args); return args[0] === 'GET' ? { players: [{ id: 'p1' }] } : { added: 3 }; }, () => 'k2');
  assert.deepEqual(await api.unlockAll('p 1', 'QA 전체'), { added: 3 });
  assert.deepEqual(calls[0], ['POST', '/admin/fishing/players/p%201/collection/unlock-all', { reason: 'QA 전체' }, 'k2']);
  assert.deepEqual(await api.findPlayers(' 낚시왕 '), [{ id: 'p1' }]);
  assert.deepEqual(calls[1], ['GET', `/admin/players?q=${encodeURIComponent('낚시왕')}`]);
});

test('player search tolerates a response without players', async () => {
  const api = fishingAdminApi(async () => ({}), () => 'k');
  assert.deepEqual(await api.findPlayers('x'), []);
});

test('view collection is a plain GET without a key or reason', async () => {
  const calls = [];
  const api = fishingAdminApi(async (...args) => { calls.push(args); return { obtained: 0 }; }, () => 'k');
  assert.deepEqual(await api.viewCollection('p 1'), { obtained: 0 });
  assert.deepEqual(calls[0], ['GET', '/admin/fishing/players/p%201/collection']);
});

test('dex rows sort by rank and name unobtained species from speciesName', () => {
  const rows = dexRows({ species: [
    { code: 'GOBY', rank: 2, grade: 'C', obtained: false, speciesName: '망둥어', zones: ['HAN'] },
    { code: 'MINNOW', rank: 1, grade: 'C', obtained: true, name: '송사리', speciesName: '송사리', count: 4, bestCm: 11, bestSizeClass: 'LARGE', firstCaughtAt: '2026-11-01T00:00:00Z' },
  ] });
  assert.deepEqual(rows.map((r) => r.code), ['MINNOW', 'GOBY']);
  assert.equal(rows[0].name, '송사리');
  assert.equal(rows[0].count, 4);
  assert.equal(rows[0].bestCm, 11);
  assert.equal(rows[1].name, '망둥어');
  assert.equal(rows[1].obtained, false);
  assert.equal(rows[1].count, 0);
  assert.equal(rows[1].bestCm, null);
  assert.deepEqual(dexRows(null), []);
});

test('fishing pace panel reads the read-only pace endpoint and summarises the last 24 hours', async () => {
  const calls = [];
  const api = fishingAdminApi(async (...args) => { calls.push(args); return {}; }, () => 'k1');
  await api.pace();
  await api.pace(20);
  assert.deepEqual(calls[0], ['GET', '/admin/fishing/pace?limit=100']);
  assert.deepEqual(calls[1], ['GET', '/admin/fishing/pace?limit=20']);
  assert.equal(paceSummary([]), '최근 24시간 기록 없음');
  assert.equal(paceSummary(null), '최근 24시간 기록 없음');
  assert.equal(paceSummary([{ kind: 'COOLDOWN', count: 1, players: 1 }, { kind: 'WARN', count: 3, players: 2 }]),
    '쉬어가기 1회 (1명) · 경고 3회 (2명)');
  assert.equal(paceSummary([{ kind: 'OTHER', count: 9, players: 9 }]), '최근 24시간 기록 없음');
});

test('fishing pace release posts the player with a reason and an idempotency key', async () => {
  const calls = [];
  const api = fishingAdminApi(async (...args) => { calls.push(args); return { changed: true }; }, () => 'k9');
  assert.deepEqual(await api.releasePace('p 1', '오탐 구제'), { changed: true });
  assert.deepEqual(calls[0], ['POST', '/admin/fishing/pace/p%201/release', { reason: '오탐 구제' }, 'k9']);
});
