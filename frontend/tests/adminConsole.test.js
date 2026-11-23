import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { call, invalidateSession } from '../src/api/v1.js';
import { adminApi, adminReason, doneText, campaignBody, coinAdjustment, dashboardInsights, gateFromError, linePath, toCsv } from '../admin/adminApi.js';

// 관리자 콘솔 (server-scale-and-admin.md S11): 로그인 가드 · 버튼이 부르는 API · CSV · 캠페인 입력

const response = (data, status = 200) => new Response(JSON.stringify(data), { status });

/** 부른 것을 적어 두는 가짜 call */
function recorder(reply = {}) {
  const calls = [];
  const fake = (method, path, body, key, timeout) => { calls.push({ method, path, body, key, timeout }); return Promise.resolve(reply); };
  return { calls, api: adminApi(fake, () => 'key-1') };
}

test('로그인 가드: 관리자 확인이 401 이면 로그인, 403 이면 권한 없음 화면 (실제 call · fetch)', async () => {
  invalidateSession();
  const seen = [];
  globalThis.fetch = async (url) => { seen.push(url); return response({ code: 'UNAUTHORIZED', message: '로그인' }, 401); };
  const api = adminApi(call);
  await assert.rejects(api.check(), (e) => gateFromError(e) === 'login');
  assert.equal(seen[0], '/api/v1/admin/audit?limit=1');

  invalidateSession();
  globalThis.fetch = async () => response({ code: 'NOT_OWNER', message: '관리자 권한이 필요합니다.' }, 403);
  await assert.rejects(adminApi(call).check(), (e) => gateFromError(e) === 'denied');

  invalidateSession();
  globalThis.fetch = async () => { throw new TypeError('offline'); };
  await assert.rejects(adminApi(call).check(), (e) => gateFromError(e) === 'login');

  invalidateSession();
  globalThis.fetch = async () => response({ actions: [] });
  assert.deepEqual(await adminApi(call).check(), { actions: [] });
});

test('관리자 쓰기 버튼은 CSRF 토큰을 붙여 보낸다 (캠페인 실행)', async () => {
  invalidateSession();
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, ...options });
    return response(url.endsWith('/auth/csrf') ? { headerName: 'X-CSRF-TOKEN', token: 'admin-csrf' } : { status: 'DONE' });
  };
  const r = await adminApi(call).runCampaign('c1', { count: 12, confirmToken: 'tok', total: 1200 });
  assert.equal(r.status, 'DONE');
  const sent = requests.at(-1);
  assert.equal(sent.url, '/api/v1/admin/reward-campaigns/c1/run');
  assert.equal(sent.method, 'POST');
  assert.equal(sent.headers['X-CSRF-TOKEN'], 'admin-csrf');
  assert.deepEqual(JSON.parse(sent.body), { expectedCount: 12, confirmToken: 'tok' });
  // RUNNING 이어서 지급: 토큰 없이 빈 본문
  await adminApi(call).runCampaign('c1');
  assert.deepEqual(JSON.parse(requests.at(-1).body), {});
});

test('그린 차 복사는 관리자 목록을 읽고 대상 관리자와 멱등성 키를 보낸다', async () => {
  const { calls, api } = recorder();
  await api.drawnVehicleRecipients();
  await api.copyDrawnVehicle('car-1', 'admin-2', 'copy-key-123');
  assert.deepEqual(calls.map(({ method, path }) => `${method} ${path}`), [
    'GET /admin/drawn-vehicles/recipients',
    'POST /admin/drawn-vehicles/car-1/copy',
  ]);
  assert.deepEqual(calls[1].body, { targetPlayerId: 'admin-2' });
  assert.equal(calls[1].key, 'copy-key-123');
  const card = readFileSync(new URL('../admin/Content.jsx', import.meta.url), 'utf8');
  assert.match(card, /관리자 선택/);
  assert.match(card, /복사하기/);
  assert.match(card, /drawn-hide-row/);
});

