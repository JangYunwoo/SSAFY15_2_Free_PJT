// 논현 가구 3차 [다이닝·주방 소품] 6종 모형: 당근 케이크 · 핑크 전기밥솥 · 핑크 전기 주전자 · 핑크 전자레인지 · 딸기 타르트 스탠드 · 노란 꽃 가지 화병
//  좌표: 바닥 가운데 원점 · 정면 +z (kit.js) · 모두 탁자 위에 올리는 소품 (tabletop) → 받침 없이 y = 0 부터 · 칸 가운데 작게
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';
import { microwaveBody } from './kitchen.js';

const V2 = (x, y) => new THREE.Vector2(x, y);
const UP = new THREE.Vector3(0, 1, 0);
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
// 돌림 몸체 (윤곽 [[반지름, 높이]] 를 y 축으로 돌림) · x, z 로 옮김
const lathe = (pts, mat, parent, seg = 32, x = 0, z = 0) => {
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts.map(([r, y]) => V2(r, y)), seg), typeof mat === 'string' ? toonMat(mat) : mat);
  m.position.set(x, 0, z); parent.add(m); return m;
};
// 고리 (반지름 R · 굵기 t) — 기본은 바닥에 눕힘 · arc 로 반 고리
const ring = (R, t, color, x, y, z, parent, flat = true, arc = Math.PI * 2) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, 32, arc), toonMat(color));
  m.position.set(x, y, z); if (flat) m.rotation.x = Math.PI / 2; parent.add(m); return m;
};
// 두 점 사이 막대 (가지 · 주둥이) · r2 는 끝 쪽 굵기
function bar(a, b, r, color, parent, seg = 8, r2 = r) {
  const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A);
  const m = cylinder(r2, r, d.length(), color, A.x + d.x / 2, A.y + d.y / 2, A.z + d.z / 2, parent, seg);
  m.quaternion.setFromUnitVectors(UP, d.normalize()); return m;
}
// 납작한 잎 (가운데 p · 방향 dir 로 눕힘)
function leaf(p, dir, len, color, parent) {
  const m = sphere(1, color, ...p, parent);
  m.scale.set(len * 0.38, len * 0.5, len * 0.12);
  m.quaternion.setFromUnitVectors(UP, new THREE.Vector3(...dir).normalize());
  return m;
}

