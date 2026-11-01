// ============================================================
//  강원 아일랜드 음악 분수쇼 (라스베가스 벨라지오 분수 느낌 · 음악은 나중에)
//  - 선착장 도착 광장 바로 앞 반달 호수: 남쪽은 곧은 관람 난간, 북쪽은 둥근 물가 (그 뒤로 카지노)
//  - 물줄기 줄 세 개 (둥근 바깥 줄 · 안쪽 줄 · 난간 앞 곧은 줄) + 가운데 높이 쏘는 기둥 셋
//  - 안무: 왼→오 쓸기 · 물결 · 번갈아 · 부채처럼 흔들기 · 기둥 터뜨리기 · 다 같이 솟는 피날레를 차례로
//  - 물처럼 보이게: 위로 흐르는 물결 무늬 기둥이 꼭대기로 갈수록 옅어지고, 꼭대기 물안개에서 넘친 물방울이
//    포물선을 그리며 둘레로 떨어져 수면에 물보라 고리를 만듦 (빛줄기처럼 또렷한 막대가 아니게)
//  - 선착장에 내리면 쇼를 처음부터 시작 (engine.js leaveTaxi → world.gangwonShow.restart) · 그 뒤 CYCLE 초마다 반복
//  - 쇼 사이엔 잔잔한 물방울만 · 밤엔 수면 밑 은은한 하늘빛 · 멀면 안 움직임
// ============================================================
import * as THREE from 'three';
import { basic, toonMat, U } from './toon.js';
import { GANGWON_ISLAND } from './seoulMap.js';

// 호수 (섬 좌표): 남쪽 곧은 변 z = LAKE.z (관람 난간) · 북쪽으로 반지름 rz 의 반타원
export const GANGWON_LAKE = { x: GANGWON_ISLAND.x, z: GANGWON_ISLAND.z + 26, rx: 12, rz: 9 }; // 납작한 반달 (광장 · 바닷가 자리를 넓게)
const WATER_Y = 0.05, FAR = 95;
export const CYCLE = 150;     // 쇼 시작 간격 (초)

// 호수 안쪽인가 (m: 가장자리에서 안쪽으로 이만큼 들어간 곳만)
export function inGangwonLake(x, z, m = 0) {
  const { x: cx, z: cz, rx, rz } = GANGWON_LAKE;
  if (z > cz - m) return false;
  return ((x - cx) / (rx - m)) ** 2 + ((z - cz) / (rz - m)) ** 2 < 1;
}

const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const wave = (x) => 0.5 + 0.5 * Math.sin(x);
const pulse = (x, w) => Math.max(0, 1 - Math.abs(x) / w); // 뾰족한 봉우리

