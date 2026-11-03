// 논현 가구 모형 [아늑한 구석] 6종: 벽걸이 밀짚모자 · 크림 테디베어 · 라탄 손가방 · 니트 담요 더미 · 가죽 슬리퍼 · 벤자민 화분
//  좌표: 바닥 가운데 원점 · 정면 +z · 1×1 칸 안 (kit.js)
//  라탄 손가방은 올려놓기(tabletop) 소품 → 받침 없이 y = 0 에서 시작 · 슬리퍼는 밟고 지나감 (flat)
//  엮음 눈 · 꽈배기 마디 · 벤자민 잎은 작은 조각을 한 메시로 합침 (메시 수 줄임)
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THREE, box, sphere, cylinder, toonMat } from './kit.js';

const UP = new THREE.Vector3(0, 1, 0);
const V = (p) => (p.isVector3 ? p : new THREE.Vector3(...p));
const dbl = (c) => toonMat({ color: c, side: THREE.DoubleSide });
// 색 밝기 조절 (#rrggbb, -255..255) · 두 색 섞기
const hex = (h, d) => { const n = parseInt(h.slice(1), 16), c = (v) => Math.max(0, Math.min(255, v + d)); return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => c(v).toString(16).padStart(2, '0')).join('')}`; };
const mix = (a, b, t) => `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
// 결정적 난수 (매번 같은 모양)
const rnd = (i, k = 0) => { const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };

// 두 점 사이 막대 (줄기 · 가지)
function bar(a, b, r, color, parent, seg = 8, r2 = r) {
  const A = V(a), B = V(b), d = B.clone().sub(A);
  const m = cylinder(r, r2, d.length(), color, 0, 0, 0, parent, seg);
  m.position.copy(A).add(B).multiplyScalar(0.5); m.quaternion.setFromUnitVectors(UP, d.normalize());
  return m;
}
// 곡선 관 (손잡이 감은 줄 · 줄기)
function tube(pts, r, color, parent, seg = 40, rseg = 6) {
  const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(V)), seg, r, rseg, false), typeof color === 'string' ? toonMat(color) : color);
  parent.add(m); return m;
}
// 눕힌 고리 (화분 감은 줄 · 테)
const ring = (R, t, color, y, parent) => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(R, t, 8, 40), toonMat(color));
  m.rotation.x = Math.PI / 2; m.position.y = y; parent.add(m); return m;
};
// 같은 모양 조각 여럿을 한 메시로: list = Matrix4 목록
function merged(base, mats, color, parent) {
  if (!mats.length) return null;
  const m = new THREE.Mesh(mergeGeometries(mats.map((m4) => base.clone().applyMatrix4(m4))), typeof color === 'string' ? toonMat(color) : color);
  parent.add(m); return m;
}
const M4 = (x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

// 밀짚 땋은 무늬 (동심 띠 + 비스듬한 눈) → 캔버스 무늬 (브라우저 밖이면 null)
function strawTex(base, weave) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = base; x.fillRect(0, 0, 64, 64);
  // 띠 경계 (짙은 줄) · 땋은 눈 (위 반 / , 아래 반 \)
  x.fillStyle = weave; x.fillRect(0, 0, 64, 5);
  x.strokeStyle = weave; x.lineWidth = 3; x.lineCap = 'round';
  for (let i = 0; i < 4; i++) {
    const u = i * 16;
    x.beginPath(); x.moveTo(u + 2, 30); x.lineTo(u + 12, 10); x.stroke();
    x.beginPath(); x.moveTo(u + 2, 36); x.lineTo(u + 12, 56); x.stroke();
  }
  x.fillStyle = 'rgba(255,255,255,0.25)'; x.fillRect(0, 31, 64, 3);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(28, 15); return t;
}

