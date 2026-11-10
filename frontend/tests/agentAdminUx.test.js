// 에이전트 운영 화면 도우미 (2026-11-07 터미널 2)
// Value: protects=계정 유형 탭 · 목록 서버 질의 · 6칸 요약 · 대화 빈도 단계 · 출퇴근 반영 표시 · 빈/오류/느린 상태; fails_when=AI 가 실제 유저 칸에 섞이거나 반영 전 성공 표시; why_new=관리자 UX 개편; seam=agentAdminUx.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACCOUNT_TABS, CREATE_ACTIONS, LIST_DEFAULTS, TALK_LEVELS, accountBadge, accountTabCount, accountTypeLabel, aiUsageSummary, boardQuery, goalText, lastFailureText, listState, locationText, progressCell, waitText, movementSummaryText, movementText, pageButtons,
  presenceText, problemText, profileChangeLines, progressText, readListPrefs, saveListPrefs, talkLevel, validClock, validationLine, workforceStatus,
} from '../admin/agentAdminUx.js';

test('계정 유형: 서버 값만 쓰고(닉네임처럼 생겨도 추정 안 함), 실제 유저는 배지 없음 · 모르는 값은 유형 없음', () => {
  assert.equal(accountBadge('REAL_USER'), '');
  assert.equal(accountBadge('AI_AGENT'), 'AI');
  assert.equal(accountBadge('ADMIN'), '관리자');
  assert.equal(accountBadge('GUEST_BOT'), '봇');
  assert.equal(accountBadge(undefined), '유형 없음');
  assert.equal(accountBadge('WHAT'), '유형 없음');
  assert.equal(accountTypeLabel('TEST_ACCOUNT'), '시험 계정');
  assert.deepEqual(ACCOUNT_TABS.map((t) => t.type), ['REAL_USER', 'AI_AGENT', 'ADMIN', 'TEST']);
});

test('탭 숫자: 유형별로 따로 세고 시험 탭은 봇 + 시험 계정(삭제 제외) — 한 계정을 두 번 세지 않는다', () => {
  const summary = { byType: {
    REAL_USER: { active: 120, online: 9, deleted: 4, total: 124 }, AI_AGENT: { active: 50, online: 30, deleted: 0, total: 50 },
    ADMIN: { active: 3, online: 1, deleted: 0, total: 3 }, GUEST_BOT: { active: 10, online: 0, deleted: 2, total: 12 }, TEST_ACCOUNT: { active: 5, online: 0, deleted: 0, total: 5 },
  } };
  assert.equal(accountTabCount(summary, 'REAL_USER'), 120);
  assert.equal(accountTabCount(summary, 'AI_AGENT'), 50);
  assert.equal(accountTabCount(summary, 'TEST'), 15);
  assert.equal(accountTabCount({}, 'AI_AGENT'), 0);
  assert.equal(accountTabCount(null, 'TEST'), 0);
});

test('목록 질의: 쪽 · 크기는 늘 보내고, 기본값과 같은 필터는 뺀다', () => {
  assert.equal(boardQuery({}), 'page=1&size=20');
  assert.equal(boardQuery({ page: 3, size: 50, q: '수달', status: 'online', place: 'coex', goal: '집', problem: 'high', sort: 'name' }),
    'page=3&size=50&q=%EC%88%98%EB%8B%AC&status=online&place=coex&goal=%EC%A7%91&problem=high');
  assert.equal(boardQuery({ ...LIST_DEFAULTS, q: '' }), 'page=1&size=20');
});

test('운영자 설정: 페이지 크기 · 정렬만 기억하고, 이상한 값 · 막힌 저장소면 기본값', () => {
  const store = new Map();
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
  assert.deepEqual(readListPrefs(storage), { size: 20, sort: 'name' });
  assert.equal(saveListPrefs(storage, { size: 50, sort: 'progress' }), true);
  assert.deepEqual(readListPrefs(storage), { size: 50, sort: 'progress' });
  store.set('admin.agentList.v1', JSON.stringify({ size: 9999, sort: 'drop table' }));
  assert.deepEqual(readListPrefs(storage), { size: 20, sort: 'name' });
  const blocked = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  assert.deepEqual(readListPrefs(blocked), { size: 20, sort: 'name' });
  assert.equal(saveListPrefs(blocked, { size: 10, sort: 'name' }), false);
  assert.deepEqual(readListPrefs(null), { size: 20, sort: 'name' });
});

