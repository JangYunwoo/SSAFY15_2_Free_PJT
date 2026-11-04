// ============================================================
//  이태원 지구촌 축제 마당 (landmarks.js itaewon 빌더가 부름 · 배치는 itaewonFestivalPlan.js)
//  파스텔 무지개(민트 · 연노랑 · 연분홍 · 하늘 · 연보라) · 지그재그 · 깃털 · 풍선 · 색종이 — 둥글고 플랫한 로우폴리, 단색 면
//  농부의마켓(경동시장)의 나무 노점 · 줄무늬 천 차양 · 전구줄은 쓰지 않고 축제 전용 소품만
//  M = Merger(정점색 한 덩어리) · add = 따로 그리는 메시(글씨판 · 밤 조명 · 색종이) · 좌표는 부지 가운데 기준 모델 좌표
// ============================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Avatar, npcLook } from './character.js';
import { Merger } from './city.js';
import { benchSpot } from './props.js';
import { PERSON } from './seoulMap.js';
import { basic, rbox, toonMat, U } from './toon.js';
import { signTexture } from './textures.js';
import { ITAEWON_FESTIVAL_PLAN as P, PASTEL, RAINBOW } from './itaewonFestivalPlan.js';

const WOOD = '#ecd2a4', WOOD2 = '#f4ddb5', WOOD_EDGE = '#d9b583', WHITE = '#fffaf4', ROPE = '#8d7f96', LEAF = '#86c98a';

