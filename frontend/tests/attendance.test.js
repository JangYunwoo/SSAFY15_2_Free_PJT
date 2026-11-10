import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import CATALOG from '../../shared/customization.json' with { type: 'json' };
import { cellState, createAttendance, objectJosa, receivedLines } from '../src/game/attendance.js';

const days = Array.from({ length: 7 }, (_, i) => ({ day: i + 1, coins: 100, items: [], hair: false, title: null, big: false }));
const view = (patch) => ({ today: '2026-11-08', day: 3, claimedToday: false, stamped: 2, days, ...patch });

test('출석 달력 칸: 도장 · 오늘 받을 칸 · 오늘 받은 칸 · 아직', () => {
  const v = view();
  assert.deepEqual([1, 2, 3, 4].map((d) => cellState(v, d)), ['done', 'done', 'today', 'later']);
  const after = view({ claimedToday: true, stamped: 3 });
  assert.deepEqual([2, 3, 4].map((d) => cellState(after, d)), ['done', 'todayDone', 'later']);
  assert.equal(cellState(null, 1), 'later');
});

test('받은 것 팝업 줄: 아이템 · 냥 · 칭호 순 · 을/를 은 받침에 맞게', () => {
  assert.deepEqual(receivedLines({ day: 3, coins: 300, items: [{ id: 'cap_red', name: '빨간 모자' }], title: '서울섬 단골' }), [
    { kind: 'item', id: 'cap_red', label: '빨간 모자' }, { kind: 'coins', label: '300냥' }, { kind: 'title', label: "칭호 '서울섬 단골'" }]);
  assert.deepEqual(receivedLines({ day: 3, coins: 0, items: [], title: null }), []);
  assert.deepEqual(['빨간 모자', '300냥', "칭호 '서울섬 단골'", '고등어 크로스백', '하트 눈', '1,000냥'].map(objectJosa), ['를', '을', '을', '을', '을', '을']);
  assert.equal(objectJosa('블랙 메리제인'), '을');
  assert.equal(objectJosa('곱슬머리'), '를');
});

test('시작하면 읽고 오늘 받을 게 있으면 달력을 열고, 받으면 카드 · 잔액 · 옷장 다시 읽기 · 같은 날 두 번 안 누름', async () => {
  const calls = [], got = [];
  const api = {
    view: async () => { calls.push('view'); return view(); },
    claim: async () => { calls.push('claim'); return { ...view({ claimedToday: true, stamped: 3 }), claimed: { day: 3, coins: 0, items: [{ id: 'attend_cap_mint', name: '출석 도장 캡' }], title: null }, coinBalance: 250 }; },
  };
  const a = createAttendance({ api, onClaimed: (c) => got.push(['card', c.day]), onCoins: (b) => got.push(['coins', b]), onItems: (it) => got.push(['items', it.length]) });
  await a.start();
  assert.equal(a.get().open, true, '오늘 받을 게 있으면 열림');
  await a.start();
  assert.deepEqual(calls, ['view'], '한 번만 시작');
  const claimed = await a.claim();
  assert.equal(claimed.day, 3);
  assert.equal(a.get().received.day, 3, '받은 것 팝업');
  a.dismiss();
  assert.equal(a.get().received, null);
  assert.deepEqual(got, [['coins', 250], ['card', 3], ['items', 1]]);
  assert.equal(a.get().open, false);
  assert.equal(a.get().view.claimedToday, true);
  assert.equal(await a.claim(), null, '오늘 받은 뒤엔 다시 안 부름');
  assert.deepEqual(calls, ['view', 'claim']);
});

test('이미 오늘 받았으면 달력을 자동으로 열지 않음 · 받기 실패는 오류 문구', async () => {
  const a = createAttendance({ api: { view: async () => view({ claimedToday: true }), claim: async () => { throw new Error('x'); } } });
  await a.start();
  assert.equal(a.get().open, false);
  const b = createAttendance({ api: { view: async () => view(), claim: async () => { throw new Error('잠시 뒤 다시'); } } });
  await b.start();
  assert.equal(await b.claim(), null);
  assert.equal(b.get().error, '잠시 뒤 다시');
});

test('출석 보상표의 아이템 · 머리는 모두 카탈로그에 있는 기존 아이템 · 7일', () => {
  const rules = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/attendance/AttendanceRewards.java', import.meta.url), 'utf8');
  const table = rules.slice(rules.indexOf('REWARDS = List.of('), rules.indexOf('public static Reward of'));
  const ids = [...table.matchAll(/"([a-z]+_[a-z0-9_]+)"/g)].map((m) => m[1]);
  assert.deepEqual(ids, ['hair_buzz', 'hair_braid_twin', 'eyes_cool', 'zipup_black_over']);
  for (const id of ids) assert.ok(CATALOG.items.some((x) => x.id === id && !x.reward), `${id} 기존 상점 아이템`);
  assert.match(rules, /DAYS = 7;/);
  assert.match(rules, /"attendance:3", "서울섬 단골"/);
  assert.match(rules, /"attendance:7", "서울섬 원주민"/);
});

test('미용실에 머리 색 칸 (무료 · changeBase) · 옷장에서는 머리 색을 빼고 안내만', () => {
  const shop = readFileSync(new URL('../src/components/CustomizationShop.jsx', import.meta.url), 'utf8');
  assert.match(shop, /const SALON_TABS = \['hairItem', 'hairColor'\];/);
  assert.match(shop, /engine\.changeBase\(\{ hair: c \}\)/);
  const wardrobe = readFileSync(new URL('../src/components/Wardrobe.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(wardrobe, /onPick=\{\(c\) => engine\.changeBase\(\{ hair: c \}\)\}/);
  assert.match(wardrobe, /wardrobeHairColorAtSalon/);
});

test('고등어 크로스백은 낚시 100마리 보상 (상점에 안 나옴) · 받으면 퀘스트 완료 카드', async () => {
  const bag = CATALOG.items.find((x) => x.id === 'bag_mackerel');
  assert.equal(bag.reward, true);
  assert.equal(bag.price, 0);
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /if \(caught\.giftItem\) \{ sfx\.gold\(\); questCompleted\(fishingGiftCard\(caught\.giftItem\)\)/);
});

test('engine: 편지 시계와 같이 출석 시작 · 받으면 효과음 + 받은 것 팝업 · HUD 에 📅 단추 · [보상 받기] 한 마디', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /letterQuest\.start\(\);\s*void attendance\.start\(\);/);
  assert.match(engine, /onClaimed: \(\) => sfx\.gold\(\)/);
  assert.match(engine, /\r?\n\s+attendance,\r?\n/);
  const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(hud, /<AttendanceBang engine=\{engine\} \/>/);
  const bang = readFileSync(new URL('../src/components/AttendanceBang.jsx', import.meta.url), 'utf8');
  assert.match(bang, /\{t\('attendClaim'\)\}/);
  assert.match(bang, /<Received claimed=\{received\}/);
  assert.doesNotMatch(bang, /d\.big|<em>/, '칭호 · 마지막 날도 다른 칸과 같은 모양');
});