test('6칸 요약: 접속 · 출근 한 줄, 목표 · 진행률, 경고 여러 개는 "문제 n개" 하나', () => {
  assert.equal(presenceText({ status: '접속 중', onDuty: true }), '접속 중 · 출근');
  assert.equal(presenceText({ status: '접속 안 함', onDuty: false }), '접속 안 함 · 퇴근');
  assert.equal(presenceText({ status: '꺼짐', onDuty: true }), '꺼짐');
  assert.equal(goalText({ goalSummary: '집 구매 38%' }), '집 구매');
  assert.equal(goalText({ longGoal: '메인스토리 끝까지' }), '메인스토리 끝까지');
  assert.equal(goalText({}), '-');
  assert.equal(progressText({ goalProgress: 0.384 }), '38%');
  assert.equal(progressText({ goalProgress: 7 }), '100%');
  assert.equal(progressText({}), '-');
  assert.deepEqual(problemText({ problems: 3, severity: 'high' }), { text: '문제 3개', severity: 'high' });
  assert.deepEqual(problemText({ warnings: [{}, {}] }), { text: '문제 2개', severity: 'medium' });
  assert.deepEqual(problemText({ problems: 0 }), { text: '-', severity: 'none' });
});

test('쪽 번호: 처음 · 끝 + 현재 앞뒤 두 쪽', () => {
  assert.deepEqual(pageButtons(1, 1), [1]);
  assert.deepEqual(pageButtons(5, 10), [1, 3, 4, 5, 6, 7, 10]);
  assert.deepEqual(pageButtons(1, 0), [1]);
});

test('목록 상태: 오류는 다시 시도, 느린 응답은 안내 + 다시 시도, 빈 목록은 필터 탓인지 에이전트가 없는지 구분', () => {
  assert.deepEqual(listState({ error: '시간 초과' }), { kind: 'error', text: '목록을 못 불러왔어요: 시간 초과', retry: true });
  assert.equal(listState({ loading: true, data: null }).kind, 'loading');
  assert.equal(listState({ loading: true, data: null }).retry, false);
  assert.equal(listState({ loading: true, data: null, slow: true }).retry, true);
  assert.match(listState({ data: { agents: [], allAgents: 50 } }).text, /필터/);
  assert.match(listState({ data: { agents: [], allAgents: 0 } }).text, /새로 만들어/);
  assert.equal(listState({ loading: true, data: { agents: [{}] } }).kind, 'ok', '다시 읽는 중에도 이전 목록은 보인다');
});

test('생성 버튼 네 개 · 대화 빈도는 다섯 단계 말로 (숫자 노출 없음)', () => {
  assert.deepEqual(CREATE_ACTIONS.map((a) => a.label), ['생활형 랜덤 생성', '게임형 랜덤 생성', 'AI로 생성', '새 초안 만들기']);
  assert.deepEqual(TALK_LEVELS.map((l) => l.label), ['매우 적음', '적음', '보통', '많음', '매우 많음']);
  assert.equal(talkLevel(100).label, '매우 많음');
  assert.equal(talkLevel(0).label, '매우 적음');
  assert.equal(talkLevel(55).label, '보통');
  assert.equal(talkLevel('x').label, '매우 적음');
  for (const l of TALK_LEVELS) assert.equal(talkLevel(l.value), l, '단계 값을 고르면 같은 단계');
});

test('행동 프로필 다시 만들기: 바뀐 칸만 전 → 후, 바뀐 게 없으면 null (성공으로 보이지 않게)', () => {
  assert.equal(profileChangeLines([]), null);
  assert.equal(profileChangeLines(undefined), null);
  assert.deepEqual(profileChangeLines([{ field: 'activeHours', label: '접속 시간대', before: [19, 23], after: [8, 12] }, { field: 'x', before: null, after: 3 }]),
    ['접속 시간대: 19 · 23 → 8 · 12', 'x: 없음 → 3']);
});

test('검증 단계 한 줄: 통과 ✓ · 문제 ✕(이유) · 관리자 승인 대기 …', () => {
  assert.equal(validationLine([{ label: '형식', ok: true }, { label: '닉네임', ok: false, problems: ['숫자 꼬리'] }, { label: '관리자 저장 승인', ok: null }]),
    '✓ 형식 · ✕ 닉네임 (숫자 꼬리) · … 관리자 저장 승인');
  assert.equal(validationLine(null), '');
});