// ---------- 그리기 도우미: 자리 행렬(base)에 붙여 그림 (회전 순서 YXZ: 먼저 돌리고 그 자리에서 기울임) ----------
const geoCache = new Map();
const cached = (key, make) => { if (!geoCache.has(key)) geoCache.set(key, make().toNonIndexed()); return geoCache.get(key); };
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function local(x, y, z, { rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  _e.set(rx, ry, rz); _q.setFromEuler(_e);
  return new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
}
class Paint {
  constructor(M, base = new THREE.Matrix4()) { this.M = M; this.base = base; }
  at(x, y, z, o) { return new Paint(this.M, this.base.clone().multiply(local(x, y, z, o))); }
  geom(g, color, x = 0, y = 0, z = 0, o) { this.M.add(g, color, this.base.clone().multiply(local(x, y, z, o))); return this; }
  box(w, h, d, color, x, y, z, o) { return this.geom(rbox(w, h, d), color, x, y, z, o); }
  // 작은 기둥은 면을 적게 (반지름 0.06 이하 8면 · 0.16 이하 12면)
  cyl(rt, rb, h, color, x, y, z, o = {}) { const r = Math.max(rt, rb), seg = o.seg ?? (r <= 0.06 ? 8 : r <= 0.16 ? 12 : 18); return this.geom(cached(`c${rt}/${rb}/${h}/${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)), color, x, y, z, o); }
  ball(r, color, x, y, z, o = {}) { const lo = r < 0.12; return this.geom(cached(lo ? 'ballS' : 'ball', () => (lo ? new THREE.IcosahedronGeometry(1, 1) : new THREE.SphereGeometry(1, 14, 10))), color, x, y, z, { ...o, sx: r * (o.sx ?? 1), sy: r * (o.sy ?? 1), sz: r * (o.sz ?? 1) }); }
  // 두 점을 잇는 가는 막대 (줄 · 끈)
  rod(a, b, r, color) {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, len, 1));
    this.M.add(cached(`rod${r}`, () => new THREE.CylinderGeometry(r, r, 1, 6)), color, this.base.clone().multiply(m)); return this;
  }
  // 깃털: 밑동이 (x, y, z) · 길이 len · 기울기는 rx(앞뒤) · rz(옆) · ry(돌림)
  feather(color, x, y, z, { len = 0.3, w = 0.06, ...o } = {}) {
    return this.geom(cached('feather', () => new THREE.SphereGeometry(1, 5, 4).translate(0, 1, 0)), color, x, y, z, { ...o, sx: w, sy: len / 2, sz: w * 0.22 });
  }
  // 아래로 뾰족한 삼각 조각 (지그재그 · 삼각 깃발) · 면이 +z
  tri(w, h, color, x, y, z, o) {
    return this.geom(cached(`tri${w}/${h}`, () => { const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, -h)]); return new THREE.ExtrudeGeometry(s, { depth: 0.014, bevelEnabled: false }).translate(0, 0, -0.007); }), color, x, y, z, o);
  }
}
// 늘어진 줄 (양 끝 a · b, 가운데가 sag 만큼 처짐) 위의 점들
function sagPoints(a, b, sag, n) {
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return new THREE.Vector3().lerpVectors(a, b, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0)); });
}
// 줄 + 삼각 깃발 (줄은 양 끝 기둥에 박혀 있어 깃발이 떠 있지 않음)
function pennantString(pt, a, b, sag, flags, { w = 0.2, h = 0.26, colors = RAINBOW } = {}) {
  const pts = sagPoints(a, b, sag, 24);
  for (let i = 0; i < pts.length - 1; i++) pt.rod(pts[i], pts[i + 1], 0.012, ROPE);
  const dir = new THREE.Vector3().subVectors(b, a); dir.y = 0; const ry = Math.atan2(-dir.z, dir.x);
  for (let k = 1; k <= flags; k++) {
    const t = k / (flags + 1), p = new THREE.Vector3().lerpVectors(a, b, t); p.y -= sag * 4 * t * (1 - t);
    pt.tri(w, h, colors[k % colors.length], p.x, p.y + 0.005, p.z, { ry });
  }
}
function board(add, text, w, h, x, y, z, { ry = 0, bg = '#ffffff', fg = '#5a3d6e' } = {}) {
  const pw = 256, ph = Math.max(24, Math.round((pw * h) / w));
  const m = new THREE.Mesh(rbox(w, h, 0.05), toonMat({ map: signTexture(text, { w: pw, h: ph, size: Math.round(ph * 0.56), bg, fg }) }));
  m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; m.userData.shadowSet = true; add(m); // 작은 글씨판은 그림자를 안 드리움
  return m;
}
const hash = (i, k = 0) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
// 노점 자리 좌표계: 가운데 원점 · 앞(광장 쪽)이 +z · rot 만큼 돌려 부지 좌표로
const frameOf = (cx, cz, rot) => { const c = Math.cos(rot), s = Math.sin(rot); return { at: (x, z) => [cx + x * c + z * s, cz - x * s + z * c], rot }; };

// 밤에 켜지는 조명 (바닥 조명 렌즈 · 간판 전구): 정점색 한 메시 · 빛을 받지 않는 재질이라 밤에도 제 색으로 빛남
//  낮에는 조금 어둡게(0.8) → 노을 0.3 ~ 0.9 에서 밝게 · 그림자 없음
function nightLights(ctx, groups) {
  const geos = [];
  for (const [list, make] of groups) {
    const g = make();
    for (const [x, y, z, color] of list) {
      const c = new THREE.Color(color), k = g.clone().translate(x, y, z), n = k.attributes.position.count;
      k.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
      geos.push(k.index ? k.toNonIndexed() : k);
    }
    g.dispose();
  }
  const mat = basic({ vertexColors: true }), mesh = new THREE.Mesh(mergeGeometries(geos), mat);
  mesh.userData.shadowSet = true;
  ctx.add(mesh);
  return (glow) => mat.color.setScalar(0.8 + 0.35 * glow);
}

// ---------- 바닥 · 무대 ----------
function buildFloor(pt) {
  // 밝은 판석 (부지 경계까지만 · 바깥은 잔디 그대로)
  const [hx, hz] = P.half, stones = ['#f6f1e8', '#efe8dc', '#f3ece3', '#ebe4d8', '#f8f3ec'];
  for (let x = -hx + 0.5; x < hx; x += 1) for (let z = -hz + 0.5; z < hz; z += 1) {
    const i = Math.round(x * 31 + z * 7);
    pt.box(0.95, 0.03, 0.95, stones[Math.floor(hash(i) * stones.length)], x, 0.015, z);
  }
}
function buildStage(ctx, pt) {
  const { x0, x1, z0, z1, h } = P.stage, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, W = x1 - x0, D = z1 - z0;
  pt.box(W, h - 0.02, D, WOOD_EDGE, cx, (h - 0.02) / 2, cz);
  for (let i = 0; i < 7; i++) pt.box(W - 0.04, 0.03, D / 7 - 0.03, i % 2 ? WOOD : WOOD2, cx, h - 0.015, z0 + (i + 0.5) * (D / 7)); // 판자
  // 앞 치마: 파스텔 지그재그 (단색 면)
  for (let i = 0; i < 22; i++) pt.tri(0.3, 0.2, RAINBOW[i % 6], x0 + 0.15 + i * (W - 0.3) / 21, h - 0.06, z1 + 0.012);
  // 바닥 조명 받침 (앞 가장자리에 박힘) · 렌즈는 밤 조명
  const lights = [];
  P.footlights.forEach(([x, z], i) => { pt.cyl(0.085, 0.085, 0.03, '#d8d2e6', x, h - 0.005, z); lights.push([x, h + 0.012, z, RAINBOW[i % 6]]); });
  // 러그 두 장 (큰 연보라 위에 작은 민트 · 원형 문양)
  const [big, small] = P.rugs, ry = h + 0.006;
  pt.cyl(big.r, big.r, 0.012, PASTEL.lilac, big.x, ry, big.z, { seg: 40 });
  pt.cyl(big.r - 0.12, big.r - 0.12, 0.013, WHITE, big.x, ry + 0.001, big.z, { seg: 40 });
  pt.cyl(big.r - 0.18, big.r - 0.18, 0.014, PASTEL.lilac, big.x, ry + 0.002, big.z, { seg: 40 });
  for (let k = 0; k < 14; k++) { const a = (k / 14) * Math.PI * 2; pt.cyl(0.05, 0.05, 0.016, RAINBOW[k % 6], big.x + Math.cos(a) * (big.r - 0.06), ry + 0.002, big.z + Math.sin(a) * (big.r - 0.06), { seg: 10 }); }
  pt.cyl(small.r, small.r, 0.016, PASTEL.mint, small.x, ry + 0.004, small.z, { seg: 36 });
  pt.cyl(small.r - 0.1, small.r - 0.1, 0.017, PASTEL.lemon, small.x, ry + 0.005, small.z, { seg: 36 });
  pt.cyl(small.r - 0.16, small.r - 0.16, 0.018, PASTEL.mint, small.x, ry + 0.006, small.z, { seg: 36 });
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; pt.box(0.12, 0.019, 0.05, PASTEL.pink, small.x + Math.cos(a) * 0.2, ry + 0.007, small.z + Math.sin(a) * 0.2, { ry: -a }); }
  ctx.col(x0, x1, z0, z1);
  return lights;
}
// 깃털 북 (무대 위 양옆)
function buildDrum(pt, x, z, side) {
  const y0 = P.stage.h, H = 0.48, R = 0.28;
  pt.cyl(R, R * 0.92, H, PASTEL.pink, x, y0 + H / 2, z, { seg: 20 });
  pt.cyl(R + 0.02, R + 0.02, 0.05, PASTEL.lemon, x, y0 + H - 0.02, z, { seg: 20 });
  pt.cyl(R * 0.94, R * 0.94, 0.05, PASTEL.lemon, x, y0 + 0.03, z, { seg: 20 });
  pt.cyl(R - 0.005, R - 0.005, 0.02, '#fff7ec', x, y0 + H + 0.012, z, { seg: 20 });
  for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; pt.at(x + Math.cos(a) * (R - 0.01), y0 + H * 0.5, z + Math.sin(a) * (R - 0.01), { ry: Math.PI / 2 - a }).box(0.09, 0.09, 0.03, k % 2 ? PASTEL.sky : PASTEL.mint, 0, 0, 0, { rz: Math.PI / 4 }); }
  // 깃털: 북 뒤쪽 테두리에서 부채꼴로
  for (let k = 0; k < 5; k++) pt.feather(RAINBOW[(k + 1) % 6], x + side * 0.05 + (k - 2) * 0.09, y0 + H - 0.02, z - R + 0.06, { len: 0.42, w: 0.07, rx: -0.35, rz: (k - 2) * -0.28 });
  // 북채 두 개 (북면 위에 걸침)
  for (const s of [-1, 1]) pt.at(x + s * 0.06, y0 + H + 0.035, z + 0.02, { ry: s * 0.4 }).cyl(0.015, 0.015, 0.42, '#e8d6ff', 0, 0, 0, { rz: Math.PI / 2, seg: 6 });
}
// 색종이 대포 (무대 뒤 양 모서리) · 반환: 포구 자리 · 쏘는 방향
function buildCannon(pt, x, z, side) {
  const y0 = P.stage.h;
  pt.box(0.42, 0.14, 0.42, PASTEL.lilac, x, y0 + 0.07, z);
  for (const s of [-1, 1]) { pt.cyl(0.11, 0.11, 0.05, PASTEL.peach, x + s * 0.23, y0 + 0.11, z, { rz: Math.PI / 2 }); pt.cyl(0.04, 0.04, 0.06, WHITE, x + s * 0.24, y0 + 0.11, z, { rz: Math.PI / 2, seg: 8 }); }
  const tilt = { rx: 0.42, rz: -side * 0.32 }, base = new THREE.Vector3(x, y0 + 0.16, z);
  const barrel = pt.at(base.x, base.y, base.z, tilt);
  barrel.cyl(0.13, 0.1, 0.12, WHITE, 0, 0.04, 0);
  barrel.cyl(0.1, 0.12, 0.55, PASTEL.sky, 0, 0.3, 0);
  barrel.cyl(0.125, 0.125, 0.05, PASTEL.pink, 0, 0.2, 0); barrel.cyl(0.13, 0.13, 0.05, PASTEL.lemon, 0, 0.42, 0);
  barrel.cyl(0.14, 0.13, 0.06, PASTEL.pink, 0, 0.58, 0);
  const m = local(0, 0, 0, tilt), dir = new THREE.Vector3(0, 1, 0).applyMatrix4(m).normalize();
  return { mouth: base.clone().addScaledVector(dir, 0.62), dir };
}
// 무지개 깃털 부채 (무대 앞 양 모서리)
function buildFan(pt, x, z) {
  const y0 = P.stage.h;
  pt.cyl(0.13, 0.15, 0.06, PASTEL.lilac, x, y0 + 0.03, z); pt.cyl(0.025, 0.025, 0.45, WHITE, x, y0 + 0.28, z, { seg: 8 });
  for (let k = 0; k < 7; k++) { const a = -1.15 + k * (2.3 / 6); pt.feather(RAINBOW[k % 6], x, y0 + 0.5, z, { len: 0.5, w: 0.085, rz: a }); }
  pt.ball(0.06, PASTEL.lemon, x, y0 + 0.5, z + 0.01);
}
// 키 큰 기둥 (깃발 줄이 걸리는 곳)
function buildPole(ctx, pt, x, z) {
  const H = P.poleH;
  pt.cyl(0.2, 0.22, 0.12, PASTEL.lilac, x, 0.06, z);
  pt.cyl(0.06, 0.07, H, WHITE, x, H / 2, z, { seg: 12 });
  for (let i = 0; i < 7; i++) pt.cyl(0.07, 0.07, 0.12, RAINBOW[i % 6], x, 0.4 + i * 0.4, z, { seg: 12 });
  pt.ball(0.1, PASTEL.lemon, x, H + 0.06, z);
  for (let k = 0; k < 3; k++) pt.feather(RAINBOW[k * 2], x, H + 0.1, z, { len: 0.36, w: 0.07, rz: (k - 1) * 0.45, rx: -0.15 });
  ctx.colC(x, z, 0.2);
}
// 배경 부스: 지그재그 차양 + 깃털 술 + 해 문양 벽
//  wall: 벽 · 세로 띠 · 해 문양 (차양 그늘에서도 파스텔이 살게 은은히 스스로 밝은 재질)
function buildBackdrop(ctx, pt, wall) {
  const { x0, x1, z0, z1, h } = P.backdrop, W = x1 - x0, cx = (x0 + x1) / 2;
  wall.box(W, h, 0.14, '#fbefff', cx, h / 2, z0 + 0.1);
  for (let i = 0; i < 6; i++) wall.box(W / 6 - 0.02, h - 0.3, 0.02, i % 2 ? '#fff4fa' : '#f3ecff', x0 + (i + 0.5) * (W / 6), h / 2 + 0.05, z0 + 0.18); // 세로 띠 (단색 면)
  // 해 문양 (둥근 동심원 + 빛살)
  const sun = wall.at(cx, 1.35, z0 + 0.2, { rx: Math.PI / 2 });
  sun.cyl(0.62, 0.62, 0.02, PASTEL.peach, 0, 0.0, 0, { seg: 32 }); sun.cyl(0.46, 0.46, 0.022, PASTEL.lemon, 0, 0.003, 0, { seg: 32 }); sun.cyl(0.26, 0.26, 0.024, PASTEL.pink, 0, 0.006, 0, { seg: 28 });
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; wall.at(cx + Math.cos(a) * 0.78, 1.35 + Math.sin(a) * 0.78, z0 + 0.2, { rz: a + Math.PI / 2 }).tri(0.16, 0.2, RAINBOW[k % 6], 0, 0.1, 0); }
  for (const x of [x0 + 0.07, x1 - 0.07]) pt.box(0.14, h + 0.15, 0.14, PASTEL.lilac, x, (h + 0.15) / 2, z0 + 0.1);
  for (const x of [x0 + 0.07, x1 - 0.07]) pt.box(0.1, h + 0.15, 0.1, PASTEL.lilac, x, (h + 0.15) / 2, z1 - 0.06);
  // 차양: 뒤에서 앞으로 살짝 내려옴 · 앞 가장자리 지그재그 (분홍 · 흰색 번갈아)
  const roofY = h + 0.2, D = z1 - z0 + 0.2;
  pt.box(W + 0.2, 0.07, D, PASTEL.pink, cx, roofY, (z0 + z1) / 2 + 0.05, { rx: 0.1 });
  const n = 20, edgeZ = z1 + 0.15, edgeY = roofY - 0.06;
  for (let i = 0; i < n; i++) {
    const x = x0 - 0.1 + (i + 0.5) * ((W + 0.2) / n);
    pt.tri((W + 0.2) / n, 0.2, i % 2 ? WHITE : PASTEL.pink, x, edgeY, edgeZ);
    if (i % 3 === 1) for (const d of [-0.035, 0.035]) pt.feather(RAINBOW[(i + (d > 0 ? 1 : 3)) % 6], x + d, edgeY - 0.12, edgeZ, { len: 0.24, w: 0.05, rz: Math.PI + d * 6 }); // 깃털 술
  }
  ctx.col(x0, x1, z0, z1);
}

// ---------- 먹거리 ----------
const FOOD = {
  kebab(f) {
    f.cyl(0.012, 0.012, 0.55, '#c9c3d6', -0.3, 0.27, 0, { seg: 6 }); f.cyl(0.07, 0.11, 0.34, '#b8763f', -0.3, 0.24, 0, { seg: 10 }); f.cyl(0.13, 0.13, 0.03, '#e3dced', -0.3, 0.015, 0, { seg: 12 });
    for (let i = 0; i < 3; i++) { const p = f.at(0.05 + i * 0.16, 0.05, 0.02, { ry: 0.2 }); p.cyl(0.05, 0.05, 0.18, '#f0d7a6', 0, 0, 0, { rz: Math.PI / 2, seg: 10 }); p.ball(0.035, LEAF, 0, 0.04, 0); p.ball(0.022, '#ff9a8a', 0.05, 0.04, 0.01); }
  },
  pho(f) {
    for (let i = 0; i < 3; i++) {
      const x = -0.32 + i * 0.32, b = f.at(x, 0, 0);
      b.cyl(0.13, 0.08, 0.11, WHITE, 0, 0.055, 0, { seg: 16 }); b.cyl(0.135, 0.135, 0.02, PASTEL.sky, 0, 0.11, 0, { seg: 16 });
      b.cyl(0.115, 0.115, 0.012, '#f2cf8a', 0, 0.1, 0, { seg: 16 });
      for (let k = 0; k < 4; k++) b.box(0.15, 0.012, 0.018, '#fff3dc', 0, 0.108, -0.045 + k * 0.03, { ry: 0.3 * k });
      b.ball(0.03, LEAF, 0.05, 0.11, 0.04, { sy: 0.4 }); b.ball(0.025, '#ff9a8a', -0.04, 0.11, 0.05, { sy: 0.4 });
    }
    f.cyl(0.012, 0.012, 0.24, '#b28a62', 0.4, 0.12, -0.1, { rz: 0.3, seg: 6 }); // 젓가락 통
  },
  churros(f) {
    for (let i = 0; i < 3; i++) {
      const x = -0.3 + i * 0.3, c = f.at(x, 0, 0);
      c.cyl(0.07, 0.05, 0.14, RAINBOW[i * 2], 0, 0.07, 0, { seg: 12 });
      for (let k = 0; k < 3; k++) c.cyl(0.018, 0.018, 0.32, '#d9a05a', (k - 1) * 0.03, 0.2, 0, { rz: (k - 1) * 0.18, seg: 6 });
    }
    f.cyl(0.04, 0.04, 0.12, WHITE, 0.42, 0.06, 0.05, { seg: 10 }); f.ball(0.04, PASTEL.pink, 0.42, 0.12, 0.05, { sy: 0.6 }); // 설탕 통
  },
  bubbletea(f) {
    for (let i = 0; i < 4; i++) {
      const x = -0.36 + i * 0.24, c = f.at(x, 0, 0), col = [PASTEL.peach, PASTEL.pink, PASTEL.mint, '#e9d8c3'][i];
      c.cyl(0.06, 0.05, 0.2, col, 0, 0.1, 0, { seg: 12 }); c.cyl(0.052, 0.046, 0.05, '#5b463d', 0, 0.03, 0, { seg: 12 }); // 펄
      c.ball(0.062, WHITE, 0, 0.2, 0, { sy: 0.35 });
      c.cyl(0.012, 0.012, 0.16, RAINBOW[(i + 3) % 6], 0.01, 0.27, 0, { rz: -0.2, seg: 6 });
    }
  },
  curry(f) {
    f.cyl(0.17, 0.15, 0.15, '#9aa7c7', -0.2, 0.075, 0, { seg: 16 }); f.cyl(0.155, 0.155, 0.012, '#e6a33c', -0.2, 0.14, 0, { seg: 16 });
    f.cyl(0.012, 0.012, 0.26, '#c7c0d8', -0.12, 0.2, 0.02, { rz: -0.6, seg: 6 }); // 국자
    f.cyl(0.15, 0.15, 0.02, WHITE, 0.2, 0.01, 0, { seg: 16 });
    for (let k = 0; k < 3; k++) f.ball(0.11, '#f1d39b', 0.2, 0.035 + k * 0.03, 0, { sy: 0.18, sz: 0.75, ry: k * 0.5 }); // 난
    f.cyl(0.06, 0.04, 0.06, WHITE, 0.42, 0.03, 0.05, { seg: 12 }); f.ball(0.05, '#fffaf0', 0.42, 0.065, 0.05, { sy: 0.5 }); // 밥
  },
};
function buildBooth(ctx, pt, b) {
  const [W, D] = P.boothSize, f = frameOf(b.x, b.z, b.rot), [a, c] = b.colors;
  const bp = pt.at(b.x, 0, b.z, { ry: b.rot });
  // 판매대 (앞) · 뒷장 · 기둥
  bp.box(W, 0.78, 0.42, WHITE, 0, 0.39, D / 2 - 0.23);
  for (let i = 0; i < 6; i++) bp.tri(W / 6, 0.18, i % 2 ? a : c === WHITE ? PASTEL.lemon : c, -W / 2 + (i + 0.5) * (W / 6), 0.62, D / 2 - 0.015); // 판매대 앞 지그재그
  bp.box(W - 0.04, 0.05, 0.46, a, 0, 0.8, D / 2 - 0.23);
  bp.box(W - 0.1, 1.05, 0.26, '#f7f0fa', 0, 0.525, -D / 2 + 0.15);
  for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) for (const [z, ph] of [[-D / 2 + 0.05, 1.95], [D / 2 - 0.05, 1.85]]) bp.cyl(0.035, 0.035, ph, WHITE, x, ph / 2, z, { seg: 8 }); // 뒤 기둥이 조금 높음 (차양이 앞으로 내려옴)
  // 차양 (앞으로 조금 내려옴) · 지그재그(삼각) 또는 파스텔 줄무늬(단색 띠)
  const roof = bp.at(0, 1.9, 0.04, { rx: 0.12 });
  if (b.awning === 'stripe') for (let i = 0; i < 6; i++) roof.box(W / 6 + 0.02, 0.06, D + 0.26, i % 2 ? c : a, -W / 2 - 0.06 + (i + 0.5) * ((W + 0.12) / 6), 0, 0);
  else roof.box(W + 0.12, 0.06, D + 0.26, a, 0, 0, 0);
  const n = 8;
  for (let i = 0; i < n; i++) {
    const x = -W / 2 - 0.06 + (i + 0.5) * ((W + 0.12) / n);
    if (b.awning === 'stripe') roof.box((W + 0.12) / n - 0.01, 0.14, 0.02, i % 2 ? c : a, x, -0.09, (D + 0.26) / 2);
    else roof.tri((W + 0.12) / n, 0.18, i % 2 ? c : a, x, -0.02, (D + 0.26) / 2);
  }
  // 음식 모형 (판매대 위) · 작은 간판 (차양 위)
  FOOD[b.id](bp.at(0, 0.825, D / 2 - 0.25));
  const [sx, sz] = f.at(0, D / 2 + 0.1);
  board(ctx.add, b.name, 0.7, 0.24, sx, 2.0, sz, { ry: b.rot, bg: '#fffaf4', fg: '#7b4a9a' });
  bp.box(0.74, 0.05, 0.08, a, 0, 1.87, D / 2 + 0.08); // 간판 받침 (차양 위)
  const [p0x, p0z] = f.at(-W / 2, -D / 2), [p1x, p1z] = f.at(W / 2, D / 2 + 0.1);
  ctx.col(p0x, p1x, p0z, p1z);
}
// 타코 트럭: 둥근 차체 · 옆면 판매 창 · 차양 · 메뉴판 · 타이어와 휠
function buildTacoTruck(ctx, pt) {
  const { x, z, rot, len: L, wid: Wd } = P.taco, f = frameOf(x, z, rot), t = pt.at(x, 0, z, { ry: rot });
  const BODY = PASTEL.peach;
  t.box(L, 0.56, Wd - 0.04, BODY, 0, 0.5, 0);
  t.geom(cached('truckRoof', () => new THREE.CylinderGeometry(1, 1, 1, 20)), BODY, 0, 0.78, 0, { rz: Math.PI / 2, sx: 0.26, sy: L - 0.02, sz: (Wd - 0.04) / 2 }); // 둥근 지붕 (아래 반은 몸체 안)
  t.box(L + 0.02, 0.08, Wd, PASTEL.pink, 0, 0.26, 0); // 아래 띠
  t.box(0.04, 0.24, Wd - 0.24, '#5f6c86', L / 2, 0.64, 0); // 앞유리
  // 판매 창 (옆 +z) · 받침 · 안쪽 타코
  t.box(0.72, 0.28, 0.04, '#5b4650', -0.08, 0.62, Wd / 2 - 0.01);
  t.box(0.8, 0.04, 0.14, WHITE, -0.08, 0.46, Wd / 2 + 0.05);
  for (let i = 0; i < 3; i++) { const p = t.at(-0.34 + i * 0.26, 0.48, Wd / 2 + 0.06); p.geom(cached('tacoShell', () => new THREE.CylinderGeometry(0.06, 0.06, 0.05, 12, 1, false, 0, Math.PI)), '#f6cf6a', 0, 0, 0, { rz: Math.PI / 2, ry: Math.PI / 2 }); p.ball(0.03, LEAF, 0, 0.045, 0, { sz: 0.6 }); p.ball(0.015, '#ff8f7a', 0.025, 0.055, 0); }
  // 차양 (창 위로 비스듬히 · 줄무늬 + 지그재그 끝)
  const aw = t.at(-0.08, 0.8, Wd / 2 + 0.12, { rx: 0.45 });
  for (let i = 0; i < 6; i++) aw.box(0.15, 0.03, 0.3, i % 2 ? WHITE : PASTEL.pink, -0.45 + (i + 0.5) * 0.15, 0, 0);
  for (let i = 0; i < 6; i++) aw.tri(0.15, 0.1, i % 2 ? PASTEL.pink : PASTEL.mint, -0.45 + (i + 0.5) * 0.15, -0.01, 0.15, { rx: -0.45 });
  for (const s of [-1, 1]) t.rod(new THREE.Vector3(-0.08 + s * 0.4, 0.74, Wd / 2 + 0.24), new THREE.Vector3(-0.08 + s * 0.4, 0.62, Wd / 2 - 0.03), 0.012, '#c9c3d6');
  // 타이어 넷 · 휠
  for (const sx of [-0.45, 0.45]) for (const sz of [-1, 1]) {
    t.cyl(0.14, 0.14, 0.1, '#4a4550', sx, 0.14, sz * (Wd / 2 - 0.08), { rx: Math.PI / 2, seg: 16 });
    t.cyl(0.07, 0.07, 0.02, '#f2eef8', sx, 0.14, sz * (Wd / 2 - 0.02), { rx: Math.PI / 2, seg: 12 });
    t.cyl(0.025, 0.025, 0.024, PASTEL.sky, sx, 0.14, sz * (Wd / 2 - 0.01), { rx: Math.PI / 2, seg: 8 });
  }
  // 지붕 간판 · 세워 둔 메뉴판 (A 자 판 · 판매 창 옆 앞쪽)
  const [rx, rz] = f.at(0, 0);
  t.box(0.06, 0.12, 0.06, WHITE, -0.25, 1.06, 0); t.box(0.06, 0.12, 0.06, WHITE, 0.25, 1.06, 0);
  board(ctx.add, 'TACO', 0.8, 0.24, rx, 1.2, rz, { ry: rot, bg: PASTEL.lemon, fg: '#b0533a' });
  const menu = t.at(0.42, 0, Wd / 2 + 0.38);
  for (const s of [-1, 1]) menu.box(0.3, 0.46, 0.025, '#fff1dc', 0, 0.23, s * 0.07, { rx: -s * 0.28 }); // A 자 (위가 서로 기댐)
  const [mx, mz] = f.at(0.42, Wd / 2 + 0.38 + 0.075);
  const mb = board(ctx.add, '메뉴', 0.24, 0.14, mx, 0.3, mz, { ry: rot, bg: '#fff1dc', fg: '#b0533a' }); mb.rotation.order = 'YXZ'; mb.rotation.x = -0.28;
  const [a0x, a0z] = f.at(-L / 2, -Wd / 2), [a1x, a1z] = f.at(L / 2, Wd / 2 + 0.55);
  ctx.col(a0x, a1x, a0z, a1z);
}
// 파스텔 줄무늬 파라솔 테이블 · 의자 둘 (앉기)
function buildTable(ctx, pt, x, z) {
  const { world, l, s } = ctx;
  pt.cyl(0.22, 0.24, 0.04, '#e3dcef', x, 0.02, z); pt.cyl(0.04, 0.04, 0.6, WHITE, x, 0.32, z, { seg: 8 });
  pt.cyl(0.45, 0.45, 0.05, '#fff7ef', x, 0.645, z, { seg: 24 }); pt.cyl(0.46, 0.46, 0.02, PASTEL.mint, x, 0.615, z, { seg: 24 });
  pt.cyl(0.022, 0.022, 1.45, '#f2eef8', x, 1.39, z, { seg: 6 });
  for (let k = 0; k < 8; k++) pt.geom(cached(`gore${k}`, () => new THREE.ConeGeometry(0.92, 0.36, 3, 1, false, (k / 8) * Math.PI * 2, Math.PI / 4)), k % 2 ? WHITE : RAINBOW[(k >> 1) % 6], x, 2.05, z);
  for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2 + Math.PI / 16; pt.at(x + Math.sin(a) * 0.89, 1.88, z + Math.cos(a) * 0.89, { ry: a }).tri(0.34, 0.1, k % 2 ? WHITE : RAINBOW[(k >> 1) % 6], 0, 0.005, 0); }
  pt.ball(0.05, PASTEL.lemon, x, 2.25, z);
  ctx.colC(x, z, 0.5);
  for (const [dx, ry] of [[-P.chairDx, Math.PI / 2], [P.chairDx, -Math.PI / 2]]) {
    const c = pt.at(x + dx, 0, z, { ry }), col = dx < 0 ? PASTEL.sky : PASTEL.pink;
    c.box(0.4, 0.05, 0.4, col, 0, 0.4, 0);
    for (const lx of [-0.16, 0.16]) for (const lz of [-0.16, 0.16]) c.cyl(0.02, 0.02, 0.38, WHITE, lx, 0.19, lz, { seg: 6 });
    for (const lx of [-0.16, 0.16]) c.cyl(0.02, 0.02, 0.4, WHITE, lx, 0.6, -0.17, { seg: 6 });
    c.box(0.4, 0.2, 0.04, col, 0, 0.72, -0.18);
    world.interactables.push(benchSpot(l.x + (x + dx) * s, l.z + z * s, ry, 0.43 * s, [0], { label: '의자에 앉기', table: [l.x + x * s, l.z + z * s] }));
  }
}

// ---------- 입구 아치 · 장식 ----------
function buildArch(ctx, pt) {
  const { z, x: AX, h } = P.arch, bulbs = [];
  for (const s of [-1, 1]) {
    const x = s * AX;
    pt.cyl(0.26, 0.28, 0.16, WHITE, x, 0.08, z);
    pt.cyl(0.17, 0.17, h, WHITE, x, h / 2, z);
    for (let i = 0; i < 10; i++) pt.cyl(0.178, 0.178, h / 10 - 0.03, RAINBOW[i % 6], x, 0.2 + (i + 0.5) * ((h - 0.2) / 10), z, { rx: s * 0.08 * (i % 2 ? 1 : -1) }); // 무지개 줄무늬 감기
    pt.ball(0.2, WHITE, x, h, z, { sy: 0.7 });
    for (let k = 0; k < 4; k++) pt.feather(RAINBOW[(k + 2) % 6], x, h + 0.08, z, { len: 0.4, w: 0.075, rz: s * (0.2 + k * 0.3) - s * 0.5, rx: -0.2 }); // 깃털 장식
    ctx.colC(x, z, 0.24);
  }
  // 무지개 아치 (세 겹 · 양 끝이 기둥 꼭대기에 박힘)
  [[AX + 0.08, PASTEL.pink], [AX, PASTEL.lemon], [AX - 0.08, PASTEL.sky]].forEach(([R, c]) =>
    pt.geom(cached(`archT${R}`, () => new THREE.TorusGeometry(R, 0.045, 8, 32, Math.PI)), c, 0, h, z, { sy: 0.45 }));
  // 간판 (양 끝이 기둥에 박힘) · 테두리 작은 전구 (밤에 켜짐)
  const bw = 2 * AX - 0.2, by = h - 0.3;
  board(ctx.add, '이태원 지구촌 축제', bw, 0.48, 0, by, z, { bg: '#fff4fb', fg: '#8a4fb0' });
  pt.box(bw + 0.08, 0.56, 0.04, PASTEL.lilac, 0, by, z - 0.03);
  for (let i = 0; i <= 16; i++) { const x = -bw / 2 + (i / 16) * bw; for (const zz of [z + 0.04, z - 0.07]) { bulbs.push([x, by + 0.27, zz, '#ffe9a8']); bulbs.push([x, by - 0.27, zz, '#ffe9a8']); } }
  // 풍선 다발 (아치 꼭대기 · 끈이 매듭에 모임)
  const top = new THREE.Vector3(0, h + 0.45 * AX + 0.04, z);
  pt.ball(0.05, WHITE, top.x, top.y, top.z);
  [[-0.32, 0.55, 0], [-0.12, 0.72, 0.05], [0.12, 0.7, -0.04], [0.32, 0.56, 0.02], [0, 0.88, 0], [-0.24, 0.86, -0.03], [0.24, 0.86, 0.04]].forEach(([dx, dy, dz], k) => {
    const c = new THREE.Vector3(top.x + dx, top.y + dy, top.z + dz);
    pt.ball(0.15, RAINBOW[k % 6], c.x, c.y, c.z, { sy: 1.15 });
    pt.rod(top, c.clone().add(new THREE.Vector3(0, -0.16, 0)), 0.006, '#ffffff');
  });
  for (let k = 0; k < 5; k++) pt.feather(RAINBOW[k], top.x, top.y, top.z - 0.05, { len: 0.42, w: 0.07, rz: (k - 2) * 0.5, rx: -0.3 });
  // 아치 아래로 늘어진 삼각 깃발 줄 (양 끝이 기둥에 박힘 · 머리 위 높이)
  pennantString(pt, new THREE.Vector3(-AX + 0.05, 1.95, z), new THREE.Vector3(AX - 0.05, 1.95, z), 0.2, 11, { w: 0.2, h: 0.22 });
  return bulbs;
}
// 열기구 모양 큰 풍선 (줄로 바닥 말뚝에 고정)
function buildBalloon(ctx, pt, x, z) {
  const mouthY = 2.75, profile = [[0.18, 0], [0.32, 0.18], [0.62, 0.55], [0.72, 0.9], [0.66, 1.18], [0.45, 1.4], [0.18, 1.5], [0.001, 1.52]].map(([r, y]) => new THREE.Vector2(r, y));
  for (let k = 0; k < 12; k++) pt.geom(cached(`gore${k}b`, () => new THREE.LatheGeometry(profile, 3, (k / 12) * Math.PI * 2, Math.PI / 6)), RAINBOW[k % 6], x, mouthY, z);
  pt.cyl(0.19, 0.17, 0.08, WHITE, x, mouthY, z, { seg: 12 });
  const by = 2.18, bt = by + 0.14, bb = by - 0.14;
  pt.box(0.4, 0.28, 0.4, '#e8b98a', x, by, z); pt.box(0.44, 0.05, 0.44, '#d79c66', x, bt, z);
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) pt.rod(new THREE.Vector3(x + dx * 0.18, bt, z + dz * 0.18), new THREE.Vector3(x + dx * 0.15, mouthY, z + dz * 0.15), 0.008, ROPE);
  // 고정 줄 둘 → 북쪽 말뚝 (모래주머니)
  for (const s of [-1, 1]) {
    const sx = x + s * 0.45, sz = z - 0.32;
    pt.cyl(0.03, 0.04, 0.16, '#8f7a6a', sx, 0.08, sz, { seg: 6 }); pt.ball(0.09, '#e7d6bd', sx, 0.07, sz + 0.04, { sy: 0.7 });
    pt.rod(new THREE.Vector3(x + s * 0.18, bb + 0.02, z - 0.18), new THREE.Vector3(sx, 0.15, sz), 0.01, ROPE);
    ctx.colC(sx, sz, 0.14);
  }
}
// 깃털 장식 깃발 배너 스탠드
function buildBanner(ctx, pt, x, z) {
  pt.cyl(0.2, 0.22, 0.08, PASTEL.lilac, x, 0.04, z); pt.cyl(0.03, 0.03, 2.2, WHITE, x, 1.1, z, { seg: 8 });
  pt.cyl(0.02, 0.02, 0.62, WHITE, x, 2.05, z, { rz: Math.PI / 2, seg: 6 });
  const cols = [PASTEL.pink, PASTEL.lemon, PASTEL.sky];
  cols.forEach((c, i) => pt.box(0.56, 0.3, 0.02, c, x, 1.88 - i * 0.3, z + 0.03));
  for (let i = 0; i < 4; i++) pt.tri(0.14, 0.14, cols[i % 3], x - 0.21 + i * 0.14, 1.88 - 0.3 * 2 - 0.15, z + 0.03);
  for (let k = 0; k < 3; k++) pt.feather(RAINBOW[k * 2 + 1], x, 2.2, z, { len: 0.38, w: 0.07, rz: (k - 1) * 0.4, rx: -0.1 });
  for (const s of [-1, 1]) pt.feather(RAINBOW[s > 0 ? 4 : 0], x + s * 0.3, 2.04, z + 0.02, { len: 0.26, w: 0.05, rz: Math.PI + s * 0.15 });
  ctx.colC(x, z, 0.22);
}
// 코스모스 화단 (분홍 · 보라)
function buildBed(ctx, pt, b, seed) {
  const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, W = b.x1 - b.x0, D = b.z1 - b.z0;
  pt.box(W, 0.18, D, '#efe4fb', cx, 0.09, cz); pt.box(W - 0.08, 0.02, D - 0.08, '#8f6f58', cx, 0.175, cz);
  const petals = ['#f7a6cb', '#b99cf0', '#ec86bd', '#d9b6f7'], petalGeo = cached('petal', () => new THREE.OctahedronGeometry(1, 0));
  let n = 0;
  for (let x = b.x0 + 0.15; x < b.x1 - 0.05; x += 0.2) for (let z = b.z0 + 0.15; z < b.z1 - 0.05; z += 0.2, n++) {
    const jx = x + (hash(seed + n, 1) - 0.5) * 0.06, jz = z + (hash(seed + n, 2) - 0.5) * 0.06, hgt = 0.26 + hash(seed + n, 3) * 0.2;
    pt.cyl(0.006, 0.006, hgt, '#6fae6a', jx, 0.18 + hgt / 2, jz, { seg: 4 });
    pt.geom(petalGeo, LEAF, jx + 0.03, 0.18 + hgt * 0.45, jz, { sx: 0.035, sy: 0.008, sz: 0.012, ry: n });
    const head = pt.at(jx, 0.18 + hgt, jz, { rx: -0.35, ry: hash(seed + n, 4) * 6 }), col = petals[n % petals.length];
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; head.geom(petalGeo, col, Math.cos(a) * 0.04, 0, Math.sin(a) * 0.04, { ry: -a, sx: 0.04, sy: 0.008, sz: 0.022 }); }
    head.ball(0.018, '#ffd65c', 0, 0.006, 0);
  }
  ctx.col(b.x0, b.x1, b.z0, b.z1);
}

// ---------- 색종이 (인스턴싱 · 개수 제한) ----------
function buildConfetti(ctx, cannons) {
  const { count, burst, every, life } = P.confetti;
  const mat = basic({ side: THREE.DoubleSide }); mat.defines = { NO_GRADE: '' };
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.045), mat, count);
  mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const colors = [PASTEL.mint, PASTEL.lemon, PASTEL.pink, PASTEL.sky, PASTEL.lilac, PASTEL.peach].map((c) => new THREE.Color(c));
  const parts = Array.from({ length: count }, (_, i) => ({ on: false, p: new THREE.Vector3(), v: new THREE.Vector3(), t: 0, spin: new THREE.Vector3(hash(i, 5), hash(i, 6), hash(i, 7)).normalize(), ph: hash(i, 8) * 6.28, floor: 0 }));
  parts.forEach((_, i) => mesh.setColorAt(i, colors[i % colors.length]));
  const o = new THREE.Object3D(), hide = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < count; i++) mesh.setMatrixAt(i, hide);
  ctx.add(mesh);
  const { stage } = P, onStage = (x, z) => x > stage.x0 && x < stage.x1 && z > stage.z0 && z < stage.z1;
  let next = 1.5, which = 0;
  const fire = (c, base) => {
    for (let k = 0; k < burst; k++) {
      const q = parts[base + k], spread = new THREE.Vector3(hash(k, 11) - 0.5, hash(k, 12) * 0.4, hash(k, 13) - 0.5).multiplyScalar(0.9);
      q.on = true; q.t = 0; q.p.copy(c.mouth); q.v.copy(c.dir).add(spread).normalize().multiplyScalar(3.2 + hash(k, 14) * 1.3);
    }
  };
  let clock = 0;
  return (dt, playerNear) => {
    mesh.visible = playerNear;
    if (!playerNear) return;
    clock += dt;
    if (clock > next) { fire(cannons[which], which * burst); which = (which + 1) % cannons.length; next = clock + every / cannons.length; }
    for (let i = 0; i < count; i++) {
      const q = parts[i];
      if (!q.on) continue;
      q.t += dt;
      if (q.t > life) { q.on = false; mesh.setMatrixAt(i, hide); continue; }
      const floor = onStage(q.p.x, q.p.z) ? stage.h + 0.02 : 0.04, landed = q.p.y <= floor + 0.001;
      if (!landed) {
        q.v.y -= 6 * dt;
        if (q.v.y < -0.45) q.v.y += (-0.45 - q.v.y) * Math.min(1, dt * 6); // 천천히 팔랑이며 내려옴
        q.v.x *= 1 - dt * 1.2; q.v.z *= 1 - dt * 1.2;
        q.p.addScaledVector(q.v, dt);
        q.p.x += Math.sin(q.t * 5 + q.ph) * 0.25 * dt;
        if (q.p.y < floor) q.p.y = floor;
        o.position.copy(q.p); o.quaternion.setFromAxisAngle(q.spin, q.t * 7 + q.ph);
      } else { o.position.copy(q.p); o.rotation.set(-Math.PI / 2, 0, q.ph); }
      const fade = q.t > life - 0.6 ? (life - q.t) / 0.6 : 1;
      o.scale.setScalar(Math.max(0.001, fade)); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
}

// ---------- 삼바 (무대 위 춤 · 머리 깃털) · 관객 ----------
// 머리 위에 작은 파스텔 깃털 장식 (아바타 머리 관절에 붙임 · 크기는 실제 칸 단위로 맞춤)
export function featherCrown(av) {
  const J = av.joints, head = J.head;
  av.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(head), c = box.getCenter(new THREE.Vector3()), hgt = box.max.y - box.min.y;
  const at = head.worldToLocal(new THREE.Vector3(c.x, box.max.y - hgt * 0.22, c.z)), ws = head.getWorldScale(new THREE.Vector3());
  const g = new THREE.Group(); g.position.copy(at); g.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z); // 안에서는 실제 칸 단위
  const M = new Merger(), pt = new Paint(M);
  pt.cyl(0.13, 0.14, 0.04, PASTEL.lemon, 0, 0, 0, { seg: 16 });
  for (let k = 0; k < 5; k++) pt.feather(RAINBOW[k], (k - 2) * 0.045, 0.01, -0.05, { len: 0.3 - Math.abs(k - 2) * 0.04, w: 0.05, rz: (k - 2) * -0.3, rx: -0.25 });
  pt.ball(0.035, PASTEL.pink, 0, 0.02, 0.12);
  g.add(M.build()); head.add(g);
  return g;
}
// 삼바 리듬 춤: 엉덩이를 좌우로 흔들고 박자마다 살짝 튀고, 팔을 번갈아 · 가끔 두 팔 번쩍
export function sambaDance(av, dt, t, base) {
  av.animate(dt, t, { yaw: base.face });
  const J = av.joints, beat = t * Math.PI * 2 * 1.6, sw = Math.sin(beat), bar = Math.floor(t * 1.6 / 8) % 2;
  av.torso.rotation.z = sw * 0.16; av.torso.rotation.y = Math.sin(beat * 0.5) * 0.25;
  av.root.rotation.y = base.face + Math.sin(beat * 0.25) * 0.3;
  av.root.position.y = base.y + Math.abs(Math.sin(beat)) * 0.04;
  J.legL.rotation.x = sw * 0.35; J.legR.rotation.x = -sw * 0.35;
  if (bar === 0) { J.armL.rotation.z = -(0.5 + 1.5 * Math.max(0, sw)); J.armR.rotation.z = 0.5 + 1.5 * Math.max(0, -sw); J.armL.rotation.x = -0.3; J.armR.rotation.x = -0.3; }
  else { J.armL.rotation.z = -(2.3 + sw * 0.3); J.armR.rotation.z = 2.3 - sw * 0.3; J.armL.rotation.x = 0; J.armR.rotation.x = 0; }
  J.head.rotation.z = -sw * 0.12;
}
function buildCrowd(ctx) {
  const { world, l, s } = ctx;
  const looks = [
    npcLook({ type: 'bunny', fur: '#ffffff', shirt: PASTEL.pink, accent: '#ffd6e0' }),
    npcLook({ shirt: PASTEL.mint, pants: '#5a6378', hair: '#3b2416', skin: '#f2c29b' }),
    npcLook({ type: 'cat', fur: '#d9c2a8', shirt: PASTEL.sky, accent: '#ffffff' }),
    npcLook({ shirt: PASTEL.lemon, pants: '#6a5a8a', hair: '#1f1a17', skin: '#e9b48a', hairStyle: 'long' }),
    npcLook({ type: 'bear', fur: '#9b6b43', shirt: PASTEL.lilac, accent: '#e6c8a0' }),
  ];
  const stageC = new THREE.Vector2(l.x + P.samba.x * s, l.z + P.samba.z * s);
  return P.crowd.map(([x, z], i) => {
    const wx = l.x + x * s, wz = l.z + z * s, av = new Avatar(looks[i % looks.length], { height: 1.7 });
    av.root.position.set(wx, world.groundY?.(wx, wz) || 0, wz); av.root.scale.setScalar(PERSON);
    const face = Math.atan2(stageC.x - wx, stageC.y - wz); av.root.rotation.y = face;
    world.scene.add(av.root);
    world.addCollider({ type: 'c', x: wx, z: wz, r: 0.3 });
    return { av, face, ph: hash(i, 9) * 4, clap: i % 2 === 0, y: av.root.position.y };
  });
}
// 무대 위 춤추는 다람쥐 삼바 (예전 퍼레이드 주인 모습 그대로 · 깃털 왕관)
function buildStageDancer(ctx) {
  const { world, l, s } = ctx;
  const av = new Avatar(npcLook({ type: 'squirrel', fur: '#e8a868', shirt: '#3fd0b0', pants: '#e8a868', accent: '#fff0d8' }), { height: 1.7 });
  const base = { x: l.x + P.samba.x * s, z: l.z + P.samba.z * s, y: (world.groundY?.(l.x, l.z) || 0) + (P.stage.h + 0.02) * s, face: 0 };
  av.root.position.set(base.x, base.y, base.z); av.root.scale.setScalar(PERSON); av.root.rotation.y = base.face;
  featherCrown(av);
  world.scene.add(av.root);
  return { av, base };
}
function animateCrowd(crowd, dt, t) {
  for (const c of crowd) {
    const tt = t + c.ph, beat = tt * Math.PI * 2 * 1.6;
    if (c.clap) c.av.animate(dt, tt, { yaw: c.face, clap: (Math.sin(beat) + 1) / 2 });
    else {
      const cheer = Math.sin(tt * 0.7) > 0.6;
      c.av.animate(dt, tt, { yaw: c.face, ...(cheer && { armsUp: true }) });
      c.av.torso.rotation.z = Math.sin(beat * 0.5) * 0.14;
    }
    c.av.root.position.y = c.y + Math.max(0, Math.sin(beat)) * 0.025;
  }
}

// ---------- 전체 ----------
export function buildItaewonFestival(ctx) {
  const { M, world, l, s, mini, sign, marker } = ctx;
  const pt = new Paint(M);
  buildFloor(pt);
  const lights = buildStage(ctx, pt);
  P.drums.forEach(([x, z], i) => buildDrum(pt, x, z, i ? 1 : -1));
  const cannons = P.cannons.map(([x, z], i) => buildCannon(pt, x, z, i ? 1 : -1));
  P.fans.forEach(([x, z]) => buildFan(pt, x, z));
  P.poles.forEach(([x, z]) => buildPole(ctx, pt, x, z));
  const [pa, pb] = P.poles, top = P.poleH - 0.15;
  pennantString(pt, new THREE.Vector3(pa[0], top, pa[1]), new THREE.Vector3(pb[0], top, pb[1]), 0.6, 17);
  const wallM = new Merger();
  buildBackdrop(ctx, pt, new Paint(wallM));
  ctx.add(wallM.build(toonMat({ vertexColors: true, emissive: '#ffe6f3', emissiveIntensity: 0.26 })));
  P.booths.forEach((b) => buildBooth(ctx, pt, b));
  buildTacoTruck(ctx, pt);
  P.tables.forEach(([x, z]) => buildTable(ctx, pt, x, z));
  const bulbs = buildArch(ctx, pt);
  P.balloons.forEach(([x, z]) => buildBalloon(ctx, pt, x, z));
  P.banners.forEach(([x, z]) => buildBanner(ctx, pt, x, z));
  P.beds.forEach((b, i) => buildBed(ctx, pt, b, i * 97));
  // 밤 조명: 무대 바닥 조명(파스텔) · 간판 전구 (노을에 켜짐)
  const lensGeo = () => new THREE.SphereGeometry(0.06, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const setGlow = nightLights(ctx, [[lights, lensGeo], [bulbs, () => new THREE.IcosahedronGeometry(0.026, 1)]]);
  for (const [x, z, c] of [[-2, -1.2, PASTEL.pink], [0, -1.0, PASTEL.mint], [2, -1.2, PASTEL.lilac], [0, P.arch.z, '#ffe9a8']]) world.glowSpots?.push([l.x + x * s, 0.5 * s, l.z + z * s, 1.6, c, [l.x + x * s, l.z + z * s]]);
  const confetti = buildConfetti(ctx, cannons);
  const crowd = buildCrowd(ctx), dancer = buildStageDancer(ctx);
  (world.landmarkTicks ||= []).push((dt, t, player) => {
    const glow = THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9);
    setGlow(glow);
    const d = player ? Math.hypot(player.x - l.x, player.z - l.z) : 0, near = d < 45;
    confetti(Math.min(dt, 0.1), near);
    for (const c of crowd) c.av.root.visible = d < 35; // 관객은 가까이 올 때만 그림 (아바타 하나가 메시 수십 개)
    if (d < 35) animateCrowd(crowd, dt, t);
    dancer.av.root.visible = d < 35;
    if (d < 35) sambaDance(dancer.av, dt, t, dancer.base);
  });
  // 다람쥐 삼바: 무대 위 러그 한가운데에서 늘 춤추는 축제 댄서 (꾸밈 · 말 걸기 없음)
  // 퍼레이드 주인 라온(사람 AI 주민)은 npcs.js buildVillagers 가 무대 앞 땅 위 입구 옆에 세움
  const { talk, ret, samba } = P;
  mini('parade', '지구촌 축제 퍼레이드', talk.x, talk.z, ret[0], ret[1], talk.r);
  const it = world.interactables.at(-1);
  it.stageDancer = dancer;
  marker(samba.x, 3.25, samba.z);
  sign('이태원', '이태원 (용산구)', ['세계 여러 나라 음식점과 사람들이 모이는 이태원이에요.\n해마다 지구촌 축제가 열려요!', '무대 앞 라온에게 말을 걸면 퍼레이드에 함께할 수 있어요.\n부스에서 세계 음식도 구경해 봐요!'], 0, P.half[1]);
}