// 안무 한 마디: (u 줄에서 자리 0..1, row 줄 번호, k 마디 안 진행 0..1, t 초) → { h 높이 0..1, tilt 흔들림 -1..1 }
//  row: 0 바깥 둥근 줄 · 1 안쪽 둥근 줄 · 2 난간 앞 곧은 줄 · 3 가운데 기둥
const MOVES = [
  { dur: 5, f: (u, row, k) => ({ h: row === 3 ? 0 : smooth((k * 1.4 - u) * 5) * 0.55, tilt: 0 }) },                       // 왼쪽부터 차례로 솟음
  { dur: 8, f: (u, row, k, t) => ({ h: row === 3 ? 0 : 0.25 + 0.6 * wave(t * 3 - u * 12 - row), tilt: 0 }) },          // 물결이 줄을 따라 흐름
  { dur: 6, f: (u, row, k, t) => ({ h: row === 3 ? 0.2 : (Math.floor(u * 12) + row) % 2 === Math.floor(t * 1.6) % 2 ? 0.85 : 0.15, tilt: 0 }) }, // 하나 건너 번갈아
  { dur: 8, f: (u, row, k, t) => ({ h: row === 3 ? 0 : 0.7, tilt: Math.sin(t * 2.2 + (row === 1 ? Math.PI : 0)) }) },     // 부채처럼 좌우로 흔들기
  { dur: 6, f: (u, row, k, t) => ({ h: row === 3 ? pulse((t * 0.9) % 1 - 0.25, 0.3) * 1.2 : 0.18 + 0.2 * wave(t * 5 + u * 8), tilt: 0 }) }, // 가운데 기둥 터뜨리기
  { dur: 7, f: (u, row, k, t) => ({ h: row === 3 ? 0 : 0.2 + 0.75 * pulse(u - wave(t * 1.3), 0.22), tilt: (u - wave(t * 1.3)) * 2 }) }, // 봉우리가 좌우로 오감
  { dur: 6, f: (u, row, k, t) => ({ h: row === 2 ? 0.9 * wave(t * 6 + u * 20) : row === 3 ? 0 : 0.35 + 0.3 * wave(t * 2 + row * 2), tilt: 0 }) }, // 난간 앞 줄 춤
  { dur: 9, f: (u, row, k, t) => ({ h: (row === 3 ? 1.15 : 0.95) * smooth(k * 3) * (0.9 + 0.1 * wave(t * 8 + u * 30)), tilt: 0.25 * Math.sin(t * 3 + u * 6) }) }, // 피날레: 다 같이 최고로
  { dur: 4, f: (u, row, k) => ({ h: (row === 3 ? 1.0 : 0.8) * (1 - smooth(k * 1.3)), tilt: 0 }) },                          // 천천히 가라앉음
];
const MOVE_AT = []; { let s = 0; for (const m of MOVES) { MOVE_AT.push(s); s += m.dur; } }
export const SHOW_LEN = MOVES.reduce((s, m) => s + m.dur, 0); // 쇼 길이 (초)
const BLEND = 0.8;
// 쇼 시작 뒤 s 초에서 물줄기 하나의 높이 · 흔들림 (쇼 밖이면 잔잔하게)
export function showJet(u, row, s, t) {
  if (s < 0 || s >= SHOW_LEN) return { h: row === 3 ? 0 : 0.05 + 0.03 * wave(t * 2 + u * 9), tilt: 0 };
  let i = MOVE_AT.length - 1; while (i > 0 && MOVE_AT[i] > s) i--;
  const m = MOVES[i], into = s - MOVE_AT[i], a = m.f(u, row, Math.min(1, into / m.dur), t);
  if (i + 1 < MOVES.length && into > m.dur - BLEND) { // 다음 마디로 부드럽게
    const n = MOVES[i + 1], b = n.f(u, row, 0, t), w = smooth((into - (m.dur - BLEND)) / BLEND);
    return { h: a.h + (b.h - a.h) * w, tilt: a.tilt + (b.tilt - a.tilt) * w };
  }
  return a;
}

const _o = new THREE.Object3D(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);

// 반타원 수면 격자 (남쪽 곧은 변 z=0 · 북쪽으로 rz) · 고리 RINGS × 부채살 SEGS 로 잘게
//  지평선이 휘는 셰이더(toon.js uCurve)는 꼭짓점마다 걸리므로, 큰 삼각형 한 장이면 가운데가 휜 바닥 밑으로 처져 바닥이 뚫고 올라옴
export function halfEllipseGrid(rx, rz, RINGS = 24, SEGS = 48) {
  const pos = [], idx = [];
  for (let r = 0; r <= RINGS; r++) for (let a = 0; a <= SEGS; a++) {
    const f = r / RINGS, ang = (a / SEGS) * Math.PI;
    pos.push(Math.cos(ang) * rx * f, 0, -Math.sin(ang) * rz * f);
  }
  for (let r = 0; r < RINGS; r++) for (let a = 0; a < SEGS; a++) {
    const i0 = r * (SEGS + 1) + a, i1 = i0 + SEGS + 1;
    idx.push(i0, i1, i0 + 1, i0 + 1, i1, i1 + 1); // 위(+y)를 보는 감김
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
// 물기둥 무늬: 세로로 길쭉한 물결 줄 (옅은 바탕) · 위로 흘러감
function streakTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 22; i++) {
    const x = (i * 23) % 64, w = 3 + (i * 7) % 6, y = (i * 41) % 128, hgt = 18 + (i * 13) % 30;
    const gr = g.createLinearGradient(0, y, 0, y + hgt);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x, y, w, hgt); g.fillRect(x, y - 128, w, hgt);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2.5);
  return t;
}
// 꼭대기로 갈수록 옅어짐 (alphaMap · 캔버스 위 = 기둥 꼭대기)
function fadeTexture() {
  const c = document.createElement('canvas'); c.width = 4; c.height = 64;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, '#000'); gr.addColorStop(0.25, '#555'); gr.addColorStop(0.7, '#d0d0d0'); gr.addColorStop(1, '#fff');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}