test('버튼 → API: 캠페인 · DB 조회 · SQL 창 · 그린 차 숨기기 · 디자인 숨기기 · 시즌 · 칭호', async () => {
  const { calls, api } = recorder();
  await api.previewCampaign('c1');
  await api.runCampaign('c1');
  await api.cancelCampaign('c1', '잘못 만듦');
  await api.runQuery('coin-spikes', { days: 2, min: '', limit: 50 });
  await api.sql('SELECT 1');
  await api.hideDrawn('d1', '부적절한 그림');
  await api.unhideDrawn('d1', '다시 봄');
  await api.moderate('v1', 'SUSPENDED', '신고 확인', 'r1');
  await api.drawnVehicles({ playerId: 'p1', q: '', hidden: 'true' });
  await api.farmLots({ q: '텃밭' });
  await api.transferFarmLot('farm-1', '새주민', '운영자 이전');
  await api.activateSeason('s1', '시즌 시작');
  await api.dashboard();
  await api.setPlayerTitle('p1', { title: '동글서울 개척자', color: '#8B5CF6', colorTarget: 'NAME', reason: '우승' });
  await api.removePlayerTitle('p1', '기간 종료');
  await api.renamePlayer('p1', { nickname: '한주민', reason: 'CS 요청', message: null });
  await api.restartMainStory('p1', 3, '3차 자동차 QA', 'dialog-key-1');
  await api.setMainStoryActive('p1', false, '미션 끄기');
  await api.mainStoryFunnel(7, 'new');
  await api.economyIncome(14);
  await api.inspectMainStory('p1');
  await api.moveMainStory('p1', { chapter: 2, step: 'MEET_YUNA' }, '유나 QA');
  await api.mainStoryFlags();
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), [
    'POST /admin/reward-campaigns/c1/preview',
    'POST /admin/reward-campaigns/c1/run',
    'POST /admin/reward-campaigns/c1/cancel',
    'GET /admin/queries/coin-spikes?days=2&limit=50',
    'POST /admin/sql-console',
    'POST /admin/drawn-vehicles/d1/hide',
    'POST /admin/drawn-vehicles/d1/unhide',
    'POST /admin/design-versions/v1/moderation',
    'GET /admin/drawn-vehicles?playerId=p1&hidden=true',
    'GET /admin/farm-lots?q=%ED%85%83%EB%B0%AD',
    'POST /admin/farm-lots/farm-1/transfer',
    'POST /admin/race-seasons/s1/activate',
    'GET /admin/dashboard',
    'PUT /admin/players/p1/title',
    'DELETE /admin/players/p1/title',
    'PATCH /admin/players/p1/nickname',
    'POST /admin/players/p1/main-story/restart',
    'PUT /admin/players/p1/main-story/status',
    'GET /admin/main-story/funnel?days=7&segment=new',
    'GET /admin/economy/income?days=14',
    'GET /admin/players/p1/main-story/inspect',
    'POST /admin/players/p1/main-story/move',
    'GET /admin/main-story/flags',
  ]);
  assert.deepEqual(calls.at(-2).body, { chapter: 2, step: 'MEET_YUNA', reason: '유나 QA' });
  assert.deepEqual(calls[1].body, {}, 'RUNNING 이어서 지급은 빈 본문');
  assert.ok(calls[1].timeout >= 60000, '지급은 오래 걸릴 수 있어 긴 시간 제한');
  assert.deepEqual(calls[2].body, { reason: '잘못 만듦' });
  assert.deepEqual(calls[4].body, { sql: 'SELECT 1' });
  assert.deepEqual(calls[5].body, { reason: '부적절한 그림', message: null });
  assert.deepEqual(calls[7].body, { status: 'SUSPENDED', reason: '신고 확인', reportId: 'r1' });
  assert.deepEqual(calls[10].body, { targetNickname: '새주민', reason: '운영자 이전' });
  assert.equal(calls[7].key, 'key-1', '디자인 심사는 Idempotency-Key 필수');
  assert.deepEqual(calls.at(-10).body, { title: '동글서울 개척자', color: '#8B5CF6', colorTarget: 'NAME', reason: '우승' });
  assert.deepEqual(calls.at(-9).body, { reason: '기간 종료' });
  assert.deepEqual(calls.at(-8).body, { nickname: '한주민', reason: 'CS 요청', message: null });
  assert.deepEqual(calls.at(-7).body, { chapter: 3, reason: '3차 자동차 QA' });
  assert.deepEqual(calls.at(-6).body, { active: false, reason: '미션 끄기' });
});

