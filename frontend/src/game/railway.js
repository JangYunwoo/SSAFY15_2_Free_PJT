// ============================================================
//  2호선 트램 (지하철 2호선 본선 순환선을 땅 위 트램으로) — 경로·높이·정류장은 교통 계획(map.transport, tramPlan.js) 그대로
//  - 선로는 예전 초록 순환열차처럼: 크림색 바닥 + 침목 + 초록 레일 두 줄 · 도로·길을 만나면 고가로 넘어감 (나무 기둥, 도로 위엔 안 세움)
//  - 한강 트램 다리(당산철교·잠실철교): 같은 선로 + 교각 (한강 다리와 같은 규칙)
//  - 열차·정류장 모양은 tramLook.js (동숲 기차역 느낌: 크림 차체 + 연두 지붕 · 타일 승강장 + 민트 난간 + 역 시계)
//  - 열차는 서버(IslandTram)가 움직임 → 모든 주민 화면에서 같은 열차가 같은 역에 섬. 서버에 못 붙었으면 이 화면 혼자 (tramSim.js, 같은 규칙)
//    탈 사람(승강장에서 기다림) · 내릴 사람(목적지)이 있는 역에만 서고, 아니면 그냥 지나감
// ============================================================
import * as THREE from 'three';
import { toonMat, basic } from './toon.js';
import { makeTramCar, makeStop, setTramDoors, TRAM, CAR_W } from './tramLook.js';
import { railSupports, railWalkCeiling, WALK_HEAD, PILLAR_R } from './railPlan.js';
import { TRAM_STEP as STEP, STAIR_RUN, STOP_TOP, stopWalkY, stopStepOk } from './tramPlan.js';
import { TramSim } from './tramSim.js';
import { CAR_GAP } from './tramLine.js';
import { bridgePierRows } from './bridgePiers.js';
import LINE from '../../../shared/tram-line.json' with { type: 'json' }; // 서버와 같은 노선 값 (tramLine.js → scripts/export-tram-line.mjs)

const GREEN = '#3cb44a', BED = '#fff4dc', SLEEPER = '#c99468', WOOD_DK = '#c99468';
const RAIL_FENCE_H = 0.6; // 이보다 높은 고가 구간에 난간
const DOOR_WALK = 0.9;     // 승강장 ↔ 문 앞 걸어가는 시간
const DOOR_IN = 0.5;       // 문 앞 ↔ 칸 가운데
const DOOR_OUT = CAR_W / 2 + 0.3; // 칸 가운데에서 문 앞(차체 바깥)까지
const DOOR_SECS = 0.45;    // 문이 다 열리는 · 닫히는 시간
const LIVE_MS = 2000;      // 서버 열차 자리가 이보다 오래 안 오면 이 화면 혼자 돌림
const ME = 'me';           // 혼자 돌릴 때 tramSim 의 내 이름
const VIADUCT_CLIMB = 0.6; // 한 걸음에 오를 수 있는 높이 (계단·비탈은 조금씩 · 고가 밑에서 상판으로 뛰어오르지 않게)

