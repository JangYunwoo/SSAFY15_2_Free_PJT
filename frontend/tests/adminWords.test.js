import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GLOSSARY, placeName, statusLabel, reasonTypeLabel, noticeKind, storyStep, payloadLines, FRESHNESS } from '../admin/adminWords.js';
import { TABS } from '../admin/adminNav.js';

// 관리자 한글화: 영어 코드 → 읽는 말, 어려운 말 풀이, 실시간/집계 표시, 감사 로그 내용

test('장소: world · shop:casino · space:<id> · 모르는 것 · 빈 값', () => {
  assert.equal(placeName('world'), '섬 바깥');
  assert.equal(placeName('WORLD'), '섬 바깥', '대시보드는 대문자 kind');
  assert.equal(placeName('shop:casino'), '가게 · 카지노');
  assert.equal(placeName('space:0a1b2c3d-1111-2222-3333-444455556666'), '집 안', '집 id 는 숨긴다');
  assert.equal(placeName('mini:racing'), '미니게임 · 레이싱');
  assert.equal(placeName('weird:x'), 'weird · x');
  assert.equal(placeName(null), '-');
});

test('상태 · 사유 · 공지 종류 · 스토리 단계: 아는 코드는 한글, 모르는 코드는 그대로', () => {
  assert.equal(statusLabel('ACTIVE'), '사용 중');
  assert.equal(statusLabel('PAUSED'), '멈춤');
  assert.equal(statusLabel('NEW_ONE'), 'NEW_ONE');
  assert.equal(reasonTypeLabel('FISH_SALE'), '물고기 판매');
  assert.equal(reasonTypeLabel('DEVELOPMENT_INCOME_BONUS'), '개발 칭호 수익 보너스');
  assert.equal(reasonTypeLabel('SOMETHING_NEW'), 'SOMETHING_NEW');
  assert.equal(noticeKind('BANNER'), '위 띠 배너');
  assert.equal(storyStep('OPEN_MAP'), '지도 열어보기');
  assert.equal(storyStep('UNKNOWN_STEP'), 'UNKNOWN_STEP');
  assert.equal(storyStep(null), '-');
});

test('모든 냥 사유 코드(서버 enum)에 한글 이름이 있다', () => {
  const java = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/economy/CoinReasonType.java', import.meta.url), 'utf8');
  const codes = [...java.matchAll(/^\s+([A-Z][A-Z_]+)[,;(\s]/gm)].map((m) => m[1]);
  assert.ok(codes.length > 30);
  for (const c of codes) assert.notEqual(reasonTypeLabel(c), c, `${c} 이름 없음`);
});

test('어려운 말 풀이가 있고, 화면 머리글에 쓰인다', () => {
  for (const k of ['DAU', 'D1', 'D7', 'p50', 'p90', '지니', '퍼널', 'tick', 'LLM', 'fallback']) assert.ok(GLOSSARY[k], k);
  const eco = readFileSync(new URL('../admin/EconomyMetrics.jsx', import.meta.url), 'utf8');
  assert.match(eco, /<Term k="지니" \/>/);
  const npc = readFileSync(new URL('../admin/Npc.jsx', import.meta.url), 'utf8');
  assert.match(npc, /<Term k="fallback" \/>/);
});

test('실시간 / 하루 집계 표시: 아는 탭만, 종류는 live · daily', () => {
  const ids = new Set(TABS.map(([id]) => id));
  for (const [tab, [kind]] of Object.entries(FRESHNESS)) {
    assert.ok(ids.has(tab), tab);
    assert.ok(kind === 'live' || kind === 'daily');
  }
  assert.equal(FRESHNESS.economy[0], 'daily');
});

test('감사 로그 내용: 한글 이름 · 예/아니요 · 긴 값 줄임 · 빈 값', () => {
  const lines = payloadLines({ amount: 500, mail: true, kind: 'TOAST', note: 'x'.repeat(200), extra: { a: 1 } });
  assert.deepEqual(lines[0], ['금액', '500']);
  assert.deepEqual(lines[1], ['메일 알림', '예']);
  assert.deepEqual(lines[2], ['종류', '한 번 알림']);
  assert.equal(lines[3][1].length, 118);
  assert.deepEqual(lines[4], ['extra', '{"a":1}']);
  assert.deepEqual(payloadLines(null), []);
  assert.deepEqual(payloadLines('글'), [['내용', '글']]);
});
