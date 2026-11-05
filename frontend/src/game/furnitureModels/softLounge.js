// 논현 가구점 [거실 가구] 모형 5종: TV · 선베드 · 화이트 모듈 소파 2 (앉는 자리 윗면 y 0.40) · 파티션
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

// 가로로 눕힌 원기둥: 'x' = 좌우로 · 'z' = 앞뒤로
const rod = (axis, r, len, color, x, y, z, parent, seg = 14) => {
  const m = cylinder(r, r, len, color, x, y, z, parent, seg);
  if (axis === 'x') m.rotation.z = Math.PI / 2; else m.rotation.x = Math.PI / 2;
  return m;
};
// 색 어둡게 (k 배)
const dim = (c, k) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;
// 세로 판 앞에 붙인 납작한 다각형 (x, y 점 · z 앞)
const flatShape = (pts, mat, z, parent) => {
  const s = new THREE.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), mat); m.position.z = z; parent.add(m); return m;
};

// 화이트 모듈 소파 (㉝ 코너 · ㉞ 1인 같은 시리즈): 검은 받침 (y 0 ~ 0.13) · 흰 가죽 앉는 쿠션 (윗면 0.40) · 등받이 0.84
//  등받이는 뒤(-z) 한 줄 · 코너는 왼쪽(-x)에도 한 줄 (ㄱ 자) + 앞 오른쪽 모서리가 살짝 파인 받침 · 쿠션
const B = 0.48, T = 0.2, Y0 = 0.13, SEAT = 0.4, TOP = 0.84;
function modularSofa(g, item, corner) {
  const [hide, shade, base] = item.colors || ['#f6f6f4', '#dadad6', '#2a2a2e'];
  const N = corner ? 0.16 : 0;            // 앞 오른쪽 파인 모서리 크기
  const xi = corner ? -B + T : -B;        // 앉는 쿠션 왼쪽 끝 (코너는 왼쪽 등받이 안쪽)
  const zi = -B + T;                      // 앉는 쿠션 뒤 끝 (등받이 앞)
  // 직사각형 조각 (x0~x1 · z0~z1 · y0~y1)
  const slab = (x0, x1, z0, z1, y0, y1, c) => box(x1 - x0, y1 - y0, z1 - z0, c, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, g);
  // 받침: 몸보다 살짝 안쪽 · 앞 오른쪽이 파인 ㄴ 모양
  const bi = B - 0.02;
  slab(-bi, bi - N, -bi, bi, 0, Y0, base);
  if (N) slab(bi - N, bi, -bi, bi - N, 0, Y0, base);
  // 앉는 쿠션 (윗면 y 0.40) · 앞 모서리 둥근 말이 · 아래 음영 띠
  slab(xi, B - N, zi, B, Y0, SEAT, hide);
  if (N) slab(B - N - 0.002, B, zi, B - N, Y0, SEAT, hide);
  rod('x', 0.05, B - N - xi - 0.04, hide, (xi + B - N) / 2, SEAT - 0.05, B - 0.05, g);
  if (N) rod('x', 0.05, N - 0.04, hide, B - N / 2, SEAT - 0.05, B - N - 0.05, g);
  box(B - N - xi - 0.02, 0.025, 0.012, shade, (xi + B - N) / 2, Y0 + 0.03, B + 0.002, g);
  // 쿠션 솔기: 코너는 파인 모서리에서 ㄱ 꺾임으로 두 판을 나눔
  if (corner) {
    box(0.012, 0.006, B - N - zi - 0.06, shade, B - N - 0.004, SEAT + 0.001, (zi + B - N) / 2 + 0.02, g);
    box(B - N - xi - 0.06, 0.006, 0.012, shade, (xi + B - N) / 2 + 0.02, SEAT + 0.001, B - N - 0.004, g);
  }
  // 등받이 판 하나: 몸 + 꼭대기 둥근 말이 + 앞면 가로 골 2 줄 (채널 누빔)
  const back = (axis, len, cx, cz, z0 = 0) => {
    const along = axis === 'x';
    box(along ? len : T, TOP - 0.1 - Y0, along ? T : len, hide, cx, (TOP - 0.1 + Y0) / 2, cz, g);
    rod(axis, T / 2, len, hide, cx, TOP - 0.1, cz, g, 18);
    // 앞쪽(앉는 쪽)으로 볼록한 누빔 2 줄 · 그 사이 음영 골
    const f = T / 2 - 0.035, plen = len - z0 - 0.06, pc = (along ? cx : cz) + z0 / 2;
    for (const y of [0.5, 0.67]) {
      if (along) rod('x', 0.075, plen, hide, pc, y, cz + f, g);
      else rod('z', 0.075, plen, hide, cx + f, y, pc, g);
    }
    if (along) box(plen, 0.02, 0.02, shade, pc, 0.585, cz + T / 2 + 0.02, g);
    else box(0.02, 0.02, plen, shade, cx + T / 2 + 0.02, 0.585, pc, g);
  };
  back('x', 2 * B, 0, -B + T / 2);
  if (corner) {
    // 왼쪽 등받이: 뒤 등받이 앞에서 앞 끝까지 · 꺾인 곳 둥근 말이 이음
    back('z', 2 * B - T, -B + T / 2, T / 2, 0);
    sphere(T / 2, hide, -B + T / 2, TOP - 0.1, -B + T / 2, g);
    for (const z of [B]) sphere(T / 2, hide, -B + T / 2, TOP - 0.1, z - 0.03, g, 1, 1, 0.3);
  }
  // 등받이 양끝 둥근 마개 (말이 끝)
  for (const x of corner ? [B] : [-B, B]) sphere(T / 2, hide, x - Math.sign(x) * 0.03, TOP - 0.1, -B + T / 2, g, 0.3, 1, 1);
}

