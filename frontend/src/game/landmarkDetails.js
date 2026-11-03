// ============================================================
//  랜드마크 디테일 모양 (landmarks.js 의 빌더가 부름) — 실제 모양·특징을 살리되 동글서울 그림체(파스텔 · 둥근 상자)로
//  모양만 그림: 충돌체·출입구·미니게임·안내판은 landmarks.js 빌더에 그대로 둠 (부지 크기·문 자리 바뀌지 않음)
//  좌표는 랜드마크 가운데 기준(배율 전) · M = Merger(정점색 한 덩어리) · add = 따로 그리는 메시(글씨판·빛)
//  창문: 연한 하늘색 얇은 판(isWindowPane)은 창틀·밤 불빛이 자동으로 붙음
// ============================================================
import * as THREE from 'three';
import { basic, rbox, toonMat, U } from './toon.js';
import { gardenShapes } from './roseGarden.js';
import { signTexture } from './textures.js';
import { ddpClear, DDP_ROSE_BEDS } from './ddpBuilding.js';
import { createWavingFlagGeometry } from './wavingFlag.js';

const WIN = '#b9e2f5';
// 글씨판 (판 크기 w×h · 글씨 크기는 판 높이에 맞춤)
function board(add, text, w, h, x, y, z, { ry = 0, bg = '#ffffff', fg = '#3a3e45' } = {}) {
  const pw = 256, ph = Math.max(24, Math.round((pw * h) / w));
  const m = new THREE.Mesh(rbox(w, h, 0.05), toonMat({ map: signTexture(text, { w: pw, h: ph, size: Math.round(ph * 0.58), bg, fg }) }));
  m.position.set(x, y, z); m.rotation.y = ry; add(m);
  return m;
}
// 한 면에 창 줄 (가로로 n 개 · 면 앞 z 또는 옆 x) — axis 'z': x 방향으로 늘어놓고 z=at 면, 'x': z 방향으로 늘어놓고 x=at 면
function windowRow(M, axis, at, from, to, n, y, h = 0.5, w = 0.42) {
  for (let i = 0; i < n; i++) {
    const c = from + ((to - from) * (i + 0.5)) / n;
    if (axis === 'z') M.box(w, h, 0.06, WIN, c, y, at); else M.box(0.06, h, w, WIN, at, y, c);
  }
}
const cone = (r, h, seg = 10) => new THREE.ConeGeometry(r, h, seg).toNonIndexed();
// 두 점을 잇는 각진 기둥 (Merger.box 를 그 방향으로 돌림)
const UP = new THREE.Vector3(0, 1, 0), _bd = new THREE.Vector3(), _bq = new THREE.Quaternion(), _be = new THREE.Euler();
function beam(M, p0, p1, w, color) {
  _bd.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]); const L = _bd.length();
  _bq.setFromUnitVectors(UP, _bd.normalize()); _be.setFromQuaternion(_bq, 'XYZ');
  M.box(w, L, w, color, (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2, _be.y, _be.x, _be.z);
}

// ── 롯데월드타워: 롯데월드몰 받침 + 붓끝처럼 가늘어지는 몸통 · 면 가운데 세로 이음선 · 꼭대기 열린 왕관(다이아그리드) ──
export function lotteTower({ M, add }) {
  // 받침: 롯데월드몰 (계단식 옥상 정원 · 유리 띠 · 남쪽 입구 차양 + 이름)
  M.box(4.2, 0.4, 4.2, '#e9e4da', 0, 0.2, 0);
  M.box(3.9, 0.95, 3.9, '#dfe6ec', 0, 0.85, 0);
  for (const s of [-1, 1]) { windowRow(M, 'z', s * 1.96, -1.6, 1.6, 6, 0.85, 0.55, 0.42); windowRow(M, 'x', s * 1.96, -1.6, 1.6, 6, 0.85, 0.55, 0.42); }
  M.box(3.7, 0.1, 3.7, '#bfd59c', 0, 1.37, 0); // 옥상 정원
  for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5], [0, -1.6], [-1.6, 0]]) M.sphere(0.22, '#7cc35c', x, 1.6, z, 1, 0.85, 1);
  M.box(1.6, 0.08, 0.7, '#f4f1ea', 0, 1.0, 2.25); for (const x of [-0.7, 0.7]) M.box(0.06, 0.6, 0.06, '#c9d2da', x, 0.7, 2.5);
  board(add, 'LOTTE WORLD MALL', 1.7, 0.22, 0, 1.15, 1.98, { bg: '#f7f3ec', fg: '#b4363a' });
  // 몸통: 위로 갈수록 오목하게 가늘어지는 네모(모서리가 대각선) · 3층마다 옅은 띠
  const H = 28, n = 28, y0 = 1.42, r = (t) => 1.45 * (1 - 0.68 * Math.pow(t, 1.25));
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n, h = H / n;
    M.geom(new THREE.CylinderGeometry(r(t1), r(t0), h, 4).toNonIndexed(), i % 3 === 2 ? '#bccddb' : '#d3e1ec', 0, y0 + (i + 0.5) * h, 0, Math.PI / 4);
    // 면 가운데 세로 이음선 (네 면 · 면까지 거리 = 반지름 × cos45°)
    const ap = ((r(t0) + r(t1)) / 2) * Math.SQRT1_2 + 0.012, lean = Math.atan2((r(t0) - r(t1)) * Math.SQRT1_2, h);
    M.box(0.07, h * 1.02, 0.03, '#8ea6ba', 0, y0 + (i + 0.5) * h, ap, 0, lean, 0); M.box(0.07, h * 1.02, 0.03, '#8ea6ba', 0, y0 + (i + 0.5) * h, -ap, 0, -lean, 0);
    M.box(0.03, h * 1.02, 0.07, '#8ea6ba', ap, y0 + (i + 0.5) * h, 0, 0, 0, -lean); M.box(0.03, h * 1.02, 0.07, '#8ea6ba', -ap, y0 + (i + 0.5) * h, 0, 0, 0, lean);
  }
  // 꼭대기 왕관: 몸통 네 모서리가 그대로 가늘어지며 위로 열린 격자 (모서리 기둥 · 가로 고리 · 면마다 X 자 가새)
  const top = y0 + H, rt = r(1), CH = 3.4, corner = (k, y, rr) => { const a = Math.PI / 4 + (k * Math.PI) / 2; return [Math.cos(a) * rr, y, Math.sin(a) * rr]; };
  const rAt = (u) => rt * (1 - 0.45 * u), FR = '#eef4f8';
  for (let k = 0; k < 4; k++) beam(M, corner(k, top, rt), corner(k, top + CH, rAt(1)), 0.09, FR);
  for (const u of [0.5, 1]) for (let k = 0; k < 4; k++) beam(M, corner(k, top + CH * u, rAt(u)), corner((k + 1) % 4, top + CH * u, rAt(u)), 0.06, FR);
  for (const [u0, u1] of [[0, 0.5], [0.5, 1]]) for (let k = 0; k < 4; k++) {
    beam(M, corner(k, top + CH * u0, rAt(u0)), corner((k + 1) % 4, top + CH * u1, rAt(u1)), 0.04, FR);
    beam(M, corner((k + 1) % 4, top + CH * u0, rAt(u0)), corner(k, top + CH * u1, rAt(u1)), 0.04, FR);
  }
  M.cyl(0.03, 0.05, 1.0, FR, 0, top + CH + 0.5, 0, 6);
  // 모서리 불빛 줄 (몸통 모서리를 따라 마디마다 · 조명 영향 없이 밝아서 밤에 빛나 보임) + 꼭대기 경고등
  const glow = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), basic({ color: '#fff3cf' }), n * 4), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), dv = new THREE.Vector3();
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
    const p0 = corner(k, y0 + (i * H) / n, r(i / n) + 0.02), p1 = corner(k, y0 + ((i + 1) * H) / n, r((i + 1) / n) + 0.02);
    dv.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]); const L = dv.length(); q.setFromUnitVectors(UP, dv.normalize());
    m4.compose(new THREE.Vector3((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2), q, new THREE.Vector3(0.06, L, 0.06));
    glow.setMatrixAt(i * 4 + k, m4);
  }
  add(glow);
  const beacon = new THREE.Mesh(rbox(0.26, 0.26, 0.26), basic({ color: '#ff4a3a' }));
  beacon.position.set(0, top + CH + 1.1, 0); add(beacon);
}