const flat = (m) => { m.defines = { NO_GRADE: '' }; return m; };

export function buildGangwonFountainShow(world) {
  const { x: cx, z: cz, rx, rz } = GANGWON_LAKE;
  const g = new THREE.Group(); g.position.set(cx, 0, cz); world.scene.add(g);

  // 물: 잘게 나눈 반타원 수면 (안쪽은 더 깊은 색) + 돌 테두리 + 남쪽 관람 난간
  const waterMat = toonMat({ color: '#2f8fb8', emissive: '#22d3c5', emissiveIntensity: 0 }); // 밤: 물속 조명을 받은 청록빛
  const water = new THREE.Mesh(halfEllipseGrid(rx, rz), waterMat);
  water.position.y = WATER_Y; water.receiveShadow = true; g.add(water);
  const deepMat = toonMat({ color: '#21708f', emissive: '#0fa7a8', emissiveIntensity: 0 });
  const deep = new THREE.Mesh(halfEllipseGrid(rx * 0.82, rz * 0.82).translate(0, 0, -0.4), deepMat);
  deep.position.y = WATER_Y + 0.004; g.add(deep);
  const STONE = '#ece5d6';
  const curb = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.32, 0.42), toonMat(STONE), 96);
  let ci = 0;
  for (let i = 0; i < 72; i++) {
    const a = Math.PI + ((i + 0.5) / 72) * Math.PI, ex = Math.cos(a) * (rx + 0.2), ez = Math.sin(a) * (rz + 0.2);
    _o.position.set(ex, 0.16, ez); _o.rotation.set(0, -Math.atan2(rz * Math.cos(a), -rx * Math.sin(a)), 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); curb.setMatrixAt(ci++, _o.matrix);
  }
  for (let i = 0; i < 24 && ci < 96; i++) { _o.position.set(-rx + (i + 0.5) * (2 * rx / 24), 0.16, 0.2); _o.rotation.set(0, 0, 0); _o.scale.set(1.62, 1, 1); _o.updateMatrix(); curb.setMatrixAt(ci++, _o.matrix); }
  curb.count = ci; curb.castShadow = true; curb.receiveShadow = true; g.add(curb);
  // 난간: 남쪽 곧은 변 위 기둥 + 위 가로대 (흰 돌)
  const rail = toonMat('#f6f1e6');
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.08, 0.7, 6), rail, 40);
  for (let i = 0; i < 40; i++) { _o.position.set(-rx + 0.3 + i * ((2 * rx - 0.6) / 39), 0.67, 0.25); _o.rotation.set(0, 0, 0); _o.scale.set(1, 1, 1); _o.updateMatrix(); posts.setMatrixAt(i, _o.matrix); }
  g.add(posts);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2 * rx, 0.1, 0.22), rail); bar.position.set(0, 1.05, 0.25); bar.castShadow = true; g.add(bar);

  // 물줄기 자리: 바깥 둥근 줄 · 안쪽 둥근 줄 · 난간 앞 곧은 줄 · 가운데 기둥
  const jets = [];
  const arc = (n, s, row, max) => { for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, a = Math.PI + u * Math.PI; jets.push({ x: Math.cos(a) * rx * s, z: Math.sin(a) * rz * s, u, row, max, side: [-Math.sin(a), Math.cos(a)] }); } };
  arc(28, 0.86, 0, 7.5);
  arc(18, 0.58, 1, 5.5);
  for (let i = 0; i < 16; i++) { const u = (i + 0.5) / 16; jets.push({ x: -rx * 0.8 + u * rx * 1.6, z: -1.6, u, row: 2, max: 4.2, side: [1, 0] }); }
  for (const [x, z, u] of [[-4.5, -5.2, 0.25], [0, -6.2, 0.5], [4.5, -5.2, 0.75]]) jets.push({ x, z, u, row: 3, max: 15, side: [1, 0] });

  // 물기둥: 위로 흐르는 물결 무늬 (map) × 꼭대기로 갈수록 옅어짐 (alphaMap) · 안쪽 옅은 심
  const flowTex = streakTexture(), fadeTex = fadeTexture();
  const column = flat(basic({ color: '#eaf7ff', map: flowTex, alphaMap: fadeTex, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  const core = flat(basic({ color: '#ffffff', alphaMap: fadeTex, transparent: true, opacity: 0.35, depthWrite: false }));
  const drip = flat(basic({ color: '#eaf7ff', transparent: true, opacity: 0.7, depthWrite: false }));
  const mist = flat(basic({ color: '#ffffff', transparent: true, opacity: 0.14, depthWrite: false }));
  const foam = flat(basic({ color: '#ffffff', transparent: true, opacity: 0.38, depthWrite: false }));
  const cols = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.08, 1, 10, 4, true).translate(0, 0.5, 0), column, jets.length); // 위로 갈수록 깃털처럼 퍼짐
  const cores = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.04, 1, 6, 1, true).translate(0, 0.5, 0), core, jets.length);
  // 꼭대기 물안개 (옅고 큼) · 떨어지는 물방울 (떨어질수록 위아래로 길쭉) · 수면 물보라 고리 (기둥 밑 · 떨어지는 둘레)
  const PUFF = 3, puffs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), mist, jets.length * PUFF);
  const FALL = 12, drops = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 5, 4), drip, jets.length * FALL);
  const splash = new THREE.InstancedMesh(new THREE.RingGeometry(0.55, 1, 20).rotateX(-Math.PI / 2), foam, jets.length * 2);
  // 밤 화려함 (벨라지오): 물기둥을 감싸는 넓은 황금빛 번짐 (더하기 섞기) · 물줄기 밑 수중 조명 (금빛 원) · 꼭대기 물안개도 빛을 받음
  const halo = flat(basic({ color: '#ffd38a', alphaMap: fadeTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  const halos = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.22, 1, 10, 1, true).translate(0, 0.5, 0), halo, jets.length);
  const lampMat = flat(basic({ color: '#ffe2a6', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
  const lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2), lampMat, jets.length);
  jets.forEach((j, i) => { const r0 = j.row === 3 ? 0.9 : 0.45; _o.position.set(j.x, WATER_Y + 0.02, j.z); _o.quaternion.identity(); _o.scale.set(r0, 1, r0); _o.updateMatrix(); lamps.setMatrixAt(i, _o.matrix); });
  for (const m of [cols, cores, puffs, drops, splash, halos, lamps]) { m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(m); }

  // 밤: 물줄기 밑에서 비추는 금빛이 물가 · 난간 바닥에 번짐
  for (const j of jets.filter((_, i) => i % 3 === 0)) world.glowSpots?.push([cx + j.x, 0.3, cz + j.z, 1.8, '#ffd99a', [cx + j.x, cz + j.z]]); // 물가 · 난간에 번지는 금빛

  // 걸을 수 없게: 반타원을 가로 띠 상자로 덮음 (물가 돌 테두리까지)
  for (let z0 = -rz - 0.5; z0 < 0.45; z0 += 0.75) {
    const zm = Math.min(0, z0 + 0.75), w = (rx + 0.45) * Math.sqrt(Math.max(0, 1 - (Math.min(Math.abs(z0), Math.abs(zm)) / (rz + 0.45)) ** 2));
    if (w > 0.2) world.addCollider({ type: 'r', x0: cx - w, x1: cx + w, z0: cz + z0, z1: cz + Math.min(0.45, z0 + 0.75) });
  }

  let startAt = 0, lastT = 0;
  const show = {
    restart() { startAt = lastT; },
    get playing() { const s = lastT - startAt; return s >= 0 && s < SHOW_LEN; },
  };
  world.gangwonShow = show;

  const GRAV = 9.8, day = new THREE.Color('#eaf7ff'), night = new THREE.Color('#fff0cf'), top = new THREE.Vector3();
  world.landmarkTicks ||= [];
  world.landmarkTicks.push((dt, t, player) => {
    lastT = t;
    if (t - startAt > CYCLE) startAt += CYCLE * Math.floor((t - startAt) / CYCLE);
    if (player && Math.hypot(player.x - cx, player.z - (cz - rz / 2)) > FAR) return;
    const s = t - startAt;
    flowTex.offset.y = -((t * 1.6) % 1); // 물결 무늬가 위로 흘러감
    let kd = 0, kp = 0;
    jets.forEach((j, i) => {
      const { h: hn, tilt } = showJet(j.u, j.row, s, t);
      const h = Math.max(0.02, hn * j.max), lean = tilt * 0.35, on = h > 0.3;
      // 흔들림: 줄 방향(옆)으로 기울임
      _v.set(j.side[0] * Math.sin(lean), Math.cos(lean), j.side[1] * Math.sin(lean)).normalize();
      _q.setFromUnitVectors(_up, _v);
      const wide = j.row === 3 ? 2.2 : j.row === 2 ? 0.8 : 1, flick = 1 + 0.04 * Math.sin(t * 13 + i * 1.7);
      _o.position.set(j.x, WATER_Y, j.z); _o.quaternion.copy(_q); _o.scale.set(wide, h * flick, wide); _o.updateMatrix(); cols.setMatrixAt(i, _o.matrix);
      _o.scale.set(wide, h * 0.92, wide); _o.updateMatrix(); cores.setMatrixAt(i, _o.matrix);
      _o.scale.set(wide * (0.7 + 0.04 * h), on ? h * 1.04 : 0.001, wide * (0.7 + 0.04 * h)); _o.updateMatrix(); halos.setMatrixAt(i, _o.matrix);
      top.copy(_v).multiplyScalar(h).add(_o.position);
      _o.quaternion.identity();
      // 꼭대기 물안개: 물이 멈춰 퍼지는 자리 (부풀었다 사그라듦)
      for (let q = 0; q < PUFF; q++, kp++) {
        const w = (t * 0.8 + q / PUFF + i * 0.31) % 1, r = on ? (0.09 + 0.022 * h) * wide * (0.6 + w) : 0.001;
        _o.position.set(top.x + Math.cos(q * 2.1 + i) * r * 0.6, top.y - h * 0.06 * w, top.z + Math.sin(q * 2.1 + i) * r * 0.6);
        _o.scale.set(r, r * 0.7, r); _o.updateMatrix(); puffs.setMatrixAt(kp, _o.matrix);
      }
      // 떨어지는 물: 꼭대기에서 바깥으로 넘쳐 포물선으로 수면까지 (높을수록 넓게 · 떨어질수록 빨라져 길쭉)
      const fallT = Math.sqrt((2 * Math.max(0.3, top.y - WATER_Y)) / GRAV), out = (0.35 + 0.09 * h) * wide;
      for (let d = 0; d < FALL; d++, kd++) {
        const p = ((t / fallT) * 0.55 + d / FALL + i * 0.137) % 1, a = d * 2.399 + i, tau = p * fallT;
        const vx = Math.cos(a) * out / fallT + _v.x * h * 0.08, vz = Math.sin(a) * out / fallT + _v.z * h * 0.08;
        const y = top.y + 0.6 * tau - 0.5 * GRAV * tau * tau * (1 + 0.6 / fallT);
        _o.position.set(top.x + vx * tau, Math.max(WATER_Y, y), top.z + vz * tau);
        const stretch = Math.min(3.2, 1 + GRAV * tau * 0.35);
        if (on) _o.scale.set(1, stretch, 1); else _o.scale.setScalar(0.001);
        _o.updateMatrix(); drops.setMatrixAt(kd, _o.matrix);
      }
      // 수면 물보라 고리: 기둥 밑 (부글부글) · 물이 떨어지는 둘레 (퍼져 나감)
      const b = (0.18 + 0.03 * h) * wide * (1 + 0.15 * Math.sin(t * 8 + i)), ring = (t * 1.1 + i * 0.29) % 1, rr = on ? out * (0.7 + 0.6 * ring) : 0.001;
      _o.position.set(j.x, WATER_Y + 0.012, j.z); _o.scale.set(b, 1, b); _o.updateMatrix(); splash.setMatrixAt(i * 2, _o.matrix);
      _o.position.set(top.x, WATER_Y + 0.01, top.z); _o.scale.set(rr, 1, rr); _o.updateMatrix(); splash.setMatrixAt(i * 2 + 1, _o.matrix);
    });
    for (const m of [cols, cores, puffs, drops, splash, halos]) m.instanceMatrix.needsUpdate = true;
    const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9);
    column.color.copy(day).lerp(night, k); drip.color.copy(column.color); mist.color.copy(column.color);
    const live = show.playing ? 1 : 0.45;
    waterMat.emissiveIntensity = 0.55 * k * live; deepMat.emissiveIntensity = 0.45 * k * live;
    halo.opacity = 0.24 * k * live; lampMat.opacity = 0.85 * k; mist.opacity = 0.14 + 0.16 * k;
    column.opacity = 0.85 + 0.1 * k; drip.opacity = 0.7 + 0.2 * k;
  });
  return show;
}
