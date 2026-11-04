// 논현 가구점 5차 [크림 거실 · 소파] 모형 6종: 베이지 패브릭 소파 2인 · 1인 (앉는 자리 윗면 0.40) · 화이트 커피테이블 (윗면 0.40)
//  화이트 서랍 협탁 (윗면 0.60) · 화이트 천 TV 받침 (윗면 0.45) · 화이트 평면 TV (탁자 위 · 짧은 책상 발)
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';
import { flatTvBody } from './softLounge.js';

// 통통한 둥근 상자 (x0~x1 · y0~y1 · z0~z1 · 모서리 반지름 r)
function puff(x0, x1, y0, y1, z0, z1, r, mat, parent) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 3, r), typeof mat === 'string' ? toonMat(mat) : mat);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); parent.add(m); return m;
}
// 두 점 사이 비스듬한 막대 (A 굵기 ra · B 굵기 rb)
function strut(ra, rb, A, B, mat, parent, seg = 10) {
  const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B), d = b.clone().sub(a);
  const m = cylinder(rb, ra, d.length(), mat, 0, 0, 0, parent, seg);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
// 같은 재질 작은 조각 여럿을 한 메시로 (단추 · 솔기): [geometry, x, y, z, sx, sy, sz, rx]
function merged(list, mat, parent) {
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const geos = list.map(([geo, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0]) => geo.clone().applyMatrix4(m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, 0, 0)), new THREE.Vector3(sx, sy, sz))));
  const m = new THREE.Mesh(mergeGeometries(geos), mat); parent.add(m); return m;
}
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
const UNIT_BALL = new THREE.SphereGeometry(1, 10, 8);

// ---------- ①② 베이지 패브릭 소파 (2인 · 1인 같은 디자인) ----------
//  네모난 팔걸이 (윗면 0.60) · 단추 누빔 등받이 쿠션 n · 앉는 쿠션 n (윗면 y 0.40) · 짧은 원목 다리 (0 ~ 0.09)
const TILT = -0.13; // 등받이 쿠션 뒤로 기운 각
const SEAT = 0.4, LEG = 0.09, BASE = 0.27, ARM = 0.15, ARM_H = 0.6, BACK_H = 0.72, Z0 = -0.48, Z1 = 0.46;
function fabricSofa(g, item, n) {
  const [fabric, shade, button, leg] = item.colors || ['#ede0c6', '#d4c4a4', '#c8b690', '#c9965e'];
  const F = toonMat(fabric), Sh = toonMat(shade), L = toonMat(leg);
  const HW = n === 2 ? 0.98 : 0.48, xi = -HW + ARM, cw = (2 * HW - 2 * ARM) / n;
  // 다리: 아래로 가늘어지는 짧은 원목 다리 4
  for (const x of [-HW + 0.09, HW - 0.09]) for (const z of [Z0 + 0.08, Z1 - 0.09]) cylinder(0.034, 0.024, LEG, L, x, LEG / 2, z, g, 12);
  // 받침 (쿠션 아래 앞 띠) · 등받이 틀 · 네모난 팔걸이
  puff(-HW + 0.02, HW - 0.02, LEG, BASE + 0.02, Z0, Z1 - 0.01, 0.04, F, g);
  puff(-HW, HW, LEG, BACK_H, Z0, Z0 + 0.17, 0.06, F, g);
  for (const s of [-1, 1]) puff(s < 0 ? -HW : HW - ARM, s < 0 ? -HW + ARM : HW, LEG, ARM_H, Z0, Z1, 0.06, F, g);
  // 앉는 쿠션 n (윗면 0.40) · 등받이 쿠션 n (살짝 뒤로 기댐)
  const seams = [], buttons = [];
  for (let i = 0; i < n; i++) {
    const x0 = xi + cw * i, x1 = x0 + cw, cx = (x0 + x1) / 2;
    puff(x0 + 0.004, x1 - 0.004, BASE, SEAT, Z0 + 0.16, Z1, 0.055, F, g);
    // 앉는 쿠션 앞면 솔기 한 줄
    seams.push([UNIT_BOX, cx, SEAT - 0.065, Z1 + 0.001, cw - 0.12, 0.01, 0.006]);
    const bk = new THREE.Group(); bk.position.set(cx, SEAT, Z0 + 0.15); bk.rotation.x = TILT; g.add(bk);
    puff(-cw / 2 + 0.006, cw / 2 - 0.006, 0, 0.42, 0, 0.14, 0.065, F, bk);
    // 단추 누빔: 가운데 높이 한 줄 · 단추 사이 가로 주름 (등받이 쿠션 앞면)
    const nb = n === 2 ? 3 : 2, step = (cw - 0.12) / nb;
    for (let j = 0; j < nb; j++) {
      const bx = cx - (cw - 0.12) / 2 + step * (j + 0.5);
      // 기운 쿠션 앞면 (쿠션 안 높이 0.24 · 앞 0.142) 을 바깥 좌표로
      const ly = 0.24, lz = 0.142, c = Math.cos(TILT), sn = Math.sin(TILT);
      buttons.push([UNIT_BALL, bx, SEAT + ly * c - lz * sn, Z0 + 0.15 + ly * sn + lz * c, 0.022, 0.022, 0.011, TILT]);
    }
  }
  // 받침 앞 · 쿠션 사이 음영 띠 (앉는 쿠션 아래)
  seams.push([UNIT_BOX, 0, BASE + 0.003, Z1 - 0.004, 2 * HW - 2 * ARM - 0.02, 0.012, 0.012]);
  for (let i = 1; i < n; i++) seams.push([UNIT_BOX, xi + cw * i, SEAT - 0.06, (Z0 + 0.16 + Z1) / 2 + 0.02, 0.014, 0.12, Z1 - Z0 - 0.2]);
  // 팔걸이 앞면 · 윗면 둘레 솔기
  for (const s of [-1, 1]) {
    const ax = s * (HW - ARM / 2);
    seams.push([UNIT_BOX, ax, ARM_H - 0.06, Z1 + 0.001, ARM - 0.06, 0.008, 0.006]);
  }
  merged(seams, Sh, g);
  merged(buttons, toonMat(button), g);
}