// ── 롯데월드 어드벤처: 실내 놀이공원 (크림색 몸채 · 알록달록 띠 · 지붕 전체를 덮는 둥근 유리 돔 + 흰 갈비뼈) + 남쪽 정문 ──
//  (x, z) 가운데 · w 동서 폭 · d 남북 깊이 (배율 전) · 돔은 남북으로 길게
export function lotteAdventure({ M, add }, x, z, w, d) {
  const H = 1.25, R = w / 2 - 0.15;
  M.box(w, H, d, '#f6ecd9', x, H / 2, z);
  for (const [y, c] of [[0.35, '#ff8fb1'], [0.55, '#ffd23f'], [0.75, '#7cc7f0']]) { M.box(w + 0.04, 0.07, d + 0.04, c, x, y, z); }
  for (const sx of [-1, 1]) windowRow(M, 'x', x + sx * (w / 2 + 0.01), z - d / 2 + 0.3, z + d / 2 - 0.3, 6, 1.0, 0.3, 0.42);
  M.box(w + 0.1, 0.1, d + 0.1, '#e9dcc4', x, H + 0.05, z);
  // 유리 돔 (반원통 · 남북 축) + 흰 갈비뼈 + 양 끝 반원 벽
  const dome = new THREE.CylinderGeometry(R, R, d - 0.3, 20, 1, true, Math.PI / 2, Math.PI).toNonIndexed();
  M.geom(dome, '#bfe3f2', x, H + 0.1, z, 0, 1, 1, 0.62, Math.PI / 2);
  const cap = new THREE.CircleGeometry(R, 20, 0, Math.PI).toNonIndexed();
  for (const sz of [-1, 1]) M.geom(cap, '#d6eef7', x, H + 0.1, z + sz * (d - 0.3) / 2, sz < 0 ? Math.PI : 0, 1, 0.62, 1);
  for (let i = 0; i <= 6; i++) {
    const zz = z - (d - 0.3) / 2 + ((d - 0.3) * i) / 6;
    for (let k = 0; k < 10; k++) {
      const a0 = (k / 10) * Math.PI, a1 = ((k + 1) / 10) * Math.PI;
      beam(M, [x + Math.cos(a0) * R, H + 0.1 + Math.sin(a0) * R * 0.62, zz], [x + Math.cos(a1) * R, H + 0.1 + Math.sin(a1) * R * 0.62, zz], 0.07, '#ffffff');
    }
  }
  beam(M, [x, H + 0.1 + R * 0.62, z - (d - 0.3) / 2], [x, H + 0.1 + R * 0.62, z + (d - 0.3) / 2], 0.08, '#ffffff');
  // 돔 안 열기구 (유리 너머로 보임)
  for (const [bx, by, bz, c] of [[x - 0.4, H + 0.9, z - 0.6, '#ff6b6b'], [x + 0.45, H + 0.7, z + 0.7, '#ffd23f']]) { M.sphere(0.3, c, bx, by, bz, 1, 1.15, 1); M.box(0.18, 0.14, 0.18, '#a0703a', bx, by - 0.45, bz); }
  // 남쪽 정문: 성 모양 탑 둘 + 아치 + 이름판
  const gz = z + d / 2 + 0.05;
  for (const sx of [-1, 1]) { M.cyl(0.22, 0.24, 1.9, '#fbf6fb', x + sx * 0.75, 0.95, gz, 10); M.geom(cone(0.3, 0.6), sx < 0 ? '#ff9cbf' : '#5b8fe6', x + sx * 0.75, 2.2, gz); M.sphere(0.05, '#f2c94c', x + sx * 0.75, 2.53, gz); }
  M.box(1.3, 0.3, 0.3, '#fbf6fb', x, 1.55, gz); M.box(0.9, 0.95, 0.08, '#5a4a7a', x, 0.48, gz + 0.02);
  board(add, 'LOTTE WORLD', 1.5, 0.26, x, 1.85, gz + 0.17, { bg: '#ffe9f1', fg: '#d6336c' });
}

