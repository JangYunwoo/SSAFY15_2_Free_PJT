// 논현 가구점 3차 [거실 · 큰 가구] 모형 8종: 크림 라운드 L자 소파 · 원목 롱 콘솔 (윗면 0.72) · 원목 원형 사이드 테이블 (윗면 0.55) · 원목 루버 파티션
//  큰 잎 화분 · 화이트 도자기 랜턴 · 담요 라탄 바구니 · 해바라기 방석 (앉는 자리 윗면 0.15)
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THREE, box, sphere, cylinder, toonMat, glowMat, halo } from './kit.js';
import { rattanBasketBody } from './plants.js';

// 색 어둡게 (k 배)
const dim = (c, k) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 통통한 둥근 상자 (x0~x1 · y0~y1 · z0~z1 · 모서리 반지름 r)
function puff(x0, x1, y0, y1, z0, z1, r, color, parent) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 3, r), typeof color === 'string' ? toonMat(color) : color);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); parent.add(m); return m;
}
// 두 점 사이 비스듬한 막대 (A 굵기 rt · B 굵기 rb)
function strut(rt, rb, A, B, color, parent, seg = 10) {
  const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B), d = b.clone().sub(a);
  const m = cylinder(rb, rt, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
// 같은 재질 작은 조각 여럿을 한 메시로 (누빔 줄 · 단추 · 구멍 빛): [geometry, x, y, z, sx, sy, sz, ry]
function merged(list, mat, parent) {
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const geos = list.map(([geo, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0]) => geo.clone().applyMatrix4(m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, 0, 'YXZ')), new THREE.Vector3(sx, sy, sz))));
  const m = new THREE.Mesh(mergeGeometries(geos), mat); parent.add(m); return m;
}
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_BALL = new THREE.SphereGeometry(1, 10, 8);
// 캔버스 무늬 (브라우저에서만 · 아니면 null)
function canvasTex(w, h, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------- ① 크림 라운드 L자 소파 ----------
//  뒤(-z) 3 칸 등받이 · 왼쪽(-x) 앞으로 나온 ㄴ 다리 (x -1.5~-0.5 · z 1 까지) · 오른쪽 낮은 둥근 팔걸이
//  앉는 쿠션 4 판 (윗면 y 0.40 · 단추 누빔) · 등받이 꼭대기 0.85 · 등에 기댄 쿠션 7 (분홍 동그라미 2 · 분홍 꽃 · 노랑 동그라미 · 베이지 네모 2 · 분홍 네모)
const SEAT = 0.4, TOP = 0.85, ZI = -0.74, XI = -1.24, Y0 = 0.07;
// 쿠션 하나: (x, z) 바닥 자리 · yaw = 앞면이 보는 쪽 · 등에 살짝 기댐
function pillow(g, kind, c, x, z, yaw, s = 1, lean = 0.22) {
  const p = new THREE.Group(); p.position.set(x, SEAT, z); p.rotation.y = yaw; g.add(p);
  const t = new THREE.Group(); t.rotation.x = -lean; p.add(t);
  const dark = dim(c, 0.86);
  if (kind === 'round') {
    const r = 0.17 * s; sphere(r, c, 0, r - 0.01, 0, t, 1, 1, 0.42);
    sphere(0.026 * s, dark, 0, r - 0.01, r * 0.4, t, 1, 1, 0.5);
  } else if (kind === 'square') {
    const w = 0.32 * s; puff(-w / 2, w / 2, -0.01, w - 0.01, -0.06, 0.06, 0.055, c, t);
    sphere(0.024 * s, dark, 0, w / 2 - 0.01, 0.062, t, 1, 1, 0.5);
  } else {
    // 꽃 모양: 다섯 꽃잎 판 (둥근 모서리 두께) · 가운데 단추
    const sh = new THREE.Shape(), R = 0.17 * s, N = 5;
    for (let i = 0; i <= 60; i++) { const a = (i / 60) * Math.PI * 2 + Math.PI / 2, rr = R * (0.7 + 0.3 * Math.abs(Math.cos((a - Math.PI / 2) * N / 2))); const px = Math.cos(a) * rr, py = Math.sin(a) * rr; i ? sh.lineTo(px, py) : sh.moveTo(px, py); }
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: 3, curveSegments: 6 });
    geo.translate(0, 0, -0.025);
    const m = new THREE.Mesh(geo, toonMat(c)); m.position.y = R - 0.01; t.add(m);
    sphere(0.028 * s, dark, 0, R - 0.01, 0.065, t, 1, 1, 0.5);
  }
}
function creamRoundLSofa(g, item) {
  const [hide, shade, quilt, pink, yellow, beige] = item.colors || ['#f4eee6', '#dcd2c4', '#cfc4b4', '#f2b4b8', '#f2d29a', '#ead3a4'];
  const H = toonMat(hide);
  // 받침 (안쪽으로 들어간 그늘 띠)
  puff(-1.44, 1.44, 0, Y0 + 0.02, -0.95, 0.02, 0.03, dim(shade, 0.85), g);
  puff(-1.44, -0.56, 0, Y0 + 0.02, -0.1, 0.93, 0.03, dim(shade, 0.85), g);
  // 등받이 (뒤 · 왼쪽 ㄴ 다리 옆) · 오른쪽 낮은 팔걸이: 통통한 둥근 덩어리
  puff(-1.5, 1.5, 0.03, TOP, -1, ZI, 0.125, H, g);
  puff(-1.5, XI, 0.03, TOP, -1, 0.98, 0.125, H, g);
  puff(1.26, 1.5, 0.03, 0.62, -0.98, 0.07, 0.11, H, g);
  // 등받이 솔기: 모듈 나뉨 세로 줄 (뒤) · 왼쪽 등받이 가로 나뉨
  const seams = [];
  for (const x of [-0.5, 0.38]) seams.push([UNIT_BOX, x, 0.6, ZI + 0.001, 0.012, 0.36, 0.006]);
  seams.push([UNIT_BOX, XI + 0.001, 0.6, 0.06, 0.006, 0.36, 0.012]);
  // 앉는 쿠션 4 판 (윗면 0.40): 뒤 3 (모서리 · 가운데 · 오른쪽) + ㄴ 다리 앞 판
  const mods = [[XI, -0.5, ZI, 0.06], [-0.5, 0.38, ZI, 0.06], [0.38, 1.26, ZI, 0.06], [XI, -0.5, 0.06, 0.97]];
  const buttons = [];
  for (const [x0, x1, z0, z1] of mods) {
    puff(x0 + 0.005, x1 - 0.005, Y0, SEAT, z0, z1 - 0.005, 0.09, H, g);
    // 앞면 솔기 (윗면 아래 둘레 한 줄)
    seams.push([UNIT_BOX, (x0 + x1) / 2, SEAT - 0.07, z1 - 0.004, x1 - x0 - 0.18, 0.012, 0.006]);
    // 누빔: 윗면 3×3 칸 줄 · 칸 꼭짓점 단추 4
    const xs = [1, 2].map((i) => x0 + (x1 - x0) * i / 3), zs = [1, 2].map((i) => z0 + (z1 - z0) * i / 3);
    for (const x of xs) seams.push([UNIT_BOX, x, SEAT + 0.0015, (z0 + z1) / 2, 0.012, 0.004, z1 - z0 - 0.2]);
    for (const z of zs) seams.push([UNIT_BOX, (x0 + x1) / 2, SEAT + 0.0015, z, x1 - x0 - 0.2, 0.004, 0.012]);
    for (const x of xs) for (const z of zs) buttons.push([UNIT_BALL, x, SEAT + 0.002, z, 0.024, 0.012, 0.024]);
  }
  merged(seams, toonMat(quilt), g);
  merged(buttons, toonMat(dim(quilt, 0.85)), g);
  // 쿠션 7: 앉는 자리 (x -1 · 0 · 1 · ㄴ 다리 z 0.6) 사이 · 등받이에 붙여 기댐
  const zb = ZI + 0.08, xl = XI + 0.08;
  pillow(g, 'square', beige, -0.64, zb, 0.2, 1.08);
  pillow(g, 'flower', pink, -0.38, zb + 0.06, -0.1, 1.15);
  pillow(g, 'round', yellow, 0.4, zb, 0.1, 1.2);
  pillow(g, 'round', pink, 0.6, zb + 0.07, -0.15, 1.05);
  pillow(g, 'square', beige, 1.14, zb + 0.01, -0.6, 0.95, 0.3);
  pillow(g, 'round', pink, xl, 0.13, Math.PI / 2 - 0.15, 1.1);
  pillow(g, 'square', pink, xl, 0.84, Math.PI / 2 + 0.2, 0.95, 0.25);
}

