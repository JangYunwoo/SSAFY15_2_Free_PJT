// AI 시민 판단 · 행동 타임라인 (7단계): 어댑터 + 화면 그리기. 아래 값은 모두 시험용 fixture 다 (실제 실행 기록 아님).
// Value: protects=SHADOW 추천을 실제 실행으로 · 폴백을 AI 성공으로 · 도감 보상을 판매 대금으로 · 없는 값을 0 으로 보이지 않음, 재계획 500→1,100 · 목표 집 변경 · 안전한 글;
//   fails_when=판단 · 검증 · 결과가 섞여 보임; why_new=7단계 화면; seam=aiTimeline.js · AgentAiTimeline.jsx
import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { NONE, TIMELINE_PATH, cardView, checkOf, errorState, executionOf, fromTimeline, ledgerLines, plain } from '../admin/aiTimeline.js';

const A = 'aaaaaaaa-0000-0000-0000-000000000403';
const B = 'bbbbbbbb-0000-0000-0000-000000000501';
const home = (price, alt = 2200, coins = 1500) => ({ target: { propertyId: A, name: '정원 주택', price, status: 'AVAILABLE' },
  alternatives: [{ propertyId: B, name: '북촌 한옥', price: alt, status: 'AVAILABLE', shortfall: Math.max(alt - coins, 0) }], buyCandidateIds: [] });
const base = (over = {}) => ({
  decisionId: 1, at: '2026-11-11T07:28:44Z', correlationId: '71afd31a-981f-4286-a305-8b5b663829a8', executedPolicy: 'AI', mode: 'ACTIVE', picked: 'work',
  reasonSummary: '이유', versions: { worldStateVersion: 3, ledgerVersion: 2, model: 'qwen3:8b', promptVersion: 'home-planner-prompt-v7', inputSchema: 'home-planner-input-v2' },
  atDecision: { coins: 1500, shortfall: 500, home: home(2000) },
  candidates: [{ action: 'WORK', allowed: true }, { action: 'BUY_PROPERTY', allowed: false }], excluded: [{ id: 'buy_property', reason: 'INSUFFICIENT_FUNDS' }],
  rule: { pick: 'fishing', reasonSummary: '규칙 이유' }, ai: { action: 'WORK', arguments: { activity: 'fishing' }, reasonSummary: '부족한 돈 500을 낚시로 번다', valid: true },
  fallback: { used: false, code: null }, replan: null, targetSwitch: null,
  result: { outcome: null, failureCode: null, text: null, facts: null }, actionKey: null, actions: [], link: 'NONE', purchase: null, replacedBy: null, ...over,
});
const run = (over = {}) => ({ actionKey: 'k', activity: 'fishing', source: 'ai', status: 'DONE', attempts: 1, replays: 0, failureCode: null, recovery: null,
  selectedAt: '2026-11-11T07:28:49Z', startedAt: '2026-11-11T07:28:49Z', finishedAt: '2026-11-11T07:32:50Z', ledger: {}, ...over });
const name = (id) => ({ [A]: '정원 주택', [B]: '북촌 한옥' })[id] ?? NONE;

test('경로: 기본값(all) · 빈 값은 빼고 쿼리를 만든다', () => {
  assert.equal(TIMELINE_PATH('p1'), '/admin/agents/p1/ai-timeline');
  assert.equal(TIMELINE_PATH('p1', { page: 0, policy: 'all', outcome: 'replan', correlationId: '' }), '/admin/agents/p1/ai-timeline?page=0&outcome=replan');
});

