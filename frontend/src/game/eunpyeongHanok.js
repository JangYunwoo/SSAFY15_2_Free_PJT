// 은평한옥마을 (landmarkSites.js eunpyeong_hanok · 부지 36×28칸 · 모델 단위 = 칸 / BUILDING_SCALE → 모델 반폭 12 · 반깊이 9.33)
//  남쪽 출입구(장승 한 쌍 · 낮은 돌담 · 표석) → 가운데 골목(남북)이 북쪽 개울 돌다리까지 → 동서 골목 둘
//  골목 양옆으로 돌담 두른 집들: 한옥 · ㄱ자 한옥 · 한옥 찻집(평상) · 셋이서 문학관 · 정자 마당 · 텃밭(허수아비) · 장독 마당
//  앞 동서 골목 가운데는 마을 마당 (정자나무 · 평상 · 널뛰기) · 마당마다 장독대 · 감나무·은행나무 · 골목 청사초롱(밤에 불빛)
//  북쪽 끝: 개울과 돌다리 · 북한산 바위 병풍과 소나무 · 쉼터 벤치
//  골목은 1.4 단위(2칸) 넘게 비워 둠 (출입구에서 동서 골목·마당·개울 다리까지 막힘 없이)
import { Merger } from './city.js';
import { hanokHouse } from './hanokHouse.js';

const GIWA = '#4a4f58', WOOD = '#7a4a26', WOOD2 = '#a8743f', PAVE = '#d6cdb9', YARD = '#d9c9a3', SOIL = '#9b7653';
const ROCK = ['#9a958c', '#a9a398', '#8d877c'], JAR = '#6b3f26', WATER = '#5fb0dc', RED = '#a8322d';

// 집 자리: 줄마다 [가운데 z, 문 쪽 (-1 = 북 · +1 = 남), 뒤 담 생략, 칸마다 종류] · plaza = 마을 마당 자리
const COLS = [-9.8, -7.2, -4.6, -2.0, 2.0, 4.6, 7.2, 9.8];
const ROWS = [
  [6.4, -1, false, ['garden', 'house', 'house', 'cafe', 'museum', 'house', 'house', 'jars']],
  [1.0, 1, false, ['house', 'ell', 'house', 'plaza', 'plaza', 'house', 'ell', 'house']],
  [-1.8, -1, true, ['house', 'house', 'ell', 'pavilion', 'house', 'house', 'ell', 'house']], // 뒤 담은 윗줄 뒤 담과 같은 줄이라 생략
  [-6.2, 1, false, ['house', 'ell', 'house', 'house', 'house', 'house', 'pavilion', 'house']],
];
const LW = 2.4, LD = 2.8;