// ---------- ② 원목 롱 콘솔 (윗면 0.72) ----------
//  3 칸 낮은 수납장: 양끝 여닫이문 (세로 홈 · 동그란 손잡이) · 가운데 서랍 2 · 살짝 앞으로 나온 상판 2.94 × 0.6
function woodLongConsole(g, item) {
  const [wood, shade, hi] = item.colors || ['#e8c894', '#c9a870', '#f4dcb0'];
  const Y1 = 0.72, ZF = 0.27;
  box(2.94, 0.05, 0.6, wood, 0, Y1 - 0.025, 0, g);                     // 상판 (윗면 0.72)
  box(2.9, 0.01, 0.01, hi, 0, Y1 - 0.012, 0.301, g);                    // 상판 앞 모서리 빛
  box(2.86, 0.6, 2 * ZF, wood, 0, 0.07 + 0.3, 0, g);                    // 몸통
  box(2.78, 0.07, 2 * ZF - 0.06, shade, 0, 0.035, -0.01, g);            // 아래 들어간 받침
  const bays = [-0.95, 0, 0.95], BW = 0.88;
  const parts = [], knobs = [];
  for (const [i, cx] of bays.entries()) {
    if (i !== 1) {
      // 여닫이문: 밝은 판 · 세로 홈 5 · 안쪽 위 동그란 손잡이
      box(BW, 0.52, 0.02, hi, cx, 0.37, ZF + 0.008, g);
      for (let k = 1; k < 6; k++) parts.push([UNIT_BOX, cx - BW / 2 + (BW * k) / 6, 0.37, ZF + 0.019, 0.012, 0.44, 0.004]);
      knobs.push([UNIT_BALL, cx + (i ? -1 : 1) * (BW / 2 - 0.08), 0.5, ZF + 0.04, 0.03, 0.03, 0.022]);
    } else {
      // 가운데 서랍 2 (위아래)
      for (const y of [0.5, 0.24]) {
        box(BW, 0.24, 0.02, hi, cx, y, ZF + 0.008, g);
        knobs.push([UNIT_BALL, cx, y, ZF + 0.04, 0.03, 0.03, 0.022]);
      }
    }
  }
  // 칸 나눔 세로 띠 · 문 둘레 그늘
  for (const x of [-0.475, 0.475]) parts.push([UNIT_BOX, x, 0.37, ZF + 0.01, 0.02, 0.56, 0.01]);
  merged(parts, toonMat(shade), g);
  merged(knobs, toonMat(dim(shade, 0.85)), g);
}

