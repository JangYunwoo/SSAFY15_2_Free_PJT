import * as THREE from 'three';
import { rbox, toonMat, basic, blobShadow, solidObject } from './toon.js';
import { T, ACTOR } from './seoulMap.js';
import { nearSmallBridge } from './terrainSurface.js';
import { sfx } from './sfx.js';
import { carSpeedLimit, F1_AUTO_ACCEL_MULTIPLIER, F1_AUTO_BRAKE_MULTIPLIER, F1_AUTO_SPEED, F1_AUTO_TOP_SPEED_KMH, isShiftHeld, movementSteps, SPEEDOMETER_KMH_PER_UNIT, surfaceMultiplier, TRAVEL_SCALE } from './movementSpeed.js';
import { driveSlopeFactor } from './terrainHeight.js';

// ============================================================
//  내 차 (MVP 3): 섬 위를 달리는 자동차
//  - 성능(속도·가속·핸들)·충돌 크기·운전석은 템플릿에서만 읽음
//    지금은 DEFAULT_TEMPLATE, 서버 vehicle_templates(physics_config · attachment_config)가 생기면 setTemplate 으로 바꿈
//  - 겉모습(this.body)은 바퀴·좌석과 따로 있어서, AI가 만든 GLB 로 갈아 끼울 수 있음 (setBody)
//  - 조작: W·↑ 가속 · S·↓ 브레이크/후진 · A/D·←/→ 핸들 · Shift 터보
// ============================================================
export const DEFAULT_TEMPLATE = {
  code: 'seoul-car', version: 'v1',
  physics: { maxSpeed: 11, boostSpeed: 16, accel: 1.2, brake: 20, reverse: 4, steer: 1.9, offroad: 0.5, coast: 0.6 },
  size: { width: 1.5, length: 2.6 },          // 충돌 크기 (m)
  attachment: { seat: [0, 0.32, -0.2], wheels: [[-0.72, 0.85], [0.72, 0.85], [-0.72, -0.85], [0.72, -0.85]], wheelRadius: 0.28 },
};

// 지도 오브젝트 배율(ACTOR=0.5)보다 크게 그려 사람이 탔을 때 자동차다운 비율을 유지한다.
//  1 = 차 길이 2.7m · 사람(키 1.36m)이 앉으면 얼굴이 지붕선에 오도록 조금만 줄어든다 (0.65 일 땐 반 넘게 줄어 장난감 차처럼 보였음)
// 이동 속도·충돌은 기존 ACTOR 기준을 유지하고, 차체·좌석·하차 위치만 이 배율을 함께 쓴다.
export const CAR_SCALE = 1;
export const DEFAULT_CAR_COLOR = '#ff8fa3';

const BRIDGE_NEAR = 1.5; // 지천 다리 칸에서 이 거리(m) 안은 다리 건너는 길로 봄 (fits 참고)

// 내구도(차종 성능 프리셋, OPEN 100): 벽에 대고 미끄러질 때 남는 속도. 100 이면 0.9 (기존 주행 그대로),
// 튼튼할수록(SUV 130) 덜 잃고 약할수록(KEI 85) 더 잃는다. 막혀서 튕기는 값(−0.2)은 모든 차 같음
export const wallSlideKeep = (durability = 100) => 1 - 0.1 * (100 / Math.max(50, Math.min(200, durability || 100)));