test('유저 상세 메인 미션 관리 UI는 상태 · 미션 켜기 끄기 · 아무 차수나 켜기를 제공한다', () => {
  const source = readFileSync(new URL('../admin/Players.jsx', import.meta.url), 'utf8');
  assert.match(source, /메인 미션 진척도 관리/);
  assert.match(source, /현재 차수/);
  assert.match(source, /현재 단계<\/dt>/);
  assert.match(source, /role="switch"/);
  assert.match(source, /ON · 깸/);
  assert.doesNotMatch(source, /chapter > story\.maxReachedChapter/);
  assert.match(source, /메인 미션 끄기/);
  assert.match(source, /await askConfirm\(/);
  assert.match(source, /메모 \(선택 · 비우면 작업 이름이 기록돼요\)/, '이유 입력 제거 (작업지시 6번): 메모는 선택');
  assert.doesNotMatch(source, /작업 사유 \(감사 로그 기록 필수\)|사유 \(기록용, 필수\)/);
  assert.match(source, /<MainStoryManagement key=\{p\.id\}/, '플레이어 변경 시 입력·결과 상태를 초기화한다');
  assert.match(source, /return onDone\?\.\(\)/, '상세 새로고침이 끝날 때까지 재실행을 막는다');
});

test('회원 화면은 서버 계정 유형 탭(실제 유저 · AI · 관리자 · 시험)과 행마다 유형 배지로 나눈다 (닉네임으로 추정 안 함)', () => {
  const source = readFileSync(new URL('../admin/Players.jsx', import.meta.url), 'utf8');
  assert.match(source, /ACCOUNT_TABS\.map/);
  assert.match(source, /type: filter === 'deleted' \? 'ALL' : type/, '목록 요청에 계정 유형을 보낸다');
  assert.match(source, /accountBadge\(p\.accountType\)/);
  assert.match(source, /<th>유형<\/th>/);
  assert.match(source, /계정과 기록은 유지됩니다/);
  assert.doesNotMatch(source, /bot\d|\^bot|nickname\.(startsWith|match)/, '닉네임 모양으로 유형을 추정하지 않는다');
});

test('CSV: BOM · 쉼표 · 따옴표 · 줄바꿈 · 빈 값 · 객체', () => {
  const csv = toCsv(['id', 'note', 'n'], [['a', 'x,y', 1], ['b', 'say "hi"\nok', null], ['c', { k: 1 }, 0]]);
  assert.ok(csv.startsWith('﻿'));
  assert.equal(csv.slice(1), 'id,note,n\r\na,"x,y",1\r\nb,"say ""hi""\nok",\r\nc,"{""k"":1}",0\r\n');
});

test('캠페인 입력: 제목 · 정수 금액 필수 · 사유는 선택(비우면 작업 이름), 최근 접속은 1~90일', () => {
  assert.equal(campaignBody({ title: '', amount: '10', reason: 'x' }).error, '제목을 써 주세요.');
  assert.ok(campaignBody({ title: 'a', amount: '1.5', reason: 'x' }).error);
  assert.equal(campaignBody({ title: 'a', amount: '10', reason: ' ' }).body.reason, '지급 캠페인: a');
  assert.ok(campaignBody({ title: 'a', amount: '10', reason: 'x', target: 'ACTIVE_SINCE', days: '0' }).error);
  assert.deepEqual(campaignBody({ title: ' 점검 보상 ', amount: '500', reason: '점검', target: 'ACTIVE_SINCE', days: '7', mailBody: '' }).body,
    { title: '점검 보상', mailBody: '', amount: 500, target: 'ACTIVE_SINCE', reason: '점검', days: 7 });
  assert.equal(campaignBody({ title: 'a', amount: '5', reason: 'x', target: 'PLAYER_LIST' }).body.target, 'ALL_MEMBERS');
});

test('단건 냥 조정: 지급·회수를 명시하고 양수 정수만 받는다 · 사유는 선택(비우면 지급/회수)', () => {
  assert.ok(coinAdjustment({ mode: 'GRANT', amount: '-10', reason: 'x' }).error);
  assert.equal(coinAdjustment({ mode: 'GRANT', amount: '10', reason: ' ' }).body.reason, '냥 지급');
  assert.equal(coinAdjustment({ mode: 'RECLAIM', amount: '10' }).body.reason, '냥 회수');
  assert.deepEqual(coinAdjustment({ mode: 'GRANT', amount: '1000', reason: ' 점검 ', mail: true, publicReason: ' 보상 ' }).body,
    { amount: '1000', reason: '점검', mail: true, publicReason: '보상' });
  assert.equal(coinAdjustment({ mode: 'RECLAIM', amount: '500', reason: '오류', mail: false }).body.amount, '-500');
  assert.equal(coinAdjustment({ mode: 'GRANT', amount: '9223372036854775807', reason: '범위', mail: false }).body.amount,
    '9223372036854775807');
  assert.equal(coinAdjustment({ mode: 'RECLAIM', amount: '9223372036854775808', reason: '범위', mail: false }).body.amount,
    '-9223372036854775808');
  assert.ok(coinAdjustment({ mode: 'GRANT', amount: '9223372036854775808', reason: '초과' }).error);
});

test('운영 요약: 처리할 문제와 이동할 화면을 쉬운 말로 만든다', () => {
  const items = dashboardInsights({
    open: { playerReports: 2, tickets: 1, contentReports: 0, campaignsRunning: 1 },
    server: { generationQueue: { stuckRunning: 1, staleQueued: 3 }, npcMode: { talk: 7, rest: 3 } },
  });
  assert.equal(items[0].tab, 'ops');
  assert.ok(items.some((x) => x.tab === 'reports' && x.detail.includes('2건')));
  assert.ok(items.some((x) => x.tab === 'npc' && x.detail.includes('30%')));
  assert.equal(items.some((x) => x.tone === 'good'), false);

  const quiet = dashboardInsights({ open: {}, server: { generationQueue: {} } });
  assert.equal(quiet[0].tone, 'good');
});

test('꺾은선: 가장 큰 값이 위, 0 은 아래', () => {
  assert.equal(linePath([], 100, 50), '');
  assert.equal(linePath([0, 10], 100, 50, 0), 'M0.0,50.0 L100.0,0.0');
});

test('단계 이동 선택지: 장+단계 · 6장 뒤 막을 서버 요청으로 바꾼다', async () => {
  const { moveOptions, moveTarget } = await import('../admin/storyChapters.js');
  const options = moveOptions({ chapters: { 2: ['TRY_DELIVERY', 'MEET_YUNA'], 1: ['ARRIVE_GWANGHWAMUN'] }, acts: ['ACT3', 'ACT4'] });
  assert.deepEqual(options.map((o) => o.value), ['1:ARRIVE_GWANGHWAMUN', '2:TRY_DELIVERY', '2:MEET_YUNA', 'ACT3', 'ACT4']);
  assert.deepEqual(moveTarget('2:MEET_YUNA'), { chapter: 2, step: 'MEET_YUNA' });
  assert.deepEqual(moveTarget('ACT4'), { act: 'ACT4' });
  assert.equal(moveTarget(''), null);
  assert.deepEqual(moveOptions(null), []);
});

test('차수 ON/OFF: N을 켜면 1~N 모두 ON, N을 끄면 N~6 모두 OFF', async () => {
  const { clearedChapters, chapterToggleTarget } = await import('../admin/storyChapters.js');
  assert.equal(clearedChapters({ status: 'ACTIVE', currentChapter: 1 }), 0);
  assert.equal(clearedChapters({ status: 'ACTIVE', currentChapter: 3 }), 2);
  assert.equal(clearedChapters({ status: 'COMPLETED', currentChapter: 6 }), 6);
  assert.equal(chapterToggleTarget(0, 6), 7, '6을 켜면 전부 깬 상태');
  assert.equal(chapterToggleTarget(6, 2), 2, '2를 끄면 2차 처음으로 (3~6도 OFF)');
  assert.equal(chapterToggleTarget(2, 4), 5, '4를 켜면 1~4 ON · 5차 처음');
  assert.equal(chapterToggleTarget(2, 2), 2);
});

test('관리자 사유: 앞뒤 공백 빼고 2~500자만 통과 (서버 AdminReason 과 같은 규칙)', () => {
  assert.equal(adminReason(null), null);
  assert.equal(adminReason(''), null);
  assert.equal(adminReason('  '), null);
  assert.equal(adminReason(' a '), null);
  assert.equal(adminReason('가'.repeat(501)), null);
  assert.equal(adminReason(' 점검 '), '점검');
  assert.equal(adminReason('가'.repeat(500)), '가'.repeat(500));
});

test('사유를 받게 바뀐 버튼: 시즌 켜기 · 끝내기 · 공지 내리기 · 점검 끝은 본문에 reason', async () => {
  const { calls, api } = recorder();
  await api.activateSeason('s1', '시즌 시작');
  await api.endSeason('s1', '시즌 마감');
  await api.cancelAnnouncement('a1', '오타');
  await api.endMaintenance('m1', '점검 완료');
  assert.deepEqual(calls.map((c) => `${c.method} ${c.path}`), [
    'POST /admin/race-seasons/s1/activate',
    'POST /admin/race-seasons/s1/end',
    'POST /admin/announcements/a1/cancel',
    'POST /admin/maintenance/m1/end',
  ]);
  assert.deepEqual(calls.map((c) => c.body), [{ reason: '시즌 시작' }, { reason: '시즌 마감' }, { reason: '오타' }, { reason: '점검 완료' }]);
});

test('사유 입력칸 · 감사 탭 요청 ID 열이 화면에 있다', () => {
  const audit = readFileSync(new URL('../admin/Audit.jsx', import.meta.url), 'utf8');
  assert.match(audit, /<th>요청 ID<\/th>/);
  assert.match(audit, /r\.requestId/);
  const app = readFileSync(new URL('../admin/Notices.jsx', import.meta.url), 'utf8');
  assert.match(app, /announcements\/\$\{a\.id\}\/cancel`, \{ reason \}/);
  assert.match(app, /maintenance\/\$\{open\.id\}\/end`, \{ reason \}/);
  const seasons = readFileSync(new URL('../admin/Seasons.jsx', import.meta.url), 'utf8');
  assert.match(seasons, /memoReason\(f\.reason, '시즌 만들기'\)/, '시즌 메모는 선택');
  const qa = readFileSync(new URL('../admin/QaBoard.jsx', import.meta.url), 'utf8');
  assert.match(qa, /instruction: text\.trim\(\), reason/);
  assert.match(qa, /memoReason\(reasonText, 'QA 티켓 맡기기'\)/, 'QA 맡기기 메모는 선택');
  const market = readFileSync(new URL('../src/api/marketApi.js', import.meta.url), 'utf8');
  assert.match(market, /\{ templateId: template, reason \}/);
});

test('위험 쓰기 한 번만 (9번 2-c): callOnce 는 대화상자 키를 그대로 보내고, 키가 없거나 틀리면 보내지 않는다', async () => {
  const { calls, api } = recorder({ changed: false });
  const key = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
  await api.callOnce('POST', '/admin/players/p1/kick', { reason: '도배' }, key);
  await api.callOnce('POST', '/admin/players/p1/kick', { reason: '도배' }, key); // 같은 창에서 다시 누름 = 같은 키
  await api.createCampaign({ title: 't' }, key);
  await api.createSeason({ code: 's' }, key);
  assert.deepEqual(calls.map((c) => c.key), [key, key, key, key]);
  await assert.rejects(api.callOnce('POST', '/admin/players/p1/kick', {}, undefined));
  await assert.rejects(api.callOnce('POST', '/admin/players/p1/kick', {}, 'short'));
  await assert.rejects(api.createCampaign({ title: 't' }));
  assert.equal(calls.length, 4);
  assert.equal(doneText({ changed: false }, '내보냈어요.'), '이미 처리됐어요.');
  assert.equal(doneText({ changed: true }, '내보냈어요.'), '내보냈어요.');
});

test('에이전트 운영 화면: 현황 · 목록(서버 페이지) · 상세 4탭 · 명령 · 생성 · 출퇴근 고정 · 대화 품질 · 고급 후보', () => {
  const src = readFileSync(new URL('../admin/Agents.jsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../admin/AgentConsole.jsx', import.meta.url), 'utf8')
    + readFileSync(new URL('../admin/agentAdminUx.js', import.meta.url), 'utf8');
  assert.match(src, /\/admin\/agents\?limit=20/);
  assert.match(src, /고쳐야 할 에이전트/);
  assert.match(src, /판단 AI가 꺼져 있어요/, '큰 문제는 띠로');
  assert.match(src, /판단 AI/);
  assert.match(src, /\/admin\/agents\/metrics\?hours=24/);
  assert.match(src, /\/admin\/agents\/human-patterns\?days=30/);
  assert.match(src, /실제 유저 행동패턴/);
  assert.match(src, /닉네임\/ID\/채팅 원문 미사용/);
  for (const word of ['접속 시간:', '행동 유형:', '학습 스탯:', '새 에이전트 랜덤 범위']) assert.match(src, new RegExp(word));
  assert.match(src, /관리자 · 에이전트 · 시험 봇 제외, 계정 유형 기준/);
  assert.match(src, /\/admin\/agents\/board\/page\?\$\{boardQuery\(query\)\}/, '목록은 서버 페이지네이션');
  assert.match(src, /max=\{w\?\.populationMax \?\? 150\}/, '에이전트 수 입력 상한은 서버 상한(150)을 따른다');
  assert.doesNotMatch(src, /aria-label="에이전트 수 목표" type="number" min=\{0\} max=\{200\}/, '옛 200 상한 없음');
  assert.match(src, /<th>닉네임<\/th><th>유형<\/th><th>현재 행동<\/th><th>현재 위치<\/th><th>진행도<\/th><th>대기 이유<\/th><th>최근 실패<\/th><th>다음 행동<\/th><th>최근 활동<\/th><th>접속 상태<\/th><th>빠른 작업<\/th>/);
  assert.match(src, /\/admin\/agents\/movement/, '전체 현황에 이동 관측 요약');
  for (const word of ['막힌 에이전트', '붐비는 곳', '10초 넘게 막힘']) assert.match(src, new RegExp(word));
  assert.doesNotMatch(src, /<th>장기 목표<\/th>|<th>자산<\/th>/, '긴 목표 · 자산은 기본 표에서 뺀다');
  for (const word of ['요약', '목표', '기억', '행동 기록', '지금 하는 일:', '왜:', '다음에 할 일:', '완료 조건', '마지막 진전', '막힌 이유', '신뢰도', '최근 사용', '약속 상태']) assert.match(src, new RegExp(word));
  assert.match(src, /운영 명령 ▾/, '운영 명령은 상단 메뉴 하나');
  for (const word of ['지금 한 번 실행', '당분간 우선', '강제 지시 해제', '완전 자율', '생활', '게임', '이동', '대화', '휴식', '자동 행동']) assert.match(src, new RegExp(word));
  for (const word of ['원인 보기', '추천 조치', '7일 활동 분포', '관리자 개입 기록', '콘텐츠 참여', '다시 시도']) assert.match(src, new RegExp(word));
  assert.match(src, /\/admin\/agents\/command-mode/);
  for (const word of ['활동 중', '출근 중', '선택 출근', '선택 퇴근', '자동 교대 복귀', '빠른 작업']) assert.match(src, new RegExp(word));
  // 상세 [운영 명령]: 한 명 출퇴근 버튼 · 상태 세 줄 · 15초 갱신 · 모두 출근과 구분 (2026-11-10)
  assert.match(src, /<DutyControls row=\{row\} onChanged=\{onChanged\} setError=\{setError\} \/>/, '운영 명령 안에 한 명 출퇴근');
  assert.ok(src.includes("call('POST', '/admin/agents/duty', { playerIds: [row.playerId], onDuty: want"), '개별 출퇴근은 이 에이전트 ID 하나만 보낸다');
  assert.ok(src.includes('`/admin/agents/${row.playerId}/duty`'), '개별 출퇴근 상태를 서버에서 다시 읽는다');
  for (const word of ['접속 여부', '출근 여부', '실행기 반영 여부', '한 명만', '모든 에이전트', 'duty-chip']) assert.match(src, new RegExp(word));
  assert.match(src, /offDutyCommandHint\(row\)/, '퇴근 상태에서 행동 명령을 내리면 자동 출근한다는 안내');
  assert.doesNotMatch(src, /관리자 고정이 개인 설정보다 우선/, '틀린 우선순위 안내 없음 (개별 설정이 우선)');
  for (const path of ['/admin/agents/duty', "call('PATCH', `/admin/agents/${agent.playerId}`", "call('DELETE', `/admin/agents/${agent.playerId}`"]) assert.ok(src.includes(path), path);
  assert.doesNotMatch(src, />\{x\}<\/button>|>\{activity\}<\/button>/, '내부 활동 코드를 버튼 글자로 쓰지 않는다');
  assert.match(src, /\/admin\/agents\/\$\{row\.playerId\}\/control/);
  assert.match(src, /call\('POST', '\/admin\/agents\/full'/);
  for (const word of ['생활형 랜덤 생성', '게임형 랜덤 생성', 'AI로 생성', '새 초안 만들기', '다시 뽑기', '행동 프로필', '다시 만들기',
    '대출 허용', '큰 구매 우선순위', '첫 단계 목표', '외형', '하루를 이렇게 보낼 거예요', '카지노 성향', '저장']) assert.match(src, new RegExp(word));
  for (const gone of ['일부만 다시 생성', '비슷한 에이전트 생성', '🎲', '대사 후보 관리', 'aria-label="성격 설명"', 'aria-label="말투"']) assert.doesNotMatch(src, new RegExp(gone), `${gone} 는 없앴다`);
  assert.doesNotMatch(src, /대화 빈도 <input type="range"/, '대화 빈도 숫자를 보여 주지 않는다');
  assert.match(src, /TALK_LEVELS\.map/);
  assert.match(src, /\/admin\/agents\/generate/);
  assert.match(src, /mode: 'profile'/);
  assert.match(src, /\/alignment/);
  assert.match(src, /\/admin\/agents\/evaluation\?hours=24/);
  assert.match(src, /에이전트 평가/);
  assert.match(src, /\/admin\/agents\/\$\{agent\.playerId\}\/story/);
  for (const word of ['한 번 재시도', '자동 진행 일시 중지', '원인 다시 계산']) assert.match(src, new RegExp(word));
  assert.doesNotMatch(src, /command\('complete'/, '스토리를 완료시키는 버튼은 없다');
  assert.match(src, /\/admin\/agents\/evaluation\/snapshots/);
  assert.ok(src.includes('/admin/agents/social-metrics'), '14단계 사회 지표');
  for (const word of ['정체성 분포', '언어:', '닉네임 유형', '접속 시간대', '한국어 수준']) assert.match(src, new RegExp(word));
  for (const word of ['사람 집단 패턴과 비교', '7일 콘텐츠 다양성', '실제 유저', '집 · 차 목표', '예상 달성', '패턴 다시 만들기']) assert.match(src, new RegExp(word));
  for (const path of ['/admin/agents/population', '/admin/agents/home-car', '/admin/agents/population/refresh']) assert.ok(src.includes(path), path);
  for (const word of ['사회 행동', '안 옴', '반응률', '연쇄', '목적 없는 멈춤', '자리 사용']) assert.match(src, new RegExp(word));
  for (const word of ['정해진 시간', '자동 교대', '모두 출근', '모두 퇴근', '고정 출근 시각', '고정 퇴근 시각', '모든 에이전트에 적용', '새로 만든 에이전트도 따라요']) assert.match(src, new RegExp(word));
  assert.match(src, /mode: 'fixed', fixedOn, fixedOff/);
  assert.match(src, /if \(s\.canToast\) setNotice/, '실행기에 반영됐을 때만 성공 표시');
  const utt = readFileSync(new URL('../admin/AgentUtterances.jsx', import.meta.url), 'utf8');
  for (const word of ['대화 관리', '문장 창고', '검토 대기', '후보 부족', '반복률', '무관 답변률', '무응답률', '자주 반복된 문장', '생성 작업', '직접 추가', '일괄 승인', '비활성', '최근 답', '재현', '벡터 미생성', '좋아요', '싫어요']) assert.match(utt, new RegExp(word));
  for (const path of ['/admin/agent-utterances/metrics', '/admin/agent-utterances/generate', '/admin/agent-utterances/replay', '/admin/agent-utterances/approve-bulk', '/chat-feedback']) assert.ok(utt.includes(path), path);
  const npc = readFileSync(new URL('../admin/Npc.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(npc, /AgentUsersLog|\/admin\/agents\?limit=20/);
});

test('새 에이전트 만들기 (재설계 ③): 방법 카드 · 번호 칸 · 오른쪽 미리보기에 저장 하나 · 모바일 한 열 · 정체성 목표 패널', () => {
  const src = readFileSync(new URL('../admin/AgentConsole.jsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../admin/admin.css', import.meta.url), 'utf8');
  const agents = readFileSync(new URL('../admin/Agents.jsx', import.meta.url), 'utf8');
  assert.match(src, /className="ac-preview"[\s\S]*className="ac-save" onClick=\{save\}/, '저장은 미리보기 카드 안');
  assert.equal((src.match(/onClick=\{save\}/g) || []).length, 1, '저장 버튼은 하나');
  assert.match(src, /function AcSection\(/, '번호 칸은 컴포넌트 밖에 (입력 중 포커스 유지)');
  assert.match(css, /\.ac-preview \{[^}]*position: sticky;/);
  assert.ok(css.includes('.ac-preview { position: static; max-width: none; }'), '모바일에서는 미리보기가 따라오지 않고 한 열');
  assert.match(agents, /JSON으로 여러 명 가져오기/);
  assert.match(agents, /\/admin\/agents\/identity/);
  assert.match(agents, /\/admin\/agents\/nicknames\/digit-tail\/apply/);
  assert.match(agents, /askConfirm\(`숫자 꼬리 닉네임/, '여러 명을 바꾸므로 최종 확인');
});

test('이유 입력 제거 (작업지시 6번): 작업 이름이 감사 사유가 되고, 메모를 적으면 그 메모', async () => {
  const { autoReason, memoReason } = await import('../admin/adminActions.js');
  assert.equal(autoReason('돼산 설정을 바꾸는 이유'), '돼산 설정을 바꾸기');
  assert.equal(autoReason('돼산의 성향을 조정하는 이유'), '돼산의 성향을 조정하기');
  assert.equal(autoReason('돼산: 강제 지시 해제 이유'), '돼산: 강제 지시 해제');
  assert.equal(autoReason('냥 회수 — 사유 (기록용, 꼭 써 주세요)'), '냥 회수');
  assert.equal(autoReason(''), '관리자 작업');
  assert.equal(autoReason('가'.repeat(600)).length, 500);
  assert.equal(memoReason('  본인 요청 ', '닉네임 변경'), '본인 요청');
  assert.equal(memoReason('', '닉네임 변경'), '닉네임 변경');
  assert.equal(memoReason('ㅇ', '닉네임 변경'), '닉네임 변경');
});

test('관리자 화면에 서술형 이유를 묻는 창 · 필수 사유 칸이 남지 않는다', () => {
  const dir = new URL('../admin/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsx'))) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(src, /askText\([^)]*(이유|사유)/, `${f}: 이유를 묻는 창`);
    assert.doesNotMatch(src, /사유를 (2|써|2~500)|사유 \(기록용|감사 로그 기록 필수/, `${f}: 필수 사유 칸`);
  }
});