export class Railway {
  constructor(world, samples, stationIdx) {
    this.world = world;
    this.s = samples;             // 경로 중심선 [{ x, z, h, tx, tz, kind }]
    this.n = samples.length;
    this.len = this.n * STEP;
    this.stationIdx = stationIdx; // id → 샘플 번호
    this.win = basic({ color: TRAM.glassDay }); // 창 유리 (모든 칸 같이 · 밤에 불 켜짐)
    this.trains = Array.from({ length: LINE.trains }, () => ({ shown: null, door: 0, doorAt: null, doorSide: [0, 0, 0], cars: [0, 1, 2].map((i) => { const c = makeTramCar(i === 0, this.win); world.scene.add(c); return c; }) }));
    this.sim = new TramSim(LINE); // 서버에 못 붙었을 때
    this.server = null;           // 서버가 보낸 { tr: [[d, v, 서 있는 역 | null], …], at(받은 시각 ms) }
    this.send = null;             // engine: 서버로 { t: tram.wait | tram.cancel }
    this.online = () => false;    // engine: 섬 서버에 붙어 있나
    this.ride = null;
    this.hidden = false;          // 첫 튜토리얼 도착 컷신: 컷신 전용 열차와 겹치지 않게 섬 열차를 내 화면에서만 숨김 (자리는 계속 움직임)
  }
  wrap(d) { return ((d % this.len) + this.len) % this.len; }
  // 거리 d 의 선로 위 자리
  at(d) {
    const f = this.wrap(d) / STEP, i = Math.floor(f) % this.n, j = (i + 1) % this.n, u = f - Math.floor(f);
    const a = this.s[i], b = this.s[j];
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, h: a.h + (b.h - a.h) * u, tx: a.tx, tz: a.tz };
  }
  live() { return !!this.server && this.online() && performance.now() - this.server.at < LIVE_MS; }
  // ---------- 서버 메시지 (net.js → engine) ----------
  serverState(tr) { if (Array.isArray(tr) && tr.length === this.trains.length) this.server = { tr, at: performance.now() }; }
  serverBoard(k) { const r = this.ride; if (r?.phase === 'wait' && this.trains[k]) { r.phase = 'board'; r.t = 0; r.train = k; r.event = 'boarding'; } }
  serverAlight(k) { const r = this.ride; if (r?.phase === 'ride' && r.train === k) this.alight(r); }

  // k 번째 열차의 지금 { head(맨 앞 칸 거리), v, at(서 있는 역 | null) } — 서버 자리는 받은 뒤 지난 만큼 앞으로 (0.4초까지)
  trainNow(k) {
    if (this.live()) {
      const [d, v, at] = this.server.tr[k], late = Math.min(0.4, (performance.now() - this.server.at) / 1000);
      return { head: this.wrap(at ? d : d + v * late), v, at };
    }
    const t = this.sim.trains[k];
    return { head: t.d, v: t.v, at: t.dwell > 0 ? t.at : null };
  }
  // 이 역에 다음 열차가 오기까지 대강 (뒤에서 오는 가장 가까운 열차 · 중간에 서는 건 모름)
  nextArrival(id) {
    const d = LINE.stations.find((s) => s.id === id)?.d;
    if (d === undefined) return 0;
    return Math.min(...this.trains.map((_, k) => { const t = this.trainNow(k); return t.at === id ? 0 : this.wrap(d - t.head) / LINE.speed; }));
  }
  // 타고 가는 시간 대강 (중간 역은 탈 사람 · 내릴 사람이 있을 때만 서므로 빼고 셈)
  rideSeconds(fromId, toId) {
    const a = LINE.stations.find((s) => s.id === fromId), b = LINE.stations.find((s) => s.id === toId);
    return a && b ? Math.round(this.wrap(b.d - a.d) / LINE.speed + LINE.ramp) : 0;
  }

  // 차량 하나라도 p 에서 r 안에 있나 (해 그림자를 매 프레임 갱신할지 · engine renderIsland)
  near(p, r) {
    const r2 = r * r;
    return this.trains.some((tr) => tr.cars.some((c) => (c.position.x - p.x) ** 2 + (c.position.z - p.z) ** 2 < r2));
  }
  placeCars(cars, head) {
    for (let i = 0; i < 3; i++) {
      const d = head - i * CAR_GAP, p = this.at(d), q = this.at(d + 0.6);
      const c = cars[i];
      c.position.set(p.x, p.h + 0.04, p.z);
      c.rotation.set(0, Math.atan2(q.x - p.x, q.z - p.z), 0);
      c.rotateX(-Math.atan2(q.h - p.h, 0.6));
    }
  }
  // 역에 서 있는 동안 승강장 쪽 문을 엶 (칸마다 정류장이 칸의 어느 옆에 있는지 봄) · 떠나면 닫힘
  updateDoors(tr, at, dt) {
    if (at && at !== tr.doorAt) {
      tr.doorAt = at;
      const st = this.world.stations.find((q) => q.id === at);
      if (st) tr.doorSide = tr.cars.map((c) => carSide(c, st.x, st.z));
    }
    tr.door = Math.min(1, Math.max(0, tr.door + (at ? dt : -dt) / DOOR_SECS));
    if (!tr.door) tr.doorAt = null;
    tr.cars.forEach((c, i) => setTramDoors(c, tr.door, tr.doorSide[i]));
  }
  // 칸 가운데 p(midCar) 에서 바깥 점 (x, z) 쪽 문 앞 자리
  doorFront(p, x, z) {
    const l = Math.hypot(p.tx, p.tz) || 1, rx = p.tz / l, rz = -p.tx / l; // 칸의 +x 쪽 (진행 방향 오른쪽)
    const s = (x - p.x) * rx + (z - p.z) * rz < 0 ? -1 : 1;
    return { x: p.x + rx * s * DOOR_OUT, z: p.z + rz * s * DOOR_OUT };
  }
  setNight(on) { this.win.color.set(on ? TRAM.glassNight : TRAM.glassDay); }

  update(dt = 0) {
    this.syncRide();
    if (!this.live()) for (const e of this.sim.tick(Math.min(dt, 0.1))) { if (e.type === 'board') this.serverBoard(e.train); else this.serverAlight(e.train); } // 혼자: 사건은 내 것뿐
    this.trains.forEach((tr, k) => {
      // 보이는 자리: 속도만큼 앞으로 + 받은 자리와 어긋난 만큼 천천히 맞춤 (0.2초마다 오는 자리 사이를 매끄럽게) · 많이 어긋나면 바로
      const t = this.trainNow(k);
      if (tr.shown === null) tr.shown = t.head;
      else {
        const pred = tr.shown + (t.at ? 0 : t.v * dt), err = (((t.head - pred) % this.len) + this.len * 1.5) % this.len - this.len / 2;
        tr.shown = this.wrap(Math.abs(err) > 15 ? t.head : pred + err * Math.min(1, dt * 8));
      }
      this.placeCars(tr.cars, tr.shown);
      for (const c of tr.cars) c.visible = !this.hidden;
      this.updateDoors(tr, t.at, dt);
    });
  }

  // ---------- 타기: 승강장에서 기다림 → 열차가 서면 탑승 → 탈 사람 · 내릴 사람 있는 역에 섬 → 고른 역에서 내림 ----------
  //  타고 내리는 건 서버가 정해 알려 줌 (tram.board · tram.alight) · 혼자일 때는 tramSim 사건
  startRide(fromId, toId, player) {
    this.ride = { phase: 'wait', t: 0, from: fromId, to: toId, train: -1, last: fromId, bx: player.x, bz: player.z, by: player.y || 0, event: null, mode: null };
    this.syncRide();
  }
  // 기다림 · 탄 것을 지금 열차를 움직이는 쪽(서버 · 이 화면)에 알려 둠 — 서버에 붙거나 끊기면 그쪽으로 옮김 (안 그러면 아무도 안 세워 줌)
  syncRide() {
    const r = this.ride;
    if (!r || r.phase === 'alight') return;
    const mode = this.live() ? 'server' : 'sim';
    if (r.mode === mode) return;
    r.mode = mode;
    if (mode === 'server') {
      this.sim.gone(ME);
      this.send?.(r.phase === 'wait' ? { t: 'tram.wait', from: r.from, to: r.to } : { t: 'tram.ride', train: r.train, to: r.to });
    } else if (r.phase === 'wait') this.sim.wait(ME, r.from, r.to);
    else this.sim.riders.set(ME, { train: r.train, to: r.to });
  }
  // 섬 서버에 (다시) 붙음: 서버는 나를 모를 수 있으니 다시 알림
  resync() { if (this.ride) this.ride.mode = null; }
  // 기다리는 중이면 그만둠 (탄 뒤에는 못 내림 → false)
  cancelWait() {
    if (this.ride?.phase !== 'wait') return false;
    this.send?.({ t: 'tram.cancel' }); this.sim.cancel(ME);
    this.ride = null;
    return true;
  }
  get boarded() { return !!this.ride && this.ride.phase !== 'wait'; }
  midCar(head) { return this.at(head - CAR_GAP); }
  alight(r) { const m = this.midCar(this.trains[r.train].shown); r.phase = 'alight'; r.t = 0; r.bx = m.x; r.bz = m.z; r.by = m.h; r.tx = m.tx; r.tz = m.tz; r.event = 'arrived'; }
  // 매 프레임: { x, z, y, yaw, walking, done, phase, heading, wait, event, stop, inside } (플레이어 자리)
  //  inside: 열차 안에 든 정도 0~1 (기다림 0 · 타는 동안 0→1 · 탄 동안 1 · 내리는 동안 1→0) — 몸을 열차 지붕 아래 크기로 줄이는 데 씀
  updateRide(dt) {
    const r = this.ride;
    r.t += dt;
    const out = { walking: false, done: false, phase: r.phase, inside: 0 };
    if (r.event) { out.event = r.event; r.event = null; }
    // 내리는 곳: 고가 승강장은 승강장 위 가운데 · 땅 높이 정류장은 선로 반대쪽 출구
    const exitOf = (id) => { const s = this.world.stations.find((q) => q.id === id); return s.h > 0 ? [s.x, s.z, s.h + STOP_TOP] : [...s.exit, 0]; };
    if (r.phase === 'alight' || out.done) this.sim.gone(ME);
    if (r.phase === 'wait') {
      Object.assign(out, { x: r.bx, z: r.bz, y: r.by, wait: this.nextArrival(r.from) });
    } else if (r.phase === 'board') {
      // 승강장 → 문 앞 (걸으며 열차 지붕 아래 크기로 줄어듦) → 문으로 들어가 칸 가운데
      const p = this.midCar(this.trains[r.train].shown), d = this.doorFront(p, r.bx, r.bz), y1 = p.h + 0.3;
      const u = Math.min(1, r.t / DOOR_WALK), v = Math.min(1, Math.max(0, (r.t - DOOR_WALK) / DOOR_IN));
      if (v <= 0) Object.assign(out, { x: r.bx + (d.x - r.bx) * u, z: r.bz + (d.z - r.bz) * u, y: r.by + (y1 - r.by) * u, yaw: Math.atan2(d.x - r.bx, d.z - r.bz) });
      else Object.assign(out, { x: d.x + (p.x - d.x) * v, z: d.z + (p.z - d.z) * v, y: y1, yaw: Math.atan2(p.x - d.x, p.z - d.z) });
      Object.assign(out, { walking: true, inside: u });
      if (v >= 1) { r.phase = 'ride'; r.t = 0; }
    } else if (r.phase === 'ride') {
      const head = this.trains[r.train].shown, p = this.midCar(head), q = this.midCar(head + 1), at = this.trainNow(r.train).at;
      Object.assign(out, { x: p.x, z: p.z, y: p.h + 0.3, yaw: Math.atan2(q.x - p.x, q.z - p.z), heading: [q.x - p.x, q.z - p.z], inside: 1 });
      if (at && at !== r.last) {
        r.last = at;
        if (at === r.to) { this.alight(r); out.event = r.event; r.event = null; } // 서버 알림이 늦거나 없어도 목적지에 서면 내림
        else { out.event = 'stop'; out.stop = at; } // 다른 사람이 타고 내리는 역
      }
    } else if (r.phase === 'alight') {
      // 칸 가운데 → 문으로 나와 문 앞 → 출구 (걸으며 평소 크기로 돌아옴)
      const [ex, ez, ey] = exitOf(r.to), d = this.doorFront({ x: r.bx, z: r.bz, tx: r.tx, tz: r.tz }, ex, ez), y1 = r.by + 0.3;
      const v = Math.min(1, r.t / DOOR_IN), u = Math.min(1, Math.max(0, (r.t - DOOR_IN) / DOOR_WALK));
      if (u <= 0) Object.assign(out, { x: r.bx + (d.x - r.bx) * v, z: r.bz + (d.z - r.bz) * v, y: y1, yaw: Math.atan2(d.x - r.bx, d.z - r.bz) });
      else Object.assign(out, { x: d.x + (ex - d.x) * u, z: d.z + (ez - d.z) * u, y: y1 + (ey - y1) * u, yaw: Math.atan2(ex - d.x, ez - d.z) });
      Object.assign(out, { walking: true, inside: 1 - u });
      if (u >= 1) { this.ride = null; out.done = true; }
    }
    return out;
  }
}

