// 논현 가구 모형 [욕실·세탁]: 드럼 세탁기 · 샤워 부스 · 벽걸이 샤워기 · 수건걸이
//  좌표: 바닥 가운데 원점 · 정면 +z · 1×1 칸 안 · 벽걸이는 뒤가 z = -0.5 (벽) 에 붙음 (kit.js)
import { THREE, box, sphere, cylinder, toonMat, glass } from './kit.js';

// 앞(+z)을 보는 원통 (문 · 손잡이) · 가로(x)로 누운 원통 (봉)
const front = (m) => { m.rotation.x = Math.PI / 2; return m; };
const side = (m) => { m.rotation.z = Math.PI / 2; return m; };
// 고리 (반지름 R · 굵기 t) — 기본은 앞을 봄
const ring = (R, t, color, x, y, z, parent, arc = Math.PI * 2) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, 36, arc), typeof color === 'object' && !color.isColor ? color : toonMat(color));
  m.position.set(x, y, z); parent.add(m); return m;
};
// 곡선 관 (호스): 점 목록을 지나는 부드러운 관
const hose = (pts, r, color, parent) => {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const m = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, r, 8), toonMat(color)); parent.add(m); return m;
};
const col = (item, i, d) => item?.colors?.[i] ?? d;

export const BATH_MODELS = {
  // ⑩ 드럼 세탁기: 흰 네모 몸통 · 아래 그늘 받침 · 위 앞 조작부 (세제 서랍 · 다이얼 · 표시창 · 단추) · 앞 가운데 둥근 유리문 · 아래 필터 덮개 · 윗면 0.88
  drum_washer: (g, item) => {
    const body = col(item, 0, '#f6f6f4'), shade = col(item, 1, '#dcdcd8'), rim = col(item, 2, '#b8bcc2'), gl = col(item, 3, '#3a3e48'), panel = col(item, 4, '#8a8e96');
    const W = 0.7, D = 0.64, zf = D / 2;
    box(W - 0.06, 0.06, D - 0.06, shade, 0, 0.03, 0, g);
    box(W, 0.78, D, body, 0, 0.45, 0, g);
    box(W - 0.02, 0.014, D - 0.02, shade, 0, 0.845, 0, g);
    box(W, 0.035, D, body, 0, 0.865, 0, g);
    // 조작부 띠: 왼쪽 세제 서랍 (손잡이 홈) · 다이얼 · 표시창 (불빛 글자) · 단추 셋
    box(W - 0.04, 0.12, 0.016, shade, 0, 0.775, zf, g);
    box(0.2, 0.085, 0.02, body, -0.2, 0.775, zf + 0.008, g);
    box(0.1, 0.012, 0.012, panel, -0.2, 0.795, zf + 0.02, g);
    front(cylinder(0.042, 0.046, 0.03, panel, -0.01, 0.775, zf + 0.015, g, 20));
    front(cylinder(0.03, 0.03, 0.012, hexMix(panel), -0.01, 0.775, zf + 0.032, g, 16));
    box(0.13, 0.06, 0.012, '#2a2e36', 0.13, 0.78, zf + 0.012, g);
    box(0.07, 0.016, 0.006, '#8ad0e8', 0.12, 0.785, zf + 0.02, g);
    for (const x of [0.24, 0.29]) sphere(0.016, panel, x, 0.775, zf + 0.012, g, 1, 1, 0.6);
    // 둥근 문: 바깥 테 → 안 테 → 짙은 유리 (살짝 볼록) → 안쪽 통 고리 · 반짝 · 오른쪽 손잡이
    const dy = 0.42, dz = zf + 0.012;
    front(cylinder(0.255, 0.255, 0.024, rim, 0, dy, dz, g, 40));
    ring(0.215, 0.026, hexMix(rim, '#ffffff', 0.35), 0, dy, dz + 0.018, g);
    front(cylinder(0.195, 0.195, 0.02, gl, 0, dy, dz + 0.016, g, 36));
    sphere(0.19, gl, 0, dy, dz + 0.02, g, 1, 1, 0.16);
    ring(0.12, 0.008, hexMix(gl, '#ffffff', 0.2), 0, dy, dz + 0.04, g);
    sphere(0.05, '#ffffff', -0.08, dy + 0.09, dz + 0.045, g, 1, 0.5, 0.2).rotation.z = 0.6;
    sphere(0.018, '#ffffff', -0.12, dy + 0.02, dz + 0.045, g, 1, 1, 0.3);
    box(0.035, 0.11, 0.035, rim, 0.215, dy, dz + 0.03, g);
    // 아래 필터 덮개
    box(W - 0.14, 0.07, 0.01, shade, 0, 0.12, zf + 0.002, g);
    front(cylinder(0.02, 0.02, 0.01, rim, 0.24, 0.12, zf + 0.008, g, 12));
  },

  // ⑪ 샤워 부스: 흰 받침 · 네 귀 기둥 · 흰 지붕 · 뒤 흰 벽판 (안에 은색 샤워 기둥 · 둥근 해바라기 머리 · 손 샤워기 · 수전 · 작은 선반) · 양옆 + 앞 반투명 유리 · 앞문 손잡이 · 높이 2.0
  shower_booth: (g, item) => {
    const frame = col(item, 0, '#e8e8ea'), gc = col(item, 1, '#dde6ea'), metal = col(item, 2, '#b8bcc2');
    const W = 0.9, h = W / 2, top = 1.94, wall = hexMix(frame, '#ffffff', 0.4);
    box(W, 0.1, W, frame, 0, 0.05, 0, g);
    box(W - 0.1, 0.02, W - 0.1, hexMix(frame, '#9aa0a8', 0.25), 0, 0.105, 0, g);
    cylinder(0.04, 0.04, 0.008, metal, 0, 0.118, 0.05, g, 16);
    // 뒤 벽판 (가로 줄눈)
    box(W - 0.04, top - 0.1, 0.03, wall, 0, (top + 0.1) / 2, -h + 0.02, g);
    for (const y of [0.55, 1.0, 1.45]) box(W - 0.1, 0.008, 0.005, frame, 0, y, -h + 0.037, g);
    // 안쪽 (유리보다 먼저): 수전 · 샤워 기둥 · 위로 꺾인 팔 · 해바라기 머리 · 손 샤워기 · 호스
    const sx = 0.14, pz = -h + 0.07;
    box(0.16, 0.06, 0.05, metal, sx, 1.0, -h + 0.06, g);
    front(cylinder(0.025, 0.025, 0.05, metal, sx + 0.1, 1.0, -h + 0.07, g, 12));
    front(cylinder(0.025, 0.025, 0.05, metal, sx - 0.1, 1.0, -h + 0.07, g, 12));
    cylinder(0.015, 0.015, 0.74, metal, sx, 1.37, pz, g, 10);
    sphere(0.02, metal, sx, 1.74, pz, g);
    front(cylinder(0.013, 0.013, 0.18, metal, sx, 1.74, pz + 0.09, g, 10));
    cylinder(0.11, 0.1, 0.025, metal, sx, 1.72, pz + 0.18, g, 28);
    cylinder(0.09, 0.09, 0.004, hexMix(metal, '#5a5e66', 0.4), sx, 1.706, pz + 0.18, g, 24);
    box(0.04, 0.05, 0.04, metal, sx, 1.45, pz + 0.02, g);
    const hand = cylinder(0.018, 0.022, 0.2, metal, sx, 1.42, pz + 0.05, g, 10); hand.rotation.x = -0.25;
    front(cylinder(0.04, 0.035, 0.03, metal, sx, 1.53, pz + 0.08, g, 16)).rotation.x = Math.PI / 2 - 0.5;
    hose([[sx, 1.32, pz + 0.03], [sx - 0.05, 1.15, pz + 0.06], [sx - 0.02, 1.02, pz + 0.07], [sx + 0.05, 0.98, pz + 0.04]], 0.009, hexMix(metal, '#5a5e66', 0.4), g);
    // 왼쪽 위 작은 선반 · 병 둘
    box(0.22, 0.02, 0.1, metal, -0.26, 1.15, -h + 0.08, g);
    cylinder(0.03, 0.03, 0.12, '#bfe0e6', -0.3, 1.22, -h + 0.08, g, 12);
    cylinder(0.026, 0.026, 0.09, '#f0c8d0', -0.22, 1.205, -h + 0.08, g, 12);
    // 네 귀 기둥 · 지붕 · 앞 위아래 테
    for (const x of [-h + 0.025, h - 0.025]) for (const z of [-h + 0.025, h - 0.025]) box(0.05, top - 0.1, 0.05, frame, x, (top + 0.1) / 2, z, g);
    box(W, 0.07, W, frame, 0, top + 0.03, 0, g);
    box(W - 0.06, 0.04, 0.04, frame, 0, top - 0.02, h - 0.025, g);
    box(W - 0.06, 0.04, 0.04, frame, 0, 0.12, h - 0.025, g);
    // 앞문 가운데 세로 테 · 손잡이
    box(0.03, top - 0.12, 0.035, frame, -0.02, (top + 0.12) / 2, h - 0.025, g);
    cylinder(0.014, 0.014, 0.36, metal, 0.06, 1.05, h - 0.01, g, 10);
    for (const y of [0.88, 1.22]) front(cylinder(0.012, 0.012, 0.03, metal, 0.06, y, h - 0.02, g, 8));
    // 유리 (마지막): 양옆 · 앞 (반투명)
    const GM = glass(gc, 0.3);
    for (const s of [-1, 1]) box(0.015, top - 0.1, W - 0.06, GM, s * (h - 0.015), (top + 0.1) / 2, 0, g);
    box(W - 0.06, top - 0.1, 0.015, GM, 0, (top + 0.1) / 2, h - 0.02, g);
  },

  // ⑫ 벽걸이 샤워기: 벽에 세운 회색 봉 (1.0 → 2.0) · 위에서 앞으로 꺾인 팔 끝 둥근 해바라기 머리 · 봉에 걸린 손 샤워기 · 아래 가로 수전 · 늘어진 호스
  wall_shower: (g, item) => {
    const metal = col(item, 0, '#6a6e76'), shade = col(item, 1, '#4a4e56'), hi = hexMix(metal, '#ffffff', 0.35);
    const z0 = -0.5, rz = -0.43;
    // 벽 받침판 (아래 수전 둘 · 가운데 고정쇠 · 위)
    for (const [x, y] of [[-0.1, 1.0], [0.1, 1.0], [0, 1.5], [0, 2.0]]) front(cylinder(0.04, 0.045, 0.02, shade, x, y, z0 + 0.01, g, 20));
    // 가로 수전: 벽에서 나온 다리 둘 · 몸통 · 양 끝 손잡이 · 아래 호스 꼭지
    for (const x of [-0.1, 0.1]) front(cylinder(0.018, 0.018, 0.06, metal, x, 1.0, z0 + 0.045, g, 10));
    side(cylinder(0.035, 0.035, 0.3, metal, 0, 1.0, rz, g, 16));
    for (const s of [-1, 1]) {
      side(cylinder(0.045, 0.045, 0.04, shade, s * 0.17, 1.0, rz, g, 16));
      box(0.025, 0.07, 0.025, metal, s * 0.17, 1.05, rz, g);
    }
    cylinder(0.016, 0.016, 0.05, metal, 0.06, 0.96, rz, g, 10);
    // 세운 봉 · 가운데 고정쇠
    cylinder(0.02, 0.02, 1.0, metal, 0, 1.5, rz, g, 12);
    front(cylinder(0.012, 0.012, 0.06, shade, 0, 1.5, z0 + 0.04, g, 8));
    // 위: 꺾임 · 앞으로 뻗은 팔 · 해바라기 머리 (아래 짙은 판 · 물 구멍)
    sphere(0.028, metal, 0, 2.0, rz, g);
    front(cylinder(0.012, 0.012, 0.06, shade, 0, 2.0, z0 + 0.04, g, 8));
    front(cylinder(0.018, 0.018, 0.22, metal, 0, 2.0, rz + 0.11, g, 10));
    sphere(0.024, metal, 0, 2.0, rz + 0.22, g);
    cylinder(0.02, 0.02, 0.05, metal, 0, 1.975, rz + 0.22, g, 10);
    cylinder(0.13, 0.12, 0.035, metal, 0, 1.94, rz + 0.22, g, 32);
    cylinder(0.105, 0.105, 0.004, shade, 0, 1.921, rz + 0.22, g, 28);
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; sphere(0.008, hi, Math.cos(a) * 0.06, 1.918, rz + 0.22 + Math.sin(a) * 0.06, g, 1, 0.4, 1); }
    sphere(0.06, hi, -0.05, 1.958, rz + 0.18, g, 1, 0.12, 0.6);
    // 손 샤워기: 봉에 낀 고정쇠 · 비스듬한 손잡이 · 앞을 보는 머리
    box(0.05, 0.07, 0.05, shade, 0, 1.62, rz + 0.01, g);
    const hand = cylinder(0.02, 0.025, 0.24, metal, 0, 1.6, rz + 0.06, g, 12); hand.rotation.x = -0.28;
    const head = front(cylinder(0.055, 0.045, 0.04, metal, 0, 1.73, rz + 0.1, g, 20)); head.rotation.x = Math.PI / 2 - 0.5;
    const face = front(cylinder(0.042, 0.042, 0.006, shade, 0, 1.738, rz + 0.12, g, 20)); face.rotation.x = Math.PI / 2 - 0.5;
    // 호스: 손잡이 아래 → 앞으로 늘어진 고리 → 수전 꼭지
    hose([[0, 1.48, rz + 0.03], [0.03, 1.3, rz + 0.08], [0.12, 1.02, rz + 0.12], [0.11, 0.9, rz + 0.07], [0.06, 0.93, rz + 0.01]], 0.011, shade, g);
  },

  // ⑬ 수건걸이: 벽에 붙은 회색 철 선반 (살 다섯 줄 · 옆 판) 위에 돌돌 만 흰 수건 둘 · 아래 가로봉에 걸린 하늘빛 수건 · 선반 1.5
  towel_rack: (g, item) => {
    const metal = col(item, 0, '#6a6e76'), towel = col(item, 1, '#f6f6f4'), hang = col(item, 2, '#dce4ea');
    const z0 = -0.5, zf = -0.22, Y = 1.5, L = 0.76, tShade = hexMix(towel, '#9aa0a8', 0.35);
    // 벽 띠 · 양옆 세로 띠 (선반 → 아래 봉까지)
    box(L + 0.04, 0.05, 0.02, metal, 0, Y, z0 + 0.01, g);
    for (const s of [-1, 1]) {
      box(0.03, 0.44, 0.02, metal, s * 0.37, Y - 0.2, z0 + 0.01, g);
      // 옆 판: 선반 깊이 · 앞 끝 살짝 솟음
      box(0.025, 0.035, zf - z0, metal, s * 0.385, Y, (z0 + zf) / 2, g);
      box(0.025, 0.06, 0.025, metal, s * 0.385, Y + 0.02, zf, g);
      // 아래 봉 팔
      box(0.022, 0.022, 0.14, metal, s * 0.37, Y - 0.38, z0 + 0.07, g);
      sphere(0.02, metal, s * 0.37, Y - 0.38, z0 + 0.14, g);
    }
    // 선반 살 (앞 살은 조금 굵고 높게)
    for (let i = 0; i < 5; i++) { const z = z0 + 0.04 + i * 0.055; side(cylinder(0.011, 0.011, L, metal, 0, Y + 0.005, z, g, 8)); }
    side(cylinder(0.016, 0.016, L, metal, 0, Y + 0.035, zf, g, 10));
    // 돌돌 만 수건 둘: 앞(+z)을 보는 두루마리 · 앞면 감긴 줄 · 끝자락
    for (const x of [-0.13, 0.07]) {
      const r = 0.085, cy = Y + 0.016 + r, cz = (z0 + zf) / 2 + 0.01;
      front(cylinder(r, r, 0.24, towel, x, cy, cz, g, 24));
      ring(r * 0.62, 0.008, tShade, x, cy, cz + 0.121, g);
      ring(r * 0.3, 0.008, tShade, x, cy, cz + 0.121, g);
      box(0.11, 0.012, 0.22, towel, x + 0.03, cy - r + 0.01, cz, g).rotation.z = 0.15;
    }
    // 아래 가로봉 · 걸린 수건 (봉 위로 접힘 · 앞 자락 길게 · 아래 줄무늬)
    const by = Y - 0.38, bz = z0 + 0.13;
    side(cylinder(0.014, 0.014, 0.72, metal, 0, by, bz, g, 10));
    side(cylinder(0.026, 0.026, 0.34, hang, 0, by + 0.005, bz, g, 12));
    box(0.34, 0.26, 0.02, hexMix(hang, '#8a96a4', 0.2), 0, by - 0.13, bz - 0.022, g);
    box(0.34, 0.36, 0.022, hang, 0, by - 0.18, bz + 0.022, g);
    for (const y of [by - 0.3, by - 0.325]) box(0.342, 0.012, 0.005, hexMix(hang, '#7a8ea4', 0.4), 0, y, bz + 0.035, g);
  },
};

// 두 색 섞기 (#rrggbb · t 0 → a, 1 → b) — 기본은 살짝 밝게
function hexMix(a, b = '#ffffff', t = 0.25) {
  const A = new THREE.Color(a).lerp(new THREE.Color(b), t);
  return `#${A.getHexString()}`;
}
