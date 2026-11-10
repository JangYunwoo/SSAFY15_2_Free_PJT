// ============================================================
//  강원 아일랜드 밤 불꽃놀이 (라스베가스 쇼 느낌 · 밤 내내 카지노 뒤 하늘에서 크게 겹쳐 터짐)
//  - 한 발 = 꼬리를 그리며 솟는 불씨 → 높이 16~30 에서 터지며 불티 백수십~이백여 개가 사방으로 "빛줄기"를 그리며 뻗음
//    불티 = 날아가는 방향 뒤로 길게 늘어진 가는 빛줄기 (속도가 빠를수록 길게 · 머리는 밝고 굵게, 꼬리는 가늘게)
//  - 모양 (화려한 큰 불꽃만):
//    · peony   : 둥글게 퍼지는 큰 국화 (두 색 섞임)
//    · chrys   : 가운데가 하얗게 타오르고 바깥으로 길게 뻗는 별꽃 (흰 → 색)
//    · willow  : 금빛 버드나무 — 천천히 오래 처지며 반짝이는 금가루를 떨굼
//    · palm    : 굵은 금빛 가지 수십 줄이 야자잎처럼 휘어 늘어짐
//  - 여러 발이 동시에 · 가끔 한꺼번에 대여섯 발 (하늘을 채우는 피날레) · 터질 때 가운데 빛이 번쩍하고 섬이 그 색으로 밝아짐
//  - 색: 금 · 흰 · 빨강 · 분홍 · 하늘 · 파랑 · 보라 (참고 사진처럼 금빛이 가장 많게)
//  - 불티는 인스턴스 메시 + basic 재질 (지평선 휨 셰이더를 받아야 멀리서 하늘에 떠 보이지 않음)
//  - 낮엔 숨김 · 섬에서 아주 멀면 계산 안 함
// ============================================================
import * as THREE from 'three';
import { basic, U } from './toon.js';
import { GANGWON_ISLAND } from './seoulMap.js';

const { x: IX, z: IZ } = GANGWON_ISLAND;
export const FIREWORK_SITE = { x: IX, z: IZ - 24, spread: 22 };   // 카지노 뒤 · 도착 광장에서 분수 → 카지노 → 불꽃이 한 화면
export const NIGHT_ON = 0.5;   // 노을 정도(U.uDusk)가 이보다 크면 터짐
const SPARKS = 7000, SHELLS = 16, CORES = 12, FAR = 240, GRAV = 5.5;
const GOLD = ['#ffbf4a', '#ffad30', '#ffd27a'];
const COLORS = ['#ffbf4a', '#ffbf4a', '#ffdf8a', '#ff3a52', '#ff6fb4', '#4fb4ff', '#3f6cff', '#b06cff'];
export const FIREWORK_TYPES = ['peony', 'peony', 'chrys', 'chrys', 'willow', 'palm'];