export function buildRailway(world) {
  const m = world.map, plan = m.transport;
  const samples = plan.railSamples;
  if (!samples.length) return null;
  const tileOf = (x, z) => { const [tx, tz] = m.t(x, z); return m.inb(tx, tz) ? m.i(tx, tz) : -1; };
  buildTrackMeshes(world, samples);
  // 선로 자리는 나무·꽃·소품을 비움 (고가 밑 포함)
  world.trackClear = samples.filter((_, i) => i % 4 === 0).map((s) => ({ x: s.x, z: s.z, r: 1.9 }));
  world.trackCells = new Set();
  for (const s of samples) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) { const k = tileOf(s.x + dx * 0.9, s.z + dz * 0.9); if (k >= 0) world.trackCells.add(k); }
  const stationIdx = {};
  for (const st of world.stations) { stationIdx[st.id] = st.sample; buildStop(world, st, samples[st.sample]); }
  // 고가 승강장·계단을 걸어서 밟음 (engine 이 플레이어 높이·이동에 씀 · 차는 groundY 그대로 → 밑 도로로 지나감)
  const raised = world.stations.filter((st) => st.h > 0).map((st) => ({ x: st.x, z: st.z, h: st.h, side: st.side, tx: samples[st.sample].tx, tz: samples[st.sample].tz }));
  world.walkY = (x, z, y) => stopWalkY(raised, x, z, y, world.levelY ? world.levelY(x, z, y) : world.groundY(x, z)); // 한강공원 고가 진입로 밑·위 (city.js levelY)
  // 한강 다리 상판 → 공원 위 고가: 같은 층(levelY)으로 이어 걸음 (땅 높이로 재면 상판 끝이 낭떠러지라 막힘) · 고가 밑에서 상판으로 훌쩍 오르지 않음
  const level = (y) => (gx, gz) => (world.levelY ? world.levelY(gx, gz, y) : world.groundY(gx, gz));
  const ceilingAt = railWalkCeiling(samples);
  world.walkCeiling = (x, z) => ceilingAt(x, z) - WALK_HEAD; // 머리가 상판 하단에 닿기 전의 최대 발 높이
  world.walkStepOk = (x, z, nx, nz, y) => {
    if (!stopStepOk(raised, x, z, nx, nz, y, level(y))) return false;
    const cur = world.walkY(x, z, y), next = world.walkY(nx, nz, cur);
    if (next - cur > VIADUCT_CLIMB) return false;
    const overlap = Math.max(y, next) - world.walkCeiling(nx, nz);
    if (overlap <= 0) return true;
    // 수정 전에 상판 안에 저장된 주민은 더 깊이 들어가지 않는 방향으로 빠져나올 수 있다.
    const previousOverlap = Math.max(y, cur) - world.walkCeiling(x, z);
    return previousOverlap > 0 && overlap <= previousOverlap;
  };
  const rail = new Railway(world, samples, stationIdx);
  rail.update();
  return rail;
}