test('SHADOW: AI 추천(구매 포함)은 "실행하지 않음", 실제 실행은 규칙 행동 · 서버 검증 대상 아님 · 구매 성공으로 보이지 않음', () => {
  const v = cardView(base({ executedPolicy: 'RULE', mode: 'SHADOW', ai: { action: 'BUY_PROPERTY', arguments: { propertyId: A }, reasonSummary: '살 수 있다', valid: true },
    link: 'LINKED', actions: [run({ source: 'rule', activity: 'fishing' })] }), name);
  assert.equal(v.badge.text, 'SHADOW · AI 추천만 (실행은 규칙)');
  assert.match(v.choice[0].text, /^AI 추천: 집 사기 \(정원 주택\) — AI 추천은 실행하지 않음$/);
  assert.equal(v.choice.at(-1).text, '실제 실행: 규칙 행동 fishing');
  assert.equal(v.check.state, 'NOT_APPLICABLE');
  assert.match(v.execution.label, /^성공: 낚시 \(규칙 실행\)$/);
  assert.ok(!v.execution.lines.some((l) => /집 구매 결제 확인/.test(l)), 'AI 구매 추천을 결제처럼 보이지 않음');
});

test('ACTIVE: 실제 AI 행동 · precheck 검증 사실 · 원장(도감 보상과 판매 대금 분리) · 낚시는 판매 수입이 아님', () => {
  const card = base({ link: 'LINKED', actions: [run({ ledger: { FISH_COLLECTION_REWARD: 475 } })], result: { outcome: 'success', failureCode: null, text: 'AI 낚시 10마리',
    facts: { check: { verdict: 'READY', price: null, coins: 1500, ledgerVersion: 2 }, caught: 10, coinsBefore: 1500, coinsAfter: 1975, homesBefore: 0, homesAfter: 0 } } });
  const v = cardView(card, name);
  assert.equal(v.badge.text, 'ACTIVE · AI 실제 실행');
  assert.equal(v.choice[0].text, 'AI 선택 (실제 실행): 돈 벌기: 낚시');
  assert.equal(v.check.label, '실행 가능 (서버 precheck READY)');
  assert.ok(v.check.lines.includes('검증 때 잔액 1,500냥'));
  assert.equal(v.execution.label, '성공: 낚시 (AI 실행)');
  assert.ok(v.execution.lines.includes('서버 원장: 도감 보상 +475냥'));
  assert.ok(v.execution.lines.includes('잡은 물고기 10마리 (판매 아님)'));
  assert.ok(!v.execution.lines.some((l) => l.includes('판매 대금')));
  assert.deepEqual(ledgerLines({ FISH_SALE: 935, FISH_COLLECTION_REWARD: 33, PROPERTY_BUY: -2600, ODD: 5, ZERO: 0 }).map((l) => l.text),
    ['판매 대금 +935냥', '도감 보상 +33냥', '집 구매 -2,600냥', '그 밖 (ODD) +5냥']);
});

test('폴백: AI 실패 원인 · 대신 실행한 규칙 행동 · AI 행동 성공 아님', () => {
  const v = cardView(base({ executedPolicy: 'RULE', mode: 'FALLBACK', fallback: { used: true, code: 'MODEL_TIMEOUT' }, ai: { action: null, valid: false },
    link: 'LINKED', actions: [run({ source: 'rule', activity: 'explore' })] }), name);
  assert.equal(v.badge.text, '폴백 · AI 대신 규칙 실행');
  assert.ok(v.choice.some((c) => c.text === '폴백 원인: AI 응답 시간 초과 (MODEL_TIMEOUT) — AI 행동 성공 아님'));
  assert.match(v.execution.label, /\(규칙 실행\)$/);
  assert.equal(v.check.state, 'NOT_APPLICABLE');
});

