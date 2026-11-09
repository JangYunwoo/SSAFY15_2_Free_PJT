// node --test agents/test/tram.test.mjs
// 지하철 진짜로 타기 · 차도에서 머물지 않기 (작업지시 1번 이동 품질)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TramRider, TramTrack } from '../tram.mjs';
import { CURB_RADIUS, ROAD_REST_MAX_S, WalkGrid, Wanderer } from '../walk.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const grid = WalkGrid.load(join(ROOT, 'data', 'walkgrid.json'));
const track = TramTrack.load(join(ROOT, 'data', 'tramtrack.json'));

test('선로: 노선 길이가 서버와 같고, 거리 d 를 한 바퀴 돌면 제자리 · 탄 사람은 맨 앞 칸에서 carGap 뒤', async () => {
  const line = (await import('../../shared/tram-line.json', { with: { type: 'json' } })).default;
  assert.equal(track.len, line.len, '서버 노선 길이와 같아야 열차 자리가 맞음');
  const a = track.at(10), b = track.at(10 + track.len);
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1e-6);
  const head = track.at(100), car = track.car(100);
  const gap = Math.hypot(head.x - car.x, head.z - car.z);
  assert.ok(gap > 2 && gap <= track.carGap + 0.01, `칸 가운데는 맨 앞에서 ${gap.toFixed(2)}m 뒤`);
});

function rider() {
  let t = 0;
  const sent = [];
  const r = new TramRider({ send: (m) => sent.push(m), track, now: () => t });
  const sleep = async (ms) => { t += ms; await Promise.resolve(); };
  return { r, sent, sleep, tick: (ms) => { t += ms; } };
}

test('기다림 → 서버 tram.board → 열차와 같이 감 → tram.alight → 도착 (단계가 그대로 보고됨)', async () => {
  const { r, sent, sleep } = rider();
  const phases = [];
  const going = r.go({ from: 'cityhall', to: 'gangnam', sleep, onPhase: (p) => phases.push(p) });
  await Promise.resolve();
  assert.deepEqual(sent[0], { t: 'tram.wait', from: 'cityhall', to: 'gangnam' });
  assert.equal(r.phase, 'waiting');
  assert.equal(r.position(), null, '기다리는 동안은 내 자리 그대로');
  r.onMessage({ t: 'tram', tr: [[185.6, 0, 'cityhall']] });
  r.onMessage({ t: 'tram.board', train: 0 });
  await Promise.resolve(); await Promise.resolve();
  assert.equal(r.phase, 'riding');
  const p1 = r.position();
  assert.ok(p1, '타면 열차 칸 자리');
  r.onMessage({ t: 'tram', tr: [[300, 16.5, null]] });
  const p2 = r.position();
  assert.ok(Math.hypot(p2.x - p1.x, p2.z - p1.z) > 10, '열차가 가면 같이 감');
  r.onMessage({ t: 'tram.alight', train: 1 }); // 다른 열차 알림은 무시
  assert.equal(r.phase, 'riding');
  r.onMessage({ t: 'tram.alight', train: 0 });
  const res = await going;
  assert.equal(res.ok, true);
  assert.deepEqual(phases, ['waiting', 'riding', 'arrived']);
  assert.equal(r.phase, null);
});

test('열차가 안 오면(옛 서버 · 끊김) 시간 안에 기다리기를 그만두고 no_train — 부른 쪽이 예전 방식으로', async () => {
  const { r, sent, sleep } = rider();
  const res = await r.go({ from: 'cityhall', to: 'gangnam', sleep, boardTimeoutMs: 5_000 });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'no_train');
  assert.deepEqual(sent.at(-1), { t: 'tram.cancel' });
  assert.equal(await r.go({ from: 'a', to: 'a', sleep }).then((x) => x.reason), 'bad_station');
});

test('다시 접속하면 기다림 · 탄 것을 서버에 다시 알린다 (브라우저 syncRide 와 같음)', async () => {
  const { r, sent, sleep } = rider();
  const going = r.go({ from: 'hongdae', to: 'jamsil', sleep, boardTimeoutMs: 60_000 });
  await Promise.resolve();
  r.resync();
  assert.deepEqual(sent.at(-1), { t: 'tram.wait', from: 'hongdae', to: 'jamsil' });
  r.onMessage({ t: 'tram.board', train: 0 });
  await Promise.resolve(); await Promise.resolve();
  r.resync();
  assert.deepEqual(sent.at(-1), { t: 'tram.ride', train: 0, to: 'jamsil' });
  r.reset();
  const res = await going;
  assert.equal(res.ok, false);
});

