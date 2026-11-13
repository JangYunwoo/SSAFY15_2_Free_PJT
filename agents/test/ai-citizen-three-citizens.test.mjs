// AI 시민 8단계: 신일 하네스를 세연 · 진우에게 (docs/agents/ai-citizen-three-citizens.md)
// Value: protects=허락한 UUID 만 · 시민별 목표 집 · 카드에서 온 이름 · 성격 · 운영/OFF 차단 · 시민별 모델 요청 순차; fails_when=모든 계정에 ACTIVE 가 열리거나 다른 시민 집을 삼;
//   why_new=8단계 세 시민; seam=shadow.mjs citizensOf · resolveShadowMode · citizenConfigOf, home-planner traitsOf, local-model citizenLine · serially
import { test } from 'node:test';
import { beforeEach } from 'node:test';
import { resetSharedPlanScheduler } from '../ai-citizen/plan-scheduler.mjs';
// aiCitizenFor 는 실행기 공용 판단 차례를 쓴다 — 시험마다 새로 (같은 시민을 여러 번 만드는 시험이 최소 간격에 걸리지 않게)
beforeEach(() => resetSharedPlanScheduler());
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPlannerInput, modelViewOf, traitsOf } from '../ai-citizen/home-planner.mjs';
import { PROMPT_VERSION, citizenLine, messagesOf, serially } from '../ai-citizen/local-model.mjs';
import { aiCitizenFor } from '../ai-citizen/active.mjs';
import { citizenConfigOf, citizensOf, resolveShadowMode, shadowConfigOf, shadowObserverFor } from '../ai-citizen/shadow.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const card = (f) => JSON.parse(readFileSync(join(ROOT, 'prototype', 'ai-citizen', f), 'utf8'));
const SHINIL = card('kangsinil.card.json');
const SEYEON = card('seyeon.card.json');
const JINWOO = card('jinwoo.card.json');
const ID = { shinil: '11111111-1111-4111-8111-111111111111', seyeon: '22222222-2222-4222-8222-222222222222', jinwoo: '33333333-3333-4333-8333-333333333333',
  other: '44444444-4444-4444-8444-444444444444' };
const HOME = { a: '50000000-0000-0000-0000-000000000403', b: '50000000-0000-0000-0000-000000000501', s: 'aaaaaaaa-0000-4000-8000-000000000001',
  sAlt: 'aaaaaaaa-0000-4000-8000-000000000002', j: 'bbbbbbbb-0000-4000-8000-000000000001' };
const ENV = {
  AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_ACTIVE_ENV: 'isolated-local', AI_CITIZEN_ACTIVE_PLAN: 'home-purchase',
  AI_CITIZEN_PLAYER_ID: ID.shinil, AI_CITIZEN_TARGET_HOME_ID: HOME.a, AI_CITIZEN_ALT_HOME_IDS: HOME.b,
  AI_CITIZEN_CITIZENS: `${ID.seyeon}=${HOME.s}|${HOME.sAlt},${ID.jinwoo}=${HOME.j},not-a-uuid=${HOME.a},${ID.other}=`,
};

test('세 카드: 기존 카드 칸으로 성격 표현 · 모두 HOME_OWNER · 이름이 서로 다르고 기본 에이전트 목록(agents/cards)에 없음', () => {
  for (const c of [SHINIL, SEYEON, JINWOO]) {
    assert.deepEqual(c.goalTypes, ['HOME_OWNER']);
    assert.ok(['CHEERFUL', 'CALM', 'COMPETITIVE', 'CURIOUS', 'SHY', 'PLANNER', 'FREE'].includes(c.personalityType));
    assert.ok(['SAVER', 'BALANCED', 'SPENDER', 'RISKY', 'MINIMAL'].includes(c.economyType));
    assert.ok(c.summary && c.quirk);
  }
  assert.deepEqual([SHINIL, SEYEON, JINWOO].map((c) => c.nickname), ['신일', '세연', '진우']);
  // 기본 실행기 카드 폴더(agents/cards) 에는 넣지 않는다 — 프로토타입 폴더에만
  const listed = readdirSync(join(ROOT, 'cards')).map((n) => `${n} ${readFileSync(join(ROOT, 'cards', n), 'utf8')}`).join(' ');
  for (const n of ['seyeon', 'jinwoo', '세연', '진우']) assert.ok(!listed.includes(n), `${n} 은 기본 에이전트 목록에 없음`);
});