test('성공 · 실패 · 취소 · 진행 중 · 연결 없음 · 연결 모호: 결과를 추측하지 않는다', () => {
  const ex = (over) => executionOf(base(over), name);
  assert.equal(ex({ link: 'LINKED', actions: [run({ status: 'FAILED', failureCode: 'CONFLICT' })] }).label, '실패: 낚시 (AI 실행)');
  assert.equal(ex({ link: 'LINKED', actions: [run({ status: 'CANCELLED', finishedAt: null })] }).icon, '⊘');
  assert.equal(ex({ link: 'LINKED', actions: [run({ status: 'RUNNING', finishedAt: null })] }).label, '실행 중: 낚시 (AI 실행)');
  assert.equal(ex({ link: 'NONE' }).label, '결과 기록 없음 (이 판단과 ID 로 이어진 행동 기록 없음)');
  assert.match(ex({ link: 'AMBIGUOUS', actions: [run(), run()] }).label, /^연결 확인 필요/);
  assert.equal(checkOf(base({})).label, `검증 ${NONE}`);
  assert.equal(checkOf(base({ link: 'LINKED', actions: [run({ status: 'STARTED', finishedAt: null })] })).state, 'PENDING');
  assert.deepEqual(cardView(base({ excluded: [{ id: `home:${A}`, reason: 'INSUFFICIENT_FUNDS' }, { id: 'tool:move_to', reason: 'NO_PLACES' }] }), name).candidates.excluded,
    ['정원 주택: 돈이 모자람 (INSUFFICIENT_FUNDS)', '이동: 서버 코드 (NO_PLACES)']);
});

test('사례 A: 판단 무효(PRICE_CHANGED) → 새 판단(부족액 500 → 1,100) 연결, 같은 행동이어도 재계획으로 보인다', () => {
  const data = { playerId: 'p', nickname: '신일', dataSource: 'SERVER_RECORDS', mode: { activeAllowed: true, lastRecord: { recordMode: 'ACTIVE' }, state: 'FINISHED' },
    current: { coins: 310, residentialHomes: 1, goal: { status: 'DONE' }, target: { propertyId: A, name: '정원 주택', price: 2600, status: 'AVAILABLE', owner: 'MINE' }, shortfall: null, alternatives: [] },
    page: 0, size: 20, total: 2, items: [
      base({ decisionId: 10, replacedBy: 11, result: { outcome: 'skipped', failureCode: 'PRICE_CHANGED', text: '판단 무효',
        facts: { check: { verdict: 'READY', coins: 1500 }, changes: [{ propertyId: A, field: 'price', from: 2000, to: 2600, code: 'PRICE_CHANGED' }] } } }),
      base({ decisionId: 11, atDecision: { coins: 1500, shortfall: 1100, home: home(2600) },
        replan: { fromDecisionId: 10, cause: 'PRICE_CHANGED', changes: [{ propertyId: A, field: 'price', from: 2000, to: 2600, code: 'PRICE_CHANGED' }],
          before: { shortfall: 500, targetPrice: 2000 }, after: { shortfall: 1100, targetPrice: 2600 } },
        ai: { action: 'WORK', arguments: { activity: 'fishing' }, reasonSummary: '부족한 돈 1100을 번다', valid: true } }),
    ] };
  const v = fromTimeline(data);
  const [first, second] = v.cards;
  assert.equal(first.check.state, 'INVALIDATED');
  assert.match(first.check.label, /집값이 판단 때와 달라짐 \(PRICE_CHANGED\)/);
  assert.equal(first.execution.label, '실행하지 않음');
  assert.equal(first.replacedBy, 11);
  assert.equal(first.atDecision.shortfall, '500냥');
  assert.equal(first.atDecision.target, '정원 주택 2,000냥 (AVAILABLE)');
  assert.equal(second.replan.from, 10);
  assert.deepEqual(second.replan.changes, ['정원 주택 집값 2,000냥 → 2,600냥']);
  assert.equal(second.replan.shortfall, '부족액 500냥 → 1,100냥');
  assert.equal(second.atDecision.shortfall, '1,100냥');
  assert.equal(second.choice[0].text, first.choice[0].text, '같은 행동이어도');
  // 과거(판단 당시) 와 지금(최신 관측) 은 따로
  assert.equal(v.summary.target, '정원 주택 2,600냥 (✔ 신일 소유)');
  assert.equal(v.summary.shortfall, '해당 없음 (이미 사는 집 있음)');
  assert.equal(v.summary.coins, '310냥');
  assert.equal(v.summary.goalStatus, '완료');
});