// 예전 초록 순환열차 선로 (main 브랜치 그대로): 크림색 바닥(고가 구간은 두께가 있는 상판) + 침목 + 초록 레일 두 줄 + 나무 기둥 · 한강 위는 한강 다리 교각 규칙
function buildTrackMeshes(world, S) {
  const N = S.length, scene = world.scene;
  // 자갈 바닥 (고가 구간은 두께가 있는 다리 상판)
  const pos = [], idx = [], nor = [];
  const W = 1.1;
  for (let i = 0; i <= N; i++) {
    const s = S[i % N], nx = -s.tz, nz = s.tx, top = s.h + 0.04, bot = s.h > 0.3 ? s.h - 0.32 : s.h - 0.02;
    pos.push(s.x + nx * W, top, s.z + nz * W, s.x - nx * W, top, s.z - nz * W, s.x + nx * W, bot, s.z + nz * W, s.x - nx * W, bot, s.z - nz * W);
    nor.push(0, 1, 0, 0, 1, 0, nx, 0, nz, -nx, 0, -nz);
    if (i) {
      const o = (i - 1) * 4, p = i * 4;
      idx.push(o, p, o + 1, o + 1, p, p + 1);            // 윗면
      idx.push(o + 2, p + 2, o, o, p + 2, p);            // 옆면 (+n)
      idx.push(o + 1, p + 1, o + 3, o + 3, p + 1, p + 3); // 옆면 (-n)
    }
  }
  const bed = new THREE.BufferGeometry();
  bed.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  bed.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  bed.setIndex(idx);
  const bedMesh = new THREE.Mesh(bed, toonMat({ color: BED, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  scene.add(bedMesh);
  // 침목
  const step = 2, count = Math.floor(N / step);
  const slp = new THREE.InstancedMesh(new THREE.BoxGeometry(1.9, 0.08, 0.26), toonMat(SLEEPER), count);
  const dm = new THREE.Object3D();
  for (let c = 0; c < count; c++) {
    const s = S[c * step];
    dm.position.set(s.x, s.h + 0.1, s.z); dm.rotation.set(0, Math.atan2(s.tx, s.tz), 0); dm.updateMatrix();
    slp.setMatrixAt(c, dm.matrix);
  }
  slp.frustumCulled = false; scene.add(slp);
  // 초록 레일 두 줄
  for (const off of [-0.5, 0.5]) {
    const pts = S.map((s) => new THREE.Vector3(s.x - s.tz * off, s.h + 0.2, s.z + s.tx * off));
    const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), N, 0.07, 5, true);
    const rm = new THREE.Mesh(tube, toonMat(GREEN)); rm.frustumCulled = false; scene.add(rm);
  }
  // 고가 난간: 높이 RAIL_FENCE_H 넘는 구간 양옆에 낮은 나무 난간 (도로를 넘는 고가가 둑이 아니라 다리로 보이게)
  const fence = [], fidx = [];
  for (const side of [-1, 1]) {
    let prev = -1;
    for (let i = 0; i <= N; i++) {
      const s = S[i % N];
      if (s.h <= RAIL_FENCE_H) { prev = -1; continue; }
      const nx = -s.tz * side * 1.06, nz = s.tx * side * 1.06, v = fence.length / 3;
      fence.push(s.x + nx, s.h + 0.04, s.z + nz, s.x + nx, s.h + 0.34, s.z + nz);
      if (prev >= 0) fidx.push(prev, v, prev + 1, prev + 1, v, v + 1);
      prev = v;
    }
  }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fence, 3)); fg.setIndex(fidx); fg.computeVertexNormals();
  const fenceMesh = new THREE.Mesh(fg, toonMat({ color: '#e9b98f', side: THREE.DoubleSide })); fenceMesh.frustumCulled = false; scene.add(fenceMesh);
  // 고가 기둥 (원래 동글서울 다리처럼 둥근 나무 기둥) · 도로·강변도로 위(over)에는 세우지 않음 → 입체교차는 길 양옆에만 교각
  //  한강 물 위(han)는 한강 다리 교각과 같은 규칙·모양: 굵은 기둥 하나 + 물에 닿는 받침 + 선로 폭 머리 보 (bridgePiers.js)
  const { pillars, colliders } = railSupports(S, bridgePierRows(world.map)); // 한강 다리 교각 줄과 같은 z
  world.railPillars = pillars; // 기둥 옆 덤불 자리 (props.js)
  const pillarMat = toonMat(WOOD_DK), capMat = toonMat(BED);
  for (const p of pillars) {
    const hgt = p.h + 1.2;
    if (p.han) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.5, hgt, 14), pillarMat);
      col.position.set(p.x, p.h - 0.3 - hgt / 2 + 0.3, p.z); scene.add(col);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r + 0.08, 0.5, 14), capMat);
      base.position.set(p.x, -0.2, p.z); scene.add(base);
      const s = S[p.i], cap = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.3, 0.8), capMat);
      cap.position.set(p.x, p.h - 0.36 - 0.15, p.z); cap.rotation.y = Math.atan2(s.tx, s.tz); scene.add(cap); // 선로에 가로로
      world.bridgePiers?.push({ x: p.x, z: p.z, r: p.r });
      continue;
    }
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, hgt, 10), pillarMat);
    mesh.position.set(p.x, p.h - 0.3 - hgt / 2 + 0.3, p.z); scene.add(mesh);
    world.bridgePiers?.push({ x: p.x, z: p.z, r: 0.3 });
  }
  // 땅 위 고가 기둥은 막고 기둥 사이는 지나감 (2026-10-30 2차 지도) · 낮은 비탈 밑은 railWalkCeiling 이 사람을 막음 (차는 그대로 지나감)
  for (const c of colliders) if (c.r === PILLAR_R) world.addCollider?.({ type: 'c', x: c.x, z: c.z, r: c.r });
}