export function buildEunpyeongHanok({ M, col, colC, tree, world, l, s, add }) {
  const W = new Merger({ round: false }); // 돌담 돌·기와 갓 · 개울 바닥 (작은 조각이 많아 모서리 둥글리기 없이)
  // 돌담: 돌 아랫단 + 기와 갓 · 골목 쪽 담만 크고 작은 돌 줄무늬
  const stoneWall = (x0, z0, x1, z1, h = 0.5, rich = false) => {
    const along = Math.abs(x1 - x0) >= Math.abs(z1 - z0), len = along ? Math.abs(x1 - x0) : Math.abs(z1 - z0);
    if (len < 0.05) return;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = along ? len : 0.22, d = along ? 0.22 : len;
    W.box(w, h, d, ROCK[0], cx, h / 2, cz);
    if (rich) {
      const n = Math.max(1, Math.round(len / 0.34));
      for (let i = 0; i < n; i++) for (let r = 0; r < 2; r++) {
        const t = -len / 2 + (len * (i + 0.5 + (r ? 0.5 : 0))) / n;
        if (Math.abs(t) > len / 2 - 0.08) continue;
        W.box(along ? 0.27 : 0.24, 0.15, along ? 0.24 : 0.27, ROCK[(i + r) % 3], along ? cx + t : cx, 0.12 + r * 0.19, along ? cz : cz + t);
      }
    }
    W.box(w + 0.12, 0.07, d + 0.12, GIWA, cx, h + 0.035, cz);
    W.box(w + 0.02, 0.06, d + 0.02, '#5c616b', cx, h + 0.1, cz);
    col(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2);
  };
  // 일각문: 기둥 둘 + 작은 기와지붕 (문 칸은 열림)
  const gate = (x, z) => {
    for (const k of [-1, 1]) { M.box(0.1, 0.78, 0.1, WOOD, x + k * 0.38, 0.39, z); colC(x + k * 0.38, z, 0.07); }
    M.box(0.86, 0.06, 0.12, WOOD, x, 0.8, z);
    M.hanokRoof(1.1, 0.42, 0.22, GIWA, x, 0.83, z);
  };
  // 장독대: 돌 단 + 크고 작은 항아리
  const jars = (x, z) => {
    M.box(0.7, 0.08, 0.46, ROCK[1], x, 0.04, z);
    for (const [dx, dz, r] of [[-0.2, -0.1, 0.11], [0.04, -0.1, 0.13], [0.24, -0.08, 0.1], [-0.1, 0.12, 0.09], [0.15, 0.13, 0.08]]) {
      M.cyl(r * 0.8, r * 0.75, r * 1.5, JAR, x + dx, 0.08 + r * 0.75, z + dz, 12);
      M.cyl(r * 0.6, r * 0.82, r * 0.25, '#4a2b1a', x + dx, 0.08 + r * 1.6, z + dz, 12);
    }
    col(x - 0.36, x + 0.36, z - 0.24, z + 0.24);
  };
  // 평상: 나무 판 + 다리 넷 + 방석
  const pyeongsang = (x, z) => {
    M.box(0.62, 0.06, 0.46, WOOD2, x, 0.24, z); for (const [ax, az] of [[-0.26, -0.18], [0.26, -0.18], [-0.26, 0.18], [0.26, 0.18]]) M.box(0.05, 0.22, 0.05, WOOD, x + ax, 0.11, z + az);
    M.box(0.2, 0.05, 0.2, '#c94f4f', x - 0.14, 0.29, z); M.box(0.2, 0.05, 0.2, '#3e6fb8', x + 0.14, 0.29, z); M.box(0.14, 0.04, 0.14, '#efe6d6', x, 0.29, z);
    col(x - 0.31, x + 0.31, z - 0.23, z + 0.23);
  };
  // 청사초롱: 나무 기둥 + 위 파랑 · 아래 빨강 등 (밤에 빛 고임)
  const lantern = (x, z) => {
    M.cyl(0.035, 0.045, 1.0, WOOD, x, 0.5, z, 6);
    M.box(0.28, 0.035, 0.035, WOOD, x + 0.12, 0.98, z);
    M.box(0.15, 0.09, 0.15, '#2f4f9e', x + 0.24, 0.86, z); M.box(0.15, 0.1, 0.15, '#d8452f', x + 0.24, 0.765, z);
    M.box(0.17, 0.02, 0.17, '#c9a24a', x + 0.24, 0.915, z); M.box(0.17, 0.02, 0.17, '#c9a24a', x + 0.24, 0.71, z);
    colC(x, z, 0.06);
    world.glowSpots?.push([l.x + (x + 0.24) * s, 0.8 * s, l.z + z * s, 1.6, '#ffb867', [l.x + (x + 0.24) * s, l.z + z * s]]);
  };

  // ── 바닥: 골목 판석 (남북 가운데 골목 · 앞 동서 골목 · 뒤 동서 골목) ──
  M.box(1.6, 0.03, 17.3, PAVE, 0, 0.015, 0.75);
  for (let z = -7.8; z <= 9.3; z += 0.6) M.box(1.58, 0.032, 0.025, '#c4baa4', 0, 0.017, z);
  M.box(23, 0.03, 2.2, PAVE, 0, 0.016, 3.7);
  M.box(23, 0.03, 1.2, PAVE, 0, 0.016, -4.0);

  // ── 집 자리 (돌담 마당 · 문은 동서 골목 쪽) ──
  let n = 0;
  for (const [cz, side, noBack, kinds] of ROWS) COLS.forEach((cx, ci) => {
    const kind = kinds[ci];
    if (kind === 'plaza') return;
    const x0 = cx - LW / 2, x1 = cx + LW / 2, gz = cz + side * LD / 2, bz = cz - side * LD / 2; // gz: 문 쪽 담 · bz: 뒤 담
    if (kind !== 'cafe') { stoneWall(x0, gz, cx - 0.45, gz, 0.5, true); stoneWall(cx + 0.45, gz, x1, gz, 0.5, true); gate(cx, gz); }
    if (!noBack || ROWS[1][3][ci] === 'plaza') stoneWall(x0, bz, x1, bz); // 마을 마당 쪽은 뒤 담을 둠
    const inner = Math.abs(cx) < 3; // 가운데 골목 쪽 담도 돌 줄무늬
    stoneWall(x0, Math.min(gz, bz), x0, Math.max(gz, bz), 0.5, inner); stoneWall(x1, Math.min(gz, bz), x1, Math.max(gz, bz), 0.5, inner);
    M.box(LW - 0.3, 0.02, LD - 0.3, kind === 'garden' ? SOIL : YARD, cx, 0.012, cz); // 흙 마당
    const hz = cz - side * 0.62, ry = side < 0 ? Math.PI : 0; // 집은 뒤쪽에 문 쪽을 보고
    const yz = cz + side * 0.78; // 마당 (문 쪽)
    n++;
    if (kind === 'garden') {
      // 텃밭: 두둑 넷 + 새싹 · 허수아비
      for (let i = 0; i < 4; i++) {
        const rz = cz - side * 0.05 - 0.75 + i * 0.45; // 문 앞 한 줄은 비움
        M.box(1.7, 0.1, 0.24, '#7d5a3c', cx - 0.15, 0.06, rz);
        for (let j = 0; j < 6; j++) M.sphere(0.07, (i + j) % 3 ? '#6fbf4a' : '#9bd65a', cx - 0.9 + j * 0.3, 0.15, rz, 1, 0.8, 1);
      }
      col(cx - 1.0, cx + 0.7, cz - side * 0.05 - 0.9, cz - side * 0.05 + 0.6);
      M.cyl(0.03, 0.03, 0.9, WOOD, cx + 0.85, 0.45, cz + 0.6, 6); M.box(0.6, 0.04, 0.04, WOOD, cx + 0.85, 0.7, cz + 0.6);
      M.sphere(0.11, '#f1e3c0', cx + 0.85, 0.95, cz + 0.6); M.cyl(0.02, 0.2, 0.1, '#c9a24a', cx + 0.85, 1.07, cz + 0.6, 10); // 짚 모자
      M.box(0.3, 0.3, 0.12, '#5b7fb8', cx + 0.85, 0.62, cz + 0.6);
      colC(cx + 0.85, cz + 0.6, 0.12);
      return;
    }
    if (kind === 'jars') {
      // 장독 마당: 큰 장독대 셋 + 은행나무
      for (const [dx, dz] of [[-0.6, -0.5], [0.6, -0.5], [0, 0.6]]) jars(cx + dx, cz - side * dz); // 문에서 가운데로 들어오는 길은 비움
      tree(cx + 0.75, cz - side * 0.6, 'ginkgo', 0.5);
      return;
    }
    if (kind === 'pavilion') {
      // 정자 마당: 돌 기단 + 붉은 기둥 넷 + 기와지붕 · 작은 연못 · 소나무
      M.box(1.3, 0.2, 1.1, ROCK[1], cx - 0.35, 0.1, hz);
      for (const [dx, dz] of [[-0.55, -0.45], [0.55, -0.45], [-0.55, 0.45], [0.55, 0.45]]) M.box(0.1, 0.75, 0.1, RED, cx - 0.35 + dx, 0.57, hz + dz);
      M.box(1.22, 0.07, 0.07, '#3d8a6e', cx - 0.35, 0.92, hz + 0.45); M.box(1.22, 0.07, 0.07, '#3d8a6e', cx - 0.35, 0.92, hz - 0.45);
      M.hanokRoof(1.7, 1.5, 0.5, GIWA, cx - 0.35, 0.95, hz);
      M.box(1.1, 0.1, 0.9, WOOD2, cx - 0.35, 0.25, hz);
      col(cx - 1.0, cx + 0.3, hz - 0.55, hz + 0.55);
      M.cyl(0.3, 0.32, 0.08, ROCK[0], cx + 0.72, 0.04, hz, 16); M.cyl(0.25, 0.25, 0.05, WATER, cx + 0.72, 0.07, hz, 16); // 정자 옆 작은 연못 (문 앞 마당은 비움)
      colC(cx + 0.72, hz, 0.32);
      tree(cx + 0.78, yz, 'pine', 0.55);
      return;
    }
    const w = kind === 'museum' ? 1.8 : 1.6, d = kind === 'museum' ? 1.05 : 0.95;
    hanokHouse(M, cx, hz, ry, w, d);
    col(cx - w / 2 - 0.1, cx + w / 2 + 0.1, hz - d / 2 - 0.1, hz + d / 2 + 0.1);
    if (kind === 'ell') { // ㄱ자: 서쪽으로 꺾인 날개채
      hanokHouse(M, cx - 0.7, cz + side * 0.3, Math.PI / 2, 0.9, 0.7);
      col(cx - 1.05, cx - 0.35, cz + side * 0.3 - 0.45, cz + side * 0.3 + 0.45);
      jars(cx + 0.68, yz);
      return;
    }
    if (kind === 'cafe') {
      // 한옥 찻집: 현판 · 마당 평상 둘 · 문 쪽은 트임
      M.box(0.7, 0.18, 0.03, '#3a2a1e', cx, 0.98, hz + side * (d / 2 + 0.06)); M.box(0.5, 0.05, 0.035, '#e8d5a0', cx, 0.98, hz + side * (d / 2 + 0.065));
      for (const px of [-0.55, 0.55]) pyeongsang(cx + px, yz);
      return;
    }
    if (kind === 'museum') { // 셋이서 문학관: 큰 현판 · 앞 책 비석
      M.box(0.85, 0.2, 0.03, '#1d2a4d', cx, 1.0, hz + side * (d / 2 + 0.06)); M.box(0.62, 0.05, 0.035, '#d9b04a', cx, 1.0, hz + side * (d / 2 + 0.065));
      M.box(0.5, 0.36, 0.14, ROCK[1], cx + 0.75, 0.18, yz); M.box(0.42, 0.04, 0.3, '#efe6d6', cx + 0.75, 0.38, yz, 0, 0.2);
      col(cx + 0.5, cx + 1.0, yz - 0.1, yz + 0.1);
      tree(cx - 0.75, yz, 'ginkgo', 0.5);
      return;
    }
    jars(cx + 0.68, yz);
    tree(cx - 0.75, yz, ['maple', 'round', 'ginkgo'][n % 3], 0.5); // 감나무 · 단풍 · 은행
  });

  // ── 마을 마당 (앞 동서 골목 가운데 · 집 자리 둘): 정자나무 · 평상 · 널뛰기 ──
  M.box(6.0, 0.025, 2.6, YARD, 0, 0.013, 1.0);
  tree(-2.0, 0.6, 'round', 1.0);
  pyeongsang(-1.25, 0.25); pyeongsang(-2.7, 1.5);
  M.cyl(0.12, 0.14, 0.18, '#d9c27a', 2.1, 0.09, 0.9, 10); M.box(1.5, 0.05, 0.22, WOOD2, 2.1, 0.2, 0.9, 0, 0, 0.08); // 널뛰기 (짚단 위 널빤지)
  col(1.35, 2.85, 0.78, 1.02);

  // ── 남쪽 낮은 돌담 (출입구 칸만 비움) · 장승 한 쌍 · 마을 표석 ──
  stoneWall(-12, 9.0, -0.9, 9.0, 0.42, true); stoneWall(0.9, 9.0, 12, 9.0, 0.42, true);
  for (const k of [-1, 1]) {
    const x = k * 1.15, z = 9.25;
    M.cyl(0.12, 0.14, 1.15, '#8a6a4a', x, 0.58, z, 8);
    M.sphere(0.15, '#8a6a4a', x, 1.2, z, 1, 1.15, 1);
    M.box(0.2, 0.05, 0.03, '#2a1d14', x, 1.24, z + 0.13); M.box(0.05, 0.12, 0.03, '#c94f4f', x, 1.08, z + 0.14); // 눈썹 · 코
    M.box(0.18, 0.04, 0.03, '#2a1d14', x, 0.96, z + 0.14); // 입
    M.box(0.06, 0.55, 0.02, k < 0 ? '#2a1d14' : '#7a2a20', x, 0.55, z + 0.14); // 글씨 띠 (천하대장군 · 지하여장군)
    colC(x, z, 0.16);
  }
  M.box(0.9, 0.55, 0.32, ROCK[1], -2.6, 0.28, 9.4); M.box(0.7, 0.2, 0.02, '#3a2a1e', -2.6, 0.34, 9.57);
  col(-3.05, -2.15, 9.24, 9.56);

  // ── 골목 청사초롱 ──
  for (const [x, z] of [[-1.6, 9.3], [1.6, 9.3], [-0.95, 4.75], [0.95, 4.75], [-5.9, 4.75], [5.9, 4.75], [-8.5, 2.65], [8.5, 2.65], [-5.9, -3.55], [5.9, -3.55], [-0.95, -3.55], [0.95, -4.45]]) lantern(x, z);

  // ── 북쪽 개울 + 돌다리 (가운데 골목이 건넘) ──
  const sz = -8.3;
  W.box(24, 0.1, 0.8, ROCK[2], 0, 0.05, sz); W.box(24, 0.05, 0.56, WATER, 0, 0.11, sz);
  for (let x = -11.6; x <= 11.6; x += 0.7) if (Math.abs(x) > 1) M.sphere(0.12, ROCK[(Math.round(x * 3) + 30) % 3], x, 0.12, sz + (Math.round(x * 10) % 2 ? 0.3 : -0.3), 1.3, 0.6, 1);
  col(-12, -0.8, sz - 0.4, sz + 0.4); col(0.8, 12, sz - 0.4, sz + 0.4);
  M.box(1.5, 0.14, 1.0, ROCK[1], 0, 0.17, sz);
  for (const k of [-1, 1]) { M.box(0.08, 0.16, 1.0, ROCK[0], k * 0.72, 0.32, sz); for (const z of [sz - 0.45, sz + 0.45]) M.box(0.12, 0.26, 0.12, ROCK[2], k * 0.72, 0.36, z); }

  // ── 북한산 바위 병풍 (북쪽 끝 · 가운데 골목 끝은 쉼터 벤치) + 소나무 ──
  for (const [x, z, r, h] of [[-11.0, -9.0, 0.6, 1.6], [-9.4, -9.05, 0.5, 1.2], [-7.7, -9.0, 0.6, 2.0], [-5.8, -9.05, 0.5, 1.3], [-4.0, -9.0, 0.55, 1.7], [-2.3, -9.05, 0.5, 1.1],
    [2.3, -9.05, 0.5, 1.4], [4.0, -9.0, 0.6, 1.9], [5.9, -9.05, 0.5, 1.2], [7.6, -9.0, 0.6, 2.1], [9.4, -9.05, 0.5, 1.4], [11.0, -9.0, 0.6, 1.7]]) {
    M.sphere(r, ROCK[0], x, h * 0.35, z, 1.15, h / r * 0.55, 0.8);
    M.sphere(r * 0.6, ROCK[1], x + r * 0.3, h * 0.62, z + 0.05, 1, h / r * 0.5, 0.8);
    colC(x, z, r * 1.05);
  }
  for (const [x, z] of [[-10.2, -8.95], [-6.8, -8.95], [-3.2, -8.95], [-1.4, -9.05], [1.4, -9.05], [3.1, -8.95], [6.8, -8.95], [10.2, -8.95]]) tree(x, z, 'pine', 0.6);
  M.box(0.9, 0.06, 0.26, WOOD2, 0, 0.27, -9.05); for (const k of [-0.36, 0.36]) M.box(0.06, 0.24, 0.22, WOOD, k, 0.12, -9.05);
  col(-0.45, 0.45, -9.18, -8.92);

  add(W.build());
}