// 평면 TV 몸 (㉛ 평면 TV · 화이트 평면 TV 같이 씀): 얇은 화면 (너비 0.92) · 비스듬한 반사광 · TV 다리 (넓고 납작한 발 + 목)
//  stand true = 바닥 받침 기둥 위 (화면 가운데 y 0.97) · false = 짧은 책상 발만 (y 0 부터 · 받침 · 탁자 위에 올림)
export function flatTvBody(g, item, { stand = true } = {}) {
  const [frame, screen, refl] = item.colors || ['#1e1e22', '#2a2e36', '#4a5060'];
  const Y = stand ? 0 : -0.6425; // 책상 발: 발 밑면이 y 0 이 되게 통째로 내림
  const fm = toonMat(frame), CY = 0.97 + Y, W = 0.92, H = 0.56;
  if (stand) {
    // 바닥 받침 (납작한 타원) · 기둥
    cylinder(0.24, 0.26, 0.04, fm, 0, 0.02, -0.04, g, 28).scale.z = 0.7;
    box(0.09, 0.62, 0.06, fm, 0, 0.35, -0.05, g);
  }
  // 사진 속 TV 다리 (넓고 납작한 발 + 목)
  box(0.44, 0.035, 0.2, fm, 0, 0.66 + Y, -0.02, g);
  box(0.12, 0.06, 0.05, fm, 0, 0.7 + Y, -0.02, g);
  tvScreen(g, frame, screen, refl, fm, CY, W, H);
}
// 화면 테두리 · 화면 · 반사광 (가운데 y CY)
function tvScreen(g, frame, screen, refl, fm, CY, W, H) {
  // 화면 테두리 · 뒤 볼록한 몸 · 화면 (안쪽)
  box(W, H, 0.055, fm, 0, CY, 0, g);
  box(0.6, 0.36, 0.06, dim(frame, 0.85), 0, CY - 0.02, -0.05, g);
  const sm = toonMat(screen), sw = W - 0.06, sh = H - 0.06;
  box(sw, sh, 0.01, sm, 0, CY, 0.026, g);
  // 비스듬한 반사광 띠 2 (화면 앞에 붙임 · 화면 칸 안)
  const glare = new THREE.Group(); glare.position.set(0, CY, 0.033); g.add(glare);
  const rm = toonMat({ color: refl, side: THREE.DoubleSide }), hw = sw / 2, hh = sh / 2;
  flatShape([[-hw, -hh], [-hw + 0.16, -hh], [-hw + 0.58, hh], [-hw + 0.42, hh]], rm, 0, glare);
  flatShape([[-hw + 0.24, -hh], [-hw + 0.3, -hh], [-hw + 0.72, hh], [-hw + 0.66, hh]], rm, 0, glare);
  // 전원 불빛 · 아래 테 로고 자리
  sphere(0.008, '#7fd3ff', W / 2 - 0.05, CY - H / 2 + 0.013, 0.03, g);
  box(0.06, 0.008, 0.004, dim(refl, 1.2), 0, CY - H / 2 + 0.014, 0.029, g);
}

