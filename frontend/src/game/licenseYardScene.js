// 도봉운전면허시험장 장내기능시험 코스 모양 (코스 · 칸은 licenseYard.js)
//  잔디 화단 위에 한 바퀴 이어진 아스팔트 코스 (흰 가장자리 선 · 노란 가운데 점선 · 노랑/검정 둥근 연석)
//  출발 → 일시정지(평지 정지선 · 역삼각 표지판) → 신호 교차로(신호등 · 횡단보도 · 좌회전 화살표 · 입구) → 직각주차 T자 칸 → S자 → 가속(20 표지판) → 종료
//  바닥 진행 화살표 · 구간 이름판 · 고깔 · 검사원 부스 · 깃발 · 화단 꽃과 작은 나무
//  1102: 서쪽 직선 갈림길 (넓어지는 길 · 가운데 섬) · 횡단보도 두 곳 (북쪽 직선 · 어린이 보호구역) — 무작위 사건 자리 (licenseTest.js)
//  코스는 모두 평지 (1102: 경사로 없앰) · 코스 위는 차도 속도 (map.surfaceAt 을 감쌈)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Merger, vcMat, treeGeometry } from './city.js';
import { toonMat } from './toon.js';
import { signTexture, canvasTexture, FONT } from './textures.js';
import { COURSE, ROAD_W, S_W, STOP_SIGN, CROSS, PARKING, LINES, SPEED_LIMIT_KMH, ISLAND, CROSSWALKS, onCourse, courseNearest, pointWidth } from './licenseYard.js';
import { onPaved } from './licenseHill.js';
import { buildLicenseExaminer } from './licenseExaminer.js';
import { licenseCurbTiles, curbTilePositions } from './licenseCurbTiles.js';

const ASPHALT = '#4f5459', ASPHALT_DK = '#43474c', LINE = '#f4f2ea', YEL = '#ffd23f', CURB_DK = '#2a2c31', CONE = '#f28c28', POLE = '#3a3f46';
const Y0 = 0.035; // 아스팔트 높이 (잔디 위로 살짝)