// 기본 겉모습: 지붕 없는 동글동글 오픈카 (앞이 +z) · 다른 주민 차(remoteCars.js)도 같이 씀
//  mesh 마다 userData.meshTag (차량 꾸미기 템플릿 seoul-car v1 manifest.meshTags): 색을 바꿀 곳과 지킬 곳을 기계적으로 구분
//  겉모습·크기는 그대로. 꾸미기 어댑터(vehicle/vehicleAppearance.js)가 이 표시로 차체색·보조색 mesh 를 찾는다
export function makeBody(color) {
  const g = new THREE.Group();
  const M = (c) => toonMat(c);
  const add = (geo, mat, x, y, z, tag) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.userData.meshTag = tag; g.add(m); return m; };
  // 차체 색 자리(외형 primary paint): 몸통 · 보닛 · 트렁크만. 흰 줄 · 유리 · 등 · 좌석 · 바퀴는 원래 색 그대로 (vehicleAppearance.js)
  // meshTag 는 차량 꾸미기 템플릿(shared/vehicle-customization/templates/seoul-car.v1.json meshTags) 의 의미 태그
  const paint = (m) => { m.userData.seoulislandPaintSlot = 'primary'; return m; };
  paint(add(rbox(1.5, 0.5, 2.6), M(color), 0, 0.5, 0, 'body'));              // 몸통
  paint(add(rbox(1.38, 0.22, 0.85), M(color), 0, 0.82, 0.82, 'body'));       // 보닛
  paint(add(rbox(1.38, 0.26, 0.62), M(color), 0, 0.84, -0.98, 'body'));      // 트렁크
  add(rbox(1.52, 0.1, 2.62), M('#ffffff'), 0, 0.34, 0, 'secondary');         // 흰 줄
  const glass = add(rbox(1.3, 0.42, 0.07), basic({ color: '#cfeaf6', transparent: true, opacity: 0.75 }), 0, 1.08, 0.36, 'protected-glass');
  glass.rotation.x = -0.35;
  add(rbox(1.1, 0.42, 0.18), M('#fff3d6'), 0, 0.95, -0.55, 'interior');      // 등받이
  for (const x of [-0.5, 0.5]) {
    add(rbox(0.3, 0.16, 0.06), basic({ color: '#fff6c8' }), x, 0.6, 1.31, 'protected-light');   // 전조등
    add(rbox(0.28, 0.12, 0.06), basic({ color: '#ff6b6b' }), x, 0.62, -1.31, 'protected-light'); // 후미등
  }
  return g;
}

// hub: 등급 휠 { color, shape: 'disc'|'spoke'|'star' } (vehicleChassis.hubStyle). 없으면 예전 바퀴 그대로
const hubGeo = new Map();
const cachedGeo = (key, make) => { let g = hubGeo.get(key); if (!g) { g = make(); g.userData.shared = true; hubGeo.set(key, g); } return g; };
export function makeWheel(r, hub = null) {
  const w = new THREE.Group(), spin = new THREE.Group();
  const tire = new THREE.Mesh(hub ? cachedGeo(`tire${r}`, () => new THREE.CylinderGeometry(r, r, 0.24, 18)) : new THREE.CylinderGeometry(r, r, 0.24, 18), toonMat('#2b2b33'));
  tire.rotation.z = Math.PI / 2; tire.userData.meshTag = 'protected-wheel'; spin.add(tire);
  const add = (geo, color) => { const m = new THREE.Mesh(geo, toonMat(color)); m.userData.meshTag = 'protected-wheel'; spin.add(m); return m; };
  if (!hub || hub.shape === 'disc') {
    const disc = hub ? cachedGeo(`disc${r}`, () => new THREE.CylinderGeometry(r * 0.45, r * 0.45, 0.26, 12)) : new THREE.CylinderGeometry(r * 0.45, r * 0.45, 0.26, 12);
    add(disc, hub?.color ?? '#e6e6e6').rotation.z = Math.PI / 2;
  } else {
    // 5살 · 별: 가운데 작은 원판 + 바퀴 면(YZ) 위로 뻗은 살 5개 (별은 굵고 짧게)
    const star = hub.shape === 'star';
    add(cachedGeo(`cap${r}`, () => new THREE.CylinderGeometry(r * 0.2, r * 0.2, 0.27, 10)), hub.color).rotation.z = Math.PI / 2;
    const len = r * (star ? 0.5 : 0.62), geo = cachedGeo(`${hub.shape}${r}`, () => new THREE.BoxGeometry(0.26, len, r * (star ? 0.22 : 0.12)));
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2, s = add(geo, hub.color);
      s.rotation.x = a; s.position.set(0, Math.cos(a) * len / 2, Math.sin(a) * len / 2);
    }
  }
  w.add(spin); w.userData.spin = spin;
  return w;
}

// 기본 차 겉모습(몸통 + 바퀴)의 실제 크기 (m). 그린 차를 이 크기에 맞춰 줄여서 기본 차와 똑같은 크기로 보이게 함
export const DEFAULT_LOOK = (() => {
  const g = makeBody('#ffffff'), r = DEFAULT_TEMPLATE.attachment.wheelRadius;
  for (const [x, z] of DEFAULT_TEMPLATE.attachment.wheels) { const w = makeWheel(r); w.position.set(x, r, z); g.add(w); }
  const s = new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3());
  return { width: s.x, height: s.y, length: s.z };
})();

