import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  battleEndReason, battleOpsApi, durationBars, durationsPath, durationText, endReasonRows, endResultText, nodeText, zoneText,
} from '../admin/battleOps.js';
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
  const nav = readFileSync(new URL('../admin/adminNav.js', import.meta.url), 'utf8');
  assert.match(nav, /\['battle', '배틀 경기'\]/);
  const app = readFileSync(new URL('../admin/AdminApp.jsx', import.meta.url), 'utf8');
  assert.match(app, /tab === 'battle' && <BattleOps \/>/);
});

// 5번 추가할 일 2장 B-4: 한 판 길이 분포 막대 (60초 칸 · 목표 8~12분 띠 · p50/p90 표시)

const report = {
  days: 14, target: { minSec: 480, maxSec: 720 }, zoneCloseSec: 480, matches: 6, estimated: 1, p50Sec: 275, p90Sec: 440,
  buckets: Array.from({ length: 10 }, (_, i) => ({ fromSec: i * 60, toSec: (i + 1) * 60, count: [1, 1, 0, 0, 1, 1, 1, 1, 0, 0][i] })),
};

test('분포 막대: 칸 10개 · 라벨 "0~1분" · 0판 칸 폭 0 · 최대 칸 100%', () => {
  const bars = durationBars({ ...report, buckets: report.buckets.map((b, i) => (i === 4 ? { ...b, count: 4 } : b)) });
  assert.equal(bars.length, 10);
  assert.equal(bars[0].label, '0~1분');
  assert.equal(bars[9].label, '9~10분');
  assert.equal(bars[2].widthPct, 0);
  assert.equal(bars[4].widthPct, 100);
  assert.equal(bars[0].widthPct, 25);
});

test('분포 막대: 목표 띠는 8~10분 칸만 (480초 경계 칸 7~8분은 밖), p50 · p90 은 그 초가 든 칸에', () => {
  const bars = durationBars(report);
  assert.deepEqual(bars.map((b) => b.inTarget), [false, false, false, false, false, false, false, false, true, true]);
  assert.deepEqual(bars[4].marks, ['p50']);
  assert.deepEqual(bars[7].marks, ['p90']);
  assert.deepEqual(durationBars({ ...report, p50Sec: 60, p90Sec: 59 })[1].marks, ['p50']);
  assert.deepEqual(durationBars({ ...report, p50Sec: 60, p90Sec: 59 })[0].marks, ['p90']);
  assert.deepEqual(durationBars({ ...report, p90Sec: 650 })[9].marks, ['p90']);
});

test('분포 막대: 값이 없거나 이상하면 빈 줄 · 0판 (화면만 방어)', () => {
  assert.deepEqual(durationBars(null), []);
  assert.deepEqual(durationBars({ buckets: 'x' }), []);
  const bars = durationBars({ buckets: [{ fromSec: 0, toSec: 60, count: -3 }, { fromSec: 60, toSec: 120, count: 'abc' }] });
  assert.deepEqual(bars.map((b) => b.count), [0, 0]);
  assert.deepEqual(bars.map((b) => b.inTarget), [false, false]);
});

test('끝난 이유 표: 많은 순 · 비율 · 0 빼기, 시간 문구 · days 는 1~90 정수만', () => {
  assert.deepEqual(endReasonRows({ time_limit: 1, last_standing: 3, admin: 0 }).map((r) => [r.reason, r.count, r.pct]),
    [['last_standing', 3, 75], ['time_limit', 1, 25]]);
  assert.equal(endReasonRows({ countdown_cancel: 1 })[0].label, '카운트다운 취소');
  assert.equal(durationText(402), '6분 42초');
  assert.equal(durationText(480), '8분');
  assert.equal(durationText(59.9), '1분');
  assert.equal(durationText(null), '-');
  assert.equal(durationsPath(30), '/admin/battle/durations?days=30');
  for (const bad of [0, 91, 1.5, '14;DROP', undefined]) assert.equal(durationsPath(bad), '/admin/battle/durations?days=14');
});