test('사례 B: 결제 순간 거절(구매 기록 없음) · 목표 집 변경 A 2,600 → B 2,200 · 실제 결제 확인', () => {
  const rejected = cardView(base({ ai: { action: 'BUY_PROPERTY', arguments: { propertyId: A }, valid: true, reasonSummary: '살 수 있다' }, link: 'LINKED',
    actions: [run({ activity: 'ai_buy_home', status: 'FAILED', failureCode: 'CONFLICT' })], purchase: { recorded: false },
    result: { outcome: 'failure', failureCode: 'CONFLICT', facts: { check: { verdict: 'READY', price: 2000, priceRevision: 62 }, apiCode: 'PRICE_CHANGED', coinsBefore: 2100, coinsAfter: 2100, homesBefore: 0, homesAfter: 0 } } }), name);
  assert.ok(rejected.check.lines.includes('검증 때 집값 2,000냥 (가격 버전 62)'));
  assert.equal(rejected.execution.label, '실패: 집 구매 (AI 실행)');
  assert.ok(rejected.execution.lines.includes('실패 코드 집값이 판단 때와 달라짐 (PRICE_CHANGED)'));
  assert.ok(rejected.execution.lines.includes('구매 결제 기록 없음 (서버가 결제하지 않음)'));
  assert.ok(rejected.execution.lines.includes('잔액 2,100냥 → 2,100냥'));
  const bought = cardView(base({ ai: { action: 'BUY_PROPERTY', arguments: { propertyId: B }, valid: true, reasonSummary: '살 수 있는 후보 집이 있다' }, link: 'LINKED',
    targetSwitch: { fromPropertyId: A, toPropertyId: B, fromPrice: 2600, toPrice: 2200, fromShortfall: 202, toShortfall: 0, reasonSummary: '살 수 있는 후보 집이 있다' },
    actions: [run({ activity: 'ai_buy_home', ledger: { PROPERTY_BUY: -2200 } })],
    purchase: { recorded: true, status: 'COMMITTED', responseStatus: 201, ledgerAmount: -2200, idempotencyKey: 'ai-home-12' },
    result: { outcome: 'success', facts: { homesBefore: 0, homesAfter: 1, coinsBefore: 2398, coinsAfter: 198 } } }), name);
  assert.equal(bought.targetSwitch.text, '목표 집 변경: 정원 주택 → 북촌 한옥');
  assert.equal(bought.targetSwitch.price, '가격 2,600냥 → 2,200냥 · 부족액 202냥 → 0냥');
  assert.ok(bought.execution.lines.includes('집 구매 결제 확인: 북촌 한옥 · 원장 -2,200냥 · 멱등 키 ai-home-12'));
  assert.ok(bought.execution.lines.includes('사는 집 0 → 1'));
});

test('기록 없는 칸은 0 이 아니라 "기록 없음" (옛 기록에는 판단 당시 집 사실이 없다)', () => {
  const v = cardView(base({ atDecision: { coins: null, shortfall: null, home: null } }), name);
  assert.equal(v.atDecision.coins, NONE);
  assert.equal(v.atDecision.target, NONE);
  assert.equal(v.atDecision.alternatives, null);
  const empty = fromTimeline({ nickname: null, current: {}, mode: { state: 'NO_RECORD' }, items: [] });
  assert.equal(empty.summary.coins, NONE);
  assert.equal(empty.summary.residentialHomes, '확인 불가', '사는 집 수를 모르면 0 이 아니라 확인 불가');
  assert.equal(empty.mode.state, '기록 없음');
});

test('오류 상태: 권한 없음 · 계정 없음 · 서버 오류 (원본 예외는 자름)', () => {
  assert.equal(errorState({ status: 403 }).kind, 'forbidden');
  assert.equal(errorState({ status: 404 }, '신일').text, '신일 계정이 없거나 에이전트 계정이 아니에요.');
  assert.equal(errorState({ status: 404 }, '세연').text, '세연 계정이 없거나 에이전트 계정이 아니에요.', '8단계: 실제 시민 이름');
  assert.equal(errorState({ status: 404 }).text, '시민 계정이 없거나 에이전트 계정이 아니에요.');
  const e = errorState({ status: 500, message: `java.lang.IllegalStateException ${'x'.repeat(500)}` });
  assert.equal(e.kind, 'error');
  assert.ok(e.text.length < 160);
  assert.equal(plain('  a\n\n b  '), 'a b');
});