test('출퇴근: 실행기가 새 버전을 읽어야 "반영됨", 아직이면 반영 중, 2분 넘게 못 읽으면 전달 실패 (성공 토스트 금지)', () => {
  const base = { mode: 'fixed', fixedOn: '09:00', fixedOff: '22:00', onDutyNow: 12, agents: 50, disabled: 2, nextSwitchAt: '2026-11-07T13:00:00Z' };
  const waiting = workforceStatus({ ...base, delivery: { acked: 10, targets: 48, waiting: 38, failed: 0, confirmed: false } });
  assert.equal(waiting.applied, '매일 09:00 출근 · 22:00 퇴근');
  assert.equal(waiting.delivery.kind, 'waiting');
  assert.equal(waiting.canToast, false);
  assert.match(waiting.counts, /출근 12명 \/ 전체 50명 · 꺼짐 2명/);
  assert.ok(waiting.next);
  const failed = workforceStatus({ ...base, delivery: { acked: 40, targets: 48, failed: 8, confirmed: false, notReached: ['가', '나', '다', '라'] } });
  assert.equal(failed.delivery.kind, 'error');
  assert.match(failed.delivery.text, /전달 실패 8명 \(가, 나, 다 …\)/);
  assert.equal(failed.canToast, false);
  const ok = workforceStatus({ ...base, mode: 'auto', nextSwitchAt: null, delivery: { acked: 48, targets: 48, confirmed: true } });
  assert.equal(ok.canToast, true);
  assert.equal(ok.applied, '자동 교대');
  assert.equal(ok.next, null);
  assert.equal(workforceStatus(null), null);
  assert.equal(validClock('09:30'), true);
  assert.equal(validClock('9:30'), false);
  assert.equal(validClock('24:00'), false);
});

test('이동 칸: 막힘이 먼저 · 수단 → 목적지 · 서 있으면 - (작업지시 1번 이동 관측)', () => {
  assert.equal(movementText({}), '-');
  assert.equal(movementText({ travel: '차', destination: 'coex' }), '차 → coex');
  assert.equal(movementText({ travel: '지하철 (타는 중)' }), '지하철 (타는 중)');
  assert.equal(movementText({ travel: '걷기', destination: 'coex', stuck: { reason: '길이 막힘', seconds: 15 } }), '막힘 15초 · 길이 막힘');
  assert.equal(movementText({ stuck: { seconds: 'x' } }), '막힘 0초 · 막힘');
});

test('이동 요약 숫자 칸: 아직 없으면 … · 있으면 이동 · 막힘 수', () => {
  assert.equal(movementSummaryText(null), '…');
  assert.equal(movementSummaryText({ moving: 12, stuckCount: 2 }), '이동 12 · 막힘 2');
  assert.equal(movementSummaryText({}), '이동 0 · 막힘 0');
});

test('AI 안정성 요약: 성공·실패율, 평균/p95, 실행·대기, 막힘, 재시도 복구를 한눈에 표시한다', () => {
  assert.deepEqual(aiUsageSummary({
    summary: { successRate: 0.92, failureRate: 0.08, avgLatencyMs: 420, p95LatencyMs: 980, stuckAgents: 3, stuckLong: 1 },
    gate: { mode: 'AI', active: 2, maxConcurrent: 4, waiting: 5, recoveredByRetry: 7, fallbacks: 2 },
  }), {
    mode: 'AI', successRate: '92%', failureRate: '8%', latency: '420ms / 980ms', queue: '2/4 실행 · 5 대기',
    stuck: '3명 · 장기 1명', retry: '7건 복구 · 규칙 전환 2건',
  });
  assert.deepEqual(aiUsageSummary(), {
    mode: 'UNKNOWN', successRate: '0%', failureRate: '0%', latency: '0ms / 0ms', queue: '0/0 실행 · 0 대기',
    stuck: '0명 · 장기 0명', retry: '0건 복구 · 규칙 전환 0건',
  });
});

test('목록 칸 (작업지시 6번 순서): 현재 위치 · 대기 이유 · 최근 실패 · 진행도', () => {
  const label = (p) => (p === 'world' ? '섬' : p);
  assert.equal(locationText({ place: 'world' }, label), '섬');
  assert.equal(locationText({ place: 'world', travel: '차', destination: 'coex' }, label), '섬 · 차 → coex');
  assert.equal(locationText({}, label), '-');
  assert.equal(waitText({ waiting: '빈자리 기다림' }), '빈자리 기다림');
  assert.equal(waitText({ waiting: '빈자리 기다림', stuck: { reason: '길이 막힘', seconds: 12 } }), '막힘 12초 · 길이 막힘');
  assert.equal(waitText({}), '-');
  assert.equal(lastFailureText({}), '-');
  assert.equal(lastFailureText({ lastFailure: { activity: '농사', failure: 'TRAVEL_FAILED' } }), '농사 · TRAVEL_FAILED');
  assert.equal(progressCell({ goalSummary: '집 구매 38%', goalProgress: 0.38 }), '집 구매 38%');
  assert.equal(progressCell({ goalProgress: 0.5 }), '50%');
  assert.equal(progressCell({}), '-');
});
