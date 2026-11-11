// AI 시민 자율계획 프로토타입 0단계: 강신일 카드 (docs/agents/ai-citizen-kang-baseline.md)
// node --test agents/test/ai-citizen-kang.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCards, validateCards } from '../card.mjs';
import { GOAL_TYPE_LONGS, expand, goalTypeMultiplier, longGoals } from '../planner.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const KANG_FILE = join(ROOT, 'prototype', 'ai-citizen', 'kangsinil.card.json');
const raw = () => JSON.parse(readFileSync(KANG_FILE, 'utf8'));
// 서버 가져오기(POST /api/v1/admin/agents/import)가 새 loginId 와 spot 을 붙인 모양
const asServerCard = (card) => ({ loginId: 'agentkang00001', spot: { x: 0, z: 0 }, ...card });
const demoHome = (price) => ({ parcelId: 'demo-home', name: '데모 주택', price, status: 'AVAILABLE', requirements: { blockers: ['INSUFFICIENT_COIN'] } });

test('신일(표시 이름 · 예전 강신일) 카드가 실행기 카드 검사를 통과하고 그대로 읽힌다', () => {
  const [kang] = validateCards([asServerCard(raw())]);
  assert.equal(kang.nickname, '신일');
  assert.equal(kang.personalitySource, 'card', '성향은 카드 값 그대로 (학습 범위 랜덤 아님)');
});

test('강신일은 기존 카드 묶음과 따로다: 기본 실행기 카드 폴더에 없고 이름 · 아이디가 겹치지 않는다', () => {
  const card = raw();
  assert.equal(card.loginId, undefined, 'loginId 는 서버가 새로 만든다 (기존 계정 재사용 금지)');
  assert.ok(!readdirSync(join(ROOT, 'cards')).some((f) => f.includes('kang')), '기본 실행기는 강신일을 띄우지 않는다');
  const defaults = loadCards(join(ROOT, 'cards'));
  assert.ok(!defaults.some((c) => c.nickname === card.nickname));
  // 기존 카드와 함께 검사해도 겹침이 없다
  assert.doesNotThrow(() => validateCards([...defaults, asServerCard(card)]));
});

test('성격: 탐구적 · 독립적 · 책임감', () => {
  const [kang] = validateCards([asServerCard(raw())]);
  assert.equal(kang.personalityType, 'CURIOUS', '탐구적');
  for (const word of ['탐구적', '독립적', '책임감']) assert.ok(kang.summary.includes(word), word);
  const top = Object.entries(kang.stats).sort((a, b) => b[1] - a[1])[0][0];
  assert.equal(top, 'explore', '탐구: 탐험 성향이 가장 높다');
  assert.ok(kang.stats.social <= 30, '독립: 사교 의존이 낮다');
  assert.ok(kang.saving >= 60 && kang.casino === 'never', '책임감: 저축형 · 도박 안 함');
});

test('목표: 표시 문구는 "스스로 집을 마련해", 계약은 기존 HOME_OWNER → long.home / own_home', () => {
  const [kang] = validateCards([asServerCard(raw())]);
  assert.equal(kang.wish, '스스로 집을 마련해');
  assert.deepEqual(kang.goalTypes, ['HOME_OWNER']);
  assert.ok(!JSON.stringify(raw()).includes('BUY_HOME'), '같은 뜻의 새 목표 종류를 만들지 않는다');
  const home = longGoals(kang).find((g) => g.kind === 'own_home');
  assert.ok(home, '집 마련 장기 목표가 생긴다');
  assert.deepEqual({ ...home, level: undefined }, { ...GOAL_TYPE_LONGS.HOME_OWNER, level: undefined });
  assert.equal(home.key, 'long.home');
  assert.deepEqual(home.doneWhen, { homesAtLeast: 1 });
  assert.equal(home.priority, Math.max(...longGoals(kang).map((g) => g.priority)), '가장 먼저 챙기는 목표');
});

test('시작 상태 1,500 · 데모 주택 2,000 → 기존 중기 목표(현금 모으기)로 이어진다', () => {
  const [kang] = validateCards([asServerCard(raw())]);
  const home = longGoals(kang).find((g) => g.kind === 'own_home');
  const [mid] = expand(home, { coins: 1500, homes: [demoHome(2000)] }, kang);
  assert.equal(mid.parentKey, 'long.home');
  assert.equal(mid.kind, 'save_coins');
  assert.equal(mid.params.path, 'cash', '저축형은 현금 경로');
  assert.equal(mid.params.parcelId, 'demo-home');
  assert.equal(mid.doneWhen.coinsAtLeast, Math.ceil(2000 / 0.85));
  // 집값이 오르면 목표 금액도 서버 가격에서 다시 계산된다 (프롬프트 상수 아님)
  const [raised] = expand(home, { coins: 1500, homes: [demoHome(2600)] }, kang);
  assert.equal(raised.doneWhen.coinsAtLeast, Math.ceil(2600 / 0.85));
  // 살 집이 없으면 기다리기 (실패 경로)
  assert.equal(expand(home, { coins: 1500, homes: [] }, kang)[0].kind, 'wait_listing');
});

test('기존 행동 경로: HOME_OWNER 가중치(낚시 · 농사)가 그대로 적용된다', () => {
  const [kang] = validateCards([asServerCard(raw())]);
  assert.equal(goalTypeMultiplier(kang, 'fishing'), 1.2);
  assert.equal(goalTypeMultiplier(kang, 'farming'), 1.2);
  assert.equal(goalTypeMultiplier(kang, 'casino'), 1);
});
