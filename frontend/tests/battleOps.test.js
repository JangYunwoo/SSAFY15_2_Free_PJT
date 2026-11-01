import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { battleEndReason, battleOpsApi, endResultText, nodeText, zoneText } from '../admin/battleOps.js';
import { BATTLE_ADMIN_END_TEXT, battleAdminEnded, battleRoundPresentation, battleWinnerPresentation } from '../src/game/minigames/battleResults.js';

// 5번 추가할 일 1장: 관리자 배틀 경기 화면 (사유 규칙 · 두 번 눌러도 요청 1번) + 강제 종료된 판 결과 문구

test('강제 종료 사유: 앞뒤 공백 빼고 2~200자(코드포인트) · 제어 문자 없음, 아니면 null (버튼 막힘)', () => {
  assert.equal(battleEndReason('  점검  '), '점검');
  assert.equal(battleEndReason('😀'.repeat(200)), '😀'.repeat(200));
  for (const bad of [undefined, null, '', '   ', 'a', '가'.repeat(201), '😀'.repeat(201), '줄\n바꿈', '벨\u0007', 42]) {
    assert.equal(battleEndReason(bad), null, String(bad));
  }
});

test('사유 없으면 요청을 보내지 않는다', async () => {
  const calls = [];
  const api = battleOpsApi((...args) => { calls.push(args); return Promise.resolve({}); });
  await assert.rejects(api.end('room-1', ' '), /2~200자/);
  assert.equal(calls.length, 0);
});

test('요청 중 두 번 클릭 → 요청 1번 (같은 결과를 같이 기다림), 끝난 뒤에는 다시 보낼 수 있다', async () => {
  const calls = [];
  let resolve;
  const api = battleOpsApi((method, path, body) => {
    calls.push({ method, path, body });
    return new Promise((r) => { resolve = r; });
  });
  const a = api.end('room-1', '버그로 중단');
  const b = api.end('room-1', '버그로 중단');
  assert.equal(api.busy('room-1'), true);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], { method: 'POST', path: '/admin/battle/matches/room-1/end', body: { reason: '버그로 중단' } });
  resolve({ ended: true, alreadyEnded: false, auditSaved: true, phaseBefore: 'playing' });
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra, rb);
  assert.equal(api.busy('room-1'), false);
  api.end('room-1', '다시');
  await Promise.resolve();
  assert.equal(calls.length, 2);
});

test('화면 표시 문구: 노드 · 안전 구역 · 결과', () => {
  assert.equal(nodeText({ url: 'self', ok: true, color: 'blue', battle: true }), 'self (blue) 정상');
  assert.equal(nodeText({ url: 'http://r', ok: true, battle: false }), 'http://r 배틀 없음');
  assert.match(nodeText({ url: 'http://x', ok: false, error: 'ResourceAccessException' }), /닿지 않음/);
  assert.equal(zoneText({ stage: 1, stages: 9, radius: 110, nextRadius: 75, shrinkInSec: 60 }), '1/9단계 · 110m → 75m · 60초 뒤 수축');
  assert.match(endResultText({ alreadyEnded: true, auditSaved: true }), /이미 강제 종료/);
  assert.match(endResultText({ alreadyEnded: false, auditSaved: false, phaseBefore: 'playing' }), /경기 중.*보상 없음.*저장 중/);
});

test('운영자가 끝낸 판 결과: "운영자가 경기를 종료했어요 · 이번 경기는 기록 · 경험치가 없어요", 우승자 없음', () => {
  const room = { phase: 'finished', aborted: true, endReason: 'admin', practice: false, resultSaved: false, gameMode: 'solo',
    players: [{ id: 'a', alive: true, placement: 1, name: 'A' }, { id: 'b', alive: true, placement: 0, name: 'B' }] };
  assert.equal(battleAdminEnded(room), true);
  const round = battleRoundPresentation(room, room.players[0]);
  assert.equal(round.status, BATTLE_ADMIN_END_TEXT);
  assert.equal(round.status, '운영자가 경기를 종료했어요 · 이번 경기는 기록 · 경험치가 없어요');
  assert.equal(round.canSpectate, false);
  assert.equal(battleWinnerPresentation(room), null);
  // 자연 종료는 예전 그대로
  const normal = { ...room, aborted: undefined, endReason: 'last_standing' };
  assert.equal(battleAdminEnded(normal), false);
  assert.equal(battleRoundPresentation(normal, room.players[0]).status, '경기 기록 저장 중…');
  assert.match(readFileSync(new URL('../src/game/minigames/battleResultView.js', import.meta.url), 'utf8'), /battleAdminEnded\(room\)\?'aborted'/);
});

test('관리자 콘솔: 배틀 경기 탭 id 는 battle (운영 개요 링크와 같음)', () => {
  const app = readFileSync(new URL('../admin/AdminApp.jsx', import.meta.url), 'utf8');
  assert.match(app, /\['battle', '배틀 경기'\]/);
  assert.match(app, /tab === 'battle' && <BattleOps \/>/);
});