// ── 자이로드롭: 높은 기둥 + 둥근 의자 고리 (매직아일랜드) ──
export function gyroDrop(M, x, z, h = 6, y0 = 0.4) {
  M.cyl(0.13, 0.18, h, '#f4f1ea', x, y0 + h / 2, z, 10);
  for (let i = 1; i < 6; i++) M.cyl(0.15, 0.15, 0.05, i % 2 ? '#ff6b6b' : '#ffd23f', x, y0 + (h * i) / 6, z, 10);
  M.cyl(0.55, 0.55, 0.2, '#5b8fe6', x, y0 + h * 0.72, z, 16); // 위로 올라간 의자 고리
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; M.box(0.14, 0.18, 0.14, '#ffd23f', x + Math.cos(a) * 0.5, y0 + h * 0.72 - 0.17, z + Math.sin(a) * 0.5); }
  M.cyl(0.24, 0.16, 0.3, '#ff6b6b', x, y0 + h + 0.15, z, 10); M.sphere(0.08, '#ffffff', x, y0 + h + 0.38, z);
}

// ── 러버덕: 석촌호수에 떠 있던 커다란 노란 고무 오리 ──
export function rubberDuck(M, x, z, s = 1, ry = 0) {
  const c = Math.cos(ry), sn = Math.sin(ry), P = (lx, lz) => [x + lx * c * s + lz * sn * s, z - lx * sn * s + lz * c * s];
  const [bx, bz] = P(0, 0); M.sphere(1.0 * s, '#ffd83a', bx, 0.25 * s, bz, 1.25, 0.6, 1.0);
  const [hx, hz] = P(0, -0.55); M.sphere(0.62 * s, '#ffd83a', hx, 1.05 * s, hz);
  const [kx, kz] = P(0, -1.12); M.sphere(0.28 * s, '#ff8a1e', kx, 0.95 * s, kz, 1, 0.45, 1.1);
  for (const e of [-1, 1]) { const [ex, ez] = P(e * 0.3, -1.0); M.sphere(0.09 * s, '#1f1f1f', ex, 1.22 * s, ez); }
  const [tx, tz] = P(0, 0.95); M.sphere(0.35 * s, '#ffd83a', tx, 0.6 * s, tz, 1, 0.8, 1);
}

// ── 석촌호수 매직아일랜드: 하얀 성(뾰족 파란·분홍 지붕 · 금빛 꼭지 · 깃발) + 물 위 둥근 섬 + 풍선 묶음 ──
export function magicCastle({ M }) {
  const WALL = '#fbf6fb', TRIM = '#e7dcef', BLUE = '#5b8fe6', PINK = '#ff9cbf', GOLD = '#f2c94c';
  M.cyl(1, 1, 0.4, '#e8e2d6', 0, 0.2, 0, 20, 0.95, 2.0); // 섬
  M.cyl(1, 1, 0.06, '#9fd78a', 0, 0.43, 0, 20, 0.85, 1.85);
  // 본채 + 성가퀴
  M.box(1.0, 1.1, 1.0, WALL, 0, 1.0, 0);
  for (let i = 0; i < 4; i++) for (const s of [-1, 1]) { M.box(0.16, 0.16, 0.12, WALL, -0.38 + i * 0.25, 1.63, s * 0.46); M.box(0.12, 0.16, 0.16, WALL, s * 0.46, 1.63, -0.38 + i * 0.25); }
  M.box(0.36, 0.55, 0.06, '#5a4a7a', 0, 0.72, 0.51); M.cyl(0.18, 0.18, 0.06, '#5a4a7a', 0, 1.0, 0.51, 10, 1, 0.35); // 아치 문
  for (const x of [-0.3, 0.3]) M.box(0.12, 0.22, 0.05, '#7aa9e8', x, 1.15, 0.51);
  // 가운데 높은 탑
  M.cyl(0.32, 0.34, 1.6, WALL, 0, 2.2, 0, 12); M.cyl(0.36, 0.36, 0.1, TRIM, 0, 3.0, 0, 12);
  M.geom(cone(0.46, 1.4), BLUE, 0, 3.75, 0); M.sphere(0.07, GOLD, 0, 4.5, 0);
  for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2; M.box(0.08, 0.22, 0.04, '#7aa9e8', Math.sin(a) * 0.33, 2.4, Math.cos(a) * 0.33, a); }
  // 본채 모서리 작은 탑 4
  for (const [x, z, c] of [[-0.5, -0.5, PINK], [0.5, -0.5, BLUE], [-0.5, 0.5, BLUE], [0.5, 0.5, PINK]]) {
    M.cyl(0.17, 0.18, 1.5, WALL, x, 1.05, z, 10); M.geom(cone(0.24, 0.7), c, x, 2.15, z); M.sphere(0.045, GOLD, x, 2.53, z);
  }
  // 남북 바깥 탑 + 성벽
  for (const s of [-1, 1]) {
    M.cyl(0.25, 0.27, 1.4, WALL, 0.35 * s, 0.9, -1.25 * s, 10); M.geom(cone(0.33, 0.85), PINK, 0.35 * s, 2.02, -1.25 * s); M.sphere(0.05, GOLD, 0.35 * s, 2.47, -1.25 * s);
    M.box(0.16, 0.6, 0.62, WALL, 0.2 * s, 0.7, -0.82 * s);
    for (let i = 0; i < 3; i++) M.box(0.16, 0.12, 0.12, WALL, 0.2 * s, 1.06, -0.62 * s - i * 0.2 * s);
    // 깃발
    M.cyl(0.015, 0.015, 0.5, '#d8d8d8', 0.35 * s, 2.7, -1.25 * s, 4); M.box(0.02, 0.14, 0.24, s > 0 ? '#ff6b6b' : '#ffd23f', 0.35 * s, 2.86, -1.25 * s + 0.12);
  }
  M.cyl(0.015, 0.015, 0.6, '#d8d8d8', 0, 4.8, 0, 4); M.box(0.02, 0.16, 0.3, '#ff6b6b', 0, 4.98, 0.15);
  // 풍선 묶음 (섬 남쪽 가장자리)
  for (const [x, y, z, c] of [[0.55, 1.75, 1.55, '#ff6b6b'], [0.75, 1.85, 1.45, '#ffd23f'], [0.62, 2.0, 1.35, '#5bc0eb'], [0.85, 1.7, 1.65, '#9b5de5'], [0.45, 1.95, 1.7, '#7cc35c']]) {
    M.sphere(0.13, c, x, y, z, 1, 1.15, 1); M.box(0.01, y - 0.55, 0.01, '#ffffff', (x + 0.65) / 2, (y + 0.45) / 2, (z + 1.5) / 2);
  }
}