// ---------- ⑨ 원목 원형 사이드 테이블 (윗면 0.55) ----------
//  둥근 상판 (지름 0.66) · 세 다리 (바깥으로 벌어짐 · 하나는 정면) · 다리 사이 고리 가로대
function woodRoundSideTable(g, item) {
  const [wood, shade] = item.colors || ['#e8c894', '#c9a870'];
  const A = (i) => i / 3 * Math.PI * 2 + Math.PI / 2;
  const at = (i, r, y) => [Math.cos(A(i)) * r, y, Math.sin(A(i)) * r];
  for (let i = 0; i < 3; i++) strut(0.03, 0.025, at(i, 0.16, 0.52), at(i, 0.29, 0), wood, g);
  for (let i = 0; i < 3; i++) strut(0.016, 0.016, at(i, 0.225, 0.26), at((i + 1) % 3, 0.225, 0.26), shade, g, 8);
  cylinder(0.2, 0.2, 0.03, shade, 0, 0.505, 0, g, 28);                 // 상판 밑 받침
  cylinder(0.33, 0.32, 0.04, wood, 0, 0.53, 0, g, 40);                  // 상판 (윗면 0.55)
  const edge = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.02, 6, 48), toonMat(wood));
  edge.rotation.x = Math.PI / 2; edge.position.y = 0.53; g.add(edge);
  // 윗면 옅은 나이테 고리
  for (const r of [0.12, 0.22]) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.008, 40), toonMat(shade));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.5505; g.add(m);
  }
}