test('걷기: 열차를 타고 있으면 내 자세는 열차 칸 자리 (지하철 이동 상태)', () => {
  const w = new Wanderer(grid, { talk: 50, spot: grid.spots[0] }, { rng: () => 0.5 });
  w.carrier = () => ({ x: 12.3, z: -4.5, h: 2, yaw: 1 });
  w.tripPhase = 'riding';
  const pose = w.step(0.1);
  assert.equal(pose.x, 12.3);
  assert.equal(pose.z, -4.5);
  assert.equal(w.travelState().mode, 'subway');
});

test('차도: 명소 앞이 차도면 가까운 인도 · 광장에 서고, 그냥 쉬다 차도 위면 인도로 비켜 선다 · 낚시 등 할 일 중엔 그대로', () => {
  assert.ok(grid.roads, '차도 칸을 읽음');
  const roadSpot = grid.spots.find((s) => grid.isRoad(s.x, s.z) && grid.offRoad(s, CURB_RADIUS));
  assert.ok(roadSpot, '차도 위 명소가 있음 (시험 전제)');
  const off = grid.offRoad(roadSpot, CURB_RADIUS);
  assert.ok(off && grid.canWalk(off.x, off.z) && !grid.isRoad(off.x, off.z), '근처 인도');
  const sidewalk = grid.cellList.map((i) => grid.center(i)).find((c) => !grid.isRoad(c.x, c.z));
  assert.equal(grid.offRoad(sidewalk), sidewalk, '이미 인도면 그대로');

  const idle = new Wanderer(grid, { talk: 50, spot: roadSpot }, { rng: () => 0.5 });
  idle.x = roadSpot.x; idle.z = roadSpot.z; idle.autopilot = false; idle.rest = 30;
  for (let t = 0; t < 12 && grid.isRoad(idle.x, idle.z) || idle.path; t += 0.1) idle.step(0.1);
  assert.equal(grid.isRoad(idle.x, idle.z), false, '쉬는 중 차도 → 인도');
  assert.ok(idle.rest > 15 && Number.isFinite(idle.rest), '비켜 선 뒤 쉬기를 이어서');

  const busy = new Wanderer(grid, { talk: 50, spot: roadSpot }, { rng: () => 0.5 });
  busy.x = roadSpot.x; busy.z = roadSpot.z; busy.autopilot = false; busy.rest = 30; busy.isIdle = () => false;
  for (let t = 0; t < 3; t += 0.1) busy.step(0.1);
  assert.equal(busy.x, roadSpot.x, '할 일 중(가게 앞 대기 등)이면 움직이지 않음');
  const fishing = new Wanderer(grid, { talk: 50, spot: roadSpot }, { rng: () => 0.5 });
  fishing.x = roadSpot.x; fishing.z = roadSpot.z; fishing.rest = 30; fishing.anim = 'fish';
  for (let t = 0; t < 3; t += 0.1) fishing.step(0.1);
  assert.equal(fishing.x, roadSpot.x, '낚시 중이면 그대로 (물가 자리 대부분이 강변 차도 칸)');
});

test('차도: 근처에 인도가 없으면 차도 위에서 4초보다 오래 쉬지 않는다', () => {
  const lonely = grid.cellList.map((i) => grid.center(i)).find((c) => grid.isRoad(c.x, c.z) && !grid.offRoad(c, CURB_RADIUS));
  assert.ok(lonely, '인도가 먼 차도 칸 (시험 전제)');
  const w = new Wanderer(grid, { talk: 50, spot: lonely }, { rng: () => 0.5 });
  w.x = lonely.x; w.z = lonely.z; w.autopilot = false; w.rest = 40;
  w.step(0.1);
  assert.ok(w.rest <= ROAD_REST_MAX_S, `쉬기 ${w.rest}초로 줄임`);
});

test('산책 목적지: 명소 앞이 차도여도 도착점은 인도 쪽', () => {
  let seed = 7;
  const rng = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const w = new Wanderer(grid, { talk: 90, spot: grid.spots[0] }, { rng });
  let checked = 0;
  for (let k = 0; k < 80; k++) {
    w.path = null;
    if (!w.startWalk()) continue;
    const end = w.path.at(-1);
    const offNear = grid.offRoad(end, CURB_RADIUS);
    if (offNear === null) continue; // 근처에 인도가 아예 없는 곳은 예외
    assert.equal(grid.isRoad(end.x, end.z), false, `목적지 ${w.destination} 이 차도`);
    checked++;
    w.x = end.x; w.z = end.z;
  }
  assert.ok(checked > 5);
});