// 끝으로 갈수록 가늘어지는 곡선 줄기 (r0 → r1) · 곡선을 돌려줌
function trunk(pts, r0, r1, color, parent, seg = 24, rseg = 8) {
  const curve = new THREE.CatmullRomCurve3(pts.map(V));
  const geo = new THREE.TubeGeometry(curve, seg, 1, rseg, false), p = geo.attributes.position, c = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const r = r0 + (r1 - r0) * (i / seg);
    for (let j = 0; j <= rseg; j++) { const k = i * (rseg + 1) + j; p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r); }
  }
  geo.computeVertexNormals();
  parent.add(new THREE.Mesh(geo, toonMat(color)));
  return curve;
}

export const COZY_NOOK_MODELS = {
  // ⑯ 벽걸이 밀짚모자: 넓은 챙 (지름 ≈0.64 · 살짝 물결) 이 벽에 납작 · 둥근 머리 부분이 앞(+z)으로 0.17 · 땋은 동심 무늬 · 크림 리본 띠 + 오른쪽 아래 나비 매듭 · 위 못에 걸림 · 가운데 y 1.78
  wall_straw_hat: (g, item) => {
    const [STRAW, WEAVE, RIB] = item.colors, CY = 1.78, Z0 = -0.5 + 0.006, NAIL = '#8a7a62';
    // 못 (챙 위 끝에 걸림)
    cylinder(0.008, 0.008, 0.07, NAIL, 0, CY + 0.342, -0.465, g, 8).rotation.x = Math.PI / 2;
    sphere(0.018, NAIL, 0, CY + 0.342, -0.43, g, 1, 1, 0.45);
    // 모자: 축이 +y 인 회전체를 앞(+z)으로 눕힘 · 윗면 → 머리 옆 → 챙 윗면 → 말린 끝 → 챙 아랫면
    const prof = [[0, 0.172], [0.07, 0.168], [0.115, 0.152], [0.142, 0.122], [0.152, 0.08], [0.154, 0.04], [0.162, 0.02], [0.2, 0.012],
      [0.26, 0.017], [0.3, 0.028], [0.318, 0.036], [0.326, 0.026], [0.32, 0.012], [0.29, 0.004], [0.2, 0.0], [0.16, 0.0]];
    const pts = new THREE.SplineCurve(prof.map(([r, y]) => new THREE.Vector2(r, y))).getSpacedPoints(56);
    const geo = new THREE.LatheGeometry(pts, 48), p = geo.attributes.position;
    // 챙 물결: 바깥으로 갈수록 앞뒤로 살짝 출렁
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z);
      if (r > 0.165) p.setY(i, p.getY(i) + 0.014 * Math.sin(3 * Math.atan2(x, z) + 0.6) * ((r - 0.165) / 0.16) ** 1.5 + 0.006 * ((r - 0.165) / 0.16));
    }
    geo.computeVertexNormals();
    const tex = strawTex(STRAW, WEAVE);
    const hat = new THREE.Mesh(geo, tex ? toonMat({ map: tex, side: THREE.DoubleSide }) : dbl(STRAW));
    const H = new THREE.Group(); H.position.set(0, CY, Z0); H.rotation.set(Math.PI / 2, 0.12, 0); g.add(H); H.add(hat);
    if (!tex) for (const r of [0.2, 0.25, 0.3]) ring(r, 0.003, WEAVE, 0.016 + (r - 0.2) * 0.25, H);
    // 리본 띠 (머리 밑동 둘레)
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.157, 0.158, 0.045, 40, 1, true), dbl(RIB));
    band.position.y = 0.045; H.add(band);
    for (const y of [0.023, 0.067]) ring(0.158, 0.004, hex(RIB, -14), y, H);
    // 나비 매듭: 띠 오른쪽 아래 · 고리 둘 · 매듭 · 꼬리 둘 (챙 위로 늘어짐)
    const phi = 0.85, br = 0.165, bow = new THREE.Group();
    bow.position.set(Math.sin(phi) * br, CY - Math.cos(phi) * br, Z0 + 0.05); bow.rotation.z = phi + 0.12; g.add(bow);
    for (const s of [-1, 1]) {
      const loop = sphere(1, RIB, s * 0.045, 0.004, 0.012, bow); loop.scale.set(0.048, 0.028, 0.016); loop.rotation.z = s * 0.25;
      const tail = box(0.03, 0.09, 0.008, hex(RIB, -6), s * 0.022, -0.055, 0.008, bow); tail.rotation.z = s * 0.3;
    }
    sphere(0.019, hex(RIB, -10), 0, 0.002, 0.02, bow, 1, 1, 0.8);
  },

  // ⑰ 크림 테디베어: 바닥에 앉은 곰 (다리 앞으로 · 팔 아래로) · 둥근 귀 (안쪽 음영) · 밝은 주둥이 · 짙은 코 · 눈 · 높이 ≈0.74
  cream_teddy_bear: (g, item) => {
    const [FUR, SH, EYE] = item.colors, MUZ = mix(FUR, '#ffffff', 0.4);
    // 몸 (배 쪽 밝게)
    sphere(0.175, FUR, 0, 0.2, -0.02, g, 1, 1.12, 0.92);
    sphere(0.11, MUZ, 0, 0.19, 0.105, g, 1, 1.15, 0.45);
    // 다리: 앞으로 뻗음 · 발바닥 (음영)
    for (const s of [-1, 1]) {
      sphere(0.078, FUR, s * 0.1, 0.075, 0.12, g, 1, 0.95, 1.8);
      sphere(0.056, SH, s * 0.1, 0.08, 0.255, g, 1, 1, 0.3);
    }
    // 팔: 몸 옆으로 내려와 앞으로 살짝 · 손바닥
    for (const s of [-1, 1]) {
      const a = sphere(0.064, FUR, s * 0.168, 0.25, 0.04, g, 1, 2.0, 1);
      a.rotation.set(-0.35, 0, s * 0.3);
      sphere(0.04, SH, s * 0.205, 0.14, 0.095, g, 1, 0.9, 0.5).rotation.y = s * 0.4;
    }
    // 머리 · 귀 (안쪽 음영)
    const HY = 0.53;
    sphere(0.165, FUR, 0, HY, 0, g, 1.08, 0.95, 0.95);
    for (const s of [-1, 1]) {
      sphere(0.062, FUR, s * 0.125, HY + 0.125, -0.02, g, 1, 1, 0.6);
      sphere(0.036, SH, s * 0.127, HY + 0.123, 0.012, g, 1, 1, 0.35);
    }
    // 주둥이 · 코 · 입 · 눈 (반짝 점)
    sphere(0.07, MUZ, 0, HY - 0.055, 0.125, g, 1.15, 0.85, 0.7);
    sphere(0.024, EYE, 0, HY - 0.035, 0.172, g, 1.3, 0.9, 0.8);
    bar([0, HY - 0.055, 0.172], [0, HY - 0.075, 0.168], 0.004, EYE, g, 5);
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(0.014, 0.0035, 5, 10, Math.PI), toonMat(EYE));
      m.position.set(s * 0.014, HY - 0.072, 0.17); m.rotation.set(-0.3, 0, Math.PI); g.add(m);
      sphere(0.019, EYE, s * 0.062, HY + 0.02, 0.137, g, 1, 1.1, 0.6);
      sphere(0.006, '#ffffff', s * 0.062 - 0.006, HY + 0.028, 0.148, g);
    }
  },

  // ㉑ 라탄 손가방 (올려놓기): 네모 바구니 (0.3 × 0.17 · 몸 높이 0.22) · 바구니 엮음 눈 · 덮개 · 감은 줄 무늬 아치 손잡이 · 높이 ≈0.4
  rattan_handbag: (g, item) => {
    const [RT, SH] = item.colors, W = 0.3, D = 0.17, H = 0.22, B = 0.02;
    // 속 몸 (틈으로 보이는 짙은 색) · 바닥 테
    box(W - 0.012, H - B, D - 0.012, hex(SH, -6), 0, B + (H - B) / 2, 0, g);
    box(W + 0.006, B, D + 0.006, SH, 0, B / 2, 0, g);
    // 엮음 눈: 칸마다 가는 결 셋 · 가로 결 칸과 세로 결 칸을 바둑판처럼 번갈아 (앞뒤 · 양옆 · 덮개 윗면)
    //  cell(가운데, 칸 가로 u 방향, 칸 세로 v 방향, 면 바깥 n 방향, 칸 크기 su · sv, 가로 결인지)
    const strand = new THREE.BoxGeometry(1, 1, 1), A = [], Bm = [], gap = 0.005;
    const cell = (c, u, v, n, su, sv, horiz) => {
      for (let k = 0; k < 3; k++) {
        const t = (k - 1) / 3, len = (horiz ? su : sv) - gap, wid = (horiz ? sv : su) / 3 - 0.003;
        const p = c.clone().addScaledVector(horiz ? v : u, t * (horiz ? sv : su));
        const ax = horiz ? u : v, bx = horiz ? v : u, m4 = new THREE.Matrix4().makeBasis(ax.clone().multiplyScalar(len), bx.clone().multiplyScalar(wid), n.clone().multiplyScalar(0.008));
        m4.setPosition(p); (k === 1 ? Bm : A).push(m4);
      }
    };
    const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Zv = new THREE.Vector3(0, 0, 1);
    const rows = 5, cols = 6, sc = 3, y0 = B + 0.004, px = (W - 0.012) / cols, py = (H - B - 0.01) / rows, pz = (D - 0.012) / sc;
    for (let r = 0; r < rows; r++) {
      const y = y0 + (r + 0.5) * py;
      for (let c = 0; c < cols; c++) for (const s of [-1, 1]) cell(new THREE.Vector3(-W / 2 + 0.006 + (c + 0.5) * px, y, s * (D / 2 - 0.002)), X, Y, Zv.clone().multiplyScalar(s), px, py, (r + c) % 2 === 0);
      for (let c = 0; c < sc; c++) for (const s of [-1, 1]) cell(new THREE.Vector3(s * (W / 2 - 0.002), y, -D / 2 + 0.006 + (c + 0.5) * pz), Zv, Y, X.clone().multiplyScalar(s), pz, py, (r + c) % 2 === 0);
    }
    const TY = H + 0.004;
    box(W + 0.014, 0.022, D + 0.014, SH, 0, H - 0.004, 0, g); // 덮개 테
    for (let r = 0; r < sc; r++) for (let c = 0; c < cols; c++) cell(new THREE.Vector3(-W / 2 + 0.008 + (c + 0.5) * ((W - 0.016) / cols), TY + 0.002, -D / 2 + 0.008 + (r + 0.5) * ((D - 0.016) / sc)), X, Zv, Y, (W - 0.016) / cols, (D - 0.016) / sc, (r + c) % 2 === 0);
    merged(strand, A, RT, g); merged(strand, Bm, hex(RT, -8), g);
    // 손잡이: 앞에서 보이는 아치 (위로 길쭉) · 감은 줄 (나선) · 밑동 매듭
    const R = 0.11, SY = 1.4, HB = TY + 0.004, pts = [], wrap = [];
    for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI; pts.push([Math.cos(a) * R, HB + Math.sin(a) * R * SY, 0]); }
    tube(pts, 0.013, RT, g, 48, 8);
    for (let i = 0; i <= 260; i++) {
      const a = (i / 260) * Math.PI, k = i * 0.62, n = new THREE.Vector3(Math.cos(a), Math.sin(a) * SY, 0).normalize();
      wrap.push([Math.cos(a) * R + n.x * Math.cos(k) * 0.0135, HB + Math.sin(a) * R * SY + n.y * Math.cos(k) * 0.0135, Math.sin(k) * 0.0135]);
    }
    tube(wrap, 0.0042, SH, g, 520, 4);
    for (const s of [-1, 1]) sphere(0.022, SH, s * R, HB + 0.006, 0, g, 1.1, 0.7, 1.1);
  },

  // ㉒ 니트 담요 더미 (바닥): 접은 크림 꽈배기 담요 셋을 살짝 엇갈려 쌓음 (0.78 → 0.66 폭) · 윗면 · 앞 접힌 면에 꽈배기 세 줄 · 옆 겹 줄 · 높이 ≈0.31
  knit_blanket_pile: (g, item) => {
    const [K, KS] = item.colors;
    const lobe = new THREE.SphereGeometry(1, 8, 6), groove = new THREE.BoxGeometry(1, 1, 1);
    // [가로, 두께, 깊이, 돌림, x, z, 밝기]
    const stack = [[0.78, 0.11, 0.56, 0.0, 0, 0, -6], [0.72, 0.1, 0.52, 0.06, 0.01, 0.01, 0], [0.66, 0.09, 0.48, -0.05, -0.012, 0.0, 8]];
    let y = 0;
    for (const [w, h, d, rot, x, z, dl] of stack) {
      const b = new THREE.Group(); b.position.set(x, y, z); b.rotation.y = rot; g.add(b);
      const C = hex(K, dl), rr = h * 0.46;
      // 몸: 앞뒤가 둥글게 접힌 도톰한 상자
      const body = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 4, rr), toonMat(C)); body.position.y = h / 2; b.add(body);
      // 옆 겹 줄 (접힌 층)
      for (const s of [-1, 1]) box(0.006, 0.007, d - rr * 2, KS, s * (w / 2 + 0.0005), h * 0.5, 0, b);
      // 꽈배기 세 줄: 윗면 (뒤 → 앞) 에서 둥근 앞 접힘을 따라 아래로 · 양옆 홈 (윗면)
      const L = [], L2 = [], G = [], zf = d / 2 - rr;
      for (const cx of [-w * 0.3, 0, w * 0.3]) {
        let k = 0;
        for (let zz = -d / 2 + rr; zz < zf; zz += 0.036, k++) (k % 2 ? L : L2).push(M4(cx, h + 0.0005, zz, 0.022, 0.012, 0.028, 0, k % 2 ? 0.6 : -0.6, 0));
        for (let th = Math.PI / 2 - 0.25; th > -Math.PI / 2 + 0.3; th -= 0.036 / rr, k++) {
          (k % 2 ? L : L2).push(M4(cx, h / 2 + Math.sin(th) * rr, zf + Math.cos(th) * rr + 0.0005, 0.022, 0.012, 0.028, Math.PI / 2 - th, k % 2 ? 0.6 : -0.6, 0));
        }
        for (const s of [-1, 1]) G.push(M4(cx + s * 0.038, h + 0.0004, 0, 0.005, 0.003, d - rr * 2.2));
      }
      merged(lobe, L, hex(C, 6), b); merged(lobe, L2, mix(C, KS, 0.5), b); merged(groove, G, mix(KS, C, 0.35), b);
      y += h;
    }
  },

  // ㉓ 가죽 슬리퍼 (바닥 · 밟고 지나감): 나란한 한 켤레 · 앞코 +z · 짙은 밑창 · 밝은 깔창 · 앞을 덮는 둥근 등가죽 (뒤꿈치 열림) · 높이 ≈0.075
  leather_slippers: (g, item) => {
    const [L, SH] = item.colors, IN = mix(L, '#f2e6d2', 0.45);
    // 발 모양 (모양 좌표: x 폭 · y 길이, 앞코 y -0.155 → +z)
    const sh = new THREE.Shape();
    sh.moveTo(0, -0.155); sh.bezierCurveTo(0.045, -0.155, 0.06, -0.12, 0.058, -0.08); sh.bezierCurveTo(0.055, -0.02, 0.043, 0.02, 0.045, 0.07);
    sh.bezierCurveTo(0.047, 0.13, 0.03, 0.152, 0, 0.152); sh.bezierCurveTo(-0.03, 0.152, -0.047, 0.13, -0.045, 0.07);
    sh.bezierCurveTo(-0.043, 0.02, -0.055, -0.02, -0.058, -0.08); sh.bezierCurveTo(-0.06, -0.12, -0.045, -0.155, 0, -0.155);
    const soleG = new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.005, bevelSegments: 2, curveSegments: 10 });
    soleG.rotateX(-Math.PI / 2); soleG.translate(0, 0.005, 0);
    const inG = new THREE.ShapeGeometry(sh, 10); inG.rotateX(-Math.PI / 2); inG.scale(0.86, 1, 0.9);
    const TOP = 0.0225;
    for (const [s, dz] of [[-1, 0.018], [1, -0.018]]) {
      const sl = new THREE.Group(); sl.position.set(s * 0.088, 0, dz); sl.rotation.y = s * 0.08; g.add(sl);
      sl.add(new THREE.Mesh(soleG, toonMat(SH)));
      const ins = new THREE.Mesh(inG, toonMat(IN)); ins.position.y = TOP + 0.0005; sl.add(ins);
      // 등가죽: 앞쪽 반 돔 (뒤가 열림) · 여밈 테 · 가운데 박음 줄
      const vamp = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 8, 0, Math.PI, 0, Math.PI / 2), dbl(L));
      vamp.scale.set(0.062, 0.05, 0.14); vamp.position.set(0, TOP, -0.005); sl.add(vamp);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.0065, 6, 20, Math.PI), toonMat(hex(L, -14)));
      rim.scale.y = 0.86; rim.position.set(0, TOP, -0.005); sl.add(rim);
      const seam = [];
      for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI * 0.5; seam.push([0, TOP + Math.cos(a) * 0.0505, -0.005 + Math.sin(a) * 0.1405]); }
      tube(seam, 0.0025, SH, sl, 16, 4);
    }
  },

  // ㉔ 벤자민 화분: 엮은 라탄 화분 (지름 ≈0.55 · 높이 0.42) · 짙은 흙 · 꼬아 올린 가는 줄기 셋 · 늘어진 가지 끝에 잔잎이 빽빽한 둥근 덩어리 열넷 · 높이 ≈1.82
  benjamin_tree: (g, item) => {
    const [LF, LF2, ST, POT, SOIL] = item.colors, PH = 0.4;
    // 화분: 안쪽 몸 · 감아 올린 줄 (색 번갈아) · 굵은 테 · 테 엮음 눈 · 흙
    const prof = [[0, 0.005], [0.2, 0.005], [0.215, 0.02], [0.25, PH], [0.23, PH], [0.2, 0.06], [0, 0.05]];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 32), dbl(hex(POT, -26))));
    for (let i = 0; i < 9; i++) { const yy = 0.03 + i * 0.043; ring(0.214 + ((yy - 0.02) / (PH - 0.02)) * 0.035 + 0.006, 0.024, i % 2 ? hex(POT, -18) : POT, yy, g); }
    ring(0.258, 0.03, POT, PH + 0.005, g);
    const tick = new THREE.BoxGeometry(1, 1, 1), tk = [];
    for (let i = 0; i < 34; i++) { const a = (i / 34) * Math.PI * 2; tk.push(M4(Math.sin(a) * 0.282, PH + 0.008, Math.cos(a) * 0.282, 0.042, 0.012, 0.012, 0, a, 0.6)); }
    merged(tick, tk, hex(POT, -24), g);
    cylinder(0.235, 0.235, 0.02, SOIL, 0, PH - 0.005, 0, g, 28);
    const lump = new THREE.SphereGeometry(1, 8, 5), lp = [];
    for (let i = 0; i < 9; i++) { const a = rnd(i) * 6.28, r = 0.06 + rnd(i, 1) * 0.15; lp.push(M4(Math.cos(a) * r, PH + 0.006, Math.sin(a) * r, 0.03, 0.012, 0.03)); }
    merged(lump, lp, hex(SOIL, -14), g);
    // 줄기 셋: 흙에서 서로 감아 올라감
    const TOPY = 1.02, stems = [];
    for (let s = 0; s < 3; s++) {
      const pts = [];
      for (let i = 0; i <= 8; i++) { const t = i / 8, a = s * 2.094 + t * 7.5, r = 0.022 * (1 - t * 0.4); pts.push([Math.cos(a) * r, PH - 0.01 + t * (TOPY - PH), Math.sin(a) * r]); }
      stems.push(trunk(pts, 0.017, 0.011, ST, g, 24, 6));
    }
    // 잎 덩어리 자리 [x, y, z, r]: 꼭대기 · 위 고리 넷 · 가운데 고리 다섯 · 아래 늘어진 고리 넷
    const cl = [[0, 1.62, 0, 0.185]];
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.4; cl.push([Math.cos(a) * 0.19, 1.43 + rnd(i, 3) * 0.04, Math.sin(a) * 0.17, 0.18]); }
    for (let i = 0; i < 5; i++) { const a = i * 1.257 + 0.1; cl.push([Math.cos(a) * 0.26, 1.19 + rnd(i, 4) * 0.05, Math.sin(a) * 0.24, 0.18]); }
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.95; cl.push([Math.cos(a) * 0.29, 0.96 + rnd(i, 5) * 0.04, Math.sin(a) * 0.26, 0.15]); }
    // 가지: 줄기 위쪽에서 덩어리 가운데로 (늘어지는 곡선)
    cl.forEach(([x, y, z], i) => {
      const from = stems[i % 3].getPoint(Math.min(0.98, 0.72 + (y - 0.95) * 0.35));
      if (y > TOPY) bar(from, [x * 0.6, y - 0.04, z * 0.6], 0.008, ST, g, 6);
      else tube([from, [x * 0.5, from.y + 0.08, z * 0.5], [x * 0.9, y + 0.04, z * 0.9]], 0.007, ST, g, 10, 5);
    });
    // 덩어리 속 (짙게 · 비침 막음) + 잔잎: 겉면에 눕듯 붙어 끝이 아래로 늘어짐 (위 · 앞 밝게)
    //  잎 한 장 = 가운데가 살짝 접힌 마름모 (꼭짓점 넷) → 모두 한 메시
    const core = new THREE.SphereGeometry(1, 10, 8), cores = [];
    const leaf = new THREE.BufferGeometry();
    leaf.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 1, -0.5, -0.12, 0.45, 0.5, -0.12, 0.45], 3));
    leaf.setIndex([0, 1, 2, 0, 3, 1]); leaf.computeVertexNormals();
    const lite = [], dark = [], n = new THREE.Vector3(), td = new THREE.Vector3(), side = new THREE.Vector3(), DOWN = new THREE.Vector3(0, -1, 0);
    cl.forEach(([x, y, z, r], ci) => {
      cores.push(M4(x, y, z, r * 0.74, r * 0.7, r * 0.74));
      const N = 120;
      for (let i = 0; i < N; i++) {
        // 고르게 퍼진 점 (해바라기 배치) · 겉면 접선 중 아래쪽으로 잎끝
        const t = (i + 0.5) / N, phi = Math.acos(1 - 2 * t), th = i * 2.39996 + ci;
        n.set(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
        td.copy(DOWN).addScaledVector(n, -DOWN.dot(n));
        if (td.lengthSq() < 0.01) td.set(Math.cos(th), 0, Math.sin(th));
        td.normalize().applyAxisAngle(n, (rnd(i, ci + 7) - 0.5) * 1.6).addScaledVector(n, 0.22).normalize();
        side.crossVectors(n, td).normalize();
        const up = new THREE.Vector3().crossVectors(td, side);
        const L = 0.066 * (0.85 + rnd(i, ci + 3) * 0.35), Wd = 0.036 * (0.85 + rnd(i, ci + 5) * 0.3);
        const P = new THREE.Vector3(x, y, z).addScaledVector(n, r * (0.78 + rnd(i, ci) * 0.2));
        const m4 = new THREE.Matrix4().makeBasis(side.multiplyScalar(Wd), up.multiplyScalar(Wd), td.clone().multiplyScalar(L)).setPosition(P);
        (n.y + n.z * 0.4 > -0.2 && rnd(i, ci + 11) > 0.2 ? lite : dark).push(m4);
      }
    });
    merged(core, cores, LF2, g);
    merged(leaf, dark, dbl(LF2), g); merged(leaf, lite, dbl(LF), g);
  },
};