// 퍼지는 방향 (단위 벡터 묶음) — 고르게 퍼진 구 (palm 은 위로 쏠린 굵은 가지 몇십 줄)
export function burstDirs(type, n, rnd = Math.random) {
  const out = [], g = Math.PI * (3 - Math.sqrt(5)), off = rnd() * 6.28;
  for (let i = 0; i < n; i++) {
    let y = 1 - (2 * (i + 0.5)) / n;
    if (type === 'palm') y = 0.15 + 0.85 * ((i + 0.5) / n); // 위쪽 반구에서 뻗어 나가 휘어 늘어짐
    const r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * g + off;
    out.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  return out;
}

export function buildGangwonFireworks(world) {
  // 빛줄기: 머리(y=0)가 굵고 꼬리(y=-1)로 가늘어지는 원뿔 · 날아가는 방향 뒤로 늘림
  const streakGeo = new THREE.CylinderGeometry(0.1, 0.015, 1, 5, 1, true).translate(0, -0.5, 0);
  // fog: false — 멀리 높이 있어서 밤 안개 색이 섞여 하얗게 바래지 않게 (제 색 그대로 빛나게)
  const mat = basic({ color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false }); mat.defines = { NO_GRADE: '' };
  const mesh = new THREE.InstancedMesh(streakGeo, mat, SPARKS);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.visible = false;
  // 터지는 순간 가운데 번쩍임 (둥근 빛 · 금방 커졌다 사라짐)
  const coreMat = basic({ color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }); coreMat.defines = { NO_GRADE: '' };
  const cores = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 12, 8), coreMat, CORES);
  cores.instanceMatrix.setUsage(THREE.DynamicDrawUsage); cores.frustumCulled = false; cores.visible = false;
  const o = new THREE.Object3D(), c = new THREE.Color(), black = new THREE.Color(0, 0, 0), UP = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  const hide = (m, i) => { o.position.set(0, -80, 0); o.quaternion.identity(); o.scale.setScalar(0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, black); };
  for (let i = 0; i < SPARKS; i++) hide(mesh, i);
  for (let i = 0; i < CORES; i++) hide(cores, i);
  world.scene.add(mesh); world.scene.add(cores);
  // Dynamic instances start hidden at the world origin, so their cached bounds do not
  // describe the live bursts over Gangwon. Keep the event's own FAR check authoritative.
  (world.distanceCullExempt ||= []).push(mesh, cores);
  const flash = new THREE.PointLight('#ffffff', 0, 140, 1.1); flash.position.set(FIREWORK_SITE.x, 24, FIREWORK_SITE.z); world.scene.add(flash);

  // 불티 풀 (위치 · 속도 · 수명 · 색 · 끝 색 · 끌림 · 굵기 · 꼬리 길이 배율 · 반짝 · 금가루 떨굼)
  const P = Array.from({ length: SPARKS }, () => ({ live: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0, max: 1, col: new THREE.Color(), end: new THREE.Color(), drag: 1, w: 1, tail: 1, tw: 0, drip: 0, dripT: 0, grav: 1 }));
  let cursor = 0;
  const spark = (pos, vel, life, col, end, { drag = 1, w = 1, tail = 1, tw = 0, drip = 0, grav = 1 } = {}) => {
    const s = P[cursor]; cursor = (cursor + 1) % SPARKS;
    s.live = 1; s.p.copy(pos); s.v.copy(vel); s.life = 0; s.max = life; s.col.copy(col); s.end.copy(end);
    Object.assign(s, { drag, w, tail, tw, drip, dripT: 0, grav });
  };
  const coreList = Array.from({ length: CORES }, () => ({ t: 1, p: new THREE.Vector3(), col: new THREE.Color(), r: 1 })); let coreI = 0;

  const shells = Array.from({ length: SHELLS }, () => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), type: 'peony', col: new THREE.Color(), col2: new THREE.Color(), trailT: 0 }));
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  let nextLaunch = 0, flashK = 0;
  const launch = () => {
    const s = shells.find((q) => !q.on); if (!s) return;
    const { x, z, spread } = FIREWORK_SITE;
    s.on = true; s.type = pick(FIREWORK_TYPES);
    s.p.set(x + (Math.random() - 0.5) * spread * 2, 0.5, z + (Math.random() - 0.5) * spread * 0.5);
    const h = 18 + Math.random() * 14;
    s.v.set((Math.random() - 0.5) * 1.5, Math.sqrt(2 * GRAV * h), (Math.random() - 0.5) * 1.0);
    s.col.set(s.type === 'willow' || s.type === 'palm' ? pick(GOLD) : pick(COLORS)); s.col2.set(pick(COLORS));
    s.trailT = 0;
  };
  const tmpEnd = new THREE.Color();
  const explode = (s) => {
    const t = s.type;
    const n = t === 'palm' ? 34 : t === 'willow' ? 170 : t === 'chrys' ? 210 : 230;
    const speed = t === 'palm' ? 19 : t === 'willow' ? 16 : 24 + Math.random() * 6; // 크게 (하늘을 채우게)
    for (const d of burstDirs(t, n)) {
      const k = 0.9 + Math.random() * 0.2;
      if (t === 'willow') spark(s.p, d.multiplyScalar(speed * k), 4.2 + Math.random() * 1.2, s.col, tmpEnd.set('#b9772a'), { drag: 1.5, w: 0.8, tail: 1.6, drip: 1, grav: 1.4 });
      else if (t === 'palm') spark(s.p, d.multiplyScalar(speed * k), 3.0 + Math.random() * 0.6, s.col, tmpEnd.set('#c47a2a'), { drag: 0.9, w: 2.0, tail: 1.3, drip: 1, grav: 1.6 });
      else if (t === 'chrys') spark(s.p, d.multiplyScalar(speed * k), 1.9 + Math.random() * 0.6, c.set('#ffffff'), s.col, { drag: 1.1, w: 1.1, tail: 1.2, tw: Math.random() < 0.3 ? 1 : 0 });
      else spark(s.p, d.multiplyScalar(speed * k), 1.8 + Math.random() * 0.7, Math.random() < 0.4 ? s.col2 : s.col, tmpEnd.copy(s.col).multiplyScalar(0.6), { drag: 1.0, w: 1.2, tail: 1.1 });
    }
    const cr = coreList[coreI]; coreI = (coreI + 1) % CORES; cr.t = 0; cr.p.copy(s.p); cr.col.copy(s.type === 'chrys' ? c.set('#ffffff') : s.col); cr.r = t === 'palm' ? 1.4 : 2.2;
    flash.color.copy(s.col); flash.position.copy(s.p); flashK = 1;
  };

  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t, player) => {
    const night = U.uDusk.value > NIGHT_ON;
    const near = !player || Math.hypot(player.x - FIREWORK_SITE.x, player.z - FIREWORK_SITE.z) < FAR;
    mesh.visible = cores.visible = night && near;
    if (!mesh.visible) { flash.intensity = 0; return; }
    dt = Math.min(dt, 0.05);
    // 쉬지 않고 쏘아 올림 (0.25 ~ 0.8초마다 · 가끔 한꺼번에 대여섯 발)
    if (t >= nextLaunch) {
      const volley = Math.random() < 0.12 ? 5 : Math.random() < 0.35 ? 2 : 1;
      for (let i = 0; i < volley; i++) launch();
      nextLaunch = t + 0.25 + Math.random() * 0.55 + (volley > 2 ? 1.2 : 0);
    }
    for (const s of shells) {
      if (!s.on) continue;
      s.v.y -= GRAV * dt; s.p.addScaledVector(s.v, dt);
      s.trailT += dt;
      if (s.trailT > 0.025) { s.trailT = 0; spark(s.p, new THREE.Vector3((Math.random() - 0.5) * 0.3, -1.5, (Math.random() - 0.5) * 0.3), 0.35, c.set('#ffe2a8'), tmpEnd.set('#ff9a3c'), { drag: 3, w: 0.7, tail: 0.6 }); }
      if (s.v.y <= 0.4) { s.on = false; explode(s); }
    }
    for (let i = 0; i < SPARKS; i++) {
      const s = P[i];
      if (!s.live) continue;
      s.life += dt;
      if (s.life >= s.max) { s.live = 0; hide(mesh, i); continue; }
      s.v.multiplyScalar(Math.exp(-s.drag * dt)); s.v.y -= GRAV * 0.4 * s.grav * dt; s.p.addScaledVector(s.v, dt);
      const u = s.life / s.max;
      // 버드나무 · 야자: 지나간 자리에 반짝이는 금가루를 떨굼
      if (s.drip) { s.dripT += dt; if (s.dripT > 0.12 && u < 0.85) { s.dripT = 0; spark(s.p, new THREE.Vector3(0, -0.8, 0), 0.6 + Math.random() * 0.5, c.set('#ffe6a8'), tmpEnd.set('#a8641e'), { drag: 2, w: 0.5, tail: 0.4, tw: 1 }); } }
      const fade = (u < 0.08 ? u / 0.08 : 1) * Math.pow(1 - u, 1.6) * (s.tw ? (Math.sin(t * 45 + i * 1.7) > 0 ? 1.3 : 0.25) : 1);
      const sp = s.v.length(), len = Math.max(0.15, Math.min(4.5, sp * 0.22 * s.tail));
      dir.copy(s.v).divideScalar(sp || 1);
      o.position.copy(s.p); o.quaternion.setFromUnitVectors(UP, dir); o.scale.set(s.w, len, s.w);
      o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
      mesh.setColorAt(i, c.copy(s.col).lerp(s.end, Math.min(1, u * 2.2)).multiplyScalar(fade * 1.5));
    }
    for (let i = 0; i < CORES; i++) {
      const cr = coreList[i];
      if (cr.t >= 1) { hide(cores, i); continue; }
      cr.t = Math.min(1, cr.t + dt * 3.5);
      o.position.copy(cr.p); o.quaternion.identity(); o.scale.setScalar(cr.r * (0.4 + cr.t)); o.updateMatrix(); cores.setMatrixAt(i, o.matrix);
      cores.setColorAt(i, c.copy(cr.col).multiplyScalar(1.1 * (1 - cr.t) ** 2));
    }
    mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
    cores.instanceMatrix.needsUpdate = true; cores.instanceColor.needsUpdate = true;
    flashK = Math.max(0, flashK - dt * 2.5); flash.intensity = 9 * flashK;
  });
}
