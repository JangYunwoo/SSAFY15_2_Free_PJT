import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NpcLife, LIFE_SPOTS, HOST_SPOT, lifeSpot, entryAt, pointAlong, islandTotal, islandDay, ISLAND_PER_SEC, DAY_MIN } from '../src/game/npcLife.js';
import { residentDef, HOST_CHOICES, HOST_KEYS, choiceKey, UI_DEFAULT, hostCode } from '../src/game/npcResidents.js';
import { NpcWalker, CATCHUP_SPEED } from '../src/game/npcWalker.js';
import { NpcMutter, pickLine, timeTag, passbyChance, PASSBY_PER_DAY } from '../src/game/npcMutter.js';
import { SeoulMap, nearLandmark } from '../src/game/seoulMap.js';
import { groundMasks, surfacePassable } from '../src/game/terrainSurface.js';
import { clearSegment, routeTo } from '../src/game/navigation.js';

// 서버 계획표 모양 (NpcPlan.wire): 그 날의 섬 분
const PLAN = [
  { id: 'sleep_wall', at: 'wall', from: 'center', anim: 'sleep', start: 0, end: 300, slot: 'night', doing: 'sleep', mutter: 'sleep' },
  { id: 'feed_cat', at: 'cat', from: 'wall', anim: 'crouch', start: 300, end: 340, slot: 'morning_patrol', doing: 'patrol', mutter: 'feed_cat' },
  { id: 'guide_plaza', at: 'center', from: 'cat', anim: 'stand', start: 340, end: DAY_MIN, slot: 'work', doing: 'work' },
];
const SPOTS = { wall: { x: 0, z: -10 }, cat: { x: 0, z: 0 }, center: { x: 10, z: 0 } };
const open = () => true;
// 서버 시각 ms ↔ 섬 날짜 · 분
const msAt = (day, minute) => ((day * DAY_MIN + minute - 7 * 60) / ISLAND_PER_SEC) * 1000;

function life({ now, plan = PLAN, route = null } = {}) {
  const loads = [];
  const l = new NpcLife({
    load: async (day) => { loads.push(day); return { day, days: { [day]: { rangi: plan }, [day + 1]: { rangi: plan } }, holds: {}, linesVersion: 'v1' }; },
    spot: (id) => SPOTS[id] || null, canWalk: open, route: route || ((cw, a, b) => [b]), speed: 2, now,
  });
  return { l, loads };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

test('island clock: same formula as the server (7 real seconds = 10 island minutes, epoch = 07:00)', () => {
  assert.equal(islandTotal(0), 420);
  assert.ok(Math.abs(islandTotal(7000) - 430) < 1e-9);
  assert.equal(islandDay(msAt(1778582, 12 * 60)), 1778582);
  assert.equal(islandDay(msAt(1778582, 0) + 1), 1778582);
});

test('entryAt · pointAlong: the action at a minute and a point walked along a bent path', () => {
  assert.equal(entryAt(PLAN, 0).id, 'sleep_wall');
  assert.equal(entryAt(PLAN, 320).id, 'feed_cat');
  assert.equal(entryAt(PLAN, 1439.9).id, 'guide_plaza');
  const path = [{ x: 0, z: 0 }, { x: 3, z: 0 }, { x: 3, z: 4 }];
  assert.deepEqual(pointAlong(path, 0), { x: 0, z: 0, heading: Math.PI / 2, done: false });
  const mid = pointAlong(path, 5);
  assert.deepEqual([mid.x, mid.z, mid.done], [3, 2, false]);
  assert.deepEqual(pointAlong(path, 99), { x: 3, z: 4, heading: null, done: true });
});

test('plan → position at a time: walks from the last spot, then stays doing the action (same on every screen)', async () => {
  const day = 1778582;
  let now = msAt(day, 300); // 05:00 담장 → 고양이 구석 (10 거리 · 초당 2 = 실제 5초)
  const { l, loads } = life({ now: () => now });
  assert.equal(l.pose('rangi'), null, 'no plan yet');
  await flush();
  assert.deepEqual(loads, [day]);
  let p = l.pose('rangi');
  assert.deepEqual([p.x, p.z, p.moving, p.anim, p.entry.id], [0, -10, true, null, 'feed_cat']);
  now += 2500; // 실제 2.5초 → 5 걸음
  p = l.pose('rangi');
  assert.ok(Math.abs(p.z + 5) < 1e-6 && p.moving, `half way (${p.z})`);
  now += 3000;
  p = l.pose('rangi');
  assert.deepEqual([p.x, p.z, p.moving, p.anim], [0, 0, false, 'crouch']);
  // 늦게 들어온 화면: 같은 서버 시각이면 같은 자리
  const late = life({ now: () => now }).l;
  late.pose('rangi'); await flush();
  const q = late.pose('rangi');
  assert.deepEqual([q.x, q.z, q.anim, q.entry.id], [p.x, p.z, p.anim, p.entry.id]);
  // 다음 날 계획표는 같이 받아 둠 (날짜가 바뀌어도 다시 안 부름)
  now = msAt(day + 1, 10);
  assert.equal(l.pose('rangi').entry.id, 'sleep_wall');
  assert.deepEqual(loads, [day]);
});

test('paths are found between plan spots once (not from where the NPC happens to stand)', async () => {
  const asked = [];
  const route = (cw, a, b) => { asked.push([a, b]); return [{ x: 5, z: -5 }, b]; };
  const canWalk = () => true;
  const l = new NpcLife({ load: async (d) => ({ days: { [d]: { rangi: PLAN } } }), spot: (id) => SPOTS[id], canWalk, route, speed: 2, now: () => msAt(10, 310) });
  l.pose('rangi'); await flush();
  // 곧은 길이 보이면 길찾기 안 함
  assert.deepEqual(l.path('wall', 'cat'), [SPOTS.wall, SPOTS.cat]);
  const blocked = new NpcLife({ load: async () => ({}), spot: (id) => SPOTS[id], canWalk: (x, z) => !(z > -6 && z < -4), route, speed: 2, now: () => 0 });
  const p1 = blocked.path('wall', 'cat');
  const p2 = blocked.path('wall', 'cat');
  assert.equal(p1, p2, 'cached');
  assert.deepEqual(p1, [SPOTS.wall, { x: 5, z: -5 }, SPOTS.cat]);
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0], [SPOTS.wall, SPOTS.cat], 'from spot to spot (data), not from the current position');
});

