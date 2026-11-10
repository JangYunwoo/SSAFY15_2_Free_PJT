import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { MENU, TABS, parseRoute, routeHash, tabLabel, groupOf } from '../admin/adminNav.js';

// 관리자 왼쪽 메뉴 · 주소(#탭): 새로고침 · 뒤로가기에도 보던 화면 그대로

test('메뉴: 여섯 묶음(에이전트 운영이 맨 위), 탭 이름이 겹치지 않고, 활동 중 계정은 바로 연다', () => {
  assert.deepEqual(MENU.map((g) => g.label), ['에이전트 운영', '유저', '분석', '개발용', '콘텐츠 · 운영', '오늘 할 일']);
  assert.deepEqual(MENU.find((g) => g.id === 'agents').tabs.map(([, l]) => l),
    ['전체 현황', '에이전트 목록', '새 에이전트 만들기', '근무 · 인원', '대화 관리']);
  // 합친 메뉴의 옛 주소는 새 화면으로 (경고 · 실패 → 목록 [문제 있음], 고급 후보 관리 → 대화 관리 [검토 대기])
  assert.deepEqual(parseRoute('#agent-alerts'), { tab: 'agent-list', player: null, filter: 'problem' });
  assert.deepEqual(parseRoute('#agent-utterances'), { tab: 'agent-dialogue', player: null, filter: 'review' });
  assert.equal(groupOf('agents'), 'agents', '옛 #agents 주소는 전체 현황으로');
  const ids = TABS.map(([id]) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(!ids.includes('online'));
  assert.equal(groupOf('active-accounts'), 'users');
  assert.equal(groupOf('heatmap'), 'analytics');
  assert.equal(tabLabel('heatmap'), '섬 지도');
});

test('주소 → 화면: 아는 탭 · 유저 id · 예전 #online · 모르는 탭', () => {
  assert.deepEqual(parseRoute('#audit'), { tab: 'audit', player: null, filter: null });
  const id = '0a1b2c3d-1111-2222-3333-444455556666';
  assert.deepEqual(parseRoute(`#players/${id}`), { tab: 'players', player: id, filter: null });
  assert.deepEqual(parseRoute('#players/not-a-uuid'), { tab: 'players', player: null, filter: null });
  assert.deepEqual(parseRoute('#online'), { tab: 'players', player: null, filter: 'online' });
  assert.deepEqual(parseRoute('#active-accounts'), { tab: 'active-accounts', player: null, filter: null });
  assert.equal(parseRoute('#nope').tab, 'dashboard');
  assert.equal(parseRoute('').tab, 'dashboard');
  assert.equal(parseRoute('#audit/x').player, null, '유저 탭이 아니면 id 를 남기지 않는다');
});

test('화면 → 주소: 왕복이 같고, 유저 id 는 유저 탭에만', () => {
  for (const [id] of TABS) assert.equal(parseRoute(routeHash({ tab: id })).tab, id);
  const pid = '0a1b2c3d-1111-2222-3333-444455556666';
  assert.equal(routeHash({ tab: 'players', player: pid }), `#players/${pid}`);
  assert.equal(routeHash({ tab: 'audit', player: pid }), '#audit');
  assert.equal(routeHash({ tab: 'online' }), '#online');
  assert.equal(routeHash({ tab: '??' }), '#dashboard');
});

test('화면 파일 나누기: AdminApp 은 메뉴 · 주소만, 큰 화면은 따로 파일', () => {
  const app = readFileSync(new URL('../admin/AdminApp.jsx', import.meta.url), 'utf8');
  assert.ok(app.split('\n').length < 200, 'AdminApp.jsx 는 짧게');
  assert.match(app, /hashchange/);
  for (const f of ['Players.jsx', 'Notices.jsx', 'Audit.jsx', 'Ops.jsx', 'Npc.jsx', 'Login.jsx']) {
    assert.ok(readdirSync(new URL('../admin/', import.meta.url)).includes(f), f);
  }
  const players = readFileSync(new URL('../admin/Players.jsx', import.meta.url), 'utf8');
  assert.match(players, /filter === 'online' && type === 'REAL_USER' && <OnlinePlayers/);
});