export const KITCHEN_SMALL_MODELS = {
  // ⑰ 당근 케이크: 흰 접시 · 두 단 (시트 · 크림 층이 보이는 단면 · 윗면 크림) · 단 가장자리 크림 방울 · 맨 위 당근 셋 (초록 잎) · 당근 부스러기 (높이 0.27)
  carrot_cake: (g, item) => {
    const [cake, cream, carrot, leafC] = item.colors, plate = '#fdfbf7';
    lathe([[0, 0], [0.15, 0], [0.172, 0.012], [0.17, 0.017], [0, 0.017]], plate, g, 40);
    // 단: 시트 → 크림 층 → 시트 → 윗면 크림 (조금 넓게)
    const tier = (r, y, hs) => {
      cylinder(r, r, hs, cake, 0, y + hs / 2, 0, g, 36);
      cylinder(r + 0.003, r + 0.003, 0.014, cream, 0, y + hs + 0.007, 0, g, 36);
      cylinder(r, r, hs, cake, 0, y + hs * 1.5 + 0.014, 0, g, 36);
      const top = y + hs * 2 + 0.014;
      cylinder(r + 0.004, r + 0.004, 0.012, cream, 0, top + 0.006, 0, g, 36);
      return top + 0.012;
    };
    const y1 = tier(0.13, 0.017, 0.04);
    for (let i = 0; i < 10; i++) { const t = (i / 10) * Math.PI * 2; sphere(0.02, cream, Math.cos(t) * 0.112, y1 + 0.008, Math.sin(t) * 0.112, g, 1, 0.8, 1); }
    for (let i = 0; i < 5; i++) { const t = (i / 5) * Math.PI * 2 + 0.3; box(0.014, 0.008, 0.01, carrot, Math.cos(t) * 0.112, y1 + 0.026, Math.sin(t) * 0.112, g).rotation.y = t; }
    const y2 = tier(0.085, y1, 0.034);
    for (let i = 0; i < 7; i++) { const t = (i / 7) * Math.PI * 2; sphere(0.016, cream, Math.cos(t) * 0.07, y2 + 0.006, Math.sin(t) * 0.07, g, 1, 0.8, 1); }
    // 당근 셋: 가운데서 바깥으로 눕힌 주황 원뿔 · 굵은 끝에 잎 둘
    [[0.5, 0], [2.6, 0.004], [4.5, 0.002]].forEach(([t, dy]) => {
      const c = [Math.cos(t) * 0.018, y2 + 0.024 + dy, Math.sin(t) * 0.018], tip = [Math.cos(t) * 0.085, y2 + 0.01 + dy, Math.sin(t) * 0.085];
      bar(c, tip, 0.017, carrot, g, 10, 0.003);
      sphere(0.017, carrot, ...c, g);
      for (const s of [-1, 0, 1]) leaf([c[0] - Math.cos(t) * 0.012 + Math.sin(t) * s * 0.008, c[1] + 0.014, c[2] - Math.sin(t) * 0.012 - Math.cos(t) * s * 0.008], [-Math.cos(t) * 0.7 + Math.sin(t) * s * 0.6, 1.2, -Math.sin(t) * 0.7 - Math.cos(t) * s * 0.6], 0.034, leafC, g);
    });
  },

  // ㉒ 핑크 전기밥솥: 둥근 흰 몸 (작은 발) · 분홍 둥근 뚜껑 (가운데 손잡이 · 김 빠지는 꼭지) · 앞 뚜껑 여는 단추 · 앞 조작판 (화면 · 단추) · 옆 손잡이 (높이 0.28)
  pink_rice_cooker: (g, item) => {
    const [body, lid] = item.colors, deep = '#d99aa0', gold = '#d9b25a';
    for (let i = 0; i < 4; i++) { const t = (i / 4) * Math.PI * 2 + Math.PI / 4; cylinder(0.018, 0.02, 0.012, deep, Math.cos(t) * 0.1, 0.006, Math.sin(t) * 0.1, g, 12); }
    lathe([[0, 0.01], [0.115, 0.01], [0.14, 0.03], [0.155, 0.07], [0.156, 0.14], [0.15, 0.172], [0, 0.172]], body, g, 40);
    ring(0.152, 0.006, gold, 0, 0.172, 0, g); // 뚜껑 이음 금테
    lathe([[0, 0.172], [0.152, 0.172], [0.15, 0.195], [0.135, 0.228], [0.095, 0.252], [0.04, 0.262], [0, 0.263]], lid, g, 40);
    box(0.09, 0.022, 0.035, lid, 0, 0.27, 0.01, g); // 손잡이
    cylinder(0.014, 0.016, 0.012, body, 0.07, 0.252, -0.06, g, 12); // 김 꼭지
    box(0.05, 0.026, 0.03, lid, 0, 0.168, 0.15, g); // 뚜껑 여는 단추
    // 앞 조작판 (분홍 판 · 흰 화면 · 단추 둘)
    const pz = 0.152;
    box(0.13, 0.06, 0.018, lid, 0, 0.1, pz, g);
    box(0.06, 0.022, 0.006, '#fbfbf8', -0.02, 0.108, pz + 0.01, g);
    for (const dx of [0.035, -0.05]) cylinder(0.009, 0.009, 0.008, dx > 0 ? gold : body, dx, 0.088, pz + 0.01, g, 12).rotation.x = Math.PI / 2;
    for (const sx of [-1, 1]) box(0.03, 0.02, 0.05, body, sx * 0.158, 0.145, 0, g); // 옆 손잡이
  },

  // ㉓ 핑크 전기 주전자: 진분홍 받침 (불빛 띠) · 분홍 둥근 몸 · 뚜껑 + 꼭지 · 오른쪽 주둥이 · 위로 넘어가는 둥근 손잡이 (높이 0.28)
  pink_electric_kettle: (g, item) => {
    const [pot, shade] = item.colors, light = '#fbf6f2';
    lathe([[0, 0], [0.098, 0], [0.104, 0.012], [0.1, 0.028], [0, 0.028]], shade, g, 36);
    box(0.03, 0.008, 0.006, light, 0, 0.014, 0.102, g); // 받침 불빛
    lathe([[0, 0.028], [0.08, 0.028], [0.092, 0.05], [0.094, 0.1], [0.085, 0.15], [0.068, 0.185], [0.055, 0.195], [0, 0.195]], pot, g, 36);
    ring(0.091, 0.005, shade, 0, 0.06, 0, g); // 몸 아래 띠
    lathe([[0, 0.193], [0.058, 0.193], [0.052, 0.205], [0.03, 0.214], [0, 0.216]], shade, g, 28);
    sphere(0.014, pot, 0, 0.222, 0, g);
    // 주둥이 (아래 굵고 끝 가늘게) · 끝 입술
    bar([0.075, 0.09, 0], [0.145, 0.165, 0], 0.024, pot, g, 12, 0.012);
    sphere(0.012, pot, 0.145, 0.165, 0, g);
    // 손잡이: 위로 넘어가는 반 고리 (앞을 봄) · 양 끝 받침
    ring(0.068, 0.012, shade, -0.005, 0.195, 0, g, false, Math.PI);
    for (const sx of [-1, 1]) sphere(0.016, shade, -0.005 + sx * 0.068, 0.193, 0, g, 1, 0.7, 1);
  },

  // ㉔ 핑크 전자레인지: 2차 전자레인지 모양 (받침 없이) · 분홍 몸 · 짙은 유리문 · 흰 조작판 + 분홍 단추 · 금색 다이얼 (높이 0.29 · 너비 0.5)
  pink_microwave: (g, item) => {
    const [body, door] = item.colors;
    microwaveBody(g, 0, { body, door, win: '#4e4248', ctrl: '#fbf6f2', foot: '#d99aa0', button: body, dial: '#d9b25a', screen: '#5a4a50' });
  },

  // ㉗ 딸기 타르트 스탠드: 흰 케이크 스탠드 (발 · 기둥 + 마디 · 넓은 접시 + 테) · 위 타르트 (물결 테 · 크림) · 딸기 아홉 (높이 0.3)
  strawberry_tart_stand: (g, item) => {
    const [stand, tart, berry] = item.colors, cream = '#fbf6ee', calyx = '#6e9a4a';
    lathe([[0, 0], [0.085, 0], [0.087, 0.012], [0.06, 0.024], [0.03, 0.04], [0.02, 0.05], [0, 0.05]], stand, g, 36);
    cylinder(0.018, 0.02, 0.12, stand, 0, 0.11, 0, g, 16);
    sphere(0.03, stand, 0, 0.1, 0, g, 1, 0.6, 1);
    lathe([[0, 0.165], [0.035, 0.165], [0.15, 0.178], [0.168, 0.186], [0.168, 0.192], [0, 0.192]], stand, g, 40);
    ring(0.166, 0.006, stand, 0, 0.191, 0, g);
    // 타르트: 테 (물결 방울 둘레) · 크림
    const ty = 0.192;
    lathe([[0, ty], [0.118, ty], [0.13, ty + 0.012], [0.13, ty + 0.032], [0.112, ty + 0.034], [0, ty + 0.034]], tart, g, 32);
    for (let i = 0; i < 18; i++) { const t = (i / 18) * Math.PI * 2; sphere(0.014, tart, Math.cos(t) * 0.122, ty + 0.032, Math.sin(t) * 0.122, g, 1, 0.8, 1); }
    cylinder(0.11, 0.112, 0.012, cream, 0, ty + 0.038, 0, g, 32);
    // 딸기 (끝이 위 · 같은 모양 하나를 돌려 씀) · 초록 꼭지
    const bGeo = new THREE.LatheGeometry([[0, 0], [0.018, 0.003], [0.026, 0.014], [0.024, 0.028], [0.014, 0.042], [0, 0.048]].map(([r, y]) => V2(r, y)), 16);
    const bMat = toonMat(berry), by = ty + 0.04;
    const pts = [[0, 0, 0]];
    for (let i = 0; i < 8; i++) { const t = (i / 8) * Math.PI * 2 + 0.2; pts.push([Math.cos(t) * 0.075, Math.sin(t) * 0.075, i + 1]); }
    for (const [x, z, i] of pts) {
      const m = new THREE.Mesh(bGeo, bMat); m.position.set(x, by - 0.002, z);
      m.rotation.set((rnd(i) - 0.5) * 0.5 + (z ? Math.sign(z) * 0.25 : 0), rnd(i, 2) * 3, (rnd(i, 1) - 0.5) * 0.5 - (x ? Math.sign(x) * 0.25 : 0));
      if (!i) m.scale.setScalar(1.2);
      g.add(m);
    }
    cylinder(0.012, 0.004, 0.008, calyx, 0, by + 0.002, 0, g, 6); // 가운데 딸기 꼭지 대신 민트 잎 둘
    for (const s of [-1, 1]) leaf([s * 0.012, by + 0.062, 0.006], [s, 0.6, 0.3], 0.03, calyx, g);
  },

  // ㉘ 노란 꽃 가지 화병: 둥근 흰 화병 (좁은 목 · 벌어진 입) · 갈색 가지 넷 (곁가지) · 가지 끝을 따라 노란 꽃 (가운데 점) · 초록 잎 (높이 0.56)
  yellow_flower_branch_vase: (g, item) => {
    const [flower, branch, leafC, vase] = item.colors, eye = '#c88a2a';
    lathe([[0, 0], [0.05, 0], [0.066, 0.025], [0.072, 0.065], [0.062, 0.105], [0.036, 0.135], [0.028, 0.15], [0.034, 0.168], [0.04, 0.172], [0.036, 0.175], [0.026, 0.16], [0, 0.16]], dbl(vase), g, 32);
    cylinder(0.026, 0.026, 0.004, '#8a7a6a', 0, 0.162, 0, g, 16); // 입 안 그늘
    const fGeo = new THREE.SphereGeometry(1, 12, 8), fMat = toonMat(flower), eMat = toonMat(eye);
    let n = 0;
    const bloom = (p, r) => {
      const m = new THREE.Mesh(fGeo, fMat); m.position.set(...p); m.scale.set(r, r * 0.7, r); g.add(m);
      const e = new THREE.Mesh(fGeo, eMat); e.position.set(p[0], p[1] + r * 0.55, p[2] + r * 0.2); e.scale.setScalar(r * 0.35); g.add(e);
      n++;
    };
    // 가지: [밑동 → 가운데 → 끝] · 끝 쪽 곁가지 하나 · 가지를 따라 꽃 · 잎
    const B = [
      [[-0.01, 0.15, 0], [-0.09, 0.34, 0.02], [-0.17, 0.5, 0.04]],
      [[0.005, 0.15, 0.005], [0.03, 0.36, -0.03], [0.02, 0.56, -0.02]],
      [[0.01, 0.15, 0], [0.1, 0.31, 0.03], [0.19, 0.44, 0.06]],
      [[0, 0.15, 0.008], [-0.03, 0.3, 0.08], [-0.07, 0.42, 0.13]],
    ];
    B.forEach(([a, b, c], k) => {
      bar(a, b, 0.008, branch, g, 6, 0.006);
      bar(b, c, 0.006, branch, g, 6, 0.0035);
      const mid = b.map((v, i) => v + (c[i] - v) * 0.4), side = [mid[0] + (k % 2 ? 0.06 : -0.06), mid[1] + 0.07, mid[2] + 0.03];
      bar(mid, side, 0.004, branch, g, 6, 0.0025);
      // 꽃: 위쪽 가지 · 곁가지 끝
      for (let i = 0; i < 6; i++) {
        const t = 0.15 + i * 0.17, p = b.map((v, j) => v + (c[j] - v) * t);
        const off = (i % 2 ? 1 : -1) * 0.018;
        bloom([p[0] + off, p[1] + 0.006, p[2] + (rnd(k * 9 + i) - 0.3) * 0.03], 0.017 + rnd(k, i) * 0.006);
      }
      bloom(c, 0.02);
      bloom(side, 0.018);
      for (let i = 0; i < 2; i++) { const t = 0.3 + i * 0.35, p = a.map((v, j) => v + (b[j] - v) * t), s = i % 2 ? 1 : -1; leaf([p[0] + s * 0.02, p[1], p[2] + 0.01], [s, 0.8, 0.3], 0.05, leafC, g); }
      leaf([mid[0] - 0.015, mid[1] - 0.01, mid[2] + 0.015], [-0.6, 0.7, 0.5], 0.04, leafC, g);
    });
  },
};