// ── DDP: 타원 서쪽 끝 북서쪽 · 동쪽 끝 남동쪽 두 자리의 LED 장미 정원 (장미공원과 같은 겹장미 모양 · 흰색 · 노을이 지면 빛남) + 바닥 LED 점 ──
//  줄기는 곧은 막대 대신 송이마다 다르게 휜 가는 관 (키 · 기울기 · 굽은 정도가 제각각) · 송이는 줄기 끝 방향을 따라 살짝 기울어 핌
const rnd = (i, k) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
export function ddpGarden({ M, add, world, l, s }) {
  // 장미밭 두 자리 (외피 가장자리에서 0.22 띄움 · 바깥 가장자리는 들쭉날쭉하게 솎아 타원 곡면을 따라 흐르게)
  //  부지 밖 잔디까지 나가는 자리라 흩어 심는 나무·덤불·벤치가 안 들어오게 비움
  const blooms = [], spots = [];
  let n = 0;
  for (const P of DDP_ROSE_BEDS) for (let x0 = P.x0, c = 0; x0 <= P.x1 + 1e-6; x0 += 0.19, c++) for (let z0 = P.z0; z0 <= P.z1 + 1e-6; z0 += 0.17, n++) {
    const x = x0 + (rnd(n, 1) - 0.5) * 0.08, z = z0 + (c % 2) * 0.085 + (rnd(n, 2) - 0.5) * 0.07;
    if (!ddpClear(x, z, 0.22 + rnd(n, 9) * 0.12) || z > P.z1 || x > P.x1) continue;
    const edge = Math.min(x - P.x0, P.x1 - x, z - P.z0, P.z1 - z); // 네모 끝은 둥글게 솎음
    if (edge < 0.35 && rnd(n, 10) > edge / 0.35) continue;
    spots.push([x, z]);
    if (n % 3 === 0) { const c2 = { x: l.x + x * s, z: l.z + z * s, r: 0.9 }; (world.viewClear ||= []).push(c2); (world.propClear ||= []).push(c2); }
    const h = 0.15 + rnd(n, 3) * 0.13, lean = rnd(n, 4) * Math.PI * 2, bend = 0.015 + rnd(n, 5) * 0.045, kink = (rnd(n, 6) - 0.5) * 0.05;
    const dx = Math.cos(lean), dz = Math.sin(lean);
    // 아래는 곧게 서다가 위로 갈수록 한쪽으로 휘고, 중간에 반대쪽으로 한 번 살짝 굽음 (불규칙한 곡률)
    const curve = new THREE.CatmullRomCurve3([0, 0.3, 0.6, 0.85, 1].map((t) => new THREE.Vector3(
      x + dx * bend * t * t - dz * kink * Math.sin(t * Math.PI), h * t, z + dz * bend * t * t + dx * kink * Math.sin(t * Math.PI))));
    const stem = new THREE.TubeGeometry(curve, 6, 0.007, 4, false);
    M.geom(stem, '#7fa874'); stem.dispose();
    blooms.push({ p: curve.getPoint(1), d: curve.getTangent(1), sc: 0.05 + rnd(n, 7) * 0.018, ry: rnd(n, 8) * 6.3 });
  }
  const mat = toonMat({ vertexColors: true, side: THREE.DoubleSide, emissive: '#fff4e2', emissiveIntensity: 0 });
  const roses = new THREE.InstancedMesh(gardenShapes().roseLite, mat, blooms.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), spin = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
  blooms.forEach((b, i) => {
    q.setFromUnitVectors(UP, b.d.clone().add(UP).normalize()).multiply(spin.setFromAxisAngle(UP, b.ry)); // 줄기 끝 방향 반쯤 따라 기울임
    roses.setMatrixAt(i, m4.compose(b.p, q, v.setScalar(b.sc))); roses.setColorAt(i, new THREE.Color('#ffffff'));
  });
  add(roses);
  // 밤: 송이가 스스로 빛나고 (노을 0.3 → 0.9 에서 켜짐) 정원 위로 은은한 빛 번짐
  world.landmarkTicks ||= [];
  world.landmarkTicks.push(() => { mat.emissiveIntensity = 1.1 * THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9); });
  for (const [x, z] of [[-3.9, -1.9], [-2.6, -2.4], [-4.1, -0.6], [3.0, -0.6], [3.9, 0.3]]) world.glowSpots?.push([l.x + x * s, 0.3 * s, l.z + z * s, 1.3, '#fff4e2', [l.x + x * s, l.z + z * s]]);
  // 바닥 LED 점: 서쪽 몸통을 두른 광장 바닥에 박힌 하늘빛 네모 (밤에 켜짐)
  const dots = [];
  for (let i = 0; i < 160 && dots.length < 46; i++) {
    const x = -4.15 + rnd(i, 11) * 5.0, z = -1.95 + rnd(i, 12) * 3.85;
    if (!ddpClear(x, z, 0.18) || spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 0.3)) continue;
    if (dots.some(([dx, dz]) => Math.hypot(dx - x, dz - z) < 0.42)) continue;
    dots.push([x, z]);
  }
  const dotMat = toonMat({ color: '#d7ecff', emissive: '#8fd0ff', emissiveIntensity: 0 });
  const dotMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.012, 0.1), dotMat, dots.length);
  dots.forEach(([x, z], i) => dotMesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0.006, z)));
  add(dotMesh);
  world.landmarkTicks.push(() => { dotMat.emissiveIntensity = 1.0 * THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9); });
}