export class Car {
  constructor(world, { template = DEFAULT_TEMPLATE, color = DEFAULT_CAR_COLOR } = {}) {
    this.world = world;
    this.root = new THREE.Group(); this.root.rotation.order = 'YXZ'; this.root.visible = false;
    this.root.scale.setScalar(CAR_SCALE);
    this.body = solidObject(makeBody(color)); this.root.add(this.body);
    this.wheels = [];
    this.shadow = blobShadow(this.root, 1); this.shadow.scale.set(0.95, 1, 1.55);
    world.scene.add(this.root);
    this.pos = new THREE.Vector3(); this.heading = 0; this.v = 0; this.steer = 0;
    this.parked = false; this.driving = false;
    // 세워 둔 차 옆에서 E
    this.it = { kind: 'car', x: 0, z: 0, r: 2.3, label: '🚗 내 차 타기', hidden: true };
    world.interactables.push(this.it);
    this.setTemplate(template);
  }

  // 템플릿 (서버 vehicle_templates): 성능·크기·바퀴·운전석
  setTemplate(tpl) {
    this.tpl = tpl;
    for (const w of this.wheels) this.root.remove(w);
    const a = tpl.attachment, r = a.wheelRadius;
    // hideWheels: 그린 앞모습 캐릭터처럼 바퀴 없이 달리는 몸 (조향 계산용 바퀴는 남기고 안 보이게)
    this.wheels = a.wheels.map(([x, z]) => { const w = makeWheel(r, a.hub); w.position.set(x, r, z); w.userData.front = z > 0; w.visible = !a.hideWheels; this.root.add(solidObject(w)); return w; });
  }
  // 겉모습 바꾸기 (AI 생성 GLB 의 scene). 앞이 +z, 바닥이 y=0 이어야 함
  setBody(obj) { this.root.remove(this.body); this.body = solidObject(obj); this.root.add(obj); }

  // 차가 (x, z)에 heading 방향으로 들어갈 수 있는지: 차 네 모서리·옆·가운데가 모두 걸을 수 있는 땅
  //  지천 작은 다리는 1~2칸 폭이고 다리 끝 둑도 물가를 둥글게 다듬느라 좁아져서, 차 폭(1.5m)이 다 올라가면 거의 못 건넘.
  //  그래서 다리 근처(BRIDGE_NEAR m 안)에서는 가운데 줄(앞·가운데·뒤)만 물 칸이 아니면 되고, 옆구리는 물 위로 나가도 됨.
  //  건물·가로등 충돌은 어디서나 그대로 봄
  fits(x, z, h = this.heading) {
    const width = this.tpl.size.width * ACTOR, length = this.tpl.size.length * ACTOR, fx = Math.sin(h), fz = Math.cos(h), rx = fz, rz = -fx, w = this.world;
    const ok = (px, pz, side) => w.canDrive(px, pz, 0.12) || (nearSmallBridge(w.map, px, pz, BRIDGE_NEAR)
      && (side || w.map.tileAt(px, pz) !== T.WATER) && w.clearOfColliders(px, pz, 0.12));
    for (const sz of [-0.5, 0, 0.5]) if (!ok(x + fx * sz * length, z + fz * sz * length, false)) return false;
    for (const sx of [-0.5, 0.5]) for (const sz of [-0.5, 0, 0.5]) {
      if (!ok(x + rx * sx * width + fx * sz * length, z + rz * sx * width + fz * sz * length, true)) return false;
    }
    return true;
  }