// ---------- ⑭ 원목 루버 파티션 ----------
//  촘촘한 세로 살 11 (높이 1.66 · 너비 0.9) · 양옆 기둥 · 위아래 가로대 · 앞뒤로 뻗은 발
function woodLouverPartition(g, item) {
  const [wood, shade] = item.colors || ['#e8c0a0', '#c9a07e'];
  const X = 0.44, Y1 = 1.66;
  for (const s of [-1, 1]) {
    box(0.07, 0.05, 0.36, shade, s * X, 0.025, 0, g);                   // 발
    box(0.05, Y1 - 0.03, 0.06, wood, s * X, (Y1 - 0.03) / 2 + 0.03, 0, g); // 기둥
  }
  box(2 * X + 0.05, 0.05, 0.065, wood, 0, Y1 - 0.025, 0, g);            // 위 가로대
  box(2 * X, 0.06, 0.06, wood, 0, 0.11, 0, g);                          // 아래 가로대
  const slats = [], N = 11, pitch = (2 * X - 0.1) / (N - 1);
  for (let i = 0; i < N; i++) slats.push([UNIT_BOX, -X + 0.05 + i * pitch, (0.14 + Y1 - 0.05) / 2, 0, 0.045, Y1 - 0.19, 0.035]);
  merged(slats, toonMat(wood), g);
  // 살 사이 그늘 (뒤 얇은 판: 틈이 비어 보이되 살짝 어둡게)
  box(2 * X - 0.04, Y1 - 0.2, 0.006, shade, 0, (0.14 + Y1 - 0.05) / 2, -0.012, g);
}

// ---------- ⑥ 큰 잎 화분 ----------
//  흰 화분 (높이 0.36) · 흙 · 긴 줄기 끝에 크고 넓은 잎 7 (위로 뻗음 · 끝이 살짝 처짐 · 가운데 잎맥 따라 접힘) · 높이 ≈1.32
// 잎 한 장 (길이 L · 너비 W): +y 쪽으로 뻗음 · 앞면 +z · 끝이 +z 로 처짐 (bend) · 잎맥 따라 V 로 접힘 (fold)
function bigLeafGeo(L, W, bend = 0.25, fold = 0.35) {
  const nu = 6, nv = 14, pos = [], idx = [];
  for (let v = 0; v <= nv; v++) {
    const t = v / nv, w = (W / 2) * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.98 + 0.02)), 0.75) * (1 - 0.15 * t);
    for (let u = 0; u <= nu; u++) {
      const s = (u / nu) * 2 - 1, x = s * w;
      pos.push(x, t * L, bend * t * t * L - fold * Math.abs(x));
    }
  }
  for (let v = 0; v < nv; v++) for (let u = 0; u < nu; u++) {
    const a = v * (nu + 1) + u, b = a + 1, c = a + nu + 1, d = c + 1;
    idx.push(a, b, d, a, d, c);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  return geo;
}
function bigLeafPlant(g, item) {
  const [leafC, leafS, pot] = item.colors || ['#5e9a4a', '#3f7a33', '#f2f0ec'];
  // 화분: 위로 살짝 넓어지는 흰 몸 · 두툼한 테 · 아래 그늘 띠 · 흙
  const prof = [[0, 0], [0.15, 0], [0.165, 0.015], [0.19, 0.29], [0.21, 0.3], [0.212, 0.36], [0.19, 0.36], [0.185, 0.33], [0, 0.33]];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 36), toonMat(pot)));
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.168, 0.008, 6, 40), toonMat(dim(pot, 0.88))); band.rotation.x = Math.PI / 2; band.position.y = 0.05; g.add(band);
  cylinder(0.188, 0.188, 0.02, '#6a4a32', 0, 0.335, 0, g, 32);
  // 잎: [방향 (도) · 줄기 끝 바깥 거리 · 줄기 끝 높이 · 바깥 기울기 · 잎 길이 · 잎 너비 · 짙은 잎?]
  const leaves = [
    [200, 0.1, 0.8, 0.25, 0.52, 0.24, 1], [340, 0.12, 0.74, 0.4, 0.5, 0.24, 1], [90, 0.05, 0.86, 0.15, 0.48, 0.22, 1],
    [140, 0.18, 0.6, 0.75, 0.46, 0.22, 0], [30, 0.18, 0.62, 0.7, 0.46, 0.22, 0], [250, 0.16, 0.66, 0.5, 0.5, 0.23, 0], [300, 0.08, 0.72, 0.35, 0.5, 0.24, 0],
  ];
  const stems = [], lists = [[], []];
  for (const [deg, rr, h, tilt, L, W, dark] of leaves) {
    const a = (deg * Math.PI) / 180, ox = Math.cos(a), oz = Math.sin(a);
    const tip = new THREE.Vector3(ox * rr, h, oz * rr);
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(ox * 0.02, 0.33, oz * 0.02), new THREE.Vector3(ox * rr * 0.4, (0.33 + h) / 2, oz * rr * 0.4), tip]);
    stems.push(new THREE.TubeGeometry(curve, 8, 0.012, 5, false));
    // 잎 놓기: 바깥(a)을 보며 tilt 만큼 바깥으로 누움
    const m = new THREE.Matrix4().compose(tip, new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, Math.PI / 2 - a, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    lists[dark].push(bigLeafGeo(L * 1.05, W * 1.2, 0.22 + tilt * 0.2).applyMatrix4(m));
  }
  g.add(new THREE.Mesh(mergeGeometries(stems), toonMat(leafS)));
  lists.forEach((list, k) => g.add(new THREE.Mesh(mergeGeometries(list), dbl(k ? leafS : leafC))));
}

