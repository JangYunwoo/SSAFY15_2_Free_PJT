import * as THREE from 'three';
import { basic, rbox, toonMat } from './toon.js';
import { box } from './world.js';
import { geo, T, WK, ZN, NX, NZ, HX, HZ, GU, W as wide, WORLD_SCALE, GANGDONG_PIER_TARGET, GANGWON_PIER, NODEUL_PIER } from './seoulMap.js';
import { plankTexture, signTexture } from './textures.js';
import { sfx } from './sfx.js';
import { isNortheastSeaTile, boatWater } from './gangwonNav.js';
import { FARM_PIER, isFarmSeaTile } from './farmIsland.js';
import { islandPierLayout } from './islandPier.js';
import { DOCK_LEN, findPierSpot, pierRouteTiles } from './pierSites.js';
import { PIER_DEFS } from './pierDefs.js';
import { sailStep } from './boatSail.js';
import { buildDeckRails } from './hanParkScene.js';

// ============================================================
//  수상택시: 선착장에서 타고 → WASD로 지도 안 한강·바다 어디든 직접 운전 → 다른 선착장에서 E로 내리기
// ============================================================
export const PIERS = PIER_DEFS; // 선착장 목록은 pierDefs.js (서버 물 지도 굽기와 같이 씀)
const MAX_V = 8.5 * WORLD_SCALE, BOOST_V = 12.5 * WORLD_SCALE; // 섬을 넓힌 만큼 빠르게 (걸리는 시간은 그대로)
const CLEARANCE = 1.45;     // 다리 상판이 이보다 낮으면 배가 살짝 잠기듯 밑으로 지나감

