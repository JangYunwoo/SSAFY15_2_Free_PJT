// 에이전트 상세 관측 어댑터 (2026-11-07 터미널 2): 터미널 1 관측 API 전에는 /detail 을 같은 모양으로
// Value: protects=상세 4탭이 읽는 한 모양 · 원문 미노출 · 터미널 1 API 없을 때 폴백 · 다른 오류는 숨기지 않음; fails_when=계약 전환 때 화면이 깨짐; why_new=관측 계약 어댑터; seam=agentObservation.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LEGACY_DETAIL_PATH, OBSERVATION_PATH, OBSERVATION_READY, actionsByPhase, fromLegacyDetail, fromObservation, loadObservation, phaseOf } from '../admin/agentObservation.js';

const legacy = {
  doing: '낚시', waiting: null,
  goals: { goals: [
    { level: 'long', title: '내 집 마련', status: 'ACTIVE', progress: 0.2 },
    { level: 'mid', title: '집 구매', status: 'BLOCKED', progress: 0.38, doneWhen: { coins: 50000 }, blocker: 'INSUFFICIENT_FUNDS' },
    { level: 'short', title: '계약금 모으기', status: 'ACTIVE', progress: 0.5 },
    { level: 'short', title: '끝난 목표', status: 'DONE', progress: 1 },
  ] },
  timeline: [
    { at: '2026-11-07T01:00:00Z', activity: '낚시', status: 'RUNNING', detail: '계약금이 모자라 물고기를 팔려고' },
    { at: '2026-11-07T00:30:00Z', activity: '농사', status: 'FAILED', failure: 'PATH_NOT_FOUND' },
    { at: '2026-11-07T00:10:00Z', activity: '구경', status: 'DONE' },
  ],
  memories: [{ kind: 'episode', content: `민수랑 낚시함 ${'아주 긴 이야기 '.repeat(20)}`, origin: 'chat', counterpart: '민수', trust: 'said', at: '2026-11-06T00:00:00Z' }],
};

test('예전 상세 → 요약 세 줄(지금 · 왜 · 다음) · 목표 · 기억(요약만, 자름) · 행동 단계', () => {
  const o = fromLegacyDetail(legacy);
  assert.equal(o.source, 'legacy');
  assert.deepEqual(o.summary, { doing: '낚시', why: '계약금이 모자라 물고기를 팔려고', next: '계약금 모으기' });
  assert.equal(o.goals.long, '내 집 마련');
  assert.equal(o.goals.current, '집 구매');
  assert.equal(o.goals.progress, 0.38);
  assert.deepEqual(o.goals.doneWhen, { coins: 50000 });
  assert.equal(o.goals.blocked.title, '집 구매');
  assert.equal(o.goals.steps.length, 3, '끝난 목표는 빼고');
  assert.equal(o.memories[0].kind, '겪은 일');
  assert.equal(o.memories[0].trust, '상대가 한 말');
  assert.ok(o.memories[0].summary.length <= 80, '기억은 요약만 · 길면 자른다');
  assert.deepEqual(o.actions.map((a) => a.phase), ['running', 'failed', 'done']);
  assert.equal(o.actions[1].detail, 'PATH_NOT_FOUND');
});

test('빈 상세: 쉬는 중 · 목표 없음 · 빈 기억 · 빈 행동 (화면이 깨지지 않게)', () => {
  const o = fromLegacyDetail({ doing: '-' });
  assert.equal(o.summary.doing, '쉬는 중');
  assert.equal(o.summary.why, '정해 둔 목표 없음');
  assert.equal(o.summary.next, '다음 목표를 고르는 중');
  assert.deepEqual(o.memories, []);
  assert.deepEqual(o.actions, []);
  assert.equal(fromLegacyDetail(null), null);
});

test('터미널 1 관측 응답도 같은 모양으로 읽는다 (필드 이름이 달라도)', () => {
  const o = fromObservation({ summary: { currentAction: '농사', reasonSummary: '19:00 약속 전 수확', nextAction: '약속 장소로 이동' },
    goals: { longTerm: { title: '부자' }, activeGoal: { title: '농사 레벨', progress: 0.5, doneWhen: { level: 5 } }, blockers: [{ title: '씨앗', code: 'INSUFFICIENT_FUNDS' }] },
    actions: [{ at: 't', actionKey: 'farming', status: 'SUCCEEDED' }], memories: [{ kind: 'promise', summary: '민수와 19시 낚시' }] });
  assert.equal(o.source, 'observation');
  assert.deepEqual(o.summary, { doing: '농사', why: '19:00 약속 전 수확', next: '약속 장소로 이동' });
  assert.equal(o.goals.long, '부자');
  assert.equal(o.goals.progress, 0.5);
  assert.equal(o.goals.blocked.reason, 'INSUFFICIENT_FUNDS');
  assert.equal(o.actions[0].phase, 'done');
  assert.equal(o.memories[0].kind, '약속');
});

test('불러오기: 관측 API 준비 전에는 예전 상세만 부르고, 준비 뒤 404 면 폴백 · 다른 오류는 그대로 올린다', async () => {
  assert.equal(OBSERVATION_READY, false, '터미널 1 병합 전');
  const calls = [];
  const ok = async (m, path) => { calls.push(path); return legacy; };
  assert.equal((await loadObservation(ok, 'p1')).source, 'legacy');
  assert.deepEqual(calls, [LEGACY_DETAIL_PATH('p1')]);
  calls.length = 0;
  const missing = async (m, path) => { calls.push(path); if (path === OBSERVATION_PATH('p1')) { const e = new Error('없음'); e.status = 404; throw e; } return legacy; };
  assert.equal((await loadObservation(missing, 'p1', { ready: true })).source, 'legacy');
  assert.deepEqual(calls, [OBSERVATION_PATH('p1'), LEGACY_DETAIL_PATH('p1')]);
  const broken = async () => { const e = new Error('느림'); e.status = 0; throw e; };
  await assert.rejects(loadObservation(broken, 'p1', { ready: true }), /느림/);
  await assert.rejects(loadObservation(broken, 'p1'), /느림/);
  const live = async () => ({ summary: { doing: '낚시' } });
  assert.equal((await loadObservation(live, 'p1', { ready: true })).source, 'observation');
});

test('행동 기록 단계별 묶기 (최근 먼저) · 모르는 상태는 진행', () => {
  const g = actionsByPhase([{ at: '1', phase: 'done' }, { at: '3', phase: 'done' }, { at: '2', phase: 'failed' }]);
  assert.deepEqual(g.done.map((a) => a.at), ['3', '1']);
  assert.equal(g.failed.length, 1);
  assert.equal(phaseOf('weird'), 'running');
  assert.equal(phaseOf('cancelled'), 'cancelled');
});