test('화면 그리기: 로딩 · 빈 상태 · 오류 · 권한 없음 · 카드, AI 이유의 HTML 은 글자 그대로 (실행 안 함)', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { TimelineView } = await vite.ssrLoadModule('/admin/AgentAiTimeline.jsx');
    const draw = (state) => renderToStaticMarkup(React.createElement(TimelineView, { state }));
    assert.match(draw({ status: 'loading', view: null }), /타임라인 불러오는 중/);
    assert.match(draw({ status: 'error', error: errorState({ status: 403 }) }), /권한 없음/);
    assert.match(draw({ status: 'error', error: errorState({ status: 404 }, '진우') }), /진우 계정이 없거나/);
    const err = draw({ status: 'error', error: errorState({ status: 500, message: '서버 오류' }) });
    assert.match(err, /다시 시도/);
    const empty = draw({ status: 'ready', view: fromTimeline({ nickname: '신일', current: {}, mode: { state: 'NO_RECORD' }, items: [] }) });
    assert.match(empty, /AI 시민 판단 기록이 없어요/);
    const evil = '<img src=x onerror=alert(1)> 이유';
    const html = draw({ status: 'ready', view: fromTimeline({ nickname: '신일', dataSource: 'SERVER_RECORDS', current: {}, mode: {}, total: 1, items: [
      base({ ai: { action: 'WORK', arguments: { activity: 'fishing' }, reasonSummary: evil, valid: true }, reasonSummary: evil }),
      base({ decisionId: 2, reasonSummary: '긴 이유 '.repeat(200) }),
    ] }) });
    assert.ok(!html.includes('<img'), 'HTML 로 넣지 않음');
    assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; 이유'));
    assert.match(html, /실제 서버 기록/);
    assert.match(html, /ACTIVE · AI 실제 실행/);
    assert.ok(!/<button[^>]*>[^<]*(ACTIVE 켜기|가격|초기화|구매 실행)/.test(html), '읽기 전용 (실행 버튼 없음)');
  } finally {
    await vite.close();
  }
});

test('SHADOW 연결: AI 구매 추천 아래에 규칙 낚시 결과를 구매 결과처럼 붙이지 않음 · 묶음 연결 표시 · 결과 제목 구분', () => {
  const v = cardView(base({ executedPolicy: 'RULE', mode: 'SHADOW', ai: { action: 'BUY_PROPERTY', arguments: { propertyId: A }, valid: true },
    link: 'LINKED', linkBy: 'CORRELATION', actions: [run({ source: 'rule', activity: 'fishing', ledger: { FISH_COLLECTION_REWARD: 33 } })],
    purchase: { recorded: false } }), name);
  assert.match(v.choice[0].text, /AI 추천: 집 사기 .* — AI 추천은 실행하지 않음/);
  assert.equal(v.choice.at(-1).text, '실제 실행: 규칙 행동 fishing');
  assert.equal(v.execution.heading, '실제 실행한 규칙 행동의 결과 (AI 추천 결과 아님)');
  assert.equal(v.execution.label, '성공: 낚시 (규칙 실행)');
  assert.ok(v.execution.lines.includes('연결: 같은 실행 묶음(correlationId)의 규칙 행동 기록'));
  assert.ok(!v.execution.lines.some((l) => /구매/.test(l)), '구매 결제 줄 없음 (서버가 붙여도 화면이 막음)');
  // 규칙 행동 실패 · 진행 중도 규칙 결과로
  assert.equal(executionOf(base({ mode: 'SHADOW', link: 'LINKED', linkBy: 'CORRELATION', actions: [run({ source: 'rule', status: 'FAILED', failureCode: 'PATH_NOT_FOUND' })] }), name).label,
    '실패: 낚시 (규칙 실행)');
  assert.equal(executionOf(base({ mode: 'SHADOW', link: 'LINKED', actions: [run({ source: 'rule', status: 'RUNNING', finishedAt: null })] }), name).state, 'RUNNING');
  // 과거 미연결 기록은 그대로 "기록 없음"
  assert.match(executionOf(base({ mode: 'SHADOW', link: 'NONE' }), name).label, /^결과 기록 없음/);
  // ACTIVE 는 제목이 다르고 구매 줄을 보인다
  const act = cardView(base({ ai: { action: 'BUY_PROPERTY', arguments: { propertyId: A }, valid: true }, link: 'LINKED', actions: [run({ activity: 'ai_buy_home' })],
    purchase: { recorded: true, status: 'COMMITTED', ledgerAmount: -2600, idempotencyKey: 'ai-home-1' } }), name);
  assert.equal(act.execution.heading, 'AI 선택 행동의 실제 결과');
  assert.ok(act.execution.lines.some((l) => l.startsWith('집 구매 결제 확인')));
});