// ── 코엑스 (부지 12×9칸 · 배율 1.5 → 모델 ±4 × ±3 · 북쪽이 봉은사 쪽 정문 광장)
//  가운데 낮고 긴 코엑스몰·전시장 (돌 벽 · 유리 띠 · 지붕 채광창 줄 · 별마당 아치 입구) · 북동쪽 무역센터(트레이드타워, 낮춤) + 남동쪽 아셈타워
//  북서쪽 인터컨티넨탈 호텔 · 정문 광장 강남스타일 말춤 손목 조형물
export function coexComplex({ M, add }) {
  // 코엑스몰·전시장
  M.box(5.2, 1.0, 3.4, '#e6e1d6', -1.1, 0.5, 0.95);
  M.box(5.3, 0.1, 3.5, '#cfc8ba', -1.1, 1.05, 0.95);
  M.box(5.22, 0.3, 0.04, '#9fc4dd', -1.1, 0.62, -0.77); // 북쪽 유리 띠
  M.box(5.22, 0.3, 0.04, '#9fc4dd', -1.1, 0.62, 2.67);
  for (let i = 0; i < 6; i++) M.box(0.06, 1.0, 0.05, '#cfc8ba', -3.5 + i * 0.95, 0.5, -0.79); // 정면 기둥 줄
  for (let i = 0; i < 4; i++) { M.box(0.55, 0.12, 3.0, '#bfe0f2', -3.0 + i * 1.3, 1.16, 0.95); M.box(0.6, 0.04, 3.05, '#8fb4cc', -3.0 + i * 1.3, 1.1, 0.95); } // 전시장 지붕 채광창 줄
  // 별마당 아치 입구 + 글씨
  M.geom(new THREE.TorusGeometry(0.5, 0.07, 6, 14, Math.PI).toNonIndexed(), '#f4f1ea', -1.4, 0.5, -0.8);
  M.box(0.92, 0.5, 0.05, '#5d7fa3', -1.4, 0.25, -0.78);
  board(add, 'COEX', 1.2, 0.3, 0.3, 0.84, -0.8, { bg: '#ffffff', fg: '#2a6fb2' });
  board(add, '별마당 도서관', 1.0, 0.2, -1.4, 1.2, -0.8, { bg: '#fff6dc', fg: '#8a5a2b' });
  // 무역센터 (북동쪽): 푸른 유리 몸통 + 세로 날개 + 비스듬히 깎인 꼭대기 + 안테나 · 예전보다 낮게
  const TX = 2.7, TZ = -1.6, TH = 6.2;
  M.box(1.4, TH, 1.4, '#8fb0c9', TX, TH / 2, TZ);
  for (let y = 0.8; y < TH; y += 0.8) M.box(1.44, 0.05, 1.44, '#6f8ea8', TX, y, TZ);
  for (const t of [-0.45, -0.15, 0.15, 0.45]) { M.box(0.05, TH, 0.05, '#e7eef4', TX + t, TH / 2, TZ + 0.72); M.box(0.05, TH, 0.05, '#e7eef4', TX + t, TH / 2, TZ - 0.72); M.box(0.05, TH, 0.05, '#e7eef4', TX + 0.72, TH / 2, TZ + t); M.box(0.05, TH, 0.05, '#e7eef4', TX - 0.72, TH / 2, TZ + t); }
  M.box(1.4, 0.7, 1.0, '#a9c2d6', TX, TH + 0.25, TZ + 0.2, 0, 0.45, 0); // 비스듬한 왕관
  M.cyl(0.03, 0.05, 0.9, '#e7eef4', TX, TH + 1.0, TZ, 6);
  board(add, 'KITA', 0.7, 0.18, TX, TH - 0.3, TZ - 0.73, { bg: '#2a4f73', fg: '#ffffff' });
  // 아셈타워 (남동쪽 · 조금 낮은 은빛 탑)
  M.box(1.2, 4.2, 1.2, '#c4d0db', 2.75, 2.1, 1.7);
  for (let y = 0.7; y < 4.2; y += 0.7) M.box(1.24, 0.04, 1.24, '#9aaab8', 2.75, y, 1.7);
  M.box(1.0, 0.3, 1.0, '#dde5ec', 2.75, 4.35, 1.7);
  // 인터컨티넨탈 호텔 (북서쪽 · 베이지 판상 건물)
  M.box(1.3, 3.0, 0.9, '#e7dcc6', -3.3, 1.5, -2.2);
  for (let y = 0.5; y < 3.0; y += 0.5) M.box(1.32, 0.12, 0.92, '#a8c6db', -3.3, y + 0.15, -2.2);
  M.box(1.4, 0.15, 1.0, '#cdbf9f', -3.3, 3.07, -2.2);
  // 정문 광장: 강남스타일 말춤 손목 조형물 (엇갈린 두 손목 · 금빛 받침)
  M.box(0.7, 0.15, 0.7, '#c9b27a', -0.6, 0.075, -2.4);
  for (const s of [-1, 1]) { M.box(0.22, 1.3, 0.22, '#8a6a3a', -0.6 + s * 0.12, 0.85, -2.4, 0, 0, s * 0.35); M.sphere(0.17, '#8a6a3a', -0.6 + s * 0.35, 1.55, -2.4, 1, 0.8, 1.2); }
  // 광장 화단·나무 그늘 벤치 줄
  for (const x of [-2.4, 1.0]) { M.box(0.9, 0.18, 0.4, '#c9b28a', x, 0.09, -2.5); M.box(0.8, 0.06, 0.3, '#7cc35c', x, 0.2, -2.5); }
}

