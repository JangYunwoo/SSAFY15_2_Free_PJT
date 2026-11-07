// 에이전트 상세 관측 어댑터 (2026-11-07 터미널 2): 터미널 1 관측 API 전에는 /detail 을 같은 모양으로
// Value: protects=상세 4탭이 읽는 한 모양 · 원문 미노출 · 터미널 1 API 없을 때 폴백 · 다른 오류는 숨기지 않음; fails_when=계약 전환 때 화면이 깨짐; why_new=관측 계약 어댑터; seam=agentObservation.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS_PATH, LEGACY_DETAIL_PATH, OBSERVATION_PATH, OBSERVATION_READY, actionsByPhase, activityLabel, fromLegacyDetail, fromObservation, loadObservation, phaseOf } from '../admin/agentObservation.js';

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

const observability = {
  currentAction: { actionKey: 'a1', activity: 'farming', status: 'DONE', outcome: 'DONE_UNVERIFIED' },
  why: { reasonCode: 'GOAL_STEP', reasonSummary: '19:00 낚시 약속 전에 수확' },
  next: { source: 'agenda', activity: 'fishing' },
  currentGoal: { key: 'mid.home', title: '집 구매', status: 'ACTIVE', progress: 0.42, lastProgressAt: '2026-11-07T02:00:00Z' },
  recentFailures: [{ activity: 'fishing', failureClass: 'PATH_NOT_FOUND' }],
  aiMode: 'RULE',
};
const actions = { items: [
  { activity: 'farming', status: 'DONE', outcome: 'SUCCEEDED', lifecycle: { selectedAt: '2026-11-07T02:00:00Z', startLagSec: 3 }, evidence: { level: 'both' } },
  { activity: 'fishing', status: 'FAILED', outcome: 'FAILED', failureClass: 'PATH_NOT_FOUND', recovery: 'FALLBACK', lifecycle: { selectedAt: '2026-11-07T01:00:00Z' }, evidence: { level: null } },
  { activity: 'buy_home', status: 'DONE', outcome: 'DONE_UNVERIFIED', lifecycle: { selectedAt: '2026-11-07T00:00:00Z' }, evidence: { level: 'server' } },
] };

test('터미널 1 관측 API: 지금 · 왜 · 다음은 서버 판단 · 행동 원장에서, 목표 나무 · 기억은 예전 상세에서 (내부 코드는 한국어로)', () => {
  const o = fromObservation(observability, actions, legacy);
  assert.equal(o.source, 'observation');
  assert.deepEqual(o.summary, { doing: '농사 (완료 (증거 부족))', why: '19:00 낚시 약속 전에 수확', next: '낚시' });
  assert.equal(o.goals.current, '집 구매');
  assert.equal(o.goals.progress, 0.42);
  assert.equal(o.goals.long, '내 집 마련', '장기 목표는 상세에서');
  assert.equal(o.memories.length, 1, '기억은 상세에서');
  assert.deepEqual(o.actions.map((a) => [a.activity, a.phase]), [['농사', 'done'], ['낚시', 'failed'], ['집 사기', 'done']]);
  assert.match(o.actions[1].detail, /PATH_NOT_FOUND · 복구 FALLBACK/);
  assert.match(o.actions[2].detail, /증거 부족/);
  assert.deepEqual(o.evidence, [{ activity: '농사', level: 'both' }, { activity: '집 사기', level: 'server' }]);
  assert.equal(o.aiMode, 'RULE');
  const empty = fromObservation({ currentAction: null, why: null, next: { source: 'goal', activity: '현금 모으기' } }, null, null);
  assert.deepEqual(empty.summary, { doing: '쉬는 중', why: '기록된 판단 없음', next: '현금 모으기' });
  assert.equal(activityLabel('place:coex'), '장소 이동');
  assert.equal(activityLabel(null), '-');
});

test('불러오기: 상세 · 관측 · 행동 기록을 함께 부르고, 관측 API 가 없거나 실패하면 상세만으로 + 이유, 상세가 실패하면 오류', async () => {
  assert.equal(OBSERVATION_READY, true, '터미널 1 병합 뒤');
  const calls = [];
  const all = async (m, path) => { calls.push(path); if (path === OBSERVATION_PATH('p1')) return observability; if (path === ACTIONS_PATH('p1')) return actions; return legacy; };
  assert.equal((await loadObservation(all, 'p1')).source, 'observation');
  assert.deepEqual(calls.sort(), [ACTIONS_PATH('p1'), LEGACY_DETAIL_PATH('p1'), OBSERVATION_PATH('p1')].sort());
  const missing = async (m, path) => { if (path === LEGACY_DETAIL_PATH('p1')) return legacy; const e = new Error('없음'); e.status = 404; throw e; };
  const old = await loadObservation(missing, 'p1');
  assert.equal(old.source, 'legacy');
  assert.match(old.degraded, /옛 서버/);
  const slow = async (m, path) => { if (path === LEGACY_DETAIL_PATH('p1')) return legacy; const e = new Error('시간 초과'); e.status = 0; throw e; };
  assert.match((await loadObservation(slow, 'p1')).degraded, /관측 API 실패: 시간 초과/);
  const noActions = async (m, path) => { if (path === ACTIONS_PATH('p1')) throw new Error('x'); return path === OBSERVATION_PATH('p1') ? observability : legacy; };
  assert.equal((await loadObservation(noActions, 'p1')).actions.length, 3, '행동 기록 API 가 실패하면 상세의 24시간 기록');
  const broken = async () => { const e = new Error('상세 실패'); e.status = 500; throw e; };
  await assert.rejects(loadObservation(broken, 'p1'), /상세 실패/);
  const legacyOnly = await loadObservation(all, 'p1', { ready: false });
  assert.equal(legacyOnly.source, 'legacy');
});

test('행동 기록 단계별 묶기 (최근 먼저) · 모르는 상태는 진행', () => {
  const g = actionsByPhase([{ at: '1', phase: 'done' }, { at: '3', phase: 'done' }, { at: '2', phase: 'failed' }]);
  assert.deepEqual(g.done.map((a) => a.at), ['3', '1']);
  assert.equal(g.failed.length, 1);
  assert.equal(phaseOf('weird'), 'running');
  assert.equal(phaseOf('cancelled'), 'cancelled');
});