export function buildLicenseYard(world) {
  const map = world.map;
  if (!map.licenseYard) return;
  buildLicenseExaminer(world); // 출발선 옆 시험관 (licenseExaminer.js)
  // 코스 위 차도 속도
  const surf0 = map.surfaceAt.bind(map);
  map.surfaceAt = (x, z) => (onCourse(x, z) ? 'road' : surf0(x, z));

  const M = new Merger(), F = new Merger({ round: false }), I = new THREE.Matrix4();
  const N = COURSE.length;
  // 점 i 의 진행 방향 · 왼쪽(화면 반시계 쪽) 법선
  const dir = (i) => { const a = COURSE[Math.max(0, i - 1)], b = COURSE[Math.min(N - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  // 띠: 가운데 선에서 off 만큼 옆 · 폭 w · 높이 y · keep(i) 인 점만 이음
  const ribbon = (off, w, y, color, keep = () => true, into = F) => {
    const pos = [];
    for (let i = 1; i < N; i++) {
      if (!keep(i - 1) || !keep(i)) continue;
      const q = [i - 1, i].map((j) => { const [x, z, , tag] = COURSE[j], [dx, dz] = dir(j), o = typeof off === 'function' ? off(tag, j) : off, ww = typeof w === 'function' ? w(tag, j) : w, lx = dz, lz = -dx, cx = x + lx * o, cz = z + lz * o;
        return [[cx + lx * ww / 2, cz + lz * ww / 2], [cx - lx * ww / 2, cz - lz * ww / 2]].map(([px, pz]) => [px, y, pz]); });
      const [[a, b], [c, d]] = q;
      pos.push(...a, ...c, ...b, ...b, ...c, ...d);
    }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
    // 위를 보게 (감긴 방향이 아래면 뒤집음)
    if (g.attributes.normal.getY(0) < 0) { const p = g.attributes.position; for (let k = 0; k < p.count; k += 3) { const t = [p.getX(k + 1), p.getY(k + 1), p.getZ(k + 1)]; p.setXYZ(k + 1, p.getX(k + 2), p.getY(k + 2), p.getZ(k + 2)); p.setXYZ(k + 2, ...t); } g.computeVertexNormals(); }
    into.add(g, color, I);
  };
  // 교차로 · 입구 · 주차 칸 둘레에서는 연석 · 가장자리 선을 끊음
  const inCross = (x, z) => x > CROSS.x - ROAD_W / 2 - 1.4 && x < CROSS.x + ROAD_W / 2 + 0.3 && z > CROSS.z - ROAD_W / 2 - 0.3 && z < CROSS.z + ROAD_W / 2 + 1.0;
  const sideGap = (i, side) => {
    const [x, z, , tag] = COURSE[i], [dx, dz] = dir(i), w = pointWidth(i) / 2, px = x + dz * side * w, pz = z - dx * side * w;
    if (inCross(px, pz)) return true;
    if (tag === 'park' && side < 0 && pz < PARKING.zs[0] + PARKING.w / 2 + 0.05 && pz > PARKING.zs[2] - PARKING.w / 2 - 0.05) return true; // 주차 칸 입구 (길 서쪽)
    return false;
  };

  // 1) 아스팔트 · 흰 가장자리 선 · 노란 가운데 점선
  ribbon(0, (tag, j) => pointWidth(j) + 0.02, Y0, ASPHALT);
  for (const side of [-1, 1]) ribbon((tag, j) => side * (pointWidth(j) / 2 - 0.12), 0.08, Y0 + 0.008, LINE, (i) => !sideGap(i, side));
  ribbon(0, 0.07, Y0 + 0.009, YEL, (i) => Math.floor(COURSE[i][2] / 0.45) % 2 === 0 && !inCross(COURSE[i][0], COURSE[i][1]) && COURSE[i][3] !== 'fork');
  // 교차로 상자 · 입구 · 주차 칸 바닥
  const flatBox = (x0, x1, z0, z1, c, y = Y0) => F.box(x1 - x0, 0.02, z1 - z0, c, (x0 + x1) / 2, y - 0.008, (z0 + z1) / 2);
  flatBox(CROSS.x - ROAD_W / 2 - 1.2, CROSS.entryX, CROSS.z - ROAD_W / 2, CROSS.z + ROAD_W / 2, ASPHALT);
  flatBox(CROSS.x - ROAD_W / 2, CROSS.x + ROAD_W / 2, CROSS.z - ROAD_W / 2, CROSS.z + ROAD_W / 2 + 1.2, ASPHALT);
  for (const s of [-1, 1]) F.box(CROSS.entryX - CROSS.x - ROAD_W / 2 - 0.3, 0.012, 0.08, LINE, (CROSS.x + ROAD_W / 2 + 0.3 + CROSS.entryX) / 2, Y0 + 0.01, CROSS.z + s * (ROAD_W / 2 - 0.12));
  for (const z of PARKING.zs) {
    flatBox(PARKING.x0, PARKING.roadX - ROAD_W / 2 + 0.05, z - PARKING.w / 2, z + PARKING.w / 2, ASPHALT_DK);
    for (const s of [-1, 1]) F.box(PARKING.x1 - PARKING.x0 + 0.05, 0.012, 0.08, LINE, (PARKING.x0 + PARKING.x1) / 2, Y0 + 0.01, z + s * (PARKING.w / 2 - 0.04));
    F.box(0.08, 0.012, PARKING.w, LINE, PARKING.x0 + 0.04, Y0 + 0.01, z);
  }

  // 2) 실제 바깥쪽 길이를 따라 이어지는 연석 — 굽이에서도 타일이 벌어지거나 서로 겹치지 않는다.
  const curbPositions = [[], []];
  for (const side of [-1, 1]) {
    for (const { index, corners } of licenseCurbTiles(COURSE, { side, widthAt: pointWidth, skip: sideGap })) {
      curbPositions[index % 2].push(...curbTilePositions(corners));
    }
  }
  curbPositions.forEach((positions, i) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.computeVertexNormals();
    M.add(geometry, i ? CURB_DK : YEL, I);
  });
  for (const s of [-1, 1]) for (let x = CROSS.x + ROAD_W / 2 + 0.4, j = 0; x < CROSS.entryX - 0.6; x += 0.45, j++) M.box(0.45, 0.08, 0.18, j % 2 ? CURB_DK : YEL, x, 0.04, CROSS.z + s * (ROAD_W / 2 + 0.1));
  for (const z of PARKING.zs) M.box(0.18, 0.08, PARKING.w, j2(z) ? CURB_DK : YEL, PARKING.x0 - 0.1, 0.04, z);

  // 3) 일시정지: 역삼각 표지판 (아래 6) · 정지선 앞 바닥 "정지" 글씨 (addTexts)

  // 4) 정지선 · 횡단보도 · 화살표
  const stopLine = (x, z, alongX, w = ROAD_W - 0.2, t = 0.14, c = LINE) => F.box(alongX ? t : w, 0.012, alongX ? w : t, c, x, Y0 + 0.012, z);
  stopLine(LINES.start.x, LINES.start.z, false, ROAD_W - 0.2, 0.2);
  stopLine(STOP_SIGN.x, STOP_SIGN.z, false, ROAD_W - 0.2, 0.2);
  stopLine(LINES.finish.x, LINES.finish.z, true, ROAD_W - 0.2, 0.2);
  stopLine(CROSS.x, CROSS.z + ROAD_W / 2 + 1.35, false);                       // 교차로 남쪽 정지선
  for (let k = 0; k < 5; k++) F.box(0.22, 0.012, 0.6, LINE, CROSS.x - 0.8 + k * 0.4, Y0 + 0.012, CROSS.z + ROAD_W / 2 + 0.75); // 남쪽 횡단보도
  for (let k = 0; k < 5; k++) F.box(0.6, 0.012, 0.22, LINE, CROSS.x + ROAD_W / 2 + 0.65, Y0 + 0.012, CROSS.z - 0.8 + k * 0.4);  // 동쪽 (입구) 횡단보도
  // 횡단보도 (북쪽 직선 · 어린이 보호구역): 길을 가로지르는 흰 줄 · 다가오는 쪽 정지선
  for (const cw of Object.values(CROSSWALKS)) {
    for (let k = 0; k < 5; k++) F.box(0.6, 0.012, 0.22, LINE, cw.x, Y0 + 0.012, cw.z - 0.8 + k * 0.4);
    stopLine(cw.x - cw.dir * 0.75, cw.z, true);
  }
  // 갈림길 가운데 섬: 낮은 연석 상자 + 잔디 + 양 끝 노란 방향 표시
  {
    const { x, z0, z1, hw } = ISLAND, L = z1 - z0, zc = (z0 + z1) / 2;
    M.box(hw * 2, 0.12, L, '#d9d4c7', x, 0.06, zc);
    M.box(hw * 2 - 0.1, 0.03, L - 0.1, '#6fb35a', x, 0.135, zc);
    for (const z of [z0, z1]) M.box(hw * 2 + 0.02, 0.13, 0.12, YEL, x, 0.065, z);
  }
  for (const [x, z] of LINES.accel.map((ax) => [ax, LINES.finish.z])) F.box(0.12, 0.012, ROAD_W - 0.2, YEL, x, Y0 + 0.012, z); // 가속 구간 시작 · 끝
  // 화살표 (바닥 흰 글씨): 진행 방향 a(라디안 · 0 = +z) · 좌회전은 꺾인 화살표
  const arrow = (x, z, a, turn = 0) => {
    const y = Y0 + 0.012, fx = Math.sin(a), fz = Math.cos(a);
    F.box(0.13, 0.012, turn ? 0.5 : 0.8, LINE, x - fx * (turn ? 0.25 : 0.1), y, z - fz * (turn ? 0.25 : 0.1), a);
    let hx = x + fx * 0.3, hz = z + fz * 0.3, ha = a;
    if (turn) { const la = a + turn * Math.PI / 2; F.box(0.13, 0.012, 0.45, LINE, x + Math.sin(la) * 0.16, y, z + Math.cos(la) * 0.16, la); hx = x + Math.sin(la) * 0.42; hz = z + Math.cos(la) * 0.42; ha = la; }
    for (const s of [-1, 1]) { const b = ha + Math.PI + s * 0.6; F.box(0.13, 0.012, 0.42, LINE, hx + Math.sin(b) * 0.17, y, hz + Math.cos(b) * 0.17, b); }
  };
  for (let s0 = 3, i = 0; i < N; i++) {
    const [x, z, s, tag] = COURSE[i];
    if (s < s0) continue;
    s0 = s + 6.5;
    if (inCross(x, z) || Math.abs(x - STOP_SIGN.x) < 0.5 && Math.abs(z - STOP_SIGN.z) < 2.5 || tag === 'fork' || Object.values(CROSSWALKS).some((c) => Math.hypot(x - c.x, z - c.z) < 1.6) || tag === 's' && Math.abs(courseNearest(x, z).d) > 0.01) continue;
    const [dx, dz] = dir(i); arrow(x, z, Math.atan2(dx, dz));
  }
  arrow(CROSS.x, CROSS.z + ROAD_W / 2 + 2.3, Math.PI, 1); // 교차로 앞 좌회전 (북쪽으로 오다 서쪽으로)

  // 5) 신호등 (교차로 남동쪽 모서리 · 남쪽을 봄) · 좌회전 초록 화살표 칸
  const col = (x, z, r) => world.addCollider?.({ type: 'c', x, z, r });
  {
    const x = CROSS.x + ROAD_W / 2 + 0.45, z = CROSS.z + ROAD_W / 2 + 1.35;
    M.cyl(0.06, 0.07, 1.9, POLE, x, 0.95, z, 8);
    M.box(1.0, 0.08, 0.08, POLE, x - 0.45, 1.85, z);
    M.box(0.82, 0.26, 0.2, '#22262b', x - 0.75, 1.85, z);
    for (const [k, c] of [[-1.5, '#e8413a'], [-0.5, '#ffd23f'], [0.5, '#5fc04a'], [1.5, '#5fc04a']]) M.sphere(0.075, c, x - 0.75 + k * 0.18, 1.85, z + 0.11, 1, 1, 0.5);
    col(x, z, 0.12);
  }
  // 6) 표지판: 구간 이름판 · 원형 속도 제한 "20"
  const signs = [];
  const board = (text, x, z, ry, bg = '#2f7fd8', fg = '#ffffff') => {
    M.cyl(0.04, 0.05, 1.0, '#6b7178', x, 0.5, z, 6); col(x, z, 0.08);
    signs.push({ text, x, y: 1.05, z, ry, bg, fg, w: 0.95, h: 0.38 });
  };
  board('출발', LINES.start.x + ROAD_W / 2 + 0.7, LINES.start.z + 0.4, Math.PI / 2 + 0.4);
  { // 일시정지: 정지선 오른쪽(동쪽) 역삼각 빨간 표지판 (남쪽에서 오는 차를 봄)
    const x = STOP_SIGN.x + ROAD_W / 2 + 0.55, z = STOP_SIGN.z + 0.3;
    M.cyl(0.04, 0.05, 1.1, '#6b7178', x, 0.55, z, 6); col(x, z, 0.08);
    signs.push({ tri: true, text: '정지', sub: 'STOP', x, y: 1.25, z, ry: 0.35 });
  }
  board('교차로', CROSS.x - ROAD_W / 2 - 0.7, CROSS.z + ROAD_W / 2 + 2.2, -Math.PI / 2 + 0.4);
  board('직각주차', PARKING.roadX + ROAD_W / 2 + 0.7, PARKING.zs[0] + 1.0, Math.PI / 2 + 0.4);
  board('S자', 35.4, -121.2, Math.PI / 4);
  board('갈림길', ISLAND.x + ROAD_W / 2 + 1.0, ISLAND.z0 - 1.4, Math.PI - 0.5, '#3faa4f');
  board('횡단보도', CROSSWALKS.north.x + 1.2, CROSSWALKS.north.z + ROAD_W / 2 + 0.7, Math.PI / 2 - 0.4);
  board('속도 제한', LINES.accel[0] - 0.2, LINES.finish.z - ROAD_W / 2 - 0.7, Math.PI + 0.4);
  board('종료', LINES.finish.x + 0.3, LINES.finish.z - ROAD_W / 2 - 0.7, Math.PI - 0.3, '#e8413a');
  { // 속도 제한 20: 가속 구간 옆 (서쪽에서 오는 차를 봄)
    const x = (LINES.accel[0] + LINES.accel[1]) / 2, z = LINES.finish.z - ROAD_W / 2 - 0.65;
    M.cyl(0.04, 0.05, 1.1, '#6b7178', x, 0.55, z, 6); col(x, z, 0.08);
    signs.push({ round: true, text: String(SPEED_LIMIT_KMH), x, y: 1.25, z, ry: -Math.PI / 2 + 0.5 });
  }

  // 7) 검사원 부스 (가운데 화단 · 코스가 내려다보이게 계단 위 작은 방) · 깃발 · 고깔
  {
    const bx = 40.2, bz = -104.5;
    M.box(2.0, 0.5, 1.6, '#e8e4dc', bx, 0.25, bz);
    M.box(1.6, 1.0, 1.3, '#f4efe2', bx, 1.0, bz);
    M.box(1.62, 0.36, 1.32, '#bfe6f7', bx, 1.12, bz);               // 둘레 유리창 띠
    M.box(1.9, 0.14, 1.6, '#2f7fd8', bx, 1.57, bz);                 // 지붕
    for (let k = 0; k < 3; k++) M.box(0.5, 0.1, 0.3, '#cfc8bb', bx + 1.25, 0.08 + k * 0.14, bz + 0.45 - k * 0.3); // 계단
    col(bx, bz, 1.0);
    signs.push({ text: '검사원 부스', x: bx, y: 1.85, z: bz + 0.81, ry: 0, bg: '#ffffff', fg: '#1f4f9a', w: 1.3, h: 0.3 });
  }
  const flag = (x, z, c) => { M.cyl(0.03, 0.035, 1.5, '#d8d4cc', x, 0.75, z, 6); M.box(0.04, 0.32, 0.5, c, x, 1.32, z + 0.25); col(x, z, 0.06); };
  flag(LINES.start.x + ROAD_W / 2 + 0.6, LINES.start.z + 1.4, '#5fc04a');
  flag(LINES.finish.x + 0.9, LINES.finish.z + ROAD_W / 2 + 0.55, '#e8413a');
  flag(38.8, -103.6, '#2f7fd8'); flag(41.6, -103.6, '#ffd23f');
  const cone = (x, z) => { M.cyl(0.02, 0.13, 0.3, CONE, x, 0.15, z, 8); M.box(0.22, 0.03, 0.22, CONE, x, 0.02, z); M.cyl(0.075, 0.1, 0.06, '#ffffff', x, 0.16, z, 8); };
  for (let i = 0; i < N; i += 7) { // S자 바깥쪽 고깔
    const [x, z, , tag] = COURSE[i];
    if (tag !== 's') continue;
    const [dx, dz] = dir(i);
    for (const side of [-1, 1]) { const o = side * (S_W / 2 + 0.45), px = x + dz * o, pz = z - dx * o; if (courseNearest(px, pz).d > S_W / 2 + 0.3) cone(px, pz); }
  }
  for (const z of [PARKING.zs[0] + PARKING.w / 2 + 0.35, PARKING.zs[2] - PARKING.w / 2 - 0.35]) cone(PARKING.x0 + 0.3, z);
  cone(CROSS.x - ROAD_W / 2 - 0.5, CROSS.z + ROAD_W / 2 + 0.6);
  cone(ISLAND.x, ISLAND.z0 - 0.25);

  // 8) 화단: 꽃 · 작은 나무 (코스에서 떨어진 잔디에만)
  const yard = map.licenseYard, inYard = (x, z) => { const [tx, tz] = map.t(x, z); return map.inb(tx, tz) && yard[map.i(tx, tz)] === 1 && !map.plateau?.[map.i(tx, tz)]; }; // 창포원 고지대 칸은 빼고 (licenseHill.js)
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const clear = (x, z, m) => inYard(x, z) && !onCourse(x, z) && courseNearest(x, z).d > ROAD_W / 2 + m && !inCross(x, z) && Math.hypot(x - 40.2, z + 104.5) > 2 && !(x > PARKING.x0 - 0.6 && x < PARKING.roadX && z < PARKING.zs[0] + 1.3 && z > PARKING.zs[2] - 1.3);
  const PETALS = ['#ff8fa3', '#ffd166', '#ffffff', '#c3a6ff', '#ff9f43'];
  for (let k = 0; k < 520; k++) {
    const x = 29.3 + rnd() * 23, z = -127.3 + rnd() * 36;
    if (!clear(x, z, 0.45)) continue;
    const c = PETALS[(rnd() * PETALS.length) | 0];
    if (onPaved(x, z)) continue; // 시험장 앞마당 보도블록 위는 비움 (licenseHill.js · 색을 뽑은 뒤라 뒤 꽃 배치는 그대로)
    M.cyl(0.015, 0.015, 0.16, '#4c9a3a', x, 0.08, z, 4);
    for (let p = 0; p < 4; p++) { const a = (p / 4) * Math.PI * 2; M.sphere(0.045, c, x + Math.cos(a) * 0.05, 0.17, z + Math.sin(a) * 0.05); }
    M.sphere(0.035, '#ffd23f', x, 0.18, z);
  }
  const trees = [];
  for (let k = 0; k < 400 && trees.length < 16; k++) {
    const x = 29.5 + rnd() * 22.5, z = -127 + rnd() * 35.5;
    if (!clear(x, z, 1.4) || trees.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 3)) continue;
    trees.push([x, z]);
  }
  if (trees.length) {
    const tg = treeGeometry('round'), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const parts = trees.map(([x, z], i) => tg.clone().applyMatrix4(m4.compose(new THREE.Vector3(x, 0, z), q.setFromEuler(e.set(0, i * 1.7, 0)), new THREE.Vector3().setScalar(0.24 + (i % 3) * 0.03))));
    const mesh = new THREE.Mesh(mergeGeometries(parts), vcMat()); mesh.castShadow = true; mesh.receiveShadow = true; world.scene.add(mesh);
    for (const [x, z] of trees) col(x, z, 0.12);
  }

  for (const [mesh, sh] of [[M.build(vcMat()), true], [F.build(vcMat()), false]]) { mesh.castShadow = sh; mesh.receiveShadow = true; world.scene.add(mesh); }
  if (typeof document !== 'undefined') addTexts(world, signs);
}
const j2 = (z) => Math.round(z * 2) % 2 !== 0;

// 표지판 글씨판 · 바닥 글씨 ("출발" · "종료") — 굵고 둥근 글씨 (Jua)
function addTexts(world, signs) {
  const group = new THREE.Group();
  for (const s of signs) {
    if (s.tri) { // 역삼각 일시정지 표지판 (빨간 테 · 흰 바탕 · 빨간 글씨)
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
      const tri = (m) => { g.beginPath(); g.moveTo(4 + m, 8 + m * 0.6); g.lineTo(124 - m, 8 + m * 0.6); g.lineTo(64, 122 - m * 1.2); g.closePath(); g.fill(); };
      g.fillStyle = '#e8413a'; tri(0); g.fillStyle = '#ffffff'; tri(14);
      g.fillStyle = '#e8413a'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `34px ${FONT}`; g.fillText(s.text, 64, 46); g.font = `18px ${FONT}`; g.fillText(s.sub, 64, 72);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.7), toonMat({ map: canvasTexture(c), transparent: true, side: THREE.DoubleSide }));
      m.position.set(s.x, s.y, s.z); m.rotation.y = s.ry; group.add(m);
      continue;
    }
    if (s.round) {
      const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
      g.fillStyle = '#e8413a'; g.beginPath(); g.arc(64, 64, 62, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(64, 64, 48, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#1f2226'; g.font = `60px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.text, 64, 68);
      const m = new THREE.Mesh(new THREE.CircleGeometry(0.32, 24), toonMat({ map: canvasTexture(c), transparent: true }));
      m.position.set(s.x, s.y, s.z); m.rotation.y = s.ry; group.add(m);
      const back = new THREE.Mesh(new THREE.CircleGeometry(0.32, 24), toonMat('#b9bcc2')); back.position.copy(m.position); back.rotation.y = s.ry + Math.PI; group.add(back);
      continue;
    }
    const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, 0.05), toonMat({ map: signTexture(s.text, { w: Math.round(s.w * 100), h: Math.round(s.h * 100), size: Math.round(s.h * 52), bg: s.bg, fg: s.fg }) }));
    m.position.set(s.x, s.y, s.z); m.rotation.y = s.ry; group.add(m);
  }
  // 바닥 글씨: 차가 오는 쪽에서 읽힘 (출발 = 북쪽으로 가는 차 · 종료 = 동쪽으로 가는 차)
  const floor = (text, x, z, a) => {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.font = `96px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 70);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), toonMat({ map: canvasTexture(c), transparent: true, depthWrite: false }));
    m.rotation.set(-Math.PI / 2, 0, a); m.position.set(x, Y0 + 0.02, z); m.renderOrder = 2; group.add(m);
  };
  floor('출발', LINES.start.x, LINES.start.z + 0.75, 0);
  floor('정지', STOP_SIGN.x, STOP_SIGN.z + 0.9, 0);
  floor('종료', LINES.finish.x - 0.85, LINES.finish.z, Math.PI / 2);
  world.scene.add(group);
}