test('추가 시민 목록: UUID=목표|대안 만 읽고, UUID 아님 · 목표 없음은 버린다', () => {
  assert.deepEqual(citizensOf(ENV.AI_CITIZEN_CITIZENS), {
    [ID.seyeon]: { targetHomeId: HOME.s, alternativeHomeIds: [HOME.sAlt] },
    [ID.jinwoo]: { targetHomeId: HOME.j, alternativeHomeIds: [] },
  });
  assert.deepEqual(citizensOf(''), {});
  assert.deepEqual(citizensOf(undefined), {});
});

test('허락한 UUID 만: 신일 · 세연 · 진우 = 대상, 다른 계정 = OFF(규칙만), 기본 OFF, 격리 확인 없으면 ACTIVE 안 열림', () => {
  const config = shadowConfigOf(ENV);
  const ok = { ok: true, code: 'ACTIVE_ENV_LOCAL' };
  for (const id of [ID.shinil, ID.seyeon, ID.jinwoo]) assert.equal(resolveShadowMode({ ...config, playerId: id, activeEnv: ok }).mode, 'ACTIVE', id);
  assert.deepEqual(resolveShadowMode({ ...config, playerId: ID.other, activeEnv: ok }), { mode: 'OFF', code: 'NOT_TARGET_CITIZEN' });
  assert.deepEqual(resolveShadowMode({ ...config, playerId: ID.seyeon, activeEnv: { ok: false, code: 'ACTIVE_ENV_NOT_LOCAL' } }),
    { mode: 'OFF', code: 'ACTIVE_ENV_NOT_LOCAL' }, '운영 · 원격 주소면 ACTIVE 안 열림');
  assert.equal(resolveShadowMode(shadowConfigOf({})).mode, 'OFF', '기본 OFF');
  assert.equal(resolveShadowMode({ ...shadowConfigOf({ AI_CITIZEN_MODE: 'ACTIVE', AI_CITIZEN_CITIZENS: 'x=y' }), activeEnv: ok }).code, 'NO_TARGET_CITIZEN',
    'UUID 없는 목록은 아무도 허락하지 않음');
  // 신일만 설정한 예전 방식은 그대로
  const old = shadowConfigOf({ ...ENV, AI_CITIZEN_CITIZENS: '' });
  assert.equal(resolveShadowMode({ ...old, playerId: ID.shinil, activeEnv: ok }).mode, 'ACTIVE');
  assert.equal(resolveShadowMode({ ...old, playerId: ID.seyeon, activeEnv: ok }).mode, 'OFF');
});

test('시민별 목표 집: 확인된 계정의 목표 · 대안만 (신일 설정 그대로, 세연 · 진우는 자기 집)', () => {
  const config = shadowConfigOf(ENV);
  assert.equal(citizenConfigOf(config, ID.shinil).targetHomeId, HOME.a);
  assert.deepEqual(citizenConfigOf(config, ID.shinil).alternativeHomeIds, [HOME.b]);
  assert.equal(citizenConfigOf(config, ID.seyeon).targetHomeId, HOME.s);
  assert.deepEqual(citizenConfigOf(config, ID.seyeon).alternativeHomeIds, [HOME.sAlt]);
  assert.equal(citizenConfigOf(config, ID.jinwoo.toUpperCase()).targetHomeId, HOME.j, '대소문자 무관');
  assert.equal(citizenConfigOf(config, ID.other), config, '목록 밖은 바꾸지 않음 (어차피 OFF)');
});

test('같은 공통 ActiveController: 계정을 확인하면 그 시민의 목표 · 대안 집으로, 목록 밖이면 꺼짐', () => {
  const make = (c) => aiCitizenFor({ env: ENV, api: async () => ({ ok: true, json: {} }), card: c, base: 'http://127.0.0.1:18080', client: { model: 'qwen3:8b', chat: async () => '{}' } });
  const s = make(SEYEON), j = make(JINWOO), n = make(SHINIL), o = make(SEYEON);
  assert.equal(s.constructor, j.constructor, '시민별 복사본 없이 같은 클래스');
  assert.equal(s.identify(ID.seyeon), true);
  assert.deepEqual(s.homeIds, [HOME.s, HOME.sAlt]);
  assert.equal(j.identify(ID.jinwoo), true);
  assert.deepEqual(j.homeIds, [HOME.j]);
  assert.equal(n.identify(ID.shinil), true);
  assert.deepEqual(n.homeIds, [HOME.a, HOME.b]);
  assert.equal(o.identify(ID.other), false, '목록 밖 계정');
  assert.equal(o.active, false);
});

test('Shadow 관찰자도 시민별 목표 집 (같은 공통 코드)', () => {
  const env = { ...ENV, AI_CITIZEN_MODE: 'SHADOW' };
  const obs = shadowObserverFor({ env, api: async () => ({ ok: true, json: {} }), card: JINWOO, client: { model: 'qwen3:8b', chat: async () => '{}' } });
  assert.equal(obs.identify(ID.jinwoo), true);
  assert.equal(obs.config.targetHomeId, HOME.j);
  const other = shadowObserverFor({ env, api: async () => ({ ok: true, json: {} }), card: SEYEON, client: { model: 'qwen3:8b', chat: async () => '{}' } });
  assert.equal(other.identify(ID.other), false);
});

