import assert from 'node:assert/strict';
import { test, beforeEach } from 'node:test';
import { ui } from '../src/game/ui.js';
import { prefs } from '../src/game/prefs.js';
import { Tutorial, STEPS } from '../src/game/tutorial.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const fresh = (touch = false) => new Tutorial({ touch: () => touch, member: () => true });
const closeAll = { tutorial: null, howto: null, dialog: null, mapBig: false, bag: null, phone: null, questLog: null };

beforeEach(() => { prefs.replace({}); ui.set(closeAll); });

test('a new resident starts at the first step and the progress is saved in prefs', () => {
  const t = fresh();
  t.begin();
  assert.equal(ui.get().tutorial.step, 1);
  assert.equal(ui.get().tutorial.key, 'WASD');
  assert.equal(ui.get().tutorial.act, null);
  assert.equal(prefs.get('tutorial.step'), 0);
  t.stop();
});

test('touch screens get touch wording', () => {
  const t = fresh(true);
  t.begin();
  assert.equal(ui.get().tutorial.key, '조이스틱');
  t.stop();
});

test('walking far enough finishes the move step, then the next step follows', async () => {
  const t = fresh();
  t.begin();
  t.tick({ x: 0, z: 0 });
  t.tick({ x: 0.1, z: 0 });
  assert.equal(ui.get().tutorial.done, false);
  t.tick({ x: 100, z: 0 });
  assert.equal(ui.get().tutorial.done, true);
  await wait(1200);
  assert.equal(ui.get().tutorial.step, 2);
  assert.equal(prefs.get('tutorial.step'), 1);
  t.stop();
});

test('opening the window a step asks for completes it', async () => {
  const t = fresh();
  prefs.set('tutorial.step', STEPS.findIndex((s) => s.id === 'map'));
  t.resume();
  assert.equal(ui.get().tutorial.title, '지도 보기');
  assert.equal(ui.get().tutorial.act, '지도 열기'); // 카드가 지도를 가려도 버튼으로 진행
  ui.set({ mapBig: true });
  assert.equal(ui.get().tutorial.done, true);
  t.stop();
});

test('skipping past the last step marks the tutorial done; begin and resume then do nothing', () => {
  const t = fresh();
  prefs.set('tutorial.step', STEPS.length - 1);
  t.resume();
  t.skip();
  assert.equal(ui.get().tutorial, null);
  assert.equal(prefs.get('tutorial.step'), 'done');
  t.begin(); t.resume();
  assert.equal(t.active, false);
});

test('quitting turns the tutorial off for good, restart brings it back', () => {
  const t = fresh();
  t.begin();
  t.quit();
  assert.equal(prefs.get('tutorial.step'), 'done');
  t.restart();
  assert.equal(ui.get().tutorial.step, 1);
  t.stop();
});

test('older residents without saved progress are not dragged into the tutorial on continue', () => {
  const t = fresh();
  t.resume();
  assert.equal(t.active, false);
  assert.equal(ui.get().tutorial, null);
});

test('farm, car and sea fishing show their how-to card only the first time', () => {
  const t = fresh();
  t.near('farmPlot');
  assert.equal(ui.get().howto.id, 'farm');
  t.closeHowto();
  t.near('farmNpc');
  assert.equal(ui.get().howto, null);
  t.near('car');
  assert.equal(ui.get().howto.id, 'car');
  t.closeHowto();
  t.near('seaFishing');
  assert.equal(ui.get().howto.id, 'fishing');
  t.closeHowto();
  t.near('shop');
  assert.equal(ui.get().howto, null);
  assert.deepEqual(prefs.get('tutorial.howto'), { farm: true, car: true, fishing: true });
});

test('guests see that farming needs an account', () => {
  const t = new Tutorial({ touch: () => false, member: () => false });
  t.near('farmPlot');
  assert.match(ui.get().howto.lines[0], /로그인/);
  t.closeHowto();
});

// 바다낚시 사용법 카드: 확정 문구 4줄 (꺼내기 → 힘 모아 던지기 → "!" 뒤 연타 → 그만하기) · 카드는 문구 길이만큼 (2026-11-05)
test('sea fishing how-to uses the agreed four lines and a content-sized card', async () => {
  const { HOWTOS } = await import('../src/game/tutorial.js');
  assert.deepEqual(HOWTOS.fishing.lines(false), [
    '물가에서 E로 낚싯대를 꺼내요',
    'Space(혹은 클릭)를 누르고 있으면 힘이 모이고, 떼면 찌를 던져요',
    '머리 위에 "!"가 뜨면 진짜 입질! 빠르게 연타해요',
    'E를 다시 누르면 그만해요',
  ]);
  const touch = HOWTOS.fishing.lines(true);
  assert.equal(touch.length, 4);
  assert.ok(touch.some((l) => /"!"/.test(l) && /연타/.test(l)));
  assert.ok(!touch.some((l) => /초록 바|🐟와 겹치게|Space|E를/.test(l)), '터치엔 키 이름 없음');
  const css = (await import('node:fs')).readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.tutorial-card\.howto \{ width: fit-content;/, '문구 길이만큼');
  assert.match(css, /\.tutorial-card\.howto h2 \{ font-size: 17px; line-height: 1\.35; color: #241b12; \}/, '제목은 퀘스트 카드 제목처럼');
  assert.match(css, /\.tutorial-card\.howto ul \{[^}]*font-size: 14px;[^}]*color: #6e5337; font-weight: 400;/, '본문은 퀘스트 카드 본문처럼');
});