// ---------- ⑦ 화이트 도자기 랜턴 ----------
//  흰 도자기 몸 (발 · 통통한 몸 · 처마 · 뾰족 지붕 · 꼭지) · 몸과 지붕의 작은 구멍으로 새는 따뜻한 빛 · 은은한 빛 번짐 · 높이 ≈0.57
function whiteCeramicLantern(g, item) {
  const [cer, shade, light] = item.colors || ['#f6f2ec', '#dcd4c8', '#ffe6a8'];
  const prof = [[0, 0], [0.15, 0], [0.158, 0.012], [0.158, 0.045], [0.146, 0.06], [0.152, 0.08], [0.168, 0.17], [0.166, 0.26], [0.152, 0.31], [0.135, 0.33],
    [0.15, 0.335], [0.152, 0.35], [0.13, 0.365], [0.095, 0.42], [0.055, 0.475], [0.022, 0.515], [0, 0.525]];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 40), toonMat(cer)));
  // 발 띠 · 처마 아래 그늘 띠 · 꼭지
  for (const [r, y, t] of [[0.158, 0.03, 0.01], [0.14, 0.328, 0.008]]) { const b = new THREE.Mesh(new THREE.TorusGeometry(r, t, 6, 40), toonMat(shade)); b.rotation.x = Math.PI / 2; b.position.y = y; g.add(b); }
  sphere(0.026, cer, 0, 0.545, 0, g);
  cylinder(0.012, 0.018, 0.02, shade, 0, 0.522, 0, g, 10);
  // 구멍 빛: 몸 5 줄 (엇갈림) · 지붕 1 줄 · 작은 원판 (바깥을 봄)
  const holes = [], disc = new THREE.CircleGeometry(1, 10), rAt = (y) => { for (let i = 1; i < prof.length; i++) if (prof[i][1] >= y) { const [r0, y0] = prof[i - 1], [r1, y1] = prof[i]; return r0 + (r1 - r0) * (y - y0) / (y1 - y0); } return 0; };
  for (let row = 0; row < 5; row++) {
    const y = 0.105 + row * 0.042, n = 14, r = rAt(y) + 0.002;
    for (let i = 0; i < n; i++) { const a = ((i + (row % 2) * 0.5) / n) * Math.PI * 2; holes.push([disc, Math.sin(a) * r, y, Math.cos(a) * r, row === 2 ? 0.016 : 0.012, row === 2 ? 0.016 : 0.012, 1, 0, a]); }
  }
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, y = 0.41, r = rAt(y) + 0.004; holes.push([disc, Math.sin(a) * r, y, Math.cos(a) * r, 0.01, 0.012, 1, -0.75, a]); }
  merged(holes, glowMat(light, 0.9), g);
  halo(0.34, light, 0, 0.22, 0, g, 0.22);
}

