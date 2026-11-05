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

// 바다낚시 사용법 카드: 실제 낚시(worldSeaFishing.js)처럼 가짜 입질 → "!" 뒤 연타. 예전 초록 바 맞추기 설명은 없음 (2026-11-05)
test('sea fishing how-to matches the bite-and-mash fishing', async () => {
  const { HOWTOS } = await import('../src/game/tutorial.js');
  const keys = HOWTOS.fishing.lines(false), touch = HOWTOS.fishing.lines(true);
  for (const lines of [keys, touch]) {
    assert.ok(lines.some((l) => /가짜 입질/.test(l) && /도망/.test(l)), '너무 일찍 당기면 도망');
    assert.ok(lines.some((l) => /"!"/.test(l) && /연타/.test(l)), '"!" 뒤 연타');
    assert.ok(!lines.some((l) => /초록 바|🐟와 겹치게/.test(l)), '예전 막대 맞추기 설명 없음');
  }
  assert.ok(keys.includes('A/D로 던질 방향을 정해요'));
  assert.ok(keys.includes('E나 Esc로 그만해요'));
  assert.ok(touch.some((l) => /화면을 빠르게 연타/.test(l)));
  const css = (await import('node:fs')).readFileSync(new URL('../src/styles/style.css', import.meta.url), 'utf8');
  assert.match(css, /\.tutorial-card\.howto ul \{[^}]*color: #6e5337; font-weight: 400;/, '본문은 퀘스트 카드처럼 연한 갈색 · 얇게');
});