export const SOFT_LOUNGE_MODELS = {
  // ㉛ 평면 TV: 얇은 검은 화면 (가운데 y 0.97 · 너비 0.92) · 화면에 비스듬한 반사광 · TV 다리 + 바닥에 서는 받침 기둥
  flat_tv: (g, item) => flatTvBody(g, item, { stand: true }),

  // ㉜ 원목 선베드: 길이 1.9 (x) · 원목 틀 + 비스듬한 다리 · 흰 매트 2 판 (평평한 판 윗면 0.38 · 왼쪽 등받이 판은 비스듬히 0.65 까지)
  wood_sunbed: (g, item) => {
    const [wood, shade, mat] = item.colors || ['#d9b26a', '#b8924e', '#f2eee6'];
    const matS = dim(mat, 0.9), Z = 0.34, HX = -0.3; // HX: 등받이 접힘 자리
    // 옆 틀 (앞뒤 2) · 끝 가로대 · 위 널 (음영)
    for (const z of [-Z, Z]) box(1.9, 0.08, 0.06, wood, 0, 0.24, z, g);
    for (const x of [-0.93, 0.93]) box(0.06, 0.08, 2 * Z + 0.06, wood, x, 0.24, 0, g);
    for (let i = 0; i < 6; i++) box(0.1, 0.025, 2 * Z - 0.04, shade, HX + 0.1 + i * 0.2, 0.29, 0, g);
    // 다리: 끝마다 바깥으로 벌어진 다리 2 + 아래 가로대
    for (const s of [-1, 1]) {
      for (const z of [-Z + 0.02, Z - 0.02]) { const l = box(0.06, 0.28, 0.06, shade, s * 0.72, 0.13, z, g); l.rotation.z = s * -0.28; }
      box(0.05, 0.05, 2 * Z - 0.04, shade, s * 0.7, 0.08, 0, g);
    }
    // 평평한 매트 (윗면 0.38) · 둘레 바느질 띠
    box(0.9 - HX + 0.02, 0.08, 0.66, mat, (HX + 0.92) / 2, 0.34, 0, g);
    box(0.9 - HX, 0.012, 0.67, matS, (HX + 0.92) / 2, 0.335, 0, g);
    // 등받이: 접힘 자리에서 왼쪽으로 비스듬히 들림 · 아래 원목 판 + 매트 · 받침 막대
    const bk = new THREE.Group(); bk.position.set(HX, 0.3, 0); bk.rotation.z = -0.45; g.add(bk);
    const L = 0.62;
    box(L, 0.04, 2 * Z, wood, -L / 2, 0.0, 0, bk);
    box(L - 0.02, 0.08, 0.66, mat, -L / 2, 0.06, 0, bk);
    box(L - 0.04, 0.012, 0.67, matS, -L / 2 - 0.01, 0.055, 0, bk);
    for (const z of [-0.24, 0.24]) { const p = box(0.04, 0.24, 0.04, shade, HX - 0.42, 0.36, z, g); p.rotation.z = 0.5; }
    // 매트 사이 접힘 골
    box(0.02, 0.02, 0.66, matS, HX - 0.005, 0.37, 0, g);
  },

  // ㉝ 화이트 코너 소파: ㄱ 자 등받이 (뒤 + 왼쪽) · 검은 받침 · 앉는 쿠션 윗면 0.40 · 앞 오른쪽 모서리 살짝 파임
  white_corner_sofa: (g, item) => modularSofa(g, item, true),
  // ㉞ 화이트 1인 소파: 곧은 등받이 하나 · 같은 모듈 시리즈
  white_single_sofa: (g, item) => modularSofa(g, item, false),

  // ㉟ 화이트 파티션: 흰 판 (너비 0.8 · 높이 1.76) · 얇은 회색 테두리 · 아래 굵은 받침 띠 · 앞뒤로 뻗은 발 2
  white_partition: (g, item) => {
    const [panel, rim] = item.colors || ['#e8e8ea', '#c8ccd2'];
    const X = 0.39, Y1 = 1.76;
    // 발 (앞뒤로 · 끝 둥근 마개) · 받침 띠
    for (const x of [-0.3, 0.3]) {
      box(0.06, 0.05, 0.34, rim, x, 0.025, 0, g);
      for (const z of [-0.17, 0.17]) sphere(0.03, rim, x, 0.03, z, g, 1, 0.8, 1);
    }
    box(2 * X, 0.1, 0.08, rim, 0, 0.1, 0, g);
    // 판 · 테두리 (옆 · 위) · 위 모서리 둥근 마개
    box(2 * X - 0.06, Y1 - 0.18, 0.03, panel, 0, (Y1 + 0.14) / 2, 0, g);
    for (const s of [-1, 1]) box(0.04, Y1 - 0.06, 0.05, rim, s * (X - 0.02), (Y1 + 0.06) / 2, 0, g);
    box(2 * X, 0.04, 0.05, rim, 0, Y1 - 0.02, 0, g);
    for (const s of [-1, 1]) sphere(0.028, rim, s * (X - 0.02), Y1 - 0.01, 0, g);
    // 판 앞뒤 옅은 그늘 띠 (위아래 테두리 아래)
    for (const z of [-0.016, 0.016]) box(2 * X - 0.08, 0.03, 0.004, dim(panel, 0.92), 0, Y1 - 0.06, z, g);
  },
};