// ---------- ③ 화이트 커피테이블 ----------
//  얇은 흰 상판 (윗면 y 0.40 · 1.8 × 0.84) · 끝마다 앞뒤로 벌어진 가는 다리 2 (옆에서 V) + 가로대
function whiteCoffeeTable(g, item) {
  const [top, shade, legC] = item.colors || ['#f6f2ea', '#dcd6ca', '#e6e0d4'];
  const Lm = toonMat(legC);
  puff(-0.9, 0.9, 0.36, 0.4, -0.42, 0.42, 0.016, top, g);
  // 상판 밑 그늘 판 (조금 안쪽)
  box(1.72, 0.012, 0.76, shade, 0, 0.355, 0, g);
  for (const s of [-1, 1]) {
    // 다리 붙는 판 · 다리 2 (위 안쪽 → 바닥 바깥) · 가로대 · 발 마개
    box(0.08, 0.02, 0.34, shade, s * 0.7, 0.345, 0, g);
    for (const z of [-1, 1]) {
      strut(0.017, 0.013, [s * 0.7, 0.35, z * 0.12], [s * 0.84, 0.012, z * 0.36], Lm, g);
      sphere(0.017, Lm, s * 0.84, 0.012, z * 0.36, g, 1, 0.7, 1);
    }
    strut(0.011, 0.011, [s * 0.783, 0.15, -0.26], [s * 0.783, 0.15, 0.26], Lm, g);
  }
}

// ---------- ④ 화이트 서랍 협탁 ----------
//  흰 네모 몸 (0.64 × 0.58) · 위 서랍 하나 + 놋쇠 손잡이 · 아래 문판 · 짧은 다리 · 윗면 y 0.60
function whiteDrawerNightstand(g, item) {
  const [body, shade, knob] = item.colors || ['#f6f2ea', '#dcd6ca', '#c9a26a'];
  const B = toonMat(body), Sh = toonMat(shade), ZF = 0.29;
  for (const x of [-0.27, 0.27]) for (const z of [-0.24, 0.24]) box(0.06, 0.07, 0.06, Sh, x, 0.035, z, g);
  puff(-0.32, 0.32, 0.06, 0.57, -0.29, ZF, 0.025, B, g);
  // 상판 (몸보다 조금 넓음 · 윗면 0.60)
  puff(-0.35, 0.35, 0.555, 0.6, -0.32, 0.32, 0.018, B, g);
  // 서랍 (홈 그늘 판 위 앞판) · 아래 문판 홈
  box(0.56, 0.17, 0.01, Sh, 0, 0.445, ZF + 0.002, g);
  puff(-0.27, 0.27, 0.37, 0.52, ZF - 0.01, ZF + 0.022, 0.01, B, g);
  box(0.56, 0.24, 0.01, Sh, 0, 0.215, ZF + 0.002, g);
  puff(-0.27, 0.27, 0.105, 0.325, ZF - 0.01, ZF + 0.016, 0.01, B, g);
  // 놋쇠 손잡이 (받침 + 둥근 머리)
  cylinder(0.012, 0.012, 0.025, knob, 0, 0.445, ZF + 0.034, g, 10).rotation.x = Math.PI / 2;
  sphere(0.026, knob, 0, 0.445, ZF + 0.05, g, 1, 1, 0.75);
}