// ── 강남역 빌딩: 유리 커튼월(세로 날개) · 계단식 꼭대기 · 헬기 착륙장 H ──
export function gangnamTower({ M, add }) {
  M.box(2.2, 8, 2.2, '#7fa9cf', 0, 4, -0.2);
  for (let y = 1.0; y < 8; y += 1.0) M.box(2.24, 0.05, 2.24, '#5c86ad', 0, y, -0.2);
  for (const t of [-0.75, -0.25, 0.25, 0.75]) for (const [ax, az] of [[0, 0.91], [0, -1.31]]) M.box(0.05, 7.6, 0.05, '#e3edf5', t + ax, 3.8, az);
  for (const t of [-0.75, -0.25, 0.25, 0.75]) for (const ax of [1.11, -1.11]) M.box(0.05, 7.6, 0.05, '#e3edf5', ax, 3.8, -0.2 + t);
  // 밤 야경: 층마다 세로 창살 사이 유리 칸 (네 면 · 1층 상가와 앞 전광판 자리는 비움) → 노을이 지면 창마다 켜짐 (city.js Merger.glow)
  for (let y = 1.5; y < 8; y += 1.0) for (const [u, w] of [[-0.95, 0.24], [-0.5, 0.42], [0, 0.42], [0.5, 0.42], [0.95, 0.24]]) {
    if (!(y > 4.7 && y < 6.3)) M.glow(w, 0.62, 0.03, '#8db6da', u, y, 0.92); // 앞 (전광판 뒤는 비움)
    M.glow(w, 0.62, 0.03, '#8db6da', u, y, -1.32);
    for (const sx of [-1, 1]) M.glow(0.03, 0.62, w, '#8db6da', sx * 1.12, y, -0.2 + u);
  }
  M.box(1.8, 0.5, 1.8, '#9dbcd9', 0, 8.25, -0.2); M.box(1.4, 0.08, 1.4, '#6b7a86', 0, 8.54, -0.2);
  board(add, 'H', 0.5, 0.5, 0, 8.59, -0.2, { bg: '#6b7a86', fg: '#ffd23f' }).rotation.x = -Math.PI / 2;
  // 1층 상가 차양 (지하철 입구 반대편)
  for (let i = 0; i < 4; i++) M.box(0.45, 0.04, 0.3, i % 2 ? '#ffffff' : '#ff8fa3', -0.85 + i * 0.5, 0.9, 0.95, 0, -0.3, 0);
}

// ── 63빌딩: 금빛 유리, 앞이 좁은 사다리꼴 평면 한 덩어리 · 층 띠 · 꼭대기 계단식 + 안테나 ──
export function b63Building({ M }) {
  const plan = (back, front, d) => { const s = new THREE.Shape(); s.moveTo(-back / 2, d / 2); s.quadraticCurveTo(0, d / 2 + 0.12, back / 2, d / 2); s.lineTo(front / 2, -d / 2); s.quadraticCurveTo(0, -d / 2 - 0.18, -front / 2, -d / 2); s.closePath(); return s; };
  const prism = (back, front, d, h) => new THREE.ExtrudeGeometry(plan(back, front, d), { depth: h, bevelEnabled: false, curveSegments: 6 }).toNonIndexed();
  // 아래 → 위 세 단 (실제 63빌딩처럼 위로 갈수록 뒤쪽이 계단처럼 줄어듦) · 모양은 x-y 평면 · 세우면 앞(-y)이 +z 쪽
  let y = 0.25;
  for (const [back, front, d, h, c] of [[2.6, 1.9, 1.6, 7.0, '#e8bf55'], [2.2, 1.65, 1.4, 5.0, '#eac45e'], [1.75, 1.35, 1.1, 3.4, '#ecc966']]) {
    M.geom(prism(back, front, d, h), c, 0, y, 0, 0, 1, 1, 1, -Math.PI / 2);
    for (let k = 0.5; k < h; k += 0.5) M.geom(prism(back + 0.04, front + 0.04, d + 0.04, 0.04), '#b98f2a', 0, y + k, 0, 0, 1, 1, 1, -Math.PI / 2);
    for (const sg of [-1, 1]) M.box(0.1, h, 0.1, '#fbe7a6', sg * front * 0.48, y + h / 2, d / 2 + 0.05); // 앞 모서리 반짝임
    M.geom(prism(back + 0.08, front + 0.08, d + 0.08, 0.1), '#c99f3a', 0, y + h, 0, 0, 1, 1, 1, -Math.PI / 2); // 단 띠
    // 밤 야경: 층 띠 사이 창 줄 (앞 · 뒤 면 · 볼록한 면을 따라) → 노을이 지면 창마다 켜짐 (city.js Merger.glow)
    for (let k = 0.25; k < h - 0.1; k += 0.5) for (const [wd, bulge, sz] of [[front, 0.09, 1], [back, 0.06, -1]]) {
      const n = Math.max(2, Math.floor((wd - 0.25) / 0.3));
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * 0.3, zf = sz * (d / 2 + bulge * (1 - (2 * x / wd) ** 2) + 0.015);
        M.glow(0.2, 0.28, 0.03, '#d6a947', x, y + k, zf, -sz * Math.atan(bulge * 8 * x / (wd * wd)));
      }
    }
    y += h;
  }
  M.geom(prism(1.2, 0.95, 0.75, 0.55), '#c99f3a', 0, y, 0, 0, 1, 1, 1, -Math.PI / 2);
  M.cyl(0.04, 0.05, 1.4, '#ffffff', 0, y + 1.25, 0, 6); M.sphere(0.07, '#ff4a3a', 0, y + 2.0, 0);
  M.box(2.9, 0.25, 1.9, '#e9e1cd', 0, 0.12, 0); // 받침
}

