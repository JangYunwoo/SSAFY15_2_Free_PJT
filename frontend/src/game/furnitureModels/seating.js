// 논현 가구점 [의자·소파] 모형 5종: 앉는 자리 윗면은 모두 y 0.40 (items.json seatH) · 앉는 면 깊이 0.5 안
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
// 바닥에 눕힌 납작한 고리 (나이테 · 윗면 무늬): y 높이 · 반지름 r0~r1
const flatRing = (r0, r1, color, x, y, z, parent) => {
  const m = new THREE.Mesh(r0 > 0 ? new THREE.RingGeometry(r0, r1, 36) : new THREE.CircleGeometry(r1, 20), toonMat(color));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); parent.add(m); return m;
};
// 가로로 눕힌 원기둥: 'x' = 좌우로 · 'z' = 앞뒤로
const rod = (axis, r, len, color, x, y, z, parent, seg = 12) => {
  const m = cylinder(r, r, len, color, x, y, z, parent, seg);
  if (axis === 'x') m.rotation.z = Math.PI / 2; else m.rotation.x = Math.PI / 2;
  return m;
};

export const SEATING_MODELS = {
  // ③ 자작나무 그루터기 스툴: 지름 0.5 · 높이 0.40 · 흰 껍질에 짧은 검은 가로 무늬 · 윗면 나이테
  birch_stump_stool: (g, item) => {
    const [bark, mark, top, ring] = item.colors || ['#e8e4dc', '#3a3530', '#f2e6c8', '#d9c49a'];
    // 몸통: 밑동이 살짝 퍼진 통나무 · 윗가장자리 둥근 껍질 테
    cylinder(0.246, 0.262, 0.36, bark, 0, 0.21, 0, g, 32);
    cylinder(0.262, 0.28, 0.03, bark, 0, 0.015, 0, g, 32);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.236, 0.012, 8, 40), toonMat(bark));
    rim.rotation.x = Math.PI / 2; rim.position.y = 0.388; g.add(rim);
    // 잘린 윗면 (윗면 y 0.40) · 가장자리 형성층 띠 · 나이테 · 가운데 심
    cylinder(0.238, 0.238, 0.02, top, 0, 0.39, 0, g, 32);
    flatRing(0.212, 0.236, ring, 0, 0.4015, 0, g);
    for (const r of [0.045, 0.095, 0.145, 0.185]) flatRing(r, r + 0.008, ring, 0.008, 0.4015, 0.006, g);
    flatRing(0, 0.016, ring, 0.008, 0.4015, 0.006, g);
    // 껍질 무늬: 짧은 검은 가로 줄 (겉면 접선 방향) · 굵은 옹이 몇 개
    for (let i = 0; i < 34; i++) {
      const a = rnd(i, 1) * Math.PI * 2, y = 0.05 + rnd(i, 2) * 0.32, r = 0.262 - y * 0.045;
      box(0.04 + rnd(i, 3) * 0.08, 0.012 + rnd(i, 4) * 0.01, 0.012, mark, Math.sin(a) * r, y, Math.cos(a) * r, g).rotation.y = a;
    }
    for (const [a, y] of [[0.4, 0.2], [2.3, 0.12], [4.1, 0.27]]) sphere(0.026, mark, Math.sin(a) * 0.252, y, Math.cos(a) * 0.252, g, 1.2, 0.8, 0.4).rotation.y = a;
  },

  // ④ 크림 2인 소파: 너비 1.92 · 등받이 0.85 · 둥글게 말린 팔걸이 · 등쿠션 2 · 앉는 쿠션 2 (윗면 0.40) · 짧은 다리
  cream_sofa: (g, item) => {
    const [hide, shade, seam] = item.colors || ['#f3ead6', '#dccdae', '#c9b893'];
    // 짧은 다리 · 받침 (앞에 솔기 한 줄)
    for (const sx of [-0.84, 0.84]) for (const sz of [-0.36, 0.36]) cylinder(0.035, 0.028, 0.08, seam, sx, 0.04, sz, g, 10);
    box(1.6, 0.24, 0.84, shade, 0, 0.2, 0, g);
    box(1.44, 0.014, 0.01, seam, 0, 0.28, 0.421, g);
    // 등받이 틀 (y 0.28 ~ 0.85) · 등쿠션 2 (살짝 뒤로 누움)
    box(1.62, 0.57, 0.22, hide, 0, 0.565, -0.32, g);
    for (const sx of [-0.36, 0.36]) {
      const c = box(0.7, 0.44, 0.18, hide, sx, 0.63, -0.17, g); c.rotation.x = -0.14;
      box(0.6, 0.012, 0.01, seam, sx, 0.84, -0.22, g).rotation.x = -0.14;
    }
    // 앉는 쿠션 2: 윗면 y 0.40 · z -0.11 ~ 0.41 (깊이 0.52) · 앞 솔기
    for (const sx of [-0.37, 0.37]) {
      box(0.72, 0.12, 0.52, hide, sx, 0.34, 0.15, g);
      box(0.62, 0.012, 0.01, seam, sx, 0.335, 0.412, g);
    }
    // 팔걸이: 몸통 + 바깥으로 살짝 벌어진 말린 윗부분 + 앞 소용돌이 면
    for (const s of [-1, 1]) {
      box(0.22, 0.44, 0.84, hide, s * 0.84, 0.3, 0, g);
      rod('z', 0.12, 0.86, hide, s * 0.86, 0.53, 0, g, 18);
      for (const z of [-0.43, 0.43]) sphere(0.12, hide, s * 0.86, 0.53, z, g, 1, 1, 0.32);
      const t = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.008, 6, 20), toonMat(seam));
      t.position.set(s * 0.86, 0.52, 0.466); g.add(t);
    }
  },

  // ⑧ 통나무 암체어: 둥근 통나무 틀 · 등받이 세로 통나무 2 · 분홍 방석 (윗면 0.40) · 등받이 꼭대기 0.98
  log_armchair: (g, item) => {
    const [log, bark, cut, cush, cushS] = item.colors || ['#5a4636', '#3b2d22', '#c9a878', '#e8d3cc', '#cdb2aa'];
    const X = 0.38, ZF = 0.3, ZB = -0.27;
    // 기둥: 통나무 + 껍질 띠 + 윗면 단면 (나이테 테두리)
    const post = (x, z, h, r) => {
      cylinder(r, r * 1.06, h, log, x, h / 2, z, g, 12);
      cylinder(r * 1.05, r * 1.08, 0.035, bark, x, h * (0.3 + rnd(x + z, 1) * 0.3), z, g, 12);
      cylinder(r * 0.88, r * 0.88, 0.014, cut, x, h + 0.004, z, g, 12);
      flatRing(r * 0.42, r * 0.5, bark, x, h + 0.0115, z, g);
    };
    for (const s of [-1, 1]) { post(s * X, ZF, 0.6, 0.068); post(s * X, ZB, 0.98, 0.07); }
    // 옆 가로대 (앞뒤): 팔걸이 y 0.55 · 아래 0.18
    for (const s of [-1, 1]) {
      rod('z', 0.05, ZF - ZB, log, s * X, 0.55, (ZF + ZB) / 2, g, 10);
      rod('z', 0.042, ZF - ZB, log, s * X, 0.18, (ZF + ZB) / 2, g, 10);
      sphere(0.03, bark, s * (X + 0.035), 0.56, 0.02, g, 0.5, 1, 1.6);
    }
    // 등받이: 위 · 아래 가로대 + 세로 통나무 2
    rod('x', 0.062, 2 * X, log, 0, 0.88, ZB, g, 12);
    rod('x', 0.045, 2 * X, log, 0, 0.3, ZB, g, 10);
    for (const x of [-0.11, 0.11]) { cylinder(0.048, 0.05, 0.56, log, x, 0.59, ZB, g, 10); cylinder(0.052, 0.052, 0.03, bark, x, 0.5 + x, ZB, g, 10); }
    // 앞 가로대 · 앉는 판 · 방석 (윗면 y 0.40 · z -0.22 ~ 0.30)
    rod('x', 0.055, 2 * X, log, 0, 0.2, ZF, g, 12);
    box(0.66, 0.06, 0.56, log, 0, 0.25, 0.02, g);
    box(0.66, 0.04, 0.54, cushS, 0, 0.3, 0.04, g);
    box(0.63, 0.1, 0.52, cush, 0, 0.35, 0.04, g);
  },

  // ⑫ 철제 원목 벤치: 노란 원목 가로 널 (앉는 판 윗면 0.40 · 등받이 0.95) · 검은 주물 팔걸이 · 다리 (소용돌이)
  iron_wood_bench: (g, item) => {
    const [wood, shade, iron] = item.colors || ['#f0d68a', '#d2b568', '#1e1e22'];
    const XF = 0.86, R = 0.028, im = toonMat(iron);
    const tube = (x, pts, r = R) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([z, y]) => new THREE.Vector3(x, y, z)));
      g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(12, pts.length * 8), r, 8), im));
      for (const [z, y] of [pts[0], pts[pts.length - 1]]) sphere(r, im, x, y, z, g);
    };
    // 앉는 판: 널 4 장 (윗면 y 0.40) · 아래 받침 (음영)
    for (const z of [0.27, 0.15, 0.03, -0.09]) box(1.76, 0.045, 0.1, wood, 0, 0.3775, z, g);
    for (const x of [-0.42, 0.42]) box(0.05, 0.03, 0.44, shade, x, 0.34, 0.09, g);
    // 등받이 널 4 장 (뒤로 살짝 누움) · 양끝 볼트
    for (let i = 0; i < 4; i++) {
      const y = 0.52 + i * 0.125, z = -0.18 - (y - 0.45) * 0.2;
      box(1.76, 0.1, 0.035, wood, 0, y, z, g).rotation.x = -0.2;
      for (const s of [-1, 1]) sphere(0.012, iron, s * 0.8, y, z + 0.02, g);
    }
    for (const x of [-0.42, 0.42]) box(0.05, 0.42, 0.025, shade, x, 0.7, -0.27, g).rotation.x = -0.2;
    // 주물 옆틀 (양쪽): 뒤 기둥 · 앞다리 · 앉는 판 받침 · 팔걸이 + 앞 소용돌이 · 발
    for (const s of [-1, 1]) {
      const x = s * XF;
      tube(x, [[-0.3, 0.01], [-0.27, 0.16], [-0.24, 0.36], [-0.25, 0.6], [-0.33, 0.95]]);
      tube(x, [[0.28, 0.01], [0.25, 0.18], [0.26, 0.36], [0.28, 0.46]]);
      tube(x, [[0.3, 0.335], [0.02, 0.34], [-0.25, 0.335]], 0.022);
      tube(x, [[-0.255, 0.6], [0, 0.635], [0.2, 0.64], [0.31, 0.6], [0.33, 0.52], [0.28, 0.46], [0.22, 0.49], [0.23, 0.55], [0.28, 0.555]]);
      for (const z of [0.31, -0.33]) sphere(0.045, im, x, 0.02, z, g, 0.8, 0.45, 1.2);
    }
  },

  // ⑭ 화이트 버튼 벤치: 0.8 × 0.48 사각 쿠션 (윗면 0.40) · 단추 6 개 오목 자국 · 네 다리 · 옆 높이 조절 손잡이
  white_button_bench: (g, item) => {
    const [white, shade, btn] = item.colors || ['#f6f6f4', '#dadad6', '#c8c8c4'];
    // 쿠션 (윗면 y 0.40) · 아래 음영 띠 · 틀
    box(0.8, 0.12, 0.48, white, 0, 0.34, 0, g);
    box(0.76, 0.03, 0.44, shade, 0, 0.27, 0, g);
    box(0.7, 0.08, 0.38, white, 0, 0.225, 0, g);
    // 다리 4 · 옆 손잡이
    for (const x of [-0.31, 0.31]) for (const z of [-0.15, 0.15]) box(0.056, 0.26, 0.056, white, x, 0.13, z, g);
    for (const s of [-1, 1]) rod('x', 0.034, 0.04, btn, s * 0.37, 0.23, 0, g, 14);
    // 단추 6 개: 오목 자국(음영 원) + 단추
    for (const x of [-0.24, 0, 0.24]) for (const z of [-0.1, 0.1]) {
      sphere(0.042, shade, x, 0.4, z, g, 1, 0.12, 1);
      sphere(0.018, btn, x, 0.404, z, g, 1, 0.55, 1);
    }
  },
};