// 정류장: 모양은 tramLook.makeStop · 여기는 자리·방향·밤 불빛·타는 곳
//  고가 승강장(st.h > 0, 도로가 촘촘한 시청 등): 선로 높이 승강장 + 다리 기둥 + 바깥쪽으로 내려가는 계단
function buildStop(world, st, s) {
  const H = st.h || 0, { group: g, bulb } = makeStop(st.name, st.side, H, STAIR_RUN, st.look);
  g.position.set(st.x, H, st.z);
  g.rotation.y = Math.atan2(s.tx, s.tz); // 승강장 긴 쪽이 경로 방향 (안쪽 x = 선로 반대쪽이 -side)
  world.scene.add(g);
  const bm = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), basic({ color: '#ffe7a8' })); bm.position.set(...bulb); g.add(bm);
  const lx = st.x + Math.sin(g.rotation.y) * bulb[2], lz = st.z + Math.cos(g.rotation.y) * bulb[2];
  world.glowSpots?.push([lx, H + bulb[1], lz, 2.2, '#ffb867', [lx, lz]]);
  world.signSpots.push({ x: st.x, z: st.z, r: 2.6 });
  world.interactables.push({ x: st.x, z: st.z, r: 2.2, label: `${st.name} 정류장 · 2호선 트램 타기`, kind: 'subway', station: st.id });
}

// 칸 c 의 어느 옆(+x 1 · -x -1)에 (x, z) 가 있나 — 칸은 앞이 +z (tramLook.makeTramCar)
const _right = new THREE.Vector3();
export function carSide(c, x, z) {
  _right.set(1, 0, 0).applyQuaternion(c.quaternion);
  return (x - c.position.x) * _right.x + (z - c.position.z) * _right.z < 0 ? -1 : 1;
}