  // 현재 위치에 부르기 (yaw = 내가 보는 방향). 차가 들어갈 수 없으면 이동시키지 않는다.
  call(px, pz, yaw, floorY = this.root.position.y) {
    if (!this.fits(px, pz, yaw)) return false;
    this.root.position.y = floorY; // 고가도로에서도 현재 층을 기준으로 배치
    this.place(px, pz, yaw);
    return true;
  }
  place(x, z, h) {
    this.pos.set(x, 0, z); this.heading = h; this.v = 0; this.steer = 0;
    this.parked = true; this.driving = false; this.root.visible = true;
    this.it.x = x; this.it.z = z; this.it.hidden = false;
    this.sync(0, 0);
  }
  enter() { this.driving = true; this.parked = false; this.it.hidden = true; this.v = 0; }
  // 차량을 치우므로 제자리에서 내린다. 걸을 수 없는 지형이면 옆 → 뒤 → 앞을 확인한다.
  exitSpot() {
    if (this.world.canWalk(this.pos.x, this.pos.z, 0.35)) return [this.pos.x, this.pos.z];
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), rx = fz, rz = -fx, { width, length } = this.tpl.size;
    for (const [side, fwd] of [[-(width / 2 + 0.7), 0], [width / 2 + 0.7, 0], [0, -(length / 2 + 0.8)], [0, length / 2 + 0.8]]) {
      const x = this.pos.x + (rx * side + fx * fwd) * CAR_SCALE, z = this.pos.z + (rz * side + fz * fwd) * CAR_SCALE;
      if (this.world.canWalk(x, z, 0.35)) return [x, z];
    }
    return null;
  }
  leave() { this.driving = false; this.parked = true; this.v = 0; this.it.x = this.pos.x; this.it.z = this.pos.z; this.it.hidden = false; }
  // 내린 뒤 맵에서 치움 (다시 타려면 V 로 부르기). 섬 상태에도 차가 없어져 다른 주민 화면에서도 사라짐
  dismiss() { this.driving = false; this.parked = false; this.v = 0; this.root.visible = false; this.it.hidden = true; }

  // 운전 중 매 프레임 → 운전석 자리 { x, y, z, heading, speed }
  update(dt, t, keys, { sBrakeOnly = false } = {}) {
    const P = this.tpl.physics;
    const thr = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const steer = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const boost = isShiftHeld(keys);
    // 노면: 시멘트 차도(roadClass)·다리 = 정상, 광장 = 차종 plaza 배율, 황토 보행로(T.PATH)·풀밭 = 비포장 배율
    const m = this.world.map;
    const surface = m.surfaceAt ? m.surfaceAt(this.pos.x, this.pos.z) : (m.roadSpeedAt(this.pos.x, this.pos.z) ? 'road' : 'offroad');
    const road = surface !== 'offroad';
    const L = this.tpl.size.length / 2 * ACTOR, hx0 = Math.sin(this.heading), hz0 = Math.cos(this.heading);
    const lv = this.levelAt(), grade = (lv(this.pos.x + hx0 * L, this.pos.z + hz0 * L) - lv(this.pos.x - hx0 * L, this.pos.z - hz0 * L)) / (2 * L) * Math.sign(this.v || 1);
    const slope = driveSlopeFactor(grade);
    const f1Auto = this.tpl.realModel === 'f1' && keys.has(F1_AUTO_SPEED);
    const maxV = f1Auto
      ? (F1_AUTO_TOP_SPEED_KMH / SPEEDOMETER_KMH_PER_UNIT) * surfaceMultiplier(P, surface) * Math.min(1, slope)
      : carSpeedLimit(P, { turbo: boost, surface, grade: this.tpl.grade }) * slope; // 언덕: 오르막은 느리게 · 내리막은 조금 빠르게 · 등급 속도
    const accel = P.accel * (f1Auto ? F1_AUTO_ACCEL_MULTIPLIER : 1);
    const brake = P.brake * (f1Auto ? F1_AUTO_BRAKE_MULTIPLIER : 1);
    // 면허 시험: S는 정지 유지용 브레이크. 0을 지나 후진하지 않고, 가속과 함께 눌러도 제동을 우선한다.
    if (sBrakeOnly && keys.has('KeyS')) {
      const speed = Math.max(0, Math.abs(this.v) - dt * brake);
      this.v = speed === 0 ? 0 : Math.sign(this.v) * speed;
    }
    else if (thr > 0) {
      this.v += (maxV - this.v) * Math.min(1, dt * (this.v < maxV ? accel : 3));
      if (f1Auto && this.v >= maxV * 0.99) this.v = maxV;
    }
    else if (thr < 0) this.v = this.v > 0.2 ? Math.max(0, this.v - dt * brake) : Math.max(-P.reverse, this.v - dt * 6);
    else { this.v *= Math.exp(-dt * (road ? P.coast : P.coast * 2.5)); if (Math.abs(this.v) < 0.05) this.v = 0; }
    // 핸들: 속도가 있을 때만 돎 (후진이면 반대로)
    const h0 = this.heading, grip = Math.min(1, Math.abs(this.v) / 3) * Math.sign(this.v || 1);
    this.heading -= steer * dt * P.steer * grip;
    if (!this.fits(this.pos.x, this.pos.z)) this.heading = h0; // 벽에 붙어서 돌면 끼지 않게
    this.steer += (steer - this.steer) * Math.min(1, dt * 10);
    // 앞으로: 막히면 미끄러지듯 한 축만, 그것도 막히면 살짝 튕김
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    const stride = ACTOR * TRAVEL_SCALE; // 넓힌 섬에서도 같은 시간에 같은 곳까지
    const steps = movementSteps(this.v * stride * dt), stepDt = dt / steps;
    for (let i = 0; i < steps; i++) {
      const nx = this.pos.x + hx * this.v * stride * stepDt, nz = this.pos.z + hz * this.v * stride * stepDt;
      if (this.fits(nx, nz)) { this.pos.x = nx; this.pos.z = nz; }
      else if (this.fits(nx, this.pos.z)) { this.pos.x = nx; this.v *= wallSlideKeep(P.durability); }
      else if (this.fits(this.pos.x, nz)) { this.pos.z = nz; this.v *= wallSlideKeep(P.durability); }
      else { if (Math.abs(this.v) > 4 && t - (this.bumpT ?? -9) > 0.6) { sfx.hurt(); this.bumpT = t; } this.v *= -0.2; break; } // 벽에 대고 누르고 있어도 쿵 소리는 가끔만
    }
    this.sync(dt, t);
    const [sx, sy, sz] = this.tpl.attachment.seat, rx = hz, rz = -hx;
    return { x: this.pos.x + (rx * sx + hx * sz) * CAR_SCALE, y: this.root.position.y + sy * CAR_SCALE, z: this.pos.z + (rz * sx + hz * sz) * CAR_SCALE, heading: this.heading, speed: this.v, road, surface };
  }

  // F1 자동 운전 (일직선): 목적지를 바로 보고 3000km/h 까지 · 건물 · 바다 · 섬 무시 (fits 안 봄) · 남은 거리에 맞춰 멈춤
  flyTo(dt, t, goal) {
    const P = this.tpl.physics, stride = ACTOR * TRAVEL_SCALE;
    const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, remain = Math.hypot(dx, dz);
    if (remain > 0.05) this.heading = Math.atan2(dx, dz);
    const brake = P.brake * F1_AUTO_BRAKE_MULTIPLIER;
    const maxV = Math.min(F1_AUTO_TOP_SPEED_KMH / SPEEDOMETER_KMH_PER_UNIT, Math.sqrt((2 * brake * remain) / stride));
    if (this.v < maxV) this.v += (maxV - this.v) * Math.min(1, dt * P.accel * F1_AUTO_ACCEL_MULTIPLIER);
    else this.v = Math.max(maxV, this.v - dt * brake);
    const d = Math.min(remain, Math.max(0, this.v) * stride * dt);
    if (remain > 0) { this.pos.x += (dx / remain) * d; this.pos.z += (dz / remain) * d; }
    const done = remain - d < 0.05;
    if (done) this.v = 0;
    this.steer += (0 - this.steer) * Math.min(1, dt * 10);
    this.sync(dt, t);
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading), [sx, sy, sz] = this.tpl.attachment.seat, rx = hz, rz = -hx;
    return { x: this.pos.x + (rx * sx + hx * sz) * CAR_SCALE, y: this.root.position.y + sy * CAR_SCALE, z: this.pos.z + (rz * sx + hz * sz) * CAR_SCALE, heading: this.heading, speed: this.v, done };
  }

  // 차가 달리는 높이: 한강공원 고가 진입로 밑·위 중 지금 높이에 가까운 층 (world.levelY · 없으면 땅 높이)
  levelAt() {
    const w = this.world, y = this.root.position.y;
    return w.levelY ? (x, z) => w.levelY(x, z, y) : (x, z) => w.groundY(x, z);
  }

  // 모양 맞추기: 땅 높이 · 비탈이면 앞뒤로 기울기 · 바퀴 굴리기 · 앞바퀴 꺾기
  sync(dt) {
    const w = this.world, L = this.tpl.size.length / 2 * CAR_SCALE, hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    const lv = this.levelAt(), gy = lv(this.pos.x, this.pos.z), gf = lv(this.pos.x + hx * L, this.pos.z + hz * L), gb = lv(this.pos.x - hx * L, this.pos.z - hz * L);
    this.root.position.set(this.pos.x, gy, this.pos.z);
    // 돌 때 기울기: 템플릿 lean (무게중심이 높은 그린 탈것은 더 기욺, 없으면 1 = 기존 차 그대로). 겉모습만, 주행값엔 영향 없음
    this.root.rotation.set(-Math.atan2(gf - gb, L * 2), this.heading, -this.steer * 0.04 * (this.tpl.lean ?? 1) * Math.min(1, Math.abs(this.v) / 8));
    const r = this.tpl.attachment.wheelRadius;
    for (const wh of this.wheels) {
      wh.userData.spin.rotation.x += (this.v * dt) / r;
      if (wh.userData.front) wh.rotation.y = -this.steer * 0.45;
    }
  }
}