test('목표 표시: 저장된 상태와 지금 사는 집을 나란히 · 조건 충족 갱신 대기 · 과거 완료 유지 · 확인 불가는 0 이 아님', () => {
  const view = (current) => fromTimeline({ nickname: '신일', dataSource: 'SERVER_RECORDS', current, mode: {}, items: [] }).summary;
  const pending = view({ residentialHomes: 1, goal: { status: 'ACTIVE' }, goalFact: { code: 'CONDITION_MET_PENDING_UPDATE' }, shortfall: null });
  assert.equal(pending.goalStatus, '진행');
  assert.equal(pending.residentialHomes, '1채');
  assert.match(pending.goalNote, /집 소유 조건 충족 · 목표 기록 갱신 대기/);
  assert.equal(pending.shortfall, '해당 없음 (이미 사는 집 있음)');
  const done = view({ residentialHomes: 1, goal: { status: 'DONE' }, goalFact: { code: 'DONE_AND_OWNED' } });
  assert.equal(done.goalStatus, '완료');
  assert.match(done.goalNote, /목표 완료 · 지금도 사는 집 있음/);
  const sold = view({ residentialHomes: 0, goal: { status: 'DONE' }, goalFact: { code: 'DONE_BUT_NOT_OWNED_NOW' }, shortfall: 600 });
  assert.equal(sold.goalStatus, '완료', '과거 완료를 취소하지 않음');
  assert.match(sold.goalNote, /과거에 목표 완료 · 지금은 사는 집 없음/);
  const progress = view({ residentialHomes: 0, goal: { status: 'ACTIVE' }, goalFact: { code: 'IN_PROGRESS' }, shortfall: 500 });
  assert.equal(progress.residentialHomes, '0채');
  assert.equal(progress.shortfall, '500냥');
  const unknown = view({ residentialHomes: null, goal: { status: 'ACTIVE' }, goalFact: { code: 'OWNERSHIP_UNKNOWN' }, shortfall: null });
  assert.equal(unknown.residentialHomes, '확인 불가');
  assert.equal(unknown.shortfall, '확인 불가 (집 소유 확인 안 됨)');
  assert.match(unknown.goalNote, /확인 불가/);
  // 판단 카드(과거 값)에는 지금 소유 정보가 섞이지 않는다
  const card = cardView(base({}), name);
  assert.ok(!JSON.stringify(card.atDecision).includes('채'));
});

test('8단계: 요약의 소유 표시는 그 시민의 실제 이름 (신일 고정 아님)', () => {
  const view = (nickname) => fromTimeline({ nickname, dataSource: 'SERVER_RECORDS', mode: {}, items: [],
    current: { residentialHomes: 1, goal: { status: 'DONE' }, goalFact: { code: 'DONE_AND_OWNED' }, target: { propertyId: A, name: '정원 주택', price: 2000, owner: 'MINE' } } }).summary;
  assert.equal(view('세연').target, '정원 주택 2,000냥 (✔ 세연 소유)');
  assert.equal(view('진우').target, '정원 주택 2,000냥 (✔ 진우 소유)');
  assert.equal(view(null).target, '정원 주택 2,000냥 (✔ 이 시민 소유)');
});
