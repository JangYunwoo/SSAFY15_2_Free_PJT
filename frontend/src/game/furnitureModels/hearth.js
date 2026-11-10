// 논현 가구 모형 [벽난로 곁] 6종: 핑크 벽돌 벽난로 · 화이트 플로어 스탠드 · 원목 테이블 램프 · 크림 버섯 스툴 · 열매 나무 화분 · 크림 캣타워
//  좌표: 바닥 가운데 원점 · 정면 +z (kit.js)
//  벽난로는 올려놓기 윗면 0.95 (원목 상판) · 불꽃은 userData.tick 으로 살랑 (크기 · 자리 · 빛 번짐 옅기만 바꿈)
//  원목 테이블 램프는 올려놓기(tabletop) 소품 → 받침 없이 y = 0 에서 시작 · 버섯 스툴 앉는 높이 0.4
//  벽돌 · 밧줄 고리 · 잎 · 열매는 작은 조각을 한 메시로 합침 (메시 수 줄임)
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THREE, box, sphere, cylinder, toonMat, glowMat, halo } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 두 색 섞기
const mix = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
const M4 = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

// 두 점 사이 막대 (가지 · 기둥)
function bar(a, b, r, color, parent, seg = 8, r2 = r) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r2, r, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 회전체 (r, y) 점 목록 → 메시
function lathe(prof, color, parent, seg = 32) {
  const m = new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), seg), typeof color === 'string' ? toonMat(color) : color);
  parent.add(m); return m;
}
// 부드러운 회전체: 점 사이를 곡선으로 (maxY 위로는 자름)
function smoothLathe(prof, color, parent, seg = 32, n = 40, maxY = Infinity) {
  const pts = new THREE.SplineCurve(prof.map(([r, y]) => new THREE.Vector2(r, y))).getSpacedPoints(n).map((p) => [Math.max(0, p.x), Math.min(maxY, p.y)]);
  return lathe(pts, color, parent, seg);
}
// 같은 모양 조각 여럿을 한 메시로 (geos: 이미 자리 잡은 지오메트리 목록)
function mergedMesh(geos, color, parent) {
  if (!geos.length) return null;
  const m = new THREE.Mesh(mergeGeometries(geos), typeof color === 'string' ? toonMat(color) : color);
  parent.add(m); return m;
}
// 눕힌 고리 (밧줄 · 테)
const torus = (R, t, color, x, y, z, parent, seg = 40) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, seg), typeof color === 'string' ? toonMat(color) : color);
  m.rotation.x = Math.PI / 2; m.position.set(x, y, z); parent.add(m); return m;
};
// 불꽃 한 줄기: 아래 둥글고 위로 뾰족한 회전체 (밑 y = 0 · 높이 1 · 반지름 0.5) → 크기는 scale 로
let flameGeo = null;
const flameShape = () => (flameGeo ||= new THREE.LatheGeometry(
  new THREE.SplineCurve([[0, 0], [0.34, 0.05], [0.5, 0.2], [0.46, 0.4], [0.3, 0.64], [0.12, 0.86], [0, 1]].map(([r, y]) => new THREE.Vector2(r, y))).getSpacedPoints(16).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), 14));

