import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import CATALOG from '../../shared/customization.json' with { type: 'json' };
import { attendanceCard, cellState, createAttendance } from '../src/game/attendance.js';

const days = Array.from({ length: 14 }, (_, i) => ({ day: i + 1, coins: 100, items: [], hair: false, title: null, big: false }));
const view = (patch) => ({ today: '2026-11-08', day: 3, claimedToday: false, stamped: 2, days, ...patch });

test('출석 달력 칸: 도장 · 오늘 받을 칸 · 오늘 받은 칸 · 아직', () => {
  const v = view();
  assert.deepEqual([1, 2, 3, 4].map((d) => cellState(v, d)), ['done', 'done', 'today', 'later']);
  const after = view({ claimedToday: true, stamped: 3 });
  assert.deepEqual([2, 3, 4].map((d) => cellState(after, d)), ['done', 'todayDone', 'later']);
  assert.equal(cellState(null, 1), 'later');
});

test('받은 보상은 퀘스트 완료 카드로 (옷 · 칭호는 note, 14일째는 완주 문구)', () => {
  assert.deepEqual(attendanceCard({ day: 1, coins: 100, items: [], title: null }),
    { icon: '📅', kicker: 'ATTENDANCE', heading: '1일째 출석!', title: '오늘의 출석 보상', coins: 100, note: null });
  const day7 = attendanceCard({ day: 7, coins: 0, items: [{ id: 'attend_hoodie_mint', name: '일주일 출석 후드티' }], title: '일주일 주민' });
  assert.equal(day7.note, "일주일 출석 후드티 · 칭호 '일주일 주민'");
  assert.equal(attendanceCard({ day: 14, coins: 1000, items: [] }).title, '14일 연속 출석 완주!');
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

test('출석 보상표의 기존 아이템은 모두 카탈로그에 있음 · 새로 만든 한정 옷은 없음', () => {
  const rules = readFileSync(new URL('../../backend/src/main/java/com/ssafy/seoulisland/attendance/AttendanceRewards.java', import.meta.url), 'utf8');
  const listed = [...rules.matchAll(/List\.of\(([^)]*)\)/g)].flatMap((m) => [...m[1].matchAll(/"([a-z0-9_]+)"/g)].map((x) => x[1]));
  for (const id of listed) assert.ok(CATALOG.items.some((x) => x.id === id), `${id} in customization.json`);
  assert.ok(!CATALOG.items.some((x) => x.id.startsWith('attend_')));
  assert.match(rules, /"attendance:3", "서울섬 단골"/);
});

test('고등어 크로스백은 낚시 100마리 보상 (상점에 안 나옴) · 받으면 퀘스트 완료 카드', async () => {
  const bag = CATALOG.items.find((x) => x.id === 'bag_mackerel');
  assert.equal(bag.reward, true);
  assert.equal(bag.price, 0);
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /if \(caught\.giftItem\) \{ sfx\.gold\(\); questCompleted\(fishingGiftCard\(caught\.giftItem\)\)/);
});

test('engine: 편지 시계와 같이 출석 시작 · 받으면 퀘스트 완료 카드 · HUD 에 📅 단추', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /letterQuest\.start\(\);\s*void attendance\.start\(\);/);
  assert.match(engine, /questCompleted\(attendanceCard\(claimed\)\)/);
  assert.match(engine, /\n\s+attendance,\n/);
  const hud = readFileSync(new URL('../src/components/WorldHud.jsx', import.meta.url), 'utf8');
  assert.match(hud, /<AttendanceBang engine=\{engine\} \/>/);
});