export function makeTaxiBoat() {
  const g = new THREE.Group();
  const hull = '#f28c28', white = '#f6f3ea';
  box(1.15, 0.36, 2.3, hull, 0, 0, 0, g);
  box(1.2, 0.08, 2.35, white, 0, 0.2, 0, g);
  box(0.8, 0.3, 0.5, hull, 0, 0.02, 1.3, g).rotation.x = 0.35;       // 뱃머리
  box(0.95, 0.5, 1.0, white, 0, 0.47, -0.25, g);                       // 선실
  box(0.97, 0.18, 0.9, '#5fa8e0', 0, 0.55, -0.25, g);                  // 창문 띠
  box(1.05, 0.08, 1.15, '#e8413a', 0, 0.76, -0.25, g);                 // 지붕
  const sign = new THREE.Mesh(rbox(0.62, 0.2, 0.08), toonMat({ map: signTexture('TAXI', { w: 40, h: 14, size: 10, bg: '#ffd23f', fg: '#3a2410' }) }));
  sign.position.set(0, 0.92, -0.25); g.add(sign);
  box(0.3, 0.08, 0.3, '#3a3f46', 0, 0.1, -1.2, g);                     // 모터
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export function buildPiers(world) {
  const m = world.map, s = world.scene;
  const routeK = pierRouteTiles(m);
  world.boatNav = (x, z) => boatWater(m, x, z);
  // 작은 다리(하천 보행교)는 물에 붙어 있어서 그 밑은 살짝 잠기듯 지나감. 한강 다리는 높아서 그냥 밑으로 지나감
  world.underLowBridge = (x, z) => { const [tx, tz] = m.t(x, z); return m.inb(tx, tz) && m.tile[m.i(tx, tz)] === T.BRIDGE && m.bkind[m.i(tx, tz)] === 2; };

  const plank = toonMat({ map: plankTexture('#a86c3a', '#7a4a26', '#c98a50') });
  plank.map.repeat.set(1, 3);
  world.piers = [];
  for (const P of PIERS) {
    const best = findPierSpot(m, P, routeK, (x, z) => world.canWalk(x, z, 0.4));
    if (!best) { console.warn('선착장 자리를 못 찾음', P.name); continue; }
    const { x, z, dx, dz } = best;
    // 선착장: 땅 끝에서 물 쪽으로 뻗은 나무 데크
    const ex = x + dx * (0.5 + DOCK_LEN), ez = z + dz * (0.5 + DOCK_LEN); // 데크 끝
    const mx = (x + dx * 0.5 + ex) / 2, mz = (z + dz * 0.5 + ez) / 2;
    const W = 1.4, Lw = dx ? DOCK_LEN : W, Ld = dz ? DOCK_LEN : W;
    box(Lw + (dx ? 0.3 : 0), 0.14, Ld + (dz ? 0.3 : 0), plank, mx, -0.02, mz, s);
    for (let i = 0; i <= DOCK_LEN; i += 1.5) for (const side of [-0.65, 0.65]) {
      const px = x + dx * (0.6 + i) + (dz ? side : 0), pz = z + dz * (0.6 + i) + (dx ? side : 0);
      box(0.16, 1.0, 0.16, '#6b3b1c', px, -0.3, pz, s);
    }
    // 안내판 + 정박해 있는 택시
    const sg = new THREE.Mesh(rbox(1.5, 0.42, 0.08), toonMat({ map: signTexture(`${P.name} 수상택시`, { w: 96, h: 24, size: 12, bg: '#2f7fd8', fg: '#ffffff' }) }));
    const sgx = x + dx * 0.7 + (dz ? 0.9 : 0), sgz = z + dz * 0.7 + (dx ? 0.9 : 0);
    sg.position.set(sgx, 1.5, sgz); sg.rotation.y = Math.atan2(-dx, -dz) + Math.PI; s.add(sg);
    box(0.1, 1.5, 0.1, '#8a9096', sgx, 0.75, sgz, s);
    world.addCollider({ type: 'c', x: sgx, z: sgz, r: 0.12 });
    world.signSpots.push({ x: sgx, z: sgz });
    const moored = makeTaxiBoat();
    const side = 1.35;
    moored.position.set(ex - dx * 1.1 + (dz ? side : 0), -0.12, ez - dz * 1.1 + (dx ? side : 0));
    moored.rotation.y = Math.atan2(dx, dz);
    s.add(moored);
    // 걸을 수 있는 칸: 데크 + 육지 칸 가운데까지 (물가 판정 때문에 끊기지 않게 땅 쪽으로 겹쳐 둠)
    const x0 = Math.min(x, ex) - (dz ? W / 2 : 0), x1 = Math.max(x, ex) + (dz ? W / 2 : 0);
    const z0 = Math.min(z, ez) - (dx ? W / 2 : 0), z1 = Math.max(z, ez) + (dx ? W / 2 : 0);
    world.walkRects.push({ x0, x1, z0, z1 });
    const pier = { ...P, x: ex - dx * 0.6, z: ez - dz * 0.6, dir: [dx, dz], rect: { x0, x1, z0, z1 }, moored,
      boatAt: [ex + dx * 1.4, ez + dz * 1.4], land: [x, z] };
    world.piers.push(pier);
    // 나무 데크 어디에 서든 배 타기 (area: 데크 사각형 안이면 바로 · 2026-11-06)
    world.interactables.push({ x: pier.x, z: pier.z, r: 1.4, area: pier.rect, label: `수상택시 타기 (${P.name} 선착장)`, kind: 'watertaxi', pier: P.id });
  }
  // 새 섬은 어느 서울 구에도 속하지 않아 좌표를 명시한다.
  buildIslandPier(world, plank, GANGWON_PIER);
  buildIslandPier(world, plank, FARM_PIER);
  buildIslandPier(world, plank, NODEUL_PIER);
  buildDeckRails(world); // 여의도한강공원 나무 데크 물가 난간 (선착장이 붙는 자리는 비움)
}

function buildIslandPier(world, plank, P) {
  const s = world.scene, { x, shore, dir } = P;
  const { deckEnd, rect, boatAt, stand, land } = islandPierLayout(P);
  box(1.7, 0.14, 3.7, plank, x, -0.02, (shore + deckEnd) / 2, s);
  for (const px of [x - 0.7, x + 0.7]) for (const pz of [shore, deckEnd]) box(0.15, 0.9, 0.15, '#6b3b1c', px, -0.3, pz, s);
  const moored = makeTaxiBoat();
  const [mooredX, mooredZ] = P.mooredAt ?? [x + 1.35, deckEnd + 0.4 * dir];
  moored.position.set(mooredX, -0.12, mooredZ);
  moored.rotation.y = Math.atan2(0, dir);
  s.add(moored);
  world.walkRects.push(rect);
  const pier = { id: P.id, name: P.name, x: stand[0], z: stand[1], dir: [0, dir], rect, moored, boatAt, land };
  world.piers.push(pier);
  world.interactables.push({ x: pier.x, z: pier.z, r: 1.4, area: rect, label: `수상택시 타기 (${P.name})`, kind: 'watertaxi', pier: pier.id }); // 데크 어디서든
}

// 운전 중인 수상택시
export class WaterTaxi {
  constructor(world) {
    this.world = world;
    this.boat = makeTaxiBoat(); this.boat.visible = false; world.scene.add(this.boat);
    this.taxiMesh = this.boat; // 내 보트(그린 몸통)를 탈 때는 setHull 로 모습만 바꿈
    this.own = null;           // 내 보트를 타는 중이면 { boatId, name }
    this.riding = false; this.v = 0; this.heading = 0; this.sink = 0;
    this.pos = new THREE.Vector3();
    // 물보라 (작은 흰 상자들을 돌려 씀)
    this.wake = [];
    const wm = basic({ color: '#ffffff', transparent: true, opacity: 0.8 });
    for (let i = 0; i < 18; i++) { const w = new THREE.Mesh(rbox(0.22, 0.05, 0.22), wm.clone()); w.visible = false; world.scene.add(w); this.wake.push({ m: w, t: 0 }); }
    this.wakeI = 0; this.wakeT = 0;
  }
  // 보이는 배 모습 바꾸기 (null = 수상택시). 운전 · 물 위만 다니기 · 낚시는 그대로
  setHull(mesh) {
    const next = mesh || this.taxiMesh;
    if (next === this.boat) return;
    next.visible = this.boat.visible;
    next.position.copy(this.boat.position); next.rotation.copy(this.boat.rotation);
    this.world.scene.remove(this.boat);
    this.boat = next; this.world.scene.add(next);
  }
  board(pier, { own = null } = {}) {
    const [bx, bz] = pier.boatAt;
    this.pos.set(bx, 0, bz);
    this.heading = Math.atan2(pier.dir[0], pier.dir[1]);
    this.v = 0; this.riding = true; this.boat.visible = true; this.from = pier; this.goal = null; this.own = own;
    if (!own) pier.moored.visible = false; // 내 보트는 선착장 수상택시를 그대로 둠
    this.update(0, 0, new Set());
  }
  // 관리자 수상 이동: 선착장의 정박 배를 숨기지 않고 별도 수상택시로 출발한다.
  boardAt(x, z) {
    this.pos.set(x, 0, z); this.heading = 0;
    this.v = 0; this.sink = 0; this.riding = true; this.boat.visible = true;
    this.from = null; this.goal = null; this.own = null;
    return this.update(0, 0, new Set());
  }
  // 가까운 선착장: 뱃머리를 접안점에 정밀하게 맞추지 않아도 내릴 수 있게 한다.
  nearPier() {
    let best = null, bd = 4.5;
    for (const p of this.world.piers) {
      const d = Math.hypot(p.boatAt[0] - this.pos.x, p.boatAt[1] - this.pos.z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  leave(pier) {
    this.riding = false; this.boat.visible = false; this.goal = null; this.own = null;
    if (this.from?.moored) this.from.moored.visible = true;
    for (const w of this.wake) w.m.visible = false;
    return [pier.x - pier.dir[0] * 0.3, pier.z - pier.dir[1] * 0.3];
  }
  // 배가 지나가기엔 낮은 다리 밑 (작은 다리 · 한강 다리 끝 비탈)
  underLow(x, z) {
    const w = this.world, gy = w.groundY(x, z);
    return w.underLowBridge(x, z) || (gy > 0 && gy < CLEARANCE);
  }
  // 모바일: 물 위를 탭한 곳으로 알아서 감 (키·조이스틱을 쓰면 그만둠)
  sailTo(x, z) { this.goal = { x, z }; }
  update(dt, t, keys) {
    const forward = keys.has('KeyW') || keys.has('ArrowUp');
    const back = keys.has('KeyS') || keys.has('ArrowDown');
    const left = keys.has('KeyA') || keys.has('ArrowLeft');
    const right = keys.has('KeyD') || keys.has('ArrowRight');
    const thr = Number(forward) - Number(back), r = Number(right) - Number(left);
    const boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
    const brake = keys.has('Space');
    if (brake || forward || back || left || right) this.goal = null;
    let want = false;
    if (this.goal) {
      const wx = this.goal.x - this.pos.x, wz = this.goal.z - this.pos.z;
      const d = Math.hypot(wx, wz);
      if (d < 1.2) this.goal = null;
      else {
        want = true;
        const target = Math.atan2(wx, wz);
        let angle = target - this.heading; angle = Math.atan2(Math.sin(angle), Math.cos(angle));
        this.heading += Math.sign(angle) * Math.min(Math.abs(angle), dt * (2.6 - Math.min(1.2, Math.max(0, this.v) * 0.08)));
        const align = Math.max(0, Math.cos(angle));
        this.v += ((boost ? BOOST_V : MAX_V) * align * Math.min(1, d / 6) - this.v) * Math.min(1, dt * 1.3);
      }
    }
    if (!want) {
      if (brake) this.v = Math.sign(this.v) * Math.max(0, Math.abs(this.v) - dt * 32 * WORLD_SCALE);
      else if (thr > 0) this.v += ((boost ? BOOST_V : MAX_V) - this.v) * Math.min(1, dt * 1.3);
      else if (thr < 0) this.v = this.v > 0.2 ? Math.max(0, this.v - dt * 20) : Math.max(-4 * WORLD_SCALE, this.v - dt * 6 * WORLD_SCALE);
      else this.v *= Math.exp(-dt * 0.9);
      const grip = Math.min(1, Math.abs(this.v) / 3) * Math.sign(this.v || 1);
      this.heading -= r * dt * 1.9 * grip;
    }
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    const st = { x: this.pos.x, z: this.pos.z, heading: this.heading, v: this.v }, prev = this.v;
    const { bump } = sailStep(this.world.boatNav, this.world.bridgePiers, st, dt);
    this.pos.x = st.x; this.pos.z = st.z; this.v = st.v;
    if (st.v * prev < 0) { if (bump) sfx.hurt(); this.goal = null; }
    // 작은 다리 밑을 지날 때는 살짝 잠기듯 낮춰서 아래로 지나가는 것처럼 보이게
    const under = this.underLow(this.pos.x, this.pos.z) || this.underLow(this.pos.x + hx * 0.8, this.pos.z + hz * 0.8);
    this.sink += ((under ? 1 : 0) - this.sink) * Math.min(1, dt * 8);
    const bob = Math.sin(t * 3) * 0.04;
    this.boat.position.set(this.pos.x, -0.12 + bob - this.sink * 1.3, this.pos.z);
    this.boat.rotation.set(Math.max(-0.12, Math.min(0.12, this.v * 0.012)) * -1, this.heading, Math.sin(t * 2.2) * 0.03 + r * 0.04 * Math.min(1, Math.abs(this.v) / 3));
    // 물보라
    this.wakeT -= dt;
    if (this.v > 2 && this.wakeT <= 0 && this.sink < 0.5) {
      this.wakeT = 0.06;
      const w = this.wake[this.wakeI++ % this.wake.length];
      w.t = 0.9; w.m.visible = true;
      w.m.position.set(this.pos.x - hx * 1.3 + (Math.random() - 0.5) * 0.6, -0.17, this.pos.z - hz * 1.3 + (Math.random() - 0.5) * 0.6);
    }
    for (const w of this.wake) if (w.t > 0) { w.t -= dt; const k = Math.max(0, w.t / 0.9); w.m.scale.setScalar(1 + (1 - k) * 2.5); w.m.material.opacity = 0.8 * k; if (w.t <= 0) w.m.visible = false; }
    return { x: this.pos.x, z: this.pos.z, y: this.boat.position.y + (this.boat.userData.riderY ?? -0.3), heading: this.heading, speed: this.v, sink: this.sink }; // 캐릭터는 배 안에 앉은 높이
  }
}