test('노들섬에서 육지로 길이 없으면 강을 가로질러 걷지 않는다', () => {
  const map = new SeoulMap(), { land, stream } = groundMasks(map);
  const canWalk = (x, z) => surfacePassable(map, land, stream, x, z, 0.3, false);
  const [x, z] = nearLandmark('nodeul', -11.3, 33.3);
  const [bx, bz] = nearLandmark('noryangjin', -19, 41.2);
  const a = { x, z }, b = { x: bx, z: bz };
  assert.ok(canWalk(a.x, a.z) && canWalk(b.x, b.z));
  assert.equal(clearSegment(canWalk, a, b), false);
  assert.equal(routeTo(canWalk, a, b), null);
  const l = new NpcLife({ spot: (id) => id === 'island' ? a : b, canWalk, route: routeTo });
  assert.deepEqual(l.path('island', 'mainland'), [b]);
  assert.deepEqual(pointAlong(l.path('island', 'mainland'), 1), { ...b, heading: null, done: true });
});

const backend = (path) => JSON.parse(readFileSync(new URL(`../../backend/src/main/resources/npc/${path}`, import.meta.url), 'utf8'));
// 미니 놀이 주인 code (npcs.js HOSTS 키 — three 를 안 불러오려고 파일에서 읽음)
const HOST_CODES = [...readFileSync(new URL('../src/game/npcs.js', import.meta.url), 'utf8').matchAll(/^ {2}([a-z]+): \{ name:/gm)].map((m) => m[1]);

test('every activity spot in the server data is a known life spot, a data spot (world.json), a minigame host spot or a landmark place', () => {
  const data = backend('activities.json'), world = backend('world.json');
  const places = ['gyeongbok', 'cheonggye', 'seoulstation', 'ddp', 'namsan', 'namsan_cafe', 'itaewon', 'seoulforest'];
  for (const a of data.activities) {
    const host = a.at.startsWith(HOST_SPOT) && HOST_CODES.includes(a.at.slice(HOST_SPOT.length));
    assert.ok(LIFE_SPOTS[a.at] || world.spots[a.at] || host || places.includes(a.at), `${a.id} → ${a.at}`);
  }
  for (const [id, d] of Object.entries(world.spots)) if (!id.startsWith('_')) assert.ok(Array.isArray(d.near) && d.near.length === 3, id);
});

// ---- 주민 늘리기 (8단계): 서버 주민 목록 · 데이터 지점 · 미니 놀이 주인 자리 ----

test('lifeSpot: data spots from the plan · host.<code> = that minigame host spot · unknown is not cached (spots may arrive later)', () => {
  const world = {
    spawn: { x: 0, z: 0 }, canWalk: () => true,
    interactables: [{ kind: 'minigame', game: 'karaoke', x: 5, z: 5, hostSpot: { x: 6, z: 7 } }, { at: 'namsan', x: 30, z: 30 }],
  };
  const cache = new Map();
  assert.deepEqual(lifeSpot(world, 'host.karaoke', cache), { x: 6, z: 7 });
  assert.deepEqual(lifeSpot(world, 'namsan', cache), { x: 30, z: 30 });
  assert.equal(lifeSpot(world, 'host.nobody', cache), null);
  assert.equal(lifeSpot(world, 'hongdae.alley', cache), null);
  assert.equal(cache.has('hongdae.alley'), false);
  const spot = lifeSpot(world, 'hongdae.alley', cache, { 'hongdae.alley': { near: ['karaoke', -33.0, 9.2] } });
  assert.ok(spot && Number.isFinite(spot.x) && Number.isFinite(spot.z));
});

test('hostCode: 레이싱 센터 입구의 주인은 부릉(kart) — host.kart 는 레이싱 센터 옆 자리, 다른 입구는 놀이 id 그대로', () => {
  assert.equal(hostCode({ game: 'racing' }), 'kart');
  assert.equal(hostCode({ game: 'karaoke' }), 'karaoke');
  const world = { spawn: { x: 0, z: 0 }, canWalk: () => true, interactables: [{ kind: 'minigame', game: 'racing', x: 5, z: 5, hostSpot: { x: 8, z: 9 } }] };
  assert.deepEqual(lifeSpot(world, 'host.kart', new Map()), { x: 8, z: 9 });
  assert.equal(lifeSpot(world, 'host.racing', new Map()), null);
});

test('NpcLife: people · spots that come with the plan are handed over (residents are adopted from server data)', async () => {
  let people = null;
  const l = new NpcLife({
    load: async (day) => ({ day, days: { [day]: { guide: PLAN } }, holds: {}, linesVersion: 'v1', spots: { 'cheonggye.shops': { near: ['cheonggye', 8.3, -0.6] } }, people: { guide: { name: '안내원 별이', ui: { open: '어서 오세요!' } } } }),
    spot: (id) => SPOTS[id] || null, canWalk: open, route: (cw, a, b) => [b], speed: 2, now: () => msAt(10, 600), onPeople: (p) => { people = p; },
  });
  l.ensure(10);
  await flush();
  assert.deepEqual(Object.keys(people), ['guide']);
  assert.ok(l.spots['cheonggye.shops']);
});

test('residentDef: look · name tag from the minigame host, words from server data (defaults when missing) · [나도 해볼래! · 다음에 할래]', () => {
  const host = { name: '레미', tag: '#9B5DE5', look: { type: 'cat' }, lines: ['홍대 코인노래방!'] };
  const d = residentDef('karaoke', host, { name: '레미', ui: { open: '어서 와, 레미야!', queue: '기다려 줘냥 (대기 {n}번째)' } });
  assert.equal(d.code, 'karaoke');
  assert.equal(d.name, '레미');
  assert.deepEqual(d.lines, ['어서 와, 레미야!']);
  assert.equal(d.queue(3), '기다려 줘냥 (대기 3번째)');
  assert.equal(d.guest, UI_DEFAULT.guest);
  assert.equal(HOST_CHOICES.length, HOST_KEYS.length);
  assert.deepEqual(HOST_CHOICES, ['나도 해볼래!', '다음에 할래']);
  assert.equal(choiceKey(HOST_KEYS, 1), 'no');
  assert.equal(choiceKey(null, 0), 'yes');
  assert.equal(choiceKey(null, 1), 'no');
  // 서버 주민 데이터의 화면 문구는 섬 안의 말 (금칙어 0)
  const block = Object.values(backend('world.json').forbidden.block).flat();
  for (const code of ['guide', 'karaoke', 'claw', 'fashion']) {
    const p = backend(`people/${code}.json`);
    assert.ok(HOST_CODES.includes(code), `${code} 는 미니 놀이 주인`);
    for (const t of Object.values(p.ui)) for (const w of block) assert.ok(!t.includes(w), `${code}: ${t}`);
  }
});

// ---- 걷기: 계획표 따르기 · 대화 멈춤 · 따라잡기 ----

function lifeWalker(poseRef) {
  return new NpcWalker({
    home: { x: 50, z: 50 }, speed: 2, canWalk: open, route: (cw, a, b) => [b], placeSpot: (id) => (id === 'gyeongbok' ? { x: 0, z: -8 } : null),
    whereIs: (id) => (id === 'r-me' ? { x: 1, z: 1 } : null), life: () => poseRef.p,
  });
}
const run = (w, seconds, dt = 0.1, tick) => { for (let t = 0; t < seconds; t += dt) { tick?.(dt); w.update(dt); } };

test('walker follows the plan pose; a late screen is placed at the current spot at once', () => {
  const ref = { p: null };
  const w = lifeWalker(ref);
  w.update(0.1);
  assert.equal(w.mode, 'home', 'no plan → stands at home');
  ref.p = { x: 3, z: 4, heading: null, moving: false, anim: 'sit', entry: PLAN[2] };
  w.update(0.1);
  assert.deepEqual([w.mode, w.x, w.z, w.anim], ['life', 3, 4, 'sit']);
});

test('hold: stops where it is, wakes a sleeper (sits), then catches up to the plan at 1.3x and rejoins', () => {
  const ref = { p: { x: 0, z: 0, heading: null, moving: false, anim: 'sleep', entry: PLAN[0] } };
  const w = lifeWalker(ref);
  w.update(0.1);
  assert.equal(w.anim, 'sleep');
  assert.equal(w.hold(10, { by: 'r-me', wake: true }), true);
  ref.p = { x: 10, z: 0, heading: null, moving: false, anim: 'stand', entry: PLAN[2] }; // 멈춘 동안 계획표는 다음 행동으로
  run(w, 5);
  assert.deepEqual([w.mode, w.x, w.z, w.anim], ['hold', 0, 0, 'sit'], 'stays and sits up');
  run(w, 5.05);
  assert.equal(w.mode, 'catchup');
  const t0 = w.clock;
  run(w, 10);
  assert.equal(w.mode, 'life');
  assert.deepEqual([w.x, w.z], [10, 0]);
  // 10 거리를 초당 2 × 1.3 으로 → 약 3.85초
  assert.ok(w.clock - t0 > 0, 'took time');
  assert.ok(10 / (2 * CATCHUP_SPEED) < 4);
});

test('hold release (0) → same catch-up on every screen · a companion walk ignores holds · after the companion it catches up to the plan', () => {
  const ref = { p: { x: 2, z: 0, heading: null, moving: false, anim: 'stand', entry: PLAN[2] } };
  const w = lifeWalker(ref);
  w.update(0.1);
  w.hold(30);
  w.x = 0; // (멈춘 자리가 계획표 자리와 다름)
  w.hold(0);
  assert.equal(w.mode, 'catchup');
  run(w, 3);
  assert.equal(w.mode, 'life');

  assert.equal(w.command({ act: 'go_to', place: 'gyeongbok', seq: 1 }), true);
  assert.equal(w.hold(30, { by: 'r-x' }), false, 'companion screen ignores hold');
  assert.equal(w.mode, 'goto');
  run(w, 2); // 경복궁 쪽으로 몇 걸음
  w.command({ act: 'go_home', seq: 2 });
  assert.equal(w.mode, 'catchup', 'after the companion → back to the plan spot, not home');
  run(w, 10);
  assert.equal(w.mode, 'life');
  assert.deepEqual([w.x, w.z], [2, 0]);
});

// ---- 혼잣말 · 지나가며 인사 · 주민끼리 ----

test('pickLine: matches tags, prefers specific lines, unknown tags never match', () => {
  const lines = [{ text: 'a' }, { text: 'm', when: { time: ['morning'] } }, { text: 'x', when: { mood: ['good'] } }];
  const r0 = () => 0.9;
  assert.equal(pickLine(lines, { time: 'morning' }, r0), 'm');
  assert.equal(pickLine(lines, { time: 'night' }, r0), 'a');
  assert.equal(pickLine([{ text: 'x', when: { mood: ['good'] } }], { time: 'night' }), null);
  assert.equal(timeTag(6 * 60), 'dawn');
  assert.equal(timeTag(22 * 60), 'night');
  assert.ok(passbyChance(0.5) > passbyChance(-0.4));
});

test('passby: only when I walk into 4m, at most 2 per NPC per island day · I residents often just nod', () => {
  const said = [];
  const m = new NpcMutter({ load: async () => ({}), say: (code, text) => said.push([code, text]), rnd: () => 0 });
  m.npcs = { rangi: { ei: 0.5, passby: [{ text: '안녕' }], mutter: {} }, mongsil: { ei: -0.9, passby: [{ text: '어서 와요' }], mutter: {} } };
  const pose = { entry: PLAN[2], day: 7, minute: 600, moving: true };
  const npcs = [{ code: 'rangi', x: 0, z: 0, pose }];
  for (let i = 0; i < 4; i++) {
    m.update(0.1, { x: 20, z: 0 }, npcs); // 멀리
    m.update(0.1, { x: 1, z: 0 }, npcs);  // 4m 안으로
  }
  assert.deepEqual(said, [['rangi', '안녕'], ['rangi', '안녕']]);
  assert.equal(said.length, PASSBY_PER_DAY);
  said.length = 0;
  m.update(0.1, { x: 1, z: 0 }, [{ code: 'mongsil', x: 0, z: 0, pose }]);
  assert.deepEqual(said, [['mongsil', '🙂']], 'I resident nods');
  said.length = 0;
  m.update(0.1, { x: 20, z: 0 }, [{ code: 'mongsil', x: 0, z: 0, pose, busy: true }]);
  m.update(0.1, { x: 1, z: 0 }, [{ code: 'mongsil', x: 0, z: 0, pose: { ...pose, day: 8 }, busy: true }]);
  assert.deepEqual(said, [], 'quiet while talking / held');
});

test('greet: server-picked line replaces local passby for residents it covers · empty reply stays quiet · others keep local passby', async () => {
  const said = [], asked = [];
  let reply = { speech: '지수! 시험 어땠어?' };
  const m = new NpcMutter({ load: async () => ({}), say: (code, text) => said.push([code, text]), rnd: () => 0,
    greet: (code) => (code === 'seohyun' ? (asked.push(code), Promise.resolve(reply)) : null) });
  m.npcs = { seohyun: { ei: 0.6, passby: [{ text: '안녕' }], mutter: {} }, rangi: { ei: 0.5, passby: [{ text: '안녕' }], mutter: {} } };
  const pose = { entry: PLAN[2], day: 7, minute: 600, moving: true };
  const pass = (code) => { m.update(0.1, { x: 20, z: 0 }, [{ code, x: 0, z: 0, pose }]); m.update(0.1, { x: 1, z: 0 }, [{ code, x: 0, z: 0, pose }]); };
  pass('seohyun');
  await flush();
  assert.deepEqual(said, [['seohyun', '지수! 시험 어땠어?']]);
  reply = { speech: '' };
  pass('seohyun');
  await flush();
  assert.equal(said.length, 1, 'rate-limited on the server → no local fallback line');
  assert.equal(asked.length, 2);
  pass('rangi');
  assert.deepEqual(said.at(-1), ['rangi', '안녕'], 'greet() null → local passby');
  m.update(0.1, { x: 20, z: 0 }, [{ code: 'seohyun', x: 0, z: 0, pose }]);
  m.update(0.1, { x: 1, z: 0 }, [{ code: 'seohyun', x: 0, z: 0, pose, busy: true }]);
  assert.equal(asked.length, 2, 'never asks while talking / held');
});

test('passby by bond: friend+ calls my name ({name}), new gets the stranger line, guests never get name lines', async () => {
  const said = [];
  let name = '도윤';
  const npcs = { rangi: { ei: 0.5, passby: [{ text: '처음 보네', when: { bond: ['new'] } }, { text: '{name}, 안녕!', when: { bond: ['friend', 'close'] } }], mutter: {} } };
  const m = new NpcMutter({ load: async () => ({ version: 'v1', npcs }), say: (code, text) => said.push(text), rnd: () => 0,
    bonds: () => Promise.resolve({ bonds: { rangi: 'friend' } }), name: () => name });
  m.npcs = npcs;
  const pose = (day) => ({ entry: PLAN[2], day, minute: 600, moving: true });
  const pass = (day) => { m.update(0.1, { x: 20, z: 0 }, [{ code: 'rangi', x: 0, z: 0, pose: pose(day) }]); m.update(0.1, { x: 1, z: 0 }, [{ code: 'rangi', x: 0, z: 0, pose: pose(day) }]); };
  pass(1);
  assert.deepEqual(said, ['처음 보네'], 'before bonds load → new');
  m.setVersion('v1');
  await flush();
  pass(2);
  assert.deepEqual(said.slice(1), ['도윤, 안녕!']);
  m.setBond('rangi', 'new');
  pass(3);
  assert.equal(said.at(-1), '처음 보네', 'chat reply bond updates the stage');
  m.setBond('rangi', 'close'); name = '';
  const before = said.length;
  pass(4);
  assert.equal(said.length, before, 'no name → no {name} line');
});

test('mutter once per action nearby · meet talk plays the pre-written lines once in order', () => {
  const said = [];
  const m = new NpcMutter({ load: async () => ({}), say: (code, text) => said.push([code, text]), rnd: () => 0.99 });
  m.npcs = { rangi: { ei: -0.4, passby: [], mutter: { feed_cat: [{ text: '천천히 먹어' }] } }, mongsil: { ei: 0.5, passby: [], mutter: {} } };
  const cat = { entry: PLAN[1], day: 7, minute: 320, moving: false };
  m.update(0.1, { x: 5, z: 0 }, [{ code: 'rangi', x: 0, z: 0, pose: cat }]);
  m.update(100, { x: 5, z: 0 }, [{ code: 'rangi', x: 0, z: 0, pose: cat }]);
  assert.deepEqual(said, [['rangi', '천천히 먹어']]);
  said.length = 0;
  const talk = [['rangi', '사장님!'], ['mongsil', '고마워라.'], ['rangi', '한 잔만요.']];
  const e = { id: 'errand_mongsil', at: 'realty.front', start: 640, end: 670, doing: 'work', meet: 'mongsil', talk };
  const meet = { entry: e, day: 7, minute: 650, moving: false };
  const both = [{ code: 'rangi', x: 0, z: 0, pose: meet }, { code: 'mongsil', x: 1, z: 0, pose: { ...meet, entry: { ...e, id: 'meet_rangi', meet: 'rangi' } } }];
  for (let i = 0; i < 20; i++) m.update(0.5, { x: 8, z: 0 }, both);
  assert.deepEqual(said, talk);
});

test('stage 6: meet talk lines are also handed to speak (voice) in order · mutter lines are not', () => {
  const said = [], spoken = [];
  const m = new NpcMutter({ load: async () => ({}), say: (code, text) => said.push([code, text]), speak: (code, text) => spoken.push([code, text]), rnd: () => 0.99 });
  m.npcs = { jinuk: { ei: 0.3, passby: [], mutter: { gym: [{ text: '하나 더' }] } }, dohyun: { ei: 0.5, passby: [], mutter: {} } };
  const talk = [['jinuk', '도현, 오늘 기록 갱신했다.'], ['dohyun', '오~ 또 숫자 들고 왔네?']];
  const e = { id: 'jinuk_dohyun_gym', at: 'gangnam.gym', start: 1140, end: 1200, doing: 'walk', mutter: 'gym', meet: 'dohyun', talk };
  const meet = { entry: e, day: 7, minute: 1150, moving: false };
  const both = [{ code: 'jinuk', x: 0, z: 0, pose: meet }, { code: 'dohyun', x: 1, z: 0, pose: { ...meet, entry: { ...e, id: 'dohyun_meet_jinuk_gym', mutter: undefined, meet: 'jinuk' } } }];
  for (let i = 0; i < 20; i++) m.update(0.5, { x: 8, z: 0 }, both);
  assert.deepEqual(spoken, talk);
  assert.ok(said.length >= talk.length);
  // speak 가 없으면(기존 화면) 말풍선만
  const quiet = new NpcMutter({ load: async () => ({}), say: () => {}, rnd: () => 0.99 });
  quiet.npcs = m.npcs;
  for (let i = 0; i < 20; i++) quiet.update(0.5, { x: 8, z: 0 }, both);
});

test('refresh(day): AI 가 계획표를 바꿨다는 알림이면 그 날을 다시 받는다 (설계 ai-npc-world S7)', async () => {
  const { l, loads } = life({ now: () => msAt(5, 600) });
  l.ensure(5);
  await flush();
  assert.deepEqual(loads, [5]);
  l.ensure(5);
  await flush();
  assert.deepEqual(loads, [5], '이미 있으면 다시 안 받음');
  l.refresh(5);
  await flush();
  assert.deepEqual(loads, [5, 5], '알림 뒤엔 다시 받음');
  l.refresh('x');
  await flush();
  assert.deepEqual(loads, [5, 5], '이상한 값은 무시');
});
