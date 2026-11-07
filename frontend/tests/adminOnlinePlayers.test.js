import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KIND_LABEL, activityLabel, filterOnline, kindOf, onlineSummary, stateLabel } from '../admin/onlinePlayers.js';

// 관리자 [접속 중]: 서버가 보낸 구분(사용자 · AI 에이전트 · 손님)과 상태를 그대로 보이고, 숫자 칸으로 거른다

const players = [
  { publicId: 'm1', playerId: 'a', name: '철수', member: true, kind: 'human', state: 'active' },
  { publicId: 'm2', playerId: 'b', name: '바다', member: true, kind: 'agent', state: 'away', activity: 'fishing' },
  { publicId: 'g1', playerId: null, name: '손님', member: false, kind: 'guest', state: 'reconnecting' },
];

test('구분: 서버 kind 를 쓰고, 예전 응답(kind 없음)은 회원=사용자 · 아니면 손님', () => {
  assert.deepEqual(players.map(kindOf), ['human', 'agent', 'guest']);
  assert.equal(kindOf({ member: true }), 'human');
  assert.equal(kindOf({ member: false }), 'guest');
  assert.equal(kindOf({ member: true, kind: 'robot' }), 'human', '모르는 값은 믿지 않는다');
  assert.equal(KIND_LABEL.agent, 'AI 에이전트');
});

test('상태 글자: 활동 중 · 자리 비움 · 다시 연결 중, 예전 응답은 away/reconnecting 으로', () => {
  assert.deepEqual(players.map(stateLabel), ['🟢 활동 중', '💤 자리 비움', '다시 연결 중']);
  assert.equal(stateLabel({ away: true }), '💤 자리 비움');
  assert.equal(stateLabel({ reconnecting: true, away: true }), '다시 연결 중');
  assert.equal(activityLabel('fishing'), '낚시');
  assert.equal(activityLabel('newthing'), 'newthing');
  assert.equal(activityLabel(null), '');
});

test('요약: 서버 숫자를 쓰고, 없으면 목록으로 센다', () => {
  const s = onlineSummary({ count: 3, connections: 5, max: 300, humans: 2, members: 1, guests: 1, agents: 1, players });
  assert.deepEqual(s, { total: 3, connections: 5, max: 300, humans: 2, members: 1, guests: 1, agents: 1 });
  const legacy = onlineSummary({ count: 3, max: 10, players });
  assert.equal(legacy.agents, 1);
  assert.equal(legacy.humans, 2);
  assert.equal(onlineSummary(null).total, 0);
});

test('거르기: 실제 사용자는 회원+손님, 에이전트는 에이전트만', () => {
  assert.equal(filterOnline(players, 'all').length, 3);
  assert.deepEqual(filterOnline(players, 'human').map((p) => p.publicId), ['m1', 'g1']);
  assert.deepEqual(filterOnline(players, 'agent').map((p) => p.publicId), ['m2']);
  assert.deepEqual(filterOnline(undefined, 'agent'), []);
});

test('화면: 배지 · 구분 칸 · 연결 수를 그린다', () => {
  const src = readFileSync(new URL('../admin/OnlinePlayers.jsx', import.meta.url), 'utf8');
  assert.match(src, /kind-badge/);
  assert.match(src, /실제 사용자/);
  assert.match(src, /AI 에이전트/);
  assert.match(src, /p\.connections > 1/);
});