// ── 국회의사당: 두 단 기단 · 정면 큰 계단 · 네 면을 두른 네모 열주 24개(주춧돌 · 머리 받침) · 안쪽 벽 창 두 줄(밤 야경)
//    · 두꺼운 처마 지붕 · 계단식 돔 받침 · 열주 두른 드럼 · 청동 녹색 돔(갈빗살 · 꼭대기 탑) · 해태상 둘 · 태극기 · 국회 깃발 ──
export function assemblyHall({ M, add, world, l }) {
  const STONE = '#ece7dc', STONE_LT = '#f6f3ec', STONE_DK = '#d6cfc0', BASE = '#c9c1b2', DOME = '#73b59a', DOME_DK = '#5b9c82';
  // 기단 두 단 + 정면 큰 계단 (기단 높이까지)
  M.box(5.4, 0.2, 4.0, BASE, 0, 0.1, 0);
  M.box(5.0, 0.18, 3.7, STONE_DK, 0, 0.29, 0);
  for (let i = 0; i < 5; i++) M.box(3.6 - i * 0.1, 0.076, 0.18, i % 2 ? STONE_DK : '#ddd6c8', 0, 0.038 + i * 0.076, 2.0 + (4 - i) * 0.17 - 0.12);
  for (const s of [-1, 1]) M.box(0.22, 0.42, 0.95, BASE, s * 1.9, 0.21, 2.33); // 계단 옆 난간벽
  // 해태상 (계단 양옆 난간벽 위 · 앉은 모양)
  for (const s of [-1, 1]) {
    const x = s * 1.9, z = 2.55;
    M.box(0.2, 0.12, 0.3, '#cfc6b4', x, 0.48, z);      // 받침
    M.box(0.14, 0.16, 0.2, '#e2dccd', x, 0.62, z - 0.02); // 몸
    M.box(0.12, 0.12, 0.1, '#e2dccd', x, 0.75, z + 0.06); // 머리
    M.box(0.03, 0.05, 0.03, '#cfc6b4', x, 0.83, z + 0.05); // 뿔
  }
  // 안쪽 벽 (열주 뒤로 물러난 몸체) · 창 두 줄 · 정문
  const y0 = 0.38, H = 1.75;
  M.box(4.3, H, 2.9, STONE, 0, y0 + H / 2, 0);
  for (const row of [0.55, 1.2]) {
    for (let i = 0; i < 7; i++) if (!(row < 1 && i === 3)) M.glow(0.34, 0.42, 0.04, WIN, -1.8 + i * 0.6, y0 + row, 1.46);
    for (let i = 0; i < 7; i++) M.glow(0.34, 0.42, 0.04, WIN, -1.8 + i * 0.6, y0 + row, -1.46);
    for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) M.glow(0.04, 0.42, 0.34, WIN, sx * 2.16, y0 + row, -0.9 + i * 0.6);
  }
  M.box(0.5, 0.75, 0.05, '#6b5a44', 0, y0 + 0.38, 1.47); M.box(0.6, 0.06, 0.07, STONE_DK, 0, y0 + 0.79, 1.48); // 정문 · 문 위 띠
  // 열주: 정면 · 뒷면 8개씩, 옆면 4개씩 (모서리는 앞뒤 줄이 맡음) = 24개 · 네모 기둥 + 주춧돌 + 머리 받침
  const col = (x, z) => {
    M.box(0.24, 0.08, 0.24, STONE_DK, x, y0 + 0.04, z);
    M.box(0.17, H - 0.12, 0.17, STONE_LT, x, y0 + H / 2, z);
    M.box(0.25, 0.08, 0.25, STONE_DK, x, y0 + H - 0.04, z);
  };
  for (let i = 0; i < 8; i++) for (const z of [1.72, -1.72]) col(-2.24 + i * 0.64, z);
  for (const sx of [-1, 1]) for (let i = 0; i < 4; i++) col(sx * 2.24, -1.05 + i * 0.7);
  // 두꺼운 처마 지붕 (열주 위를 덮음) + 처마 아래 띠
  const yr = y0 + H;
  M.box(4.95, 0.1, 3.85, STONE_DK, 0, yr + 0.05, 0);
  M.box(5.05, 0.22, 3.95, STONE, 0, yr + 0.21, 0);
  M.box(5.1, 0.05, 4.0, STONE_LT, 0, yr + 0.345, 0);
  // 돔 받침: 계단식 네모 두 단 → 둥근 드럼 (가는 기둥 두름) → 돔
  const yb = yr + 0.37;
  M.box(3.5, 0.18, 3.0, STONE, 0, yb + 0.09, 0);
  M.box(3.1, 0.14, 2.7, STONE_DK, 0, yb + 0.25, 0);
  const yd = yb + 0.32;
  M.cyl(1.32, 1.4, 0.12, STONE_LT, 0, yd + 0.06, 0, 24);
  M.cyl(1.25, 1.25, 0.42, STONE, 0, yd + 0.33, 0, 24);
  for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; M.box(0.07, 0.4, 0.07, STONE_LT, Math.sin(a) * 1.3, yd + 0.33, Math.cos(a) * 1.3); }
  M.cyl(1.38, 1.38, 0.08, STONE_LT, 0, yd + 0.58, 0, 24);
  const yo = yd + 0.62;
  M.geom(new THREE.SphereGeometry(1.3, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed(), DOME, 0, yo, 0, 0, 1, 0.72, 1);
  for (let k = 0; k < 12; k++) { // 돔 갈빗살 (청동 이음줄)
    const a = (k / 12) * Math.PI * 2;
    for (let j = 0; j < 4; j++) {
      const t = ((j + 0.5) / 4) * (Math.PI / 2) * 0.9, r = 1.3 * Math.cos(t) + 0.02, y = yo + 1.3 * 0.72 * Math.sin(t);
      const tilt = Math.atan2(Math.sin(t), 0.72 * Math.cos(t)); // 납작한 돔 겉면을 따라 기울임 (z 로 눕힌 뒤 y 로 돌려 바깥쪽을 봄)
      M.box(0.05, 0.36, 0.05, DOME_DK, Math.sin(a) * r, y, Math.cos(a) * r, a - Math.PI / 2, 0, tilt);
    }
  }
  M.cyl(0.18, 0.24, 0.16, STONE_LT, 0, yo + 0.98, 0, 12); // 돔 꼭대기 탑
  M.cyl(0.12, 0.12, 0.14, DOME_DK, 0, yo + 1.13, 0, 10);
  M.sphere(0.06, '#e8c45a', 0, yo + 1.24, 0);
  // 실제 정면 기준 왼쪽 태극기 · 오른쪽 국회기
  for (const side of [-1, 1]) M.cyl(0.03, 0.03, 2.2, '#e8e8e8', side * 2.45, 1.1, 2.3, 6);
  const textureLoader = new THREE.TextureLoader();
  const flags = [
    { x: -2.2, file: 'taegeukgi-assembly.png', phase: 0 },
    { x: 2.7, file: 'assembly-flag.svg', phase: 0.7 },
  ];
  const updates = [];
  for (const { x, file, phase } of flags) {
    // 국회기 원본: https://commons.wikimedia.org/wiki/File:Flag_of_the_National_Assembly_of_Korea.svg
    const map = textureLoader.load((import.meta.env?.BASE_URL || '/') + 'textures/' + file);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const { geometry, update } = createWavingFlagGeometry();
    const flag = new THREE.Mesh(geometry, toonMat({ map, side: THREE.DoubleSide }));
    flag.position.set(x, 2.0, 2.3); // 각 깃발의 왼쪽 끝이 깃대에 붙는다
    flag.receiveShadow = true;
    flag.userData.shadowSet = true;
    add(flag);
    updates.push((t) => update(t + phase));
  }
  (world.landmarkTicks ||= []).push((dt, t, player) => {
    if (player && Math.hypot(player.x - l.x, player.z - l.z) > 80) return;
    for (const update of updates) update(t);
  });
}