// ---------- ⑬ 담요 라탄 바구니 ----------
//  1차 ㉒ 라탄 바구니와 같은 바구니 (plants.js rattanBasketBody) · 안에 접은 체크 담요 두 겹 · 앞 테 너머로 늘어진 담요 자락
function plaidTex(base, check) {
  const t = canvasTex(128, 128, (x, w) => {
    x.fillStyle = base; x.fillRect(0, 0, w, w);
    x.globalAlpha = 0.55; x.fillStyle = check;
    for (const p of [0, 64]) { x.fillRect(p + 8, 0, 26, w); x.fillRect(0, p + 8, w, 26); }
    x.globalAlpha = 0.8; x.fillStyle = '#ffffff';
    for (const p of [0, 64]) { x.fillRect(p + 48, 0, 3, w); x.fillRect(0, p + 48, w, 3); }
  });
  if (t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); }
  return t;
}
function blanketRattanBasket(g, item) {
  const [RT, B1, B2] = item.colors || ['#c9a26a', '#e8d8c8', '#b8a898'];
  rattanBasketBody(g, RT, dim(RT, 0.72));
  const tex = plaidTex(B1, B2), bm = tex ? toonMat({ map: tex }) : toonMat(B1), edge = toonMat(B1);
  const bl = new THREE.Group(); bl.rotation.y = 0.1; g.add(bl);
  puff(-0.27, 0.25, 0.2, 0.3, -0.18, 0.17, 0.04, bm, bl);
  const top = new THREE.Group(); top.position.set(0.01, 0, -0.015); top.rotation.y = -0.16; bl.add(top);
  puff(-0.24, 0.24, 0.29, 0.38, -0.16, 0.15, 0.04, bm, top);
  // 접힌 앞 끝 (둥근 말이) · 위 겹 접힌 끝
  cylinder(0.042, 0.042, 0.5, edge, -0.01, 0.255, 0.165, bl, 14).rotation.z = Math.PI / 2;
  cylinder(0.04, 0.04, 0.46, edge, 0, 0.338, 0.145, top, 14).rotation.z = Math.PI / 2;
  // 앞 테 너머로 늘어진 자락 (왼쪽 앞)
  const fl = new THREE.Group(); fl.position.set(-0.16, 0.33, 0.29); fl.rotation.set(0.25, 0.15, 0.05); g.add(fl);
  puff(-0.11, 0.11, -0.17, 0.0, 0.0, 0.03, 0.012, bm, fl);
}