export const HEARTH_MODELS = {
  // ⑨ 핑크 벽돌 벽난로 (2칸): 회색 받침돌 (앞으로 0.26 나옴) · 연핑크 벽돌 몸통 (줄눈 밝음 · 진한 벽돌 섞임) · 가운데 아치 화구 (둘레 아치 벽돌)
  //  화구 안: 짙은 속 · 장작 셋 · 겹친 불꽃 (주황 둘 + 노랑 속) · 입구 앞 옅은 빛 번짐 · 원목 상판 윗면 = 0.95 (올려놓기 · 위에 붙은 장식 없음)
  pink_brick_fireplace: (g, item) => {
    const [BRICK, BRICK2, MORTAR, TOP, STONE, INNER, FLAME, FLAME2, LOG] = item.colors;
    const X = 0.94, Y0 = 0.07, Y1 = 0.88, ZB = -0.48, ZF = 0.22, ZW = -0.08; // 몸통 · 앞벽 뒤쪽 (화구 깊이 0.3)
    const AW = 0.35, SPR = 0.38, AR = AW, AY = SPR, RING = 0.085, FY = 0.085;    // 아치: 반폭 · 수직 끝 (반원 가운데) · 둘레 벽돌 두께 · 화구 바닥

    // 받침돌: 두 장 이은 회색 판 (앞으로 나옴) · 이음 줄
    box(1.98, 0.07, 0.96, STONE, 0, 0.035, 0, g);
    box(0.012, 0.004, 0.25, mix(STONE, '#000000', 0.18), 0, 0.071, 0.35, g);
    for (const s of [-1, 1]) box(0.01, 0.004, 0.25, mix(STONE, '#000000', 0.12), s * 0.62, 0.071, 0.35, g);

    // 앞벽: 아래가 아치로 파인 판 (줄눈 색) · 뒤 몸통 상자
    const sh = new THREE.Shape();
    sh.moveTo(-X, Y0); sh.lineTo(-AW, Y0); sh.lineTo(-AW, AY); sh.absarc(0, AY, AR, Math.PI, 0, true); sh.lineTo(AW, Y0);
    sh.lineTo(X, Y0); sh.lineTo(X, Y1); sh.lineTo(-X, Y1); sh.closePath();
    const fg = new THREE.ExtrudeGeometry(sh, { depth: ZF - ZW, bevelEnabled: false, curveSegments: 20 });
    fg.translate(0, 0, ZW);
    g.add(new THREE.Mesh(fg, toonMat(MORTAR)));
    box(X * 2, Y1 - Y0, ZW - ZB, MORTAR, 0, (Y0 + Y1) / 2, (ZB + ZW) / 2, g);

    // 화구 속 (짙은 안감): 아치 천장 · 양 벽 · 뒤판 · 바닥 (구멍 벽보다 살짝 안쪽)
    const inner = dbl(INNER), D = ZF - ZW - 0.01, ZC = ZW + D / 2;
    const vault = new THREE.Mesh(new THREE.CylinderGeometry(AR - 0.004, AR - 0.004, D, 20, 1, true, -Math.PI / 2, Math.PI), inner);
    vault.rotation.x = -Math.PI / 2; vault.position.set(0, AY, ZC); g.add(vault);
    for (const s of [-1, 1]) box(0.008, AY - Y0, D, inner, s * (AW - 0.008), (Y0 + AY) / 2, ZC, g);
    box(AW * 2, AY + AR - Y0, 0.01, inner, 0, (Y0 + AY + AR) / 2, ZW + 0.006, g);
    box(AW * 2 - 0.01, 0.02, D, mix(INNER, STONE, 0.25), 0, FY - 0.01, ZC, g);

    // 벽돌: 앞면 줄마다 엇갈려 · 아치 둘레는 비움 · 양옆 면도 · 연핑크 / 진한 벽돌 두 메시로 합침
    const BH = 0.074, GAP = 0.016, BL = 0.2, BG = 0.02, BD = 0.03, light = [], dark = [];
    let n = 0;
    const brick = (w, h, d, x, y, z, rotY = 0) => {
      if (w < 0.03) return;
      const geo = new RoundedBoxGeometry(w, h, d, 1, 0.011);
      if (rotY) geo.rotateY(rotY);
      geo.translate(x, y, z);
      (rnd(n++, 3) < 0.32 ? dark : light).push(geo);
    };
    // 아치 + 둘레 벽돌 바깥 반폭 (높이 y 에서)
    const outAt = (y) => (y < AY ? AW + 0.012 : Math.sqrt(Math.max(0, (AR + RING + 0.014) ** 2 - (y - AY) ** 2)));
    const rows = Math.round((Y1 - Y0) / (BH + GAP));
    for (let r = 0; r < rows; r++) {
      const y0 = Y0 + r * (BH + GAP) + GAP / 2, y1 = y0 + BH, yc = (y0 + y1) / 2;
      let ex = 0;
      for (let k = 0; k <= 4; k++) ex = Math.max(ex, y0 < AY + AR + RING + 0.02 ? outAt(y0 + (k / 4) * BH) : 0);
      const segs = ex > 0 ? [[-X + 0.01, -ex], [ex, X - 0.01]] : [[-X + 0.01, X - 0.01]];
      const off = r % 2 ? 0 : BL / 2 + BG / 2;
      for (const [a, b] of segs) {
        // 벽돌 이음 자리: 몸통 가운데 기준 엇갈림
        for (let x = -X - BL + off; x < X; x += BL + BG) {
          const l = Math.max(a, x), rr = Math.min(b, x + BL);
          if (rr - l > 0.03) brick(rr - l, BH, BD, (l + rr) / 2, yc, ZF + BD / 2 - 0.018);
        }
      }
      // 양옆 면: 깊이 따라 셋 (엇갈림)
      for (const s of [-1, 1]) {
        const zs = r % 2 ? [[ZB + 0.01, -0.25], [-0.23, -0.02], [0, ZF - 0.01]] : [[ZB + 0.01, -0.36], [-0.34, -0.13], [-0.11, ZF - 0.01]];
        for (const [a, b] of zs) brick(b - a, BH, BD, s * (X + BD / 2 - 0.018), yc, (a + b) / 2, Math.PI / 2);
      }
    }
    // 아치 둘레 벽돌: 반원 따라 방사형 아홉 · 양 다리 쪽 세로 벽돌 없이 몸통 줄이 맞닿음
    const NV = 9;
    for (let i = 0; i < NV; i++) {
      const a = (Math.PI * (i + 0.5)) / NV, rm = AR + RING / 2 + 0.006, tw = 2 * rm * Math.sin(Math.PI / NV / 2) - 0.014;
      const geo = new RoundedBoxGeometry(tw, RING, BD + 0.006, 1, 0.011);
      geo.rotateZ(a - Math.PI / 2); geo.translate(Math.cos(a) * rm, AY + Math.sin(a) * rm, ZF + BD / 2 - 0.015);
      (i % 2 ? light : dark).push(geo);
    }
    mergedMesh(light, BRICK, g); mergedMesh(dark, BRICK2, g);

    // 원목 상판: 몸통보다 조금 넓고 깊게 (앞 0.32 까지) · 윗면 = 0.95 · 아래 얇은 몰딩
    const TT = 0.07, TZ0 = -0.495, TZ1 = 0.32;
    box(1.98, TT, TZ1 - TZ0, TOP, 0, 0.95 - TT / 2, (TZ0 + TZ1) / 2, g);
    box(1.92, 0.03, ZF - ZB + 0.05, mix(TOP, '#a07850', 0.25), 0, Y1 - 0.005, (ZB + ZF) / 2 + 0.02, g);

    // 장작: 둘 눕혀 엇갈림 + 하나 위에 · 자른 면 밝게
    const LZ = ZW + 0.15, cut = mix(LOG, '#e8c890', 0.55), ends = [];
    const logs = [[-0.1, FY + 0.045, LZ + 0.03, 0.045, 0.42, 0.35], [0.1, FY + 0.045, LZ - 0.02, 0.045, 0.42, -0.4], [0.01, FY + 0.115, LZ + 0.005, 0.04, 0.4, 0.1]];
    for (const [x, y, z, r, len, ry] of logs) {
      const m = cylinder(r, r, len, LOG, x, y, z, g, 10); m.rotation.set(0, ry, Math.PI / 2);
      for (const s of [-1, 1]) {
        const e = new THREE.CircleGeometry(r * 0.82, 12); e.rotateY(Math.PI / 2 * s); e.translate((s * len) / 2 + s * 0.001, 0, 0);
        e.rotateY(ry); e.translate(x, y, z); ends.push(e);
      }
    }
    mergedMesh(ends, toonMat({ color: cut, side: THREE.DoubleSide }), g);
    // 숯 불씨 (장작 밑 · 은은히)
    sphere(1, glowMat(mix(FLAME, INNER, 0.35), 0.5), 0, FY + 0.012, LZ, g).scale.set(0.2, 0.018, 0.09);

    // 불꽃: 바깥 주황 큰 줄기 · 양옆 작은 줄기 · 앞 노란 속 (자리 · 크기 기억 → tick 에서 흔듦)
    const fo = glowMat(FLAME, 0.8), fi = glowMat(FLAME2, 0.9), FB = FY + 0.1;
    const flames = [
      [fo, 0, FB, LZ, 0.16, 0.3, 0.1, 0],
      [fo, -0.115, FB - 0.02, LZ + 0.02, 0.1, 0.19, 0.08, 1.7],
      [fo, 0.12, FB - 0.02, LZ - 0.01, 0.11, 0.21, 0.08, 3.1],
      [fi, 0.005, FB - 0.01, LZ + 0.045, 0.09, 0.19, 0.06, 4.4],
    ].map(([mat, x, y, z, sx, sy, sz, ph]) => {
      const m = new THREE.Mesh(flameShape(), mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); g.add(m);
      return { m, x, sx, sy, ph };
    });
    // 입구 앞 옅은 빛 번짐 (작게 · 옅게)
    const glow = halo(0.3, FLAME2, 0, FY + 0.17, ZF + 0.02, g, 0.2);

    // 살랑: 줄기마다 어긋난 박자로 키 · 폭 · 좌우 흔들림 · 빛 번짐 옅기 (매 프레임 새 객체 없음)
    g.userData.tick = (t) => {
      for (let i = 0; i < flames.length; i++) {
        const f = flames[i], a = t * 6.3 + f.ph, b = t * 10.7 + f.ph * 1.9;
        f.m.scale.y = f.sy * (1 + 0.09 * Math.sin(a) + 0.05 * Math.sin(b));
        f.m.scale.x = f.sx * (1 - 0.05 * Math.sin(a + 0.8));
        f.m.position.x = f.x + 0.006 * Math.sin(b * 0.7 + 1.3);
      }
      if (glow) glow.material.opacity = 0.2 + 0.035 * Math.sin(t * 5.1) + 0.02 * Math.sin(t * 8.9 + 1.2);
    };
  },

  // ⑥ 화이트 플로어 스탠드: 둥근 흰 받침 · 가는 흰 대 · 큰 흰 드럼 갓 (1.42~1.72) · 갓 위 테에 갈색 끈 리본 (앞에 나비 매듭) · 갓 속 전구 은은히
  white_floor_stand_lamp: (g, item) => {
    const [BODY, SHADE, RIB, LIGHT] = item.colors, SB = 1.42, ST = 1.72, R = 0.24;
    // 받침 · 대 · 갓 받침 이음쇠
    smoothLathe([[0, 0], [0.16, 0], [0.18, 0.004], [0.185, 0.018], [0.17, 0.036], [0.12, 0.048], [0, 0.05]], BODY, g, 36, 24);
    cylinder(0.032, 0.04, 0.03, BODY, 0, 0.06, 0, g, 16);
    cylinder(0.014, 0.016, SB + 0.06 - 0.07, BODY, 0, (0.07 + SB + 0.06) / 2, 0, g, 12);
    sphere(0.022, BODY, 0, SB + 0.06, 0, g);
    // 전구 (갓 속) · 갓: 겉은 옅게 빛나는 흰 원통 (위 · 아래 열림) · 위 덮개 · 위아래 테
    sphere(0.06, glowMat(LIGHT, 0.9), 0, SB + 0.12, 0, g, 1, 1.15, 1);
    const sm = toonMat({ color: SHADE, emissive: SHADE, emissiveIntensity: 0.05, side: THREE.DoubleSide });
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(R, R + 0.01, ST - SB, 40, 1, true), sm);
    drum.position.y = (SB + ST) / 2; g.add(drum);
    cylinder(R - 0.004, R - 0.004, 0.006, glowMat(SHADE, 0.08), 0, ST - 0.006, 0, g, 40);
    torus(R + 0.002, 0.008, sm, 0, ST, 0, g, 48);
    torus(R + 0.012, 0.008, sm, 0, SB, 0, g, 48);
    // 끈 리본: 갓 위 테 바로 아래 한 바퀴 · 앞 나비 매듭 (고리 둘 · 꼬리 둘)
    const RY = ST - 0.03, rm = toonMat(RIB);
    torus(R + 0.005, 0.0045, rm, 0, RY, 0, g, 48);
    const bow = new THREE.Group(); bow.position.set(0, RY, R + 0.012); g.add(bow);
    for (const s of [-1, 1]) {
      const loop = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0045, 6, 18), rm);
      loop.position.set(s * 0.028, 0.004, 0); loop.scale.set(1.2, 0.7, 1); loop.rotation.z = s * 0.2; bow.add(loop);
      bar([s * 0.004, -0.002, 0.002], [s * 0.03, -0.075, 0.006], 0.0045, RIB, bow, 6);
    }
    sphere(0.009, RIB, 0, 0, 0.003, bow);
    // 빛 번짐: 갓 둘레 · 아래로 새는 빛 (옅게)
    halo(0.4, LIGHT, 0, (SB + ST) / 2, -0.05, g, 0.16);
    halo(0.2, LIGHT, 0, SB - 0.04, 0, g, 0.2);
  },

  // ⑤ 원목 테이블 램프 (올려놓기 소품): 둥근 원목 받침 · 깎은 원목 대 (구슬 마디) · 아래가 넓은 흰 드럼 갓 (0.32~0.5) · 은은히 켜짐
  wood_table_lamp: (g, item) => {
    const [WOOD, SHADE, LIGHT] = item.colors;
    // 받침 + 깎은 대: 한 회전체
    smoothLathe([[0, 0], [0.082, 0], [0.088, 0.01], [0.086, 0.022], [0.07, 0.031], [0, 0.032]], WOOD, g, 32, 20);
    smoothLathe([[0, 0.03], [0.034, 0.032], [0.026, 0.05], [0.02, 0.07], [0.042, 0.1], [0.05, 0.13], [0.042, 0.16], [0.02, 0.185], [0.015, 0.22], [0.016, 0.26], [0.026, 0.28], [0.017, 0.3], [0.01, 0.33], [0, 0.335]], WOOD, g, 24, 40);
    // 전구 · 갓
    sphere(0.04, glowMat(LIGHT, 0.9), 0, 0.35, 0, g, 1, 1.15, 1);
    const SB = 0.32, ST = 0.5;
    const sm = toonMat({ color: SHADE, emissive: SHADE, emissiveIntensity: 0.05, side: THREE.DoubleSide });
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.135, ST - SB, 36, 1, true), sm);
    drum.position.y = (SB + ST) / 2; g.add(drum);
    cylinder(0.097, 0.097, 0.005, glowMat(SHADE, 0.08), 0, ST - 0.004, 0, g, 36);
    torus(0.1, 0.005, sm, 0, ST, 0, g, 40);
    torus(0.135, 0.006, sm, 0, SB, 0, g, 40);
    halo(0.24, LIGHT, 0, (SB + ST) / 2, -0.03, g, 0.22);
  },

  // ⑩ 크림 버섯 스툴: 짧고 굵은 기둥 (아래 살짝 퍼짐) · 넓고 납작한 둥근 갓 (반지름 0.35) · 갓 아래 음영 · 갓 윗면 가운데 = 0.4 (앉는 높이)
  cream_mushroom_stool: (g, item) => {
    const [CAP, SH, STEM] = item.colors, TOPY = 0.4;
    // 기둥: 아래가 넓고 위로 살짝 잘록
    smoothLathe([[0, 0], [0.15, 0], [0.158, 0.02], [0.135, 0.07], [0.118, 0.14], [0.112, 0.2], [0.114, 0.25], [0, 0.25]], STEM, g, 32, 30);
    // 갓 아랫면 (음영 · 기둥에서 가장자리로 살짝 오목)
    smoothLathe([[0.1, 0.232], [0.2, 0.235], [0.28, 0.244], [0.322, 0.258]], SH, g, 40, 16);
    // 갓 윗면: 가장자리 둥글게 말림 → 넓고 평평한 윗면 (가운데 = 0.4 · 넘지 않게 자름)
    smoothLathe([[0.322, 0.258], [0.342, 0.282], [0.348, 0.318], [0.33, 0.354], [0.285, 0.381], [0.2, 0.396], [0.1, 0.4], [0, TOPY]], CAP, g, 48, 40, TOPY);
  },

  // ⑪ 열매 나무 화분: 둥근 화분 (테 · 흙) · 가는 줄기가 위로 갈라진 가지 · 초록 잎 · 동그란 크림 열매가 가지 끝 아래 대롱 · 키 ≈ 1.0
  fruit_tree_pot: (g, item) => {
    const [LEAF, FRUIT, BRANCH, POT] = item.colors, SOIL = '#6a5040';
    // 화분: 둥근 배 · 입 테 · 흙 · 아래 받침
    smoothLathe([[0, 0], [0.1, 0], [0.13, 0.025], [0.16, 0.09], [0.165, 0.16], [0.15, 0.22], [0.14, 0.24], [0.155, 0.255], [0.158, 0.27]], POT, g, 40, 30);
    torus(0.15, 0.014, POT, 0, 0.268, 0, g, 40);
    cylinder(0.142, 0.142, 0.01, mix(SOIL, '#3a2a20', 0.3), 0, 0.255, 0, g, 32);
    cylinder(0.105, 0.11, 0.016, mix(POT, '#8a6a40', 0.35), 0, 0.008, 0, g, 32);
    // 줄기 → 가지: 굵기 줄여 가며 위로 · 바깥으로
    const B = [
      [[0, 0.255, 0], [0.01, 0.5, 0.005], 0.018, 0.014],
      [[0.01, 0.5, 0.005], [-0.03, 0.68, 0.01], 0.014, 0.01],
      [[0.01, 0.5, 0.005], [0.16, 0.66, 0.04], 0.011, 0.007],
      [[-0.03, 0.68, 0.01], [-0.2, 0.8, 0.03], 0.009, 0.006],
      [[-0.03, 0.68, 0.01], [0.02, 0.9, -0.02], 0.009, 0.006],
      [[0.16, 0.66, 0.04], [0.24, 0.78, 0.06], 0.007, 0.005],
      [[0.01, 0.42, 0.0], [-0.14, 0.5, 0.06], 0.009, 0.006],
      [[0.02, 0.9, -0.02], [0.13, 0.97, -0.04], 0.006, 0.004],
      // 잔가지 (잎 · 열매가 붙을 자리)
      [[-0.01, 0.59, 0.0075], [-0.2, 0.62, 0.02], 0.006, 0.004],
      [[-0.005, 0.79, -0.005], [-0.12, 0.9, -0.05], 0.006, 0.004],
      [[0.07, 0.564, 0.019], [0.1, 0.78, 0.07], 0.006, 0.004],
      [[0.184, 0.696, 0.046], [0.27, 0.68, 0.0], 0.005, 0.004],
      [[0.064, 0.928, -0.028], [0.19, 0.9, 0.03], 0.005, 0.004],
    ];
    for (const [a, b, r0, r1] of B) { bar(a, b, r0, BRANCH, g, 8, r1); sphere(r1, BRANCH, ...b, g); }
    // 잎 · 열매 자리를 가장 가까운 가지 위로 붙임 (떠 있지 않게)
    const segs = B.map(([a, b]) => new THREE.Line3(V(a), V(b))), q = new THREE.Vector3();
    const snap = (x, y, z) => {
      const p = new THREE.Vector3(x, y, z), best = new THREE.Vector3();
      let d = Infinity;
      for (const l of segs) { l.closestPointToPoint(p, true, q); const dd = q.distanceToSquared(p); if (dd < d) { d = dd; best.copy(q); } }
      return best;
    };
    // 잎: 납작한 타원 조각 (가지 끝 · 마디) → 한 메시 · 잎맥 대신 살짝 꺾음
    const leaves = [], unit = new THREE.SphereGeometry(1, 10, 6);
    const LV = [[-0.2, 0.8, 0.03, -0.9], [-0.22, 0.83, -0.02, -0.4], [0.02, 0.9, -0.02, 0.3], [-0.04, 0.95, 0.02, -0.3], [0.13, 0.97, -0.04, 0.8], [0.12, 1.0, 0.0, 0.2],
      [0.24, 0.78, 0.06, 1.0], [0.27, 0.8, 0.0, 0.6], [-0.14, 0.5, 0.06, -1.1], [-0.16, 0.53, 0.0, -0.6], [0.16, 0.66, 0.04, 0.9], [-0.03, 0.68, 0.01, -0.2],
      [0.07, 0.58, 0.05, 0.8], [-0.1, 0.74, 0.06, -0.8], [0.06, 0.82, 0.05, 0.5], [0.2, 0.72, -0.04, 1.2], [-0.12, 0.88, -0.05, -0.6],
      [0.18, 0.88, 0.03, 0.9], [-0.2, 0.62, 0.02, -1.0], [0.0, 0.74, -0.06, 0.1], [0.1, 0.76, 0.07, 0.6], [-0.08, 0.98, -0.02, -0.5], [0.26, 0.68, 0.05, 1.3]];
    LV.forEach(([x, y, z, tilt], i) => {
      const ry = rnd(i, 1) * Math.PI * 2, len = 0.075 + rnd(i, 2) * 0.03;
      const m = new THREE.Matrix4().makeRotationY(ry).multiply(new THREE.Matrix4().makeRotationZ(-tilt)).multiply(new THREE.Matrix4().makeRotationX(0.5 + rnd(i, 3) * 0.4));
      const geo = unit.clone().applyMatrix4(new THREE.Matrix4().makeScale(0.034, len, 0.01)).applyMatrix4(new THREE.Matrix4().makeTranslation(0, len * 0.9, 0)).applyMatrix4(m);
      const p = snap(x, y, z); geo.translate(p.x, p.y, p.z); leaves.push(geo);
    });
    mergedMesh(leaves, dbl(LEAF), g);
    // 열매: 가지 아래 짧은 꼭지로 대롱 · 한 메시 (꼭지도 한 메시)
    const fruits = [], stems = [], fg = new THREE.SphereGeometry(1, 14, 10);
    const FR = [[-0.17, 0.75, 0.05], [-0.06, 0.62, 0.06], [0.12, 0.6, 0.07], [0.22, 0.72, 0.08], [0.0, 0.84, 0.05], [0.1, 0.9, 0.0], [-0.12, 0.45, 0.07], [-0.2, 0.74, -0.04], [0.17, 0.62, -0.05], [-0.05, 0.86, -0.06]];
    FR.forEach(([x0, y0, z0], i) => {
      const r = 0.036 + rnd(i, 4) * 0.012, { x, y, z } = snap(x0, y0, z0);
      fruits.push(fg.clone().applyMatrix4(M4(x, y - 0.022 - r * 0.9, z, r, r * 0.95, r)));
      const st = new THREE.CylinderGeometry(0.003, 0.003, 0.03, 5); st.translate(x, y - 0.012, z); stems.push(st);
    });
    mergedMesh(stems, BRANCH, g);
    mergedMesh(fruits, FRUIT, g);
  },

  // ⑫ 크림 캣타워: 넓은 바닥판 · 왼쪽 아래 숨숨집 (둥근 짙은 입구) · 밧줄 감은 기둥 넷 · 오른쪽 판 (0.6) · 왼쪽 판 (1.02) · 꼭대기 둥근 침대 (테 ≈ 1.6) · 판에 매단 방울 장난감
  cream_cat_tower: (g, item) => {
    const [BOARD, SH, POST, HOLE] = item.colors, ROPE = mix(POST, '#a0784a', 0.25);
    // 판: 둥근 모서리 크림 판 + 아래 음영 띠
    const board = (w, d, x, y, z, t = 0.05) => { box(w, t, d, BOARD, x, y - t / 2, z, g); if (y - t > 0.02) box(w - 0.02, 0.02, d - 0.02, SH, x, y - t - 0.006, z, g); };
    // 밧줄 기둥: 속 기둥 + 감은 고리 (고리들은 한 메시로)
    const rings = [];
    const post = (x, z, y0, y1, r = 0.05) => {
      cylinder(r - 0.006, r - 0.006, y1 - y0, POST, x, (y0 + y1) / 2, z, g, 14);
      for (let y = y0 + 0.012; y < y1 - 0.008; y += 0.02) { const t = new THREE.TorusGeometry(r - 0.004, 0.009, 5, 18); t.rotateX(Math.PI / 2); t.translate(x, y, z); rings.push(t); }
    };
    // 바닥판
    board(0.86, 0.86, 0, 0.06, 0, 0.06);
    // 숨숨집 (왼쪽 앞): 크림 상자 · 둥근 입구 (짙은 속 · 음영 테) · 지붕판
    const HX = -0.17, HZ = 0.12, HW = 0.42, HH = 0.36;
    box(HW, HH, HW, BOARD, HX, 0.06 + HH / 2, HZ, g);
    cylinder(0.105, 0.105, 0.012, HOLE, HX, 0.06 + HH * 0.47, HZ + HW / 2 + 0.002, g, 28).rotation.x = Math.PI / 2;
    torus(0.11, 0.014, SH, HX, 0.06 + HH * 0.47, HZ + HW / 2 + 0.004, g, 32).rotation.x = 0;
    board(0.46, 0.46, HX, 0.06 + HH + 0.04, HZ, 0.04);
    // 기둥: 오른쪽 뒤 (바닥 → 판1) · 오른쪽 앞 짧은 기둥 (바닥 → 판1) · 왼쪽 뒤 (바닥 → 판2) · 가운데 (판1 → 꼭대기)
    const P1 = 0.62, P2 = 1.04, P3 = 1.46;
    post(0.27, -0.24, 0.06, P1 - 0.05);
    post(0.27, 0.22, 0.06, P1 - 0.05, 0.045);
    post(-0.3, -0.3, 0.06, P2 - 0.05);
    post(0.1, -0.1, P1, P3 - 0.05);
    // 판1 (오른쪽) · 판2 (왼쪽 뒤) · 꼭대기 침대 (둥근 판 + 도톰한 테)
    board(0.42, 0.7, 0.2, P1, 0, 0.05);
    board(0.44, 0.44, -0.24, P2, -0.22, 0.05);
    cylinder(0.25, 0.25, 0.05, BOARD, 0.06, P3 - 0.025, -0.08, g, 36);
    cylinder(0.23, 0.23, 0.02, SH, 0.06, P3 - 0.058, -0.08, g, 36);
    torus(0.205, 0.06, BOARD, 0.06, P3 + 0.035, -0.08, g, 40).scale.set(1, 1, 1.35);
    cylinder(0.2, 0.2, 0.01, SH, 0.06, P3 + 0.002, -0.08, g, 32);
    mergedMesh(rings, ROPE, g);
    // 방울 장난감: 판1 앞 가장자리에서 끈 · 동글 털뭉치
    bar([0.3, P1 - 0.05, 0.3], [0.3, P1 - 0.26, 0.3], 0.004, SH, g, 5);
    sphere(0.035, mix(BOARD, '#ffffff', 0.4), 0.3, P1 - 0.29, 0.3, g);
  },
};