const snapshot = (nickname) => ({ schema: 'world-state-v2', version: 100, observedAt: '2026-11-11T00:00:00Z', sourceVersions: { ledger: 40 },
  identity: { playerId: ID.shinil, nickname }, presence: { online: true, stale: false, placeId: 'hangang' },
  economy: { coins: 1500, debt: { loans: 0, owed: 0 }, homes: 0, residentialHomes: 0 }, content: { cooldowns: {} }, goals: {}, runtime: {}, recentEvents: [] });
const props = [{ parcelId: HOME.a, name: '정원 주택', propertyClass: 'HOME', price: 2000, status: 'AVAILABLE', requirements: { blockers: [] } }];
const inputFor = (c) => buildPlannerInput({ snapshot: snapshot(c.nickname), properties: props, card: c, targetHomeId: HOME.a, now: Date.parse('2026-11-11T00:00:00Z') });

test('프롬프트 v8 · 입력 v3: 대상 시민 카드의 이름 · 성격이 그 시민의 AI 입력에 (신일 고정 문장 없음)', () => {
  assert.equal(PROMPT_VERSION, 'home-planner-prompt-v10'); // v9 · v10 도 시민 줄은 v8 그대로
  for (const c of [SHINIL, SEYEON, JINWOO]) {
    const input = inputFor(c);
    assert.equal(input.citizen.name, c.nickname);
    assert.equal(input.citizen.traits.summary, c.summary);
    assert.equal(input.citizen.traits.personalityType, c.personalityType);
    assert.deepEqual(modelViewOf(input).citizen, { name: c.nickname, personality: c.summary, habit: c.quirk });
    const [system] = messagesOf(input);
    assert.ok(system.content.startsWith(`너는 게임 속 시민 ${c.nickname}의 다음 행동 하나를 고르는 계획기다. 성격: ${c.summary}.`));
    for (const other of [SHINIL, SEYEON, JINWOO].filter((x) => x !== c)) assert.ok(!system.content.includes(other.summary), `${c.nickname} 프롬프트에 ${other.nickname} 성격 없음`);
  }
  // 같은 상태면 시민이 달라도 숫자 · 후보는 같다 (바뀌는 것은 프로필뿐)
  const views = [SHINIL, SEYEON, JINWOO].map((c) => { const { citizen, ...rest } = modelViewOf(inputFor(c)); return JSON.stringify(rest); });
  assert.equal(new Set(views).size, 1);
});

test('카드 값이 없으면: 이름 없으면 "이 시민", 성격 없으면 그 부분 생략 · 긴 글은 자름', () => {
  assert.equal(citizenLine({ citizen: { name: null, traits: {} } }), '너는 게임 속 이 시민의 다음 행동 하나를 고르는 계획기다.');
  const t = traitsOf({ summary: 'ㄱ'.repeat(200), quirk: '  여러   칸  ' });
  assert.equal([...t.summary].length, 60);
  assert.equal(t.quirk, '여러 칸');
  assert.deepEqual(traitsOf({}), { summary: null, quirk: null, personalityType: null, economyType: null, saving: null, risk: null });
});

test('모델 요청은 한 번에 하나 (시민 셋이 동시에 물어도 순서대로) · 앞 요청이 실패해도 다음은 돈다', async () => {
  const order = [];
  let running = 0, peak = 0;
  const job = (name, fail = false) => serially('local', async () => {
    running++; peak = Math.max(peak, running); order.push(`${name}:start`);
    await new Promise((r) => setTimeout(r, 5));
    order.push(`${name}:end`); running--;
    if (fail) throw new Error('model down');
    return name;
  });
  const results = await Promise.allSettled([job('신일', true), job('세연'), job('진우')]);
  assert.equal(peak, 1, '동시에 둘 이상 돌지 않음');
  assert.deepEqual(order, ['신일:start', '신일:end', '세연:start', '세연:end', '진우:start', '진우:end']);
  assert.equal(results[0].status, 'rejected', '실패는 그 시민 요청만');
  assert.deepEqual(results.slice(1).map((r) => r.value), ['세연', '진우']);
  // 다른 주소(다른 모델 서버)는 서로 기다리지 않는다
  let other = false;
  await Promise.all([serially('a', () => new Promise((r) => setTimeout(r, 20))), serially('b', async () => { other = true; })]);
  assert.equal(other, true);
});