// ---------- ⑩ 해바라기 방석 (앉는 자리 윗면 0.15) ----------
//  지름 0.75 · 두툼하게 둥근 크림 방석 · 윗면에 해바라기 · 초록 잎 · 작은 꽃 무늬 (캔버스 그림) · 둘레 솔기
function sunflowerTex(base, petal, mid, leafC) {
  return canvasTex(256, 256, (x, w) => {
    const c = w / 2, R = w / 2;
    x.fillStyle = base; x.fillRect(0, 0, w, w);
    const leafAt = (px, py, a, L, W) => {
      x.save(); x.translate(px, py); x.rotate(a); x.beginPath(); x.moveTo(0, 0);
      x.quadraticCurveTo(L * 0.5, -W, L, 0); x.quadraticCurveTo(L * 0.5, W, 0, 0); x.fillStyle = leafC; x.fill();
      x.strokeStyle = 'rgba(255,255,255,0.45)'; x.lineWidth = 2; x.beginPath(); x.moveTo(4, 0); x.lineTo(L * 0.85, 0); x.stroke(); x.restore();
    };
    // 큰 해바라기 둘레 잎 · 가장자리 작은 잎 덩굴
    for (const a of [0.5, 2.2, 3.9, 5.3]) leafAt(c + Math.cos(a) * R * 0.32, c + Math.sin(a) * R * 0.32, a, R * 0.42, R * 0.15);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + 0.3; leafAt(c + Math.cos(a) * R * 0.8, c + Math.sin(a) * R * 0.8, a + Math.PI / 2 + 0.3, R * 0.16, R * 0.06); }
    // 가장자리 작은 노란 꽃 3
    for (const a of [1.3, 3.1, 4.8]) {
      const px = c + Math.cos(a) * R * 0.74, py = c + Math.sin(a) * R * 0.74;
      x.fillStyle = petal; for (let k = 0; k < 6; k++) { const b = (k / 6) * Math.PI * 2; x.beginPath(); x.ellipse(px + Math.cos(b) * 9, py + Math.sin(b) * 9, 7, 5, b, 0, Math.PI * 2); x.fill(); }
      x.fillStyle = mid; x.beginPath(); x.arc(px, py, 5, 0, Math.PI * 2); x.fill();
    }
    // 해바라기: 꽃잎 두 겹 · 가운데 씨 (점)
    for (const [n, r0, L, col, off] of [[14, 0.2, 0.3, '#e8b84a', 0.22], [14, 0.18, 0.28, petal, 0]]) {
      x.fillStyle = col;
      for (let k = 0; k < n; k++) { const b = (k / n) * Math.PI * 2 + off; x.save(); x.translate(c + Math.cos(b) * R * (r0 + L / 2), c + Math.sin(b) * R * (r0 + L / 2)); x.rotate(b); x.beginPath(); x.ellipse(0, 0, R * L / 2, R * 0.055, 0, 0, Math.PI * 2); x.fill(); x.restore(); }
    }
    x.fillStyle = mid; x.beginPath(); x.arc(c, c, R * 0.22, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(90,60,20,0.45)';
    for (let k = 0; k < 40; k++) { const r = R * 0.19 * Math.sqrt((k + 0.5) / 40), b = k * 2.4; x.beginPath(); x.arc(c + Math.cos(b) * r, c + Math.sin(b) * r, 2.2, 0, Math.PI * 2); x.fill(); }
  });
}
function sunflowerFloorCushion(g, item) {
  const [base, petal, mid, leafC] = item.colors || ['#f6f2e6', '#f2c860', '#b8863a', '#6e9a4a'];
  const prof = [[0, 0], [0.33, 0], [0.358, 0.012], [0.374, 0.045], [0.376, 0.08], [0.366, 0.115], [0.345, 0.138], [0.31, 0.15], [0, 0.15]];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 48), toonMat(base)));
  // 둘레 솔기 (옆 가운데 · 위 가장자리)
  for (const [r, y] of [[0.377, 0.08], [0.338, 0.141]]) { const b = new THREE.Mesh(new THREE.TorusGeometry(r, 0.007, 6, 56), toonMat(dim(base, 0.86))); b.rotation.x = Math.PI / 2; b.position.y = y; g.add(b); }
  // 윗면 무늬 (윗면 0.15 바로 위 얇은 원판) · 그림 없으면 해바라기 원판만
  const tex = sunflowerTex(base, petal, mid, leafC);
  const top = new THREE.Mesh(new THREE.CircleGeometry(0.31, 48), tex ? toonMat({ map: tex }) : toonMat(petal));
  top.rotation.x = -Math.PI / 2; top.position.y = 0.1505; g.add(top);
  if (!tex) cylinder(0.07, 0.07, 0.002, mid, 0, 0.151, 0, g, 24);
  // 가운데 단추 (꽃 가운데 · 살짝 들어간 누빔)
  sphere(0.022, dim(mid, 0.9), 0, 0.15, 0, g, 1, 0.3, 1);
}

export const LIVING_ROOM_MODELS = {
  cream_round_l_sofa: creamRoundLSofa,
  wood_long_console: woodLongConsole,
  wood_round_side_table: woodRoundSideTable,
  wood_louver_partition: woodLouverPartition,
  big_leaf_plant: bigLeafPlant,
  white_ceramic_lantern: whiteCeramicLantern,
  blanket_rattan_basket: blanketRattanBasket,
  sunflower_floor_cushion: sunflowerFloorCushion,
};
