// 주거 건물 겉모습 (단독주택·아파트·오피스텔) — 위치·종류는 src/data/residences.js
//  동글서울 그림체: Merger(둥근 상자 + 정점색) 한 덩어리 + 공유 정점색 재질(vcMat)
//  창문은 Merger.pane (밤에 vcMat 셰이더가 창마다 켜짐/꺼짐을 정해 불을 켬 → 땅에 빛 얼룩 없음)
//  같은 종류·같은 모양은 지오메트리를 한 번만 만들어 공유 (주택 몸통 1개 + 지붕 3가지)
import * as THREE from 'three';
import { Merger, vcMat } from './city.js';
import { rbox, toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { RESIDENCES, RESIDENCE_UNIT_BY_CODE, RESIDENCE_SCALE, residenceType, residencePoint, residenceBounds, residenceDoor, residenceUnits, setResidenceFloors } from '../data/residences.js';

const BASE = 0.14;          // 바닥판 두께 (층은 이 위부터)
const GLASS = '#bfe3f2';    // 창 (Merger.pane: 밤에 불이 켜짐)
const LAMP_LIT = '#ffb867'; // 출입구 등 불빛 (glowSpots)

// 단독주택 지붕 세 가지 (같은 몸통에 색·모양만 다르게)
export const HOUSE_LOOKS = Object.freeze([
  Object.freeze({ roof: 'gable', roofCol: '#c8664f', wall: '#f7ead3', trim: '#8a5a3b' }),
  Object.freeze({ roof: 'hip', roofCol: '#4f7fa6', wall: '#eef1e6', trim: '#5d6f7d' }),
  Object.freeze({ roof: 'flat', roofCol: '#6f9a5a', wall: '#fbe3cf', trim: '#7a6248' }),
]);

// 큰 덩어리(벽·지붕·바닥판)만 둥근 상자(m), 창문·층 띠·난간·핀 같은 작은 조각은 각진 상자(q)
//  둥근 상자는 삼각형이 훨씬 많아서 · 두 Merger 를 한 지오메트리로 합침 (메시 하나, 재질 vcMat 하나)
const flat = (q, w, h, d, color, x, y, z) => q.box(w, h, d, color, x, y, z, 0, 0, 0, true); // plain: 하늘색 얇은 판도 창으로 바꾸지 않음

const geoms = new Map();
function shared(key, make) {
  if (!geoms.has(key)) {
    const m = new Merger(), q = new Merger({ round: false });
    make(m, q);
    for (const a of ['pos', 'nor', 'uv', 'col', 'lit']) m[a] = m[a].concat(q[a]);
    geoms.set(key, m.geometry());
  }
  return geoms.get(key);
}

// ---------- 단독주택 (3.0 × 2.8, 벽 2.4) ----------
function houseBody(m, q, w, d, H) {
  const wd = d - 0.3, front = wd / 2 - 0.05;
  m.box(w + 0.1, BASE, d + 0.1, '#d9cdb5', 0, BASE / 2, 0);
  m.box(w - 0.2, H, wd, '#f8f1e4', 0, BASE + H / 2, -0.05);              // 벽 (집마다 다른 색은 위 띠·문·지붕으로 → 몸통 공유)
  flat(q, w - 0.1, 0.12, wd + 0.1, '#e8dcc4', 0, BASE + 0.06, -0.05);      // 걸레받이
  flat(q, 0.8, 0.1, 0.55, '#e8dcc4', 0.6, BASE + 0.05, front + 0.3);       // 문 앞 디딤돌
  q.pane(0.75, 0.62, 0.06, GLASS, -0.7, BASE + 1.3, front + 0.02);        // 앞 창
  for (const s of [-1, 1]) q.pane(0.06, 0.6, 0.7, GLASS, s * ((w - 0.2) / 2 + 0.02), BASE + 1.3, -0.1); // 옆 창
  flat(q, 0.95, 0.12, 0.3, '#f4efe4', -0.7, BASE + 0.92, front + 0.14);     // 창 아래 화단 턱
  for (const x of [-1.0, -0.7, -0.4]) m.sphere(0.12, '#e98aa0', x, BASE + 1.02, front + 0.16); // 화단 꽃
}
function houseDetail(m, q, w, d, H, look) {
  const wd = d - 0.3, front = wd / 2 - 0.05, top = BASE + H;
  flat(q, w - 0.16, 0.12, wd + 0.04, look.wall, 0, top - 0.3, -0.05);      // 벽 위 띠 (집마다 색)
  m.box(0.72, 1.7, 0.08, look.trim, 0.6, BASE + 0.85, front + 0.03);      // 문
  m.sphere(0.04, '#f2c14e', 0.86, BASE + 0.85, front + 0.09);             // 손잡이
  flat(q, 1.05, 0.07, 0.45, look.roofCol, 0.6, BASE + 1.95, front + 0.22);  // 문 위 차양
  m.sphere(0.07, '#ffe7a8', 0.1, BASE + 1.6, front + 0.1);                // 출입구 등
  if (look.roof === 'gable') {
    const half = wd / 2 + 0.35, rise = 0.9, len = Math.hypot(half, rise), a = Math.atan2(rise, half);
    for (const s of [-1, 1]) m.box(w + 0.3, 0.14, len, look.roofCol, 0, top + rise / 2, -0.05 + s * half / 2, 0, s * a, 0);
    for (const s of [-1, 1]) for (const [hh, dd] of [[rise * 0.45, wd * 0.8], [rise * 0.4, wd * 0.4]]) m.box(0.1, hh, dd, '#f8f1e4', s * ((w - 0.2) / 2 - 0.05), top + (dd === wd * 0.8 ? hh / 2 : rise * 0.45 + hh / 2) - 0.02, -0.05); // 박공 벽 (계단 모양)
    m.box(0.3, 0.7, 0.3, '#9a6a52', -0.85, top + 0.75, -0.45);           // 굴뚝
  } else if (look.roof === 'hip') {
    m.hanokRoof(w + 0.6, wd + 0.6, 0.7, look.roofCol, 0, top, -0.05);
  } else {
    m.box(w + 0.1, 0.2, wd + 0.2, look.roofCol, 0, top + 0.1, -0.05);    // 평지붕 + 옥상 화단
    flat(q, w - 0.4, 0.22, 0.12, '#f4efe4', 0, top + 0.31, front - 0.15);
    for (const x of [-0.9, -0.3, 0.3, 0.9]) m.sphere(0.2, '#5b8f62', x, top + 0.38, -0.3);
    m.box(1.0, 0.6, 0.9, look.wall, 0.6, top + 0.5, -0.5);               // 옥탑 작은 방
    q.pane(0.4, 0.3, 0.05, GLASS, 0.6, top + 0.55, -0.03);
  }
}

// 앞마당 (모델 단위, 정면 앞 yard 깊이): 잔디 + 낮은 나무 울타리(양옆·앞) + 대문 자리는 비움 + 디딤돌 길
function houseYard(m, q, w, d, yard) {
  const z0 = d / 2, z1 = d / 2 + yard, gate = [-0.25, 1.35]; // 대문: 집 문(x 0.6) 앞
  flat(q, w + 0.1, 0.04, yard, '#9fcf83', 0, 0.02, (z0 + z1) / 2);
  const fence = (x0, x1, z) => { for (let x = x0; x <= x1 + 1e-6; x += 0.42) flat(q, 0.08, 0.42, 0.08, '#f4efe4', x, 0.21, z); flat(q, x1 - x0, 0.06, 0.05, '#e6dcc8', (x0 + x1) / 2, 0.32, z); };
  const side = (x) => { for (let z = z0 + 0.2; z <= z1 + 1e-6; z += 0.42) flat(q, 0.08, 0.42, 0.08, '#f4efe4', x, 0.21, z); flat(q, 0.05, 0.06, z1 - z0 - 0.1, '#e6dcc8', x, 0.32, (z0 + z1) / 2 + 0.05); };
  fence(-w / 2, gate[0], z1); fence(gate[1], w / 2, z1); side(-w / 2); side(w / 2);
  for (const t of [0.25, 0.55, 0.85]) flat(q, 0.5, 0.05, 0.32, '#e8dcc4', 0.6, 0.04, z0 + yard * t);
  for (const [x, c] of [[-1.1, '#e98aa0'], [-0.6, '#ffd166'], [1.15, '#b8a2e0']]) m.sphere(0.13, c, x, 0.14, z0 + yard * 0.45); // 마당 꽃
}

// ---------- 아파트 (4.6 × 3.4, 5층 × 1.9) ----------
function apartment(m, q, t) {
  const { mw: w, md: d, floors, floorHeight: F } = t, wd = d - 0.4, front = wd / 2 - 0.1, H = floors * F, top = BASE + H;
  m.box(w + 0.2, BASE, d + 0.1, '#d6ccbb', 0, BASE / 2, 0);
  m.box(w - 0.2, H, wd, '#f6eee2', 0, BASE + H / 2, -0.1);
  for (let f = 1; f < floors; f++) flat(q, w - 0.1, 0.1, wd + 0.1, '#d9c6a8', 0, BASE + f * F, -0.1); // 층 띠
  for (let f = 0; f < floors; f++) {
    const y = BASE + f * F;
    if (f > 0) { // 2층부터 앞 발코니 (바닥 + 난간) · 창 두 개
      flat(q, w - 0.9, 0.09, 0.5, '#efe6d6', 0, y + 0.05, front + 0.25);
      flat(q, w - 0.9, 0.42, 0.06, '#9fc0d8', 0, y + 0.3, front + 0.48);
      for (const s of [-1, 1]) flat(q, 0.06, 0.42, 0.5, '#9fc0d8', s * (w - 0.9) / 2, y + 0.3, front + 0.25);
    }
    for (const x of f === 0 ? [-1.4, 1.4] : [-1.0, 1.0]) q.pane(0.95, 0.85, 0.06, GLASS, x, y + F * 0.55, front + 0.02);
    for (const s of [-1, 1]) q.pane(0.06, 0.75, 0.8, GLASS, s * ((w - 0.2) / 2 + 0.02), y + F * 0.55, -0.4); // 옆 창
    for (const x of [-1.2, 1.2]) q.pane(0.8, 0.75, 0.06, GLASS, x, y + F * 0.55, -0.1 - wd / 2 - 0.02); // 뒤 창
  }
  // 1층 현관: 유리문 + 차양 + 기둥 두 개 + 등
  q.pane(1.1, 1.55, 0.07, '#a9d6ee', 0, BASE + 0.8, front + 0.03);
  flat(q, 1.9, 0.12, 1.05, '#7aa0b8', 0, BASE + 1.85, front + 0.5);
  for (const s of [-1, 1]) m.cyl(0.06, 0.06, 1.8, '#f4efe4', s * 0.85, BASE + 0.9, front + 0.95);
  m.sphere(0.08, '#ffe7a8', 0, BASE + 1.72, front + 0.75);
  // 지붕: 난간 띠 + 물탱크 + 옥상 화단
  m.box(w, 0.32, wd + 0.2, '#7aa0b8', 0, top + 0.16, -0.1);
  flat(q, w - 0.5, 0.06, wd - 0.3, '#cfd8c4', 0, top + 0.35, -0.1);
  m.cyl(0.42, 0.42, 0.7, '#e7eef2', 1.3, top + 0.7, -0.6, 12);
  m.cyl(0.46, 0.46, 0.08, '#7aa0b8', 1.3, top + 1.08, -0.6, 12);
  for (const x of [-1.6, -1.0, -0.4]) m.sphere(0.22, '#5b8f62', x, top + 0.5, 0.4);
}

// ---------- 오피스텔 (4.2 × 3.4, 1층 로비 + 2~6층, 층 1.8) — 아파트보다 현대적 (유리 + 세로 핀) ----------
function officetel(m, q, t) {
  const { mw: w, md: d, floors, floorHeight: F } = t, wd = d - 0.4, front = wd / 2 - 0.1, H = floors * F, top = BASE + H;
  const half = (w - 0.3) / 2, winX = half / 2, winW = half - 0.5; // 세대 창 두 칸 · 세로 핀은 벽 끝과 가운데
  m.box(w + 0.2, BASE, d + 0.1, '#cfd3d6', 0, BASE / 2, 0);
  m.box(w - 0.3, H, wd, '#e3e8ee', 0, BASE + H / 2, -0.1);
  for (let f = 1; f < floors; f++) flat(q, w - 0.2, 0.08, wd + 0.08, '#8f9db0', 0, BASE + f * F, -0.1); // 층 띠
  for (let f = 1; f < floors; f++) { // 2~6층: 앞에 세대 창 두 칸 (층당 2세대) · 옆·뒤 창
    const y = BASE + f * F;
    for (const x of [-winX, winX]) q.pane(winW, 1.15, 0.06, '#a7d3ef', x, y + F * 0.52, front + 0.02);
    for (const s of [-1, 1]) q.pane(0.06, 1.0, 1.0, '#a7d3ef', s * ((w - 0.3) / 2 + 0.02), y + F * 0.52, -0.2);
    q.pane(1.4, 1.0, 0.06, '#a7d3ef', 0, y + F * 0.52, -0.1 - wd / 2 - 0.02);
  }
  for (const x of [-(half - 0.1), 0, half - 0.1]) flat(q, 0.1, H - F + 0.2, 0.14, '#6f6aa8', x, BASE + F + (H - F) / 2, front + 0.08); // 세로 핀
  // 1층 로비: 통유리 + 회전문 느낌 기둥 + 얇은 차양 + 등
  q.pane(w - 1.0, 1.5, 0.07, '#9fd0ec', 0, BASE + 0.82, front + 0.03);
  flat(q, 0.12, 1.6, 0.12, '#4e4a7a', 0, BASE + 0.82, front + 0.08);
  flat(q, 2.9, 0.08, 1.1, '#4e4a7a', 0, BASE + 1.78, front + 0.5);
  m.sphere(0.08, '#ffe7a8', 0.9, BASE + 1.66, front + 0.75);
  // 꼭대기: 보라 띠 + 옥상 라운지 유리 상자 + 안테나
  m.box(w - 0.1, 0.36, wd + 0.12, '#6f6aa8', 0, top + 0.18, -0.1);
  m.box(1.8, 0.8, 1.6, '#e3e8ee', -0.3, top + 0.76, -0.4);
  q.pane(1.5, 0.5, 0.05, '#a7d3ef', -0.3, top + 0.8, 0.42);
  m.cyl(0.04, 0.05, 1.3, '#9aa3ad', 1.05, top + 1.0, -0.8, 6);
  m.sphere(0.07, '#ff8a80', 1.05, top + 1.68, -0.8);
}

// 건물 이름 간판 (정면, 출입구 위)
function nameSign(group, text, y, z, bg, fg, w = 2.0) {
  const sign = new THREE.Mesh(rbox(w, 0.42, 0.08), toonMat({ map: signTexture(text, { w: 200, h: 42, size: 20, bg, fg }) }));
  sign.position.set(0, y, z); group.add(sign);
  return sign;
}

// 건물 하나: 메시들을 담은 Group (로컬 +z 가 정면) + 출입구 등 자리(로컬)
export function residenceModel(b, houseIndex = 0) {
  const t = residenceType(b), group = new THREE.Group(), mat = vcMat();
  let lamp, sign;
  if (b.type === 'house') {
    const look = HOUSE_LOOKS[houseIndex % HOUSE_LOOKS.length], H = t.floorHeight;
    group.add(new THREE.Mesh(shared('house:body', (m, q) => { houseBody(m, q, t.mw, t.md, H); houseYard(m, q, t.mw, t.md, t.yard / RESIDENCE_SCALE); }), mat));
    group.add(new THREE.Mesh(shared(`house:${look.roof}:${look.roofCol}`, (m, q) => houseDetail(m, q, t.mw, t.md, H, look)), mat));
    const front = (t.md - 0.3) / 2 - 0.05;
    lamp = [0.1, BASE + 1.6, front + 0.1];
    sign = nameSign(group, b.name.replace('송파 ', ''), BASE + 2.2, front + 0.06, '#fff6dc', look.trim, 1.5);
    sign.position.x = -0.55;
  } else if (b.type === 'apartment') {
    group.add(new THREE.Mesh(shared(`apartment:${t.floors}`, (m, q) => apartment(m, q, t)), mat)); // 층이 늘면 (서버가 윗층 분양) 새 모양
    const front = (t.md - 0.4) / 2 - 0.1;
    lamp = [0, BASE + 1.72, front + 0.75];
    nameSign(group, b.name, BASE + 2.15, front + 1.04, '#fff6dc', '#4f6f86', 2.2);
  } else {
    group.add(new THREE.Mesh(shared(`officetel:${t.floors}`, (m, q) => officetel(m, q, t)), mat));
    const front = (t.md - 0.4) / 2 - 0.1;
    lamp = [0.9, BASE + 1.66, front + 0.75];
    nameSign(group, b.name, BASE + 2.05, front + 1.06, '#3f3b66', '#ffffff', 2.4);
  }
  for (const o of group.children) o.castShadow = o.receiveShadow = true;
  group.scale.setScalar(RESIDENCE_SCALE); // 모델 단위 → 섬 위 크기 (랜드마크와 같은 배율)
  return { group, lamp: lamp.map((v) => v * RESIDENCE_SCALE) };
}

// 세대 상태 (서버 매물 목록 + 내 부동산): parcelCode → { parcelId, status: AVAILABLE|SOLD|MINE|UNAVAILABLE, ownerName, price, spaceId }
//  spaceId: 내 세대는 내 부동산에서, 남의 세대(SOLD)는 매물 목록에서 (누구나 들어가 구경)
//  로그인 전이거나 아직 못 받았으면 비어 있음 (문 앞에서 분양 안내 글만)
export function residenceStates(parcels = [], mine = []) {
  const spaceOf = new Map(mine.map((m) => [m.parcelId, m.spaceId]));
  const out = new Map();
  for (const p of parcels) {
    if (!RESIDENCE_UNIT_BY_CODE.has(p.parcelCode)) continue;
    out.set(p.parcelCode, { parcelId: p.parcelId, status: p.status, ownerName: p.ownerName, price: p.price, spaceId: spaceOf.get(p.parcelId) || p.spaceId || null });
  }
  return out;
}
// 세대 공간(spaceId)의 집주인 이름 (residenceStates 결과에서) — 모르면 null
export function spaceOwnerName(states, spaceId) {
  if (!spaceId) return null;
  for (const st of states.values()) if (st.spaceId === spaceId) return st.ownerName || null;
  return null;
}
// 문 앞 안내 글: 내 집 · 남의 집 · 분양 중 (가격) · 모름
export function unitDoorLabel(unit, st) {
  if (st?.status === 'MINE') return `${unit.no}호 · 내 집 들어가기`;
  if (st?.status === 'SOLD') return `${unit.no}호 · ${st.ownerName}님의 집 구경하기`;
  if (st?.status === 'AVAILABLE') return `${unit.no}호 · 분양 중 ${st.price.toLocaleString()}냥`;
  return `${unit.no}호 · 분양 안내`;
}

const buildingHeight = (t) => (BASE + t.floors * t.floorHeight) * RESIDENCE_SCALE;

export function buildResidences(world) {
  let houseIndex = 0;
  const out = [];
  let states = new Map();
  for (const b of RESIDENCES) {
    const t = residenceType(b), { group, lamp } = residenceModel(b, b.type === 'house' ? houseIndex++ : 0);
    group.name = `residence-${b.code}`;
    group.position.set(b.x, world.groundY?.(b.x, b.z) || 0, b.z);
    group.rotation.y = b.rotY;
    world.scene.add(group);
    const r = residenceBounds(b);
    world.addCollider({ type: 'r', x0: r.x0, x1: r.x1, z0: r.z0, z1: r.z1 });
    // 출입구 등: 실물(등 구슬) 자리에서만 노을 빛 (glowSpots.js)
    const lp = residencePoint(b, lamp[0], lamp[2]);
    world.glowSpots.push([lp.x, lamp[1], lp.z, 1.6, LAMP_LIT, [lp.x, lp.z]]);
    // 문 E 자리는 현관에 바짝 (단지 길 건너 마주 보는 건물 문과 겹치지 않게 · 반경도 조금 작게)
    const door = residenceDoor(b, 0.5), units = residenceUnits(b), height = buildingHeight(t);
    // 문 앞 E: 주택은 바로 집 안, 아파트·오피스텔은 1층 로비 (engine.enterResidence) · 나오면 ret(출입구 앞)으로
    const back = residenceDoor(b, 1.5);
    world.interactables.push({ x: door.x, z: door.z, r: 1.2, label: `${b.name} 들어가기`, kind: 'residence', code: b.code, ret: [back.x, back.z], retYaw: b.rotY, units: units.length }); // retYaw: 나오면 건물 반대쪽(길 쪽)을 봄
    world.landmarkPins?.push({ id: `residence-${b.code}`, name: b.name, x: door.x, z: door.z, a: { x: b.x, z: b.z, y: height + 1, hw: (r.x1 - r.x0) / 2, hd: (r.z1 - r.z0) / 2 } });
    out.push({ b, group, door: world.interactables.at(-1), units, pin: world.landmarkPins?.at(-1) });
  }
  // 층이 늘어난 건물: 겉모습을 새 층 수로 다시 그림 (자리 · 충돌 · 출입구는 그대로) · 지도 핀 높이 · 세대 수도
  const regrow = (e) => {
    const { group } = residenceModel(e.b);
    group.name = e.group.name; group.position.copy(e.group.position); group.rotation.copy(e.group.rotation);
    world.scene.remove(e.group); world.scene.add(group);
    e.group = group; e.units = residenceUnits(e.b); e.door.units = e.units.length;
    if (e.pin?.a) e.pin.a.y = buildingHeight(residenceType(e.b)) + 1;
  };
  return {
    entries: out,
    state: (code) => states.get(code) || null,
    // 세대 공간(spaceId)의 집주인 이름 — 주민 목록 위치 ('ㅇㅇㅇ의 집') · 모르면 null
    ownerOfSpace: (spaceId) => spaceOwnerName(states, spaceId),
    // 서버 상태가 바뀌면 (로그인·구매·판매) 주택 문 앞 안내 글도 바꿈
    update(parcels, mine) {
      for (const code of setResidenceFloors(parcels)) { const e = out.find((x) => x.b.code === code); if (e) regrow(e); }
      states = residenceStates(parcels, mine);
      for (const e of out) if (e.units.length === 1) {
        const st = states.get(e.units[0].parcelCode);
        e.door.label = st?.status === 'MINE' ? `${e.b.name} · 내 집 들어가기` : st?.status === 'SOLD' ? `${e.b.name} · ${st.ownerName}님의 집 구경하기`
          : st?.status === 'AVAILABLE' ? `${e.b.name} · 분양 중 ${st.price.toLocaleString()}냥` : `${e.b.name} 들어가기`;
      }
    },
  };
}