// ── 목동 아파트: 동마다 베란다 줄 · 창 · 옥상 기계실 · 동 번호 + 앞 놀이터 ──
export function mokdongApts({ M, add }) {
  for (let i = 0; i < 3; i++) {
    const x = -1.8 + i * 1.8, h = 7.5 + i * 0.6;
    M.box(1.2, h, 1.0, '#f4f1e8', x, h / 2, -0.4);
    for (let f = 0; f < Math.floor((h - 0.6) / 0.5); f++) {
      const y = 0.6 + f * 0.5;
      M.box(1.24, 0.06, 0.16, '#e6e0d2', x, y, 0.16); // 베란다 바닥
      M.box(1.22, 0.12, 0.02, '#cfd9e2', x, y + 0.1, 0.24); // 난간
      for (const dx of [-0.3, 0.3]) M.glow(0.36, 0.3, 0.03, WIN, x + dx, y + 0.24, 0.1); // 층마다 베란다 창 (밤 야경 · city.js Merger.glow)
      if (f % 2 === 0) for (const sx of [-1, 1]) M.glow(0.03, 0.26, 0.3, WIN, x + sx * 0.615, y + 0.24, -0.4); // 옆면 창 (한 층 걸러)
    }
    M.box(0.5, 0.45, 0.4, '#d8d2c4', x, h + 0.22, -0.5); // 옥상 기계실
    board(add, `${10 + i}${i + 1}`, 0.5, 0.3, x, h - 0.45, 0.11, { bg: '#f4f1e8', fg: '#3f6f98' });
  }
  // 놀이터 (단지 앞)
  M.box(1.4, 0.04, 0.8, '#f2cf86', 0, 0.02, 1.0);
  M.box(0.08, 0.45, 0.08, '#e8413a', -0.35, 0.22, 0.8); M.box(0.3, 0.06, 0.3, '#e8413a', -0.35, 0.47, 0.8);
  M.box(0.18, 0.04, 0.6, '#ffd23f', -0.35, 0.25, 1.1, 0, 0.6, 0); // 미끄럼틀
  for (const x of [0.25, 0.55]) M.box(0.05, 0.55, 0.05, '#5bc0eb', x, 0.27, 1.0);
  M.box(0.36, 0.05, 0.05, '#5bc0eb', 0.4, 0.55, 1.0); M.box(0.14, 0.03, 0.08, '#9b5de5', 0.4, 0.2, 1.0); // 그네
}

// ── 가산디지털단지: 유리 커튼월 탑 셋 (세로 날개·층 띠) · 옥상 · G밸리 글씨 ──
export function gasanTowers({ M, add }, towers) {
  for (const [x, z, w, h, c] of towers) {
    M.box(w, h, w, c, x, h / 2, z);
    for (let y = 1.0; y < h; y += 1.0) M.box(w + 0.03, 0.05, w + 0.03, '#3f6f98', x, y, z);
    for (const t of [-0.3, 0, 0.3]) for (const s of [-1, 1]) { M.box(0.05, h - 0.4, 0.05, '#e3edf5', x + t * w, (h - 0.4) / 2 + 0.2, z + s * (w / 2 + 0.02)); M.box(0.05, h - 0.4, 0.05, '#e3edf5', x + s * (w / 2 + 0.02), (h - 0.4) / 2 + 0.2, z + t * w); }
    M.box(w * 0.55, 0.45, w * 0.55, '#8d9299', x, h + 0.22, z); M.box(w * 0.3, 0.12, w * 0.3, '#ffd23f', x, h + 0.5, z);
    // 밤 야경: 층마다 세로 창살 사이 유리 칸 (네 면 · city.js Merger.glow) · 첫 탑 앞면 G VALLEY 글씨 뒤는 비움
    for (let y = 1.5; y < h - 0.3; y += 1.0) for (const [u, k] of [[-0.4, 0.2], [-0.15, 0.3], [0.15, 0.3], [0.4, 0.2]]) {
      const cw = k * w - 0.07, o = w / 2 + 0.025;
      if (!(x === towers[0][0] && Math.abs(y - 3.0) < 0.6)) M.glow(cw, 0.6, 0.03, c, x + u * w, y, z + o);
      M.glow(cw, 0.6, 0.03, c, x + u * w, y, z - o);
      for (const s of [-1, 1]) M.glow(0.03, 0.6, cw, c, x + s * o, y, z + u * w);
    }
  }
  board(add, 'G VALLEY', 1.0, 0.24, -1.1, 3.0, -0.28, { bg: '#ffffff', fg: '#2a6fb2' });
}