// ---------- ⑧ 화이트 천 TV 받침 ----------
//  낮은 받침을 흰 천이 통째로 덮음: 평평한 윗면 y 0.45 (1.84 × 0.88) · 둘레로 물결치며 늘어진 천 (아래 끝 y ≈ 0.15) · 짙은 짧은 다리
function clothSkirt(a, b, rc, yTop, yHem, folds, mat, parent) {
  // 둥근 모서리 직사각형 둘레 (반 너비 a · 반 깊이 b · 모서리 반지름 rc) 를 따라 내려오는 천: 아래로 갈수록 물결이 커짐
  const N = 200, R = 5, sx = a - rc, sz = b - rc, q = (Math.PI / 2) * rc;
  const arc = (cx, cz, t0) => (s) => { const t = t0 - s / rc, c = Math.cos(t), n = Math.sin(t); return [cx + c * rc, cz + n * rc, c, n]; };
  // 오른쪽 옆 (앞→뒤) → 뒤 → 왼쪽 옆 → 앞: [길이, s → (x, z, 바깥 nx, nz)]
  const parts = [
    [2 * sz, (s) => [a, sz - s, 1, 0]], [q, arc(sx, -sz, 0)],
    [2 * sx, (s) => [sx - s, -b, 0, -1]], [q, arc(-sx, -sz, -Math.PI / 2)],
    [2 * sz, (s) => [-a, -sz + s, -1, 0]], [q, arc(-sx, sz, -Math.PI)],
    [2 * sx, (s) => [-sx + s, b, 0, 1]], [q, arc(sx, sz, Math.PI / 2)],
  ];
  const L = parts.reduce((t, [l]) => t + l, 0), pts = [];
  for (let i = 0; i < N; i++) {
    let s = (i / N) * L, k = 0;
    while (s > parts[k][0] && k < parts.length - 1) s -= parts[k++][0];
    pts.push([...parts[k][1](s), (i / N) * Math.PI * 2 * folds]);
  }
  const pos = [], idx = [];
  for (const [x, z, nx, nz, ph] of pts) {
    for (let j = 0; j <= R; j++) {
      const t = j / R, w = 0.5 + 0.5 * Math.cos(ph), off = Math.pow(t, 1.6) * (0.012 + 0.034 * w);
      const yb = yHem - 0.022 * w;
      pos.push(x + nx * off, yTop + (yb - yTop) * t, z + nz * off);
    }
  }
  for (let i = 0; i < N; i++) {
    const i2 = (i + 1) % N;
    for (let j = 0; j < R; j++) {
      const p = i * (R + 1) + j, q = i2 * (R + 1) + j;
      idx.push(p, q, p + 1, q, q + 1, p + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, mat); parent.add(m); return m;
}
function whiteClothTvStand(g, item) {
  const [cloth, shade, legC] = item.colors || ['#fbf8f2', '#e2dcd0', '#6a4a32'];
  // 짙은 짧은 다리 4 · 천 안 받침 몸 (그늘색 · 물결 틈으로 살짝 보임)
  for (const x of [-0.82, 0.82]) for (const z of [-0.33, 0.33]) cylinder(0.032, 0.026, 0.17, legC, x, 0.085, z, g, 12);
  box(1.76, 0.25, 0.8, shade, 0, 0.29, 0, g);
  // 둘레로 늘어진 천 (뒤 · 안쪽도 보이게 양면)
  clothSkirt(0.91, 0.43, 0.05, 0.44, 0.17, 30, toonMat({ color: cloth, side: THREE.DoubleSide }), g);
  // 평평한 윗면 (윗면 0.45) · 둘레 접힌 천 가장자리 말이
  puff(-0.92, 0.92, 0.415, 0.45, -0.44, 0.44, 0.017, cloth, g);
}

export const LIVING_SOFA_MODELS = {
  // ① 베이지 패브릭 2인 소파: 폭 1.96 · 등받이 쿠션 꼭대기 ≈ 0.81 · 앉는 쿠션 2 (윗면 0.40)
  beige_fabric_sofa_2: (g, item) => fabricSofa(g, item, 2),
  // ② 베이지 패브릭 1인 소파: 폭 0.96 · 같은 디자인 한 자리
  beige_fabric_sofa_1: (g, item) => fabricSofa(g, item, 1),
  white_coffee_table: whiteCoffeeTable,
  white_drawer_nightstand: whiteDrawerNightstand,
  white_cloth_tv_stand: whiteClothTvStand,
  // ⑦ 화이트 평면 TV: ㉛ 평면 TV 와 같은 화면 · 흰 테 · 짧은 책상 발 (y 0 부터 · TV 받침 · 탁자 위에 올림)
  white_flat_tv: (g, item) => flatTvBody(g, item, { stand: false }),
};
