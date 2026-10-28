// 농부의마켓 진열품 모델: 종류마다 가까이(hi) · 멀리(lo) 모델 (인스턴싱) + 한 덩어리로 그리는 그릇 · 받침 (drawProp)
//  모델은 gyeongdongWareSizes 크기 안에 들어가게 (검사 몸통과 같음) · 단색 면 + 부드러운 음영 (섬 툰 재질)
//  인스턴싱 재질: 정점색 × (tint 만큼) 인스턴스 색 — 꽃잎 · 떡처럼 색이 바뀌는 곳만 tint 1, 꽃술 · 꼭지는 0
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { soft, toonMat } from './toon.js';
import { WARE_SIZE as Z } from './gyeongdongWareSizes.js';

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));

/** 조각: 위치 · 법선 · 색 · tint 만 남김 (색은 섬 파스텔). color 는 색 하나 또는 (x, y, z) → 색. */
export function part(geo, color, tint = 0, m = null) {
  let g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  if (m) g.applyMatrix4(m);
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), t = new Float32Array(p.count).fill(tint);
  for (let i = 0; i < p.count; i++) {
    soft(typeof color === 'function' ? color(p.getX(i), p.getY(i), p.getZ(i)) : color, _c);
    col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('tint', new THREE.BufferAttribute(t, 1));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
/** 안쪽 벽: 뒤집어 앞면 · 법선이 안을 봄. */
function inward(g) { g.scale(-1, 1, 1); const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i)); return g; }
function merge(parts) { const g = mergeGeometries(parts); parts.forEach((p) => p.dispose()); g.computeBoundingSphere(); g.computeBoundingBox(); return g; }
const lathe = (pts, seg = 12) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y)), seg);
const mix = (a, b, t) => { const c = new THREE.Color(a).lerp(new THREE.Color(b), Math.min(1, Math.max(0, t))); return `#${c.getHexString()}`; };
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 면을 나눠 입체감: 둘레 방향으로 꺾인 면 (seg) 은 그대로 두고 법선만 면마다 → 단색 면 + 부드러운 툰 그늘. */
function faceted(g) { g.computeVertexNormals(); return g; }

// ── 과일 (원점 = 가운데 · 반지름 = 크기) ──
function fruitBody(kind, R, lo) {
  const seg = lo ? 7 : 14;
  const prof = {
    apple: [[0, -0.8], [0.42, -0.86], [0.78, -0.66], [0.94, -0.22], [0.92, 0.22], [0.8, 0.58], [0.48, 0.8], [0.16, 0.7], [0, 0.66]],
    pear: [[0, -0.86], [0.5, -0.9], [0.86, -0.6], [0.96, -0.12], [0.9, 0.34], [0.66, 0.72], [0.28, 0.9], [0, 0.88]],
    tangerine: [[0, -0.78], [0.55, -0.74], [0.9, -0.42], [0.98, 0], [0.9, 0.42], [0.55, 0.74], [0.12, 0.8], [0, 0.76]],
    persimmon: [[0, -0.7], [0.6, -0.72], [0.9, -0.5], [0.98, -0.08], [0.9, 0.38], [0.6, 0.62], [0.18, 0.66], [0, 0.62]],
    peach: [[0, -0.86], [0.5, -0.86], [0.86, -0.56], [0.96, -0.06], [0.88, 0.42], [0.56, 0.78], [0.14, 0.92], [0, 0.88]],
  }[kind];
  const col = {
    apple: (x, y) => mix('#f3c35a', '#d8463a', smooth(-0.75, 0.35, y / R) * 0.85 + 0.15 * (x > 0 ? 1 : 0.6)), // 아래 노랑 → 위 빨강
    pear: (x, y) => mix('#e7c873', '#cf9f52', 0.35 + 0.65 * Math.abs(y / R)),
    tangerine: (x, y) => mix('#ffb24a', '#ff8a24', smooth(-0.8, 0.8, -y / R)),
    persimmon: (x, y) => mix('#ffa64c', '#ef6f28', smooth(-0.6, 0.6, y / R)),
    peach: (x, y) => mix('#ffe0a6', '#ff9686', smooth(-0.6, 0.7, y / R + x / R * 0.4)), // 아래 크림 → 위 · 한쪽 분홍
  }[kind];
  const g = lathe(prof.map(([r, y]) => [r * R, y * R]), seg);
  if (kind === 'peach' || kind === 'pumpkin') { // 복숭아 골
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = Math.exp(-(a * a) / 0.06) * 0.12; p.setX(i, p.getX(i) * (1 - k)); p.setZ(i, p.getZ(i) * (1 - k)); }
  }
  if (kind === 'tangerine') g.scale(1, 0.9, 1);
  return part(faceted(g), col, 1);
}
function fruitTop(kind, R) {
  const out = [];
  const stem = (h, tilt) => out.push(part(new THREE.CylinderGeometry(R * 0.06, R * 0.08, h, 5), '#6b4a2b', 1, M4(0, R * 0.62 + h / 2, 0, 0, 0, tilt)));
  const leaf = (len, a, lift) => out.push(part(new THREE.SphereGeometry(1, 6, 3), (x) => mix('#5fa44c', '#86c060', 0.5 + x), 1, M4(Math.cos(a) * len * 0.55, R * lift, Math.sin(a) * len * 0.55, 0, -a, 0.35, len * 0.55, R * 0.04, len * 0.24)));
  if (kind === 'apple') { stem(R * 0.3, 0.2); leaf(R * 0.5, 0.6, 0.78); }
  if (kind === 'pear') stem(R * 0.26, -0.15);
  if (kind === 'tangerine') { out.push(part(new THREE.CylinderGeometry(R * 0.12, R * 0.14, R * 0.06, 6), '#6f8a3c', 1, M4(0, R * 0.72, 0))); leaf(R * 0.42, 1.2, 0.72); }
  if (kind === 'persimmon') { for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.4; out.push(part(new THREE.SphereGeometry(1, 5, 3), '#7d8a42', 1, M4(Math.cos(a) * R * 0.22, R * 0.6, Math.sin(a) * R * 0.22, 0, -a, 0, R * 0.26, R * 0.05, R * 0.14))); } stem(R * 0.12, 0); }
  if (kind === 'peach') leaf(R * 0.45, 2.2, 0.82);
  return out;
}
function fruitGeo(kind, lo) {
  const R = Z.fruit[kind].r;
  if (lo) { const g = new THREE.IcosahedronGeometry(R * 0.92, 1); if (kind === 'tangerine' || kind === 'persimmon') g.scale(1, 0.82, 1); return merge([part(g, { apple: '#df5a3c', pear: '#dcb862', tangerine: '#ff9a34', persimmon: '#f47c30', peach: '#ffb294' }[kind], 1)]); }
  return merge([fruitBody(kind, R, false), ...fruitTop(kind, R)]);
}

// ── 꽃송이 (원점 = 송이 가운데 · 위 = 줄기 방향) ──
function bloomGeo(kind, lo) {
  const R = Z.bloom[kind].r, out = [];
  if (lo) {
    if (kind === 'daisy' || kind === 'cosmos') { out.push(part(new THREE.CylinderGeometry(R * 0.85, R * 0.6, R * 0.16, 8), '#ffffff', 1)); out.push(part(new THREE.SphereGeometry(R * 0.3, 5, 3), '#f2c040', 0, M4(0, R * 0.1, 0, 0, 0, 0, 1, 0.6, 1))); }
    else if (kind === 'hyacinth') out.push(part(new THREE.ConeGeometry(R * 0.55, R * 1.7, 6), '#ffffff', 1));
    else out.push(part(new THREE.IcosahedronGeometry(R * 0.8, 0), '#ffffff', 1));
    return merge(out);
  }
  if (kind === 'tulip') {
    // 꽃잎 여섯 장이 겹친 컵 (바깥 셋 · 안 셋 사이 골) · 위 가장자리는 꽃잎 끝마다 솟음 · 안쪽 꽃술
    const prof = [[0.1, -0.78], [0.5, -0.66], [0.72, -0.34], [0.76, 0.08], [0.66, 0.5], [0.58, 0.74]];
    const cup = (inner) => {
      const g = lathe((inner ? [...prof].reverse().map(([r, y]) => [r - 0.07, y]) : prof).map(([r, y]) => [r * R, y * R]), 18);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const a = Math.atan2(p.getZ(i), p.getX(i)), y = p.getY(i) / R, crease = 1 - 0.09 * Math.abs(Math.sin(a * 3)), tip = y > 0.4 ? (y - 0.4) / 0.34 : 0;
        p.setX(i, p.getX(i) * crease); p.setZ(i, p.getZ(i) * crease); p.setY(i, p.getY(i) + R * 0.16 * tip * Math.max(0, Math.cos(a * 6)));
      }
      return part(faceted(g), (x, y) => mix('#ffffff', '#f2e6e0', smooth(0.2, -0.8, y / R)), 1);
    };
    out.push(cup(false), cup(true));
    out.push(part(new THREE.CylinderGeometry(R * 0.08, R * 0.1, R * 0.5, 5), '#9bcf6c', 0, M4(0, -R * 0.3, 0)));
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 2; out.push(part(new THREE.CylinderGeometry(R * 0.025, R * 0.025, R * 0.45, 3), '#e8d8a0', 0, M4(Math.cos(a) * R * 0.14, -R * 0.25, Math.sin(a) * R * 0.14, Math.sin(a) * 0.4, 0, -Math.cos(a) * 0.4))); out.push(part(new THREE.SphereGeometry(R * 0.06, 4, 3), '#4c3328', 0, M4(Math.cos(a) * R * 0.22, -R * 0.03, Math.sin(a) * R * 0.22, 0, 0, 0, 0.7, 1.4, 0.7))); }
  } else if (kind === 'hyacinth') {
    // 줄기를 따라 작은 꽃송이가 촘촘한 원뿔 (아래 넓고 위 좁게)
    out.push(part(new THREE.ConeGeometry(R * 0.36, R * 1.7, 7), '#f3e6ea', 1, M4(0, 0, 0)));
    const rows = 7;
    for (let j = 0; j < rows; j++) {
      const t = j / (rows - 1), y = -0.72 + t * 1.4, ring = 0.56 - t * 0.38, n = Math.round(11 - t * 7);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + j * 0.5, s = R * (0.2 - t * 0.05);
        // 통통한 작은 꽃송이 (둥근 다면체 · 바깥 끝이 살짝 벌어짐)
        out.push(part(new THREE.IcosahedronGeometry(1, 0), (x, yy) => (yy > 0.2 ? '#ffffff' : '#f6eef0'), 1, M4(Math.cos(a) * ring * R, y * R, Math.sin(a) * ring * R, 0, -a, Math.PI / 2 - 0.4, s * 0.95, s * 0.9, s * 0.9)));
      }
    }
    out.push(part(new THREE.OctahedronGeometry(R * 0.16, 0), '#ffffff', 1, M4(0, R * 0.82, 0)));
    const g = merge(out); g.scale(0.88, 0.88, 0.88); g.computeBoundingSphere(); g.computeBoundingBox(); return g; // 꽃송이 끝까지 몸통 공 안
  } else if (kind === 'daisy') {
    // 흰 꽃잎이 방사형 · 가운데 노란 꽃술 (살짝 볼록)
    const n = 15;
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2; out.push(part(new THREE.SphereGeometry(1, 6, 3), (x) => '#ffffff', 1, M4(Math.cos(a) * R * 0.58, R * 0.02, Math.sin(a) * R * 0.58, 0, -a, 0.14, R * 0.38, R * 0.04, R * 0.1))); }
    out.push(part(new THREE.SphereGeometry(R * 0.3, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), (x, y, z) => (Math.hypot(x, z) > R * 0.22 ? '#e2a72e' : '#f7cf47'), 0, M4(0, R * 0.01, 0, 0, 0, 0, 1, 0.55, 1)));
    out.push(part(new THREE.CylinderGeometry(R * 0.28, R * 0.18, R * 0.12, 8), '#9bc26a', 0, M4(0, -R * 0.07, 0)));
  } else if (kind === 'pompom') {
    // 짧은 꽃잎이 층층이 겹친 둥근 공
    out.push(part(new THREE.IcosahedronGeometry(R * 0.6, 1), '#f6efe6', 1));
    const rings = [[0, 1], [0.42, 6], [0.82, 10], [1.2, 12], [1.6, 12], [2.0, 10], [2.4, 7]];
    for (const [phi, n] of rings) for (let k = 0; k < n; k++) {
      const th = (k / n) * Math.PI * 2 + phi, dir = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
      const m = new THREE.Matrix4().compose(new THREE.Vector3(...dir).multiplyScalar(R * 0.7), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...dir)), new THREE.Vector3(R * 0.26, R * 0.12, R * 0.26));
      out.push(part(new THREE.SphereGeometry(1, 5, 3), (x, y) => (y > 0 ? '#ffffff' : '#f2e8e4'), 1, m));
    }
  } else if (kind === 'cosmos') {
    // 넓은 꽃잎 여덟 장 (끝이 살짝 넓음) · 노란 꽃술
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      out.push(part(new THREE.SphereGeometry(1, 7, 3), '#ffffff', 1, M4(Math.cos(a) * R * 0.5, 0, Math.sin(a) * R * 0.5, 0, -a, 0.08, R * 0.44, R * 0.035, R * 0.24)));
      out.push(part(new THREE.SphereGeometry(1, 5, 2), '#fff6f6', 1, M4(Math.cos(a) * R * 0.84, R * 0.012, Math.sin(a) * R * 0.84, 0, -a, 0.08, R * 0.12, R * 0.03, R * 0.15)));
    }
    out.push(part(new THREE.SphereGeometry(R * 0.2, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), '#f2b22e', 0, M4(0, R * 0.02, 0, 0, 0, 0, 1, 0.8, 1)));
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; out.push(part(new THREE.SphereGeometry(R * 0.035, 3, 2), '#8a5a22', 0, M4(Math.cos(a) * R * 0.13, R * 0.12, Math.sin(a) * R * 0.13))); }
  }
  return merge(out);
}
/** 줄기 (원점 = 아래 끝 · 길이 1 → 인스턴스가 y 로 늘림) + 잎 하나 · 둘. */
function stemGeo(lo) {
  if (lo) return merge([part(new THREE.CylinderGeometry(0.006, 0.006, 1, 3).translate(0, 0.5, 0), '#5ea24a', 1)]);
  return merge([
    part(new THREE.CylinderGeometry(0.0055, 0.0065, 1, 5).translate(0, 0.5, 0), '#5aa04a', 1),
    part(new THREE.SphereGeometry(1, 6, 3), (x) => mix('#4f9440', '#7cbd58', 0.5 + x * 30), 1, M4(0.014, 0.42, 0, 0, 0, -0.55, 0.016, 0.16, 0.0035)),
    part(new THREE.SphereGeometry(1, 6, 3), (x) => mix('#4f9440', '#7cbd58', 0.5 - x * 30), 1, M4(-0.012, 0.3, 0.004, 0, 0.4, 0.6, 0.014, 0.13, 0.0035)),
  ]);
}

// ── 채소 ──
function vegGeo(kind, lo) {
  const out = [];
  if (kind === 'cabbage') {
    const { r, h } = Z.cabbage;
    out.push(part(faceted(lathe([[0, 0], [0.55, 0.02], [0.78, 0.14], [0.86, 0.5], [0.8, 0.84], [0.5, 0.97], [0, 0.99]].map(([a, b]) => [a * r, b * h]), lo ? 7 : 12)), (x, y) => mix('#f4f1dc', '#c8e08a', smooth(0.25, 0.95, y / h)), 1));
    if (!lo) for (let k = 0; k < 5; k++) { // 벌어진 겉잎
      const a = (k / 5) * Math.PI * 2 + 0.3;
      out.push(part(new THREE.SphereGeometry(1, 7, 5, 0, Math.PI), (x, y) => mix('#e9f0c8', '#78b04e', smooth(0.25, 0.9, y / h)), 1, M4(Math.cos(a) * r * 0.6, h * 0.52, Math.sin(a) * r * 0.6, 0.0, Math.PI / 2 - a, 0.12, r * 0.3, h * 0.46, r * 0.42)));
    }
  } else if (kind === 'radish') {
    const { r, h } = Z.radish;
    out.push(part(faceted(lathe([[0, 0], [0.22, 0.04], [0.62, 0.2], [0.92, 0.5], [0.94, 0.82], [0.7, 0.96], [0, 1]].map(([a, b]) => [a * r, b * h]), lo ? 6 : 12)), (x, y) => mix('#fbf8ef', '#cfe39c', smooth(0.7, 0.98, y / h)), 1));
    const n = lo ? 3 : 6;
    for (let k = 0; k < n; k++) { // 위로 모여 솟는 잎 (바구니 밖으로)
      const a = (k / n) * Math.PI * 2;
      out.push(part(new THREE.SphereGeometry(1, lo ? 4 : 6, 3), (x, y) => mix('#4f8f3c', '#7cbb52', smooth(h, h + 0.15, y)), 1, M4(Math.cos(a) * 0.008, h + 0.075, Math.sin(a) * 0.008, Math.sin(a) * 0.13, 0, -Math.cos(a) * 0.13, 0.011, 0.08, 0.006))); // 잎 다발 = 몸통 위 원기둥(지름 0.064) 안
    }
  } else if (kind === 'onion') {
    const { r, len } = Z.onion, sr = r * 0.32;
    const stalks = [[0, 0], ...[0, 1, 2, 3, 4, 5].map((k) => [Math.cos(k * 1.047) * r * 0.62, Math.sin(k * 1.047) * r * 0.62])];
    for (const [y, z] of (lo ? stalks.slice(0, 1) : stalks)) out.push(part(new THREE.CylinderGeometry(lo ? r * 0.95 : sr, lo ? r * 0.95 : sr, len - 0.02, lo ? 6 : 6).rotateZ(Math.PI / 2), (x) => mix('#fbfbf2', '#4f9a3e', smooth(-0.12, 0.12, x)), 1, M4(0.01, y + r, z)));
    if (!lo) {
      for (const x of [-0.12, 0.06]) out.push(part(new THREE.TorusGeometry(r * 0.92, 0.004, 4, 12).rotateY(Math.PI / 2), '#d8443a', 1, M4(x, r, 0)));
      out.push(part(new THREE.SphereGeometry(r * 0.75, 6, 4), '#d9cfa8', 1, M4(-len / 2 + 0.012, r, 0, 0, 0, 0, 0.3, 1, 1))); // 뿌리
    }
  } else if (kind === 'pepper') {
    const { len, r } = Z.pepper;
    out.push(part(faceted(lathe([[0, -len / 2], [r * 0.4, -len / 2 + 0.01], [r * 0.85, -len / 4], [r, len / 4], [r * 0.95, len / 2 - 0.01], [0, len / 2 - 0.006]], lo ? 4 : 7)).rotateZ(-Math.PI / 2), (x) => mix('#b9201c', '#e43a2c', 0.5 + x * 8), 1));
    if (!lo) out.push(part(new THREE.CylinderGeometry(r * 0.55, r * 0.8, 0.008, 5).rotateZ(-Math.PI / 2), '#3f7a2e', 1, M4(len / 2 - 0.004, 0, 0)));
  } else if (kind === 'pumpkin') {
    const R = Z.pumpkin.r, g = new THREE.SphereGeometry(R, lo ? 8 : 20, lo ? 5 : 10);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 - 0.07 * Math.pow(Math.abs(Math.cos(a * 5)), 3); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); p.setY(i, p.getY(i) * 0.76); }
    out.push(part(faceted(g), (x, y, z) => (Math.abs(Math.cos(Math.atan2(z, x) * 5)) > 0.93 ? '#7aa25e' : '#3f6b3a'), 1));
    if (!lo) out.push(part(new THREE.CylinderGeometry(R * 0.06, R * 0.1, R * 0.16, 5), '#6e5a32', 1, M4(0, R * 0.8, 0, 0.1, 0, 0.15)));
  }
  return merge(out);
}

// ── 건어물 ──
function dryGeo(kind, lo) {
  const out = [];
  if (kind === 'pollack') { // 원점 = 위(입) · 아래로 꼬리 · 납작한 몸
    const { len, r } = Z.pollack;
    const g = lathe([[0, 0], [0.45, -0.03], [0.85, -0.1], [0.98, -0.3], [0.88, -0.6], [0.5, -0.82], [0.22, -0.88], [0, -0.88]].map(([a, b]) => [a * r, b * len]), lo ? 6 : 10);
    g.scale(1, 1, 0.55);
    out.push(part(faceted(g), (x, y, z) => mix('#e3c48a', '#9f7444', smooth(-0.004, 0.012, z) * 0.7 + (y > -0.03 ? 0.2 : 0)), 1));
    out.push(part(new THREE.ConeGeometry(r * 0.75, len * 0.14, 4).rotateZ(Math.PI), '#b58c56', 1, M4(0, -len * 0.92, 0, 0, 0, 0, 1, 1, 0.3)));
    if (!lo) for (const s of [-1, 1]) out.push(part(new THREE.SphereGeometry(r * 0.11, 4, 3), '#3a2c22', 1, M4(s * r * 0.5, -len * 0.08, r * 0.38)));
  } else if (kind === 'anchovy') { // 원점 = 아래 가운데 · x 길이
    const { len, w, h } = Z.anchovy;
    out.push(part(new THREE.SphereGeometry(1, lo ? 4 : 6, 3), (x, y) => (y > 0 ? '#8f8a7e' : '#d8d2c0'), 1, M4(0.003, h / 2, 0, 0, 0, 0, len * 0.42, h / 2, w / 2)));
    if (!lo) out.push(part(new THREE.ConeGeometry(w * 0.45, len * 0.2, 3).rotateZ(Math.PI / 2), '#b9b2a0', 1, M4(-len * 0.4, h / 2, 0, 0, 0, 0, 1, 1, 0.4)));
  } else if (kind === 'gim') { // 묶음: 검푸른 김 + 종이 띠
    const { w, h, d } = Z.gim;
    out.push(part(new THREE.BoxGeometry(w - 0.004, h - 0.002, d - 0.004), (x, y) => (y > h / 2 - 0.004 ? '#2c3b30' : '#202b24'), 1, M4(0, h / 2 - 0.001, 0)));
    if (!lo) { out.push(part(new THREE.BoxGeometry(w, h - 0.002, 0.05), '#f4efe3', 1, M4(0, h / 2 - 0.001, 0))); out.push(part(new THREE.BoxGeometry(w, 0.002, 0.012), '#d7443a', 1, M4(0, h - 0.001, 0))); } // 띠도 몸통 높이 안
  } else if (kind === 'squid') { // 납작한 오징어 (몸통 · 지느러미 · 다리)
    const { w, h, d } = Z.squid;
    out.push(part(new THREE.SphereGeometry(1, lo ? 6 : 10, 3), '#e4c38f', 1, M4(0, h / 2, -d * 0.12, 0, 0, 0, w * 0.34, h / 2, d * 0.32)));
    out.push(part(new THREE.SphereGeometry(1, 3, 2), '#d6b07a', 1, M4(0, h / 2, -d * 0.4, 0, 0, 0, w * 0.48, h / 2, d * 0.09)));
    if (!lo) for (let k = 0; k < 6; k++) out.push(part(new THREE.BoxGeometry(0.008, h * 0.6, d * 0.3), '#d2a874', 1, M4((k - 2.5) * w * 0.07, h * 0.3, d * 0.33, 0, (k - 2.5) * 0.06, 0)));
  }
  return merge(out);
}

// ── 떡 ──
function cakeGeo(kind, lo) {
  const out = [];
  if (kind === 'garae') { const { len, r } = Z.garae; out.push(part(new THREE.CapsuleGeometry(r, len - 2 * r, lo ? 2 : 3, lo ? 5 : 8).rotateZ(Math.PI / 2), (x) => mix('#fbf8f0', '#f1ece0', Math.abs(x) * 6), 1)); }
  if (kind === 'kkul') { const r = Z.kkul.r; out.push(part(new THREE.SphereGeometry(r, lo ? 5 : 9, lo ? 4 : 6), '#ffffff', 1)); if (!lo) out.push(part(new THREE.SphereGeometry(r * 0.25, 4, 3), '#ffffff', 1, M4(r * 0.35, r * 0.62, r * 0.35, 0, 0, 0, 1, 0.4, 1))); }
  if (kind === 'injeolmi') { const { w, h } = Z.injeolmi; out.push(part(new THREE.BoxGeometry(w, h, w, lo ? 1 : 2, 1, lo ? 1 : 2), (x, y, z) => mix('#efd59c', '#dcb873', ((x * 97 + z * 61) % 1 + 1) % 1 * 0.5), 1, M4(0, h / 2, 0))); }
  if (kind === 'mujigae') { const { w, h, d } = Z.mujigae, C = ['#d9c2ef', '#bfe3a0', '#fbf7ee', '#f7e08a', '#f5b3c3']; C.forEach((c, k) => out.push(part(new THREE.BoxGeometry(w, h / C.length, d), c, 1, M4(0, (h / C.length) * (k + 0.5), 0)))); }
  return merge(out);
}

// ── 잡화 ──
function sundryGeo(kind, lo) {
  const out = [];
  if (kind === 'broom') { // 원점 = 위 (걸 고리) · 아래로 손잡이 · 묶음 · 빗살
    const { len } = Z.broom;
    out.push(part(new THREE.TorusGeometry(0.012, 0.0025, 4, 10), '#c8443a', 1, M4(0, -0.012, 0)));
    out.push(part(new THREE.CylinderGeometry(0.011, 0.012, 0.28, 6), '#c9a05a', 1, M4(0, -0.02 - 0.14, 0)));
    for (const y of [-0.27, -0.3]) out.push(part(new THREE.CylinderGeometry(0.02, 0.02, 0.012, 6), '#9e3d34', 1, M4(0, y, 0)));
    const fan = lathe([[0.02, 0], [0.04, -0.06], [0.062, -0.18], [0.06, -0.2]], lo ? 5 : 9);
    fan.scale(1, 1, 0.32);
    out.push(part(faceted(fan), (x) => (Math.abs(Math.round(x * 220)) % 2 ? '#e3c46a' : '#d2b057'), 1, M4(0, -0.3, 0)));
    void len;
  } else if (kind === 'ladle') { // 원점 = 위 · 손잡이 · 국자 우묵
    out.push(part(new THREE.TorusGeometry(0.009, 0.0025, 4, 8), '#7d5734', 1, M4(0, -0.01, 0)));
    out.push(part(new THREE.CylinderGeometry(0.0075, 0.009, 0.22, 6), '#b07a46', 1, M4(0, -0.13, 0)));
    out.push(part(new THREE.SphereGeometry(0.042, lo ? 6 : 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '#c38a52', 1, M4(0, -0.258, 0, -Math.PI / 2, 0, 0)));
  } else if (kind === 'spoonset') { // 크라프트 상자 + 위에 숟가락 · 젓가락
    const { w, h, d } = Z.spoonset;
    out.push(part(new THREE.BoxGeometry(w, h - 0.004, d), '#d9bb8b', 1, M4(0, (h - 0.004) / 2, 0)));
    if (!lo) {
      out.push(part(new THREE.SphereGeometry(1, 6, 3), '#d8dde0', 1, M4(-w * 0.28, h - 0.004, -d * 0.12, 0, 0, 0, 0.018, 0.003, 0.012)));
      out.push(part(new THREE.BoxGeometry(w * 0.5, 0.003, 0.005), '#d8dde0', 1, M4(w * 0.05, h - 0.003, -d * 0.12)));
      for (const z of [0.1, 0.25]) out.push(part(new THREE.BoxGeometry(w * 0.82, 0.003, 0.004), '#8a5a34', 1, M4(0, h - 0.003, d * z)));
    }
  } else if (kind === 'mat') { // 돌돌 만 돗자리: 짚 색 + 양 끝 가까이 색 띠 · 윗면 말린 결
    const { r, h } = Z.mat;
    out.push(part(new THREE.CylinderGeometry(r, r, h, lo ? 6 : 12, lo ? 1 : 8), (x, y) => { const t = y / h + 0.5; return t < 0.12 || t > 0.88 ? '#e0cb8e' : (Math.abs(t - 0.2) < 0.03 || Math.abs(t - 0.8) < 0.03) ? '#c74a3e' : Math.abs(t - 0.5) < 0.025 ? '#3f74b8' : '#e8d69e'; }, 1, M4(0, h / 2, 0)));
    if (!lo) out.push(part(new THREE.TorusGeometry(r * 0.55, r * 0.12, 3, 10).rotateX(Math.PI / 2), '#c9b077', 1, M4(0, h + 0.001, 0)));
  }
  return merge(out);
}

const BUILDERS = {
  apple: (lo) => fruitGeo('apple', lo), pear: (lo) => fruitGeo('pear', lo), tangerine: (lo) => fruitGeo('tangerine', lo), persimmon: (lo) => fruitGeo('persimmon', lo), peach: (lo) => fruitGeo('peach', lo),
  tulip: (lo) => bloomGeo('tulip', lo), hyacinth: (lo) => bloomGeo('hyacinth', lo), daisy: (lo) => bloomGeo('daisy', lo), pompom: (lo) => bloomGeo('pompom', lo), cosmos: (lo) => bloomGeo('cosmos', lo), stem: stemGeo,
  cabbage: (lo) => vegGeo('cabbage', lo), radish: (lo) => vegGeo('radish', lo), onion: (lo) => vegGeo('onion', lo), pepper: (lo) => vegGeo('pepper', lo), pumpkin: (lo) => vegGeo('pumpkin', lo),
  pollack: (lo) => dryGeo('pollack', lo), anchovy: (lo) => dryGeo('anchovy', lo), gim: (lo) => dryGeo('gim', lo), squid: (lo) => dryGeo('squid', lo),
  garae: (lo) => cakeGeo('garae', lo), kkul: (lo) => cakeGeo('kkul', lo), injeolmi: (lo) => cakeGeo('injeolmi', lo), mujigae: (lo) => cakeGeo('mujigae', lo),
  broom: (lo) => sundryGeo('broom', lo), ladle: (lo) => sundryGeo('ladle', lo), spoonset: (lo) => sundryGeo('spoonset', lo), mat: (lo) => sundryGeo('mat', lo),
};
export const WARE_TYPES = Object.keys(BUILDERS);
const cache = new Map();
/** 종류 하나의 가까이 / 멀리 모델 (한 번 만들어 같이 씀). */
export function wareGeometry(type, lo = false) {
  const key = `${type}:${lo ? 1 : 0}`;
  if (!cache.has(key)) cache.set(key, BUILDERS[type](lo));
  return cache.get(key);
}

/** 인스턴싱 재질: 섬 툰 + 정점색 × (tint 만큼) 인스턴스 색. */
let WARE_MAT = null;
export function wareMaterial() {
  if (WARE_MAT) return WARE_MAT;
  const m = toonMat({ vertexColors: true }), base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base(sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        #if defined( USE_INSTANCING_COLOR )
          vColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, tint);
        #endif`);
  };
  m.customProgramCacheKey = () => 'seoulisland-wares';
  WARE_MAT = m;
  return m;
}

/** 진열품 하나의 그리는 행렬 (노점 좌표). */
export function wareMatrix(it, out = new THREE.Matrix4()) {
  _e.set(it.rot[0], it.rot[1], it.rot[2], it.euler || 'XYZ');
  return out.compose(_v.set(...it.p), _q.setFromEuler(_e), _s.set(...it.s));
}

// ════════════════ 한 덩어리로 그리는 그릇 · 받침 (D = 노점 좌표 Merger 대리) ════════════════
//  D.box(w, h, d, color, x, y, z, ry) · D.cyl(rt, rb, h, color, x, y, z, seg) · D.sphere(r, color, x, y, z, sx, sy, sz) · D.mat(geometry, color, matrix)
const BAMBOO = ['#d8b26a', '#c79c55'], WOODS = ['#a8703f', '#c38a52'];
function ringed(D, x, y, z, rOut, rIn, h, f, colors, bands = 4, seg = 18) {
  // 바깥 벽을 띠 여러 개로 (엮은 결) + 안쪽 벽 + 바닥
  for (let k = 0; k < bands; k++) { const y0 = y + (h * k) / bands, hh = h / bands; D.mat(new THREE.CylinderGeometry(rOut, rOut * (k ? 1 : 0.96), hh, seg, 1, true), colors[k % colors.length], M4(x, y0 + hh / 2, z)); }
  D.mat(inward(new THREE.CylinderGeometry(rIn, rIn, h - f, seg, 1, true)), colors[1], M4(x, y + f + (h - f) / 2, z)); // 안쪽 벽 (법선 안으로)
  D.mat(new THREE.CylinderGeometry(rOut, rOut * 0.96, f, seg), colors[0], M4(x, y + f / 2, z));
  D.mat(new THREE.TorusGeometry((rOut + rIn) / 2, (rOut - rIn) / 2 + 0.002, 4, seg).rotateX(Math.PI / 2), colors[1], M4(x, y + h, z)); // 둥근 테
}
export function drawProp(D, it) {
  const P = it.params || {}, s = it.shape;
  switch (it.type) {
    case 'crate': {
      const { w, h, d, t, f, color } = P, [x, y, z] = s.c;
      D.box(w, f, d, color, x, y + f / 2, z);
      for (const sz of [-1, 1]) D.box(w, h, t, color, x, y + h / 2, z + sz * (d / 2 - t / 2));
      for (const sx of [-1, 1]) D.box(t, h, d - 2 * t, color, x + sx * (w / 2 - t / 2), y + h / 2, z);
      for (const sz of [-1, 1]) D.box(w + 0.006, 0.02, t + 0.004, '#8a5a32', x, y + h * 0.55, z + sz * (d / 2 - t / 2)); // 가로 판 결
      break;
    }
    case 'riser': case 'step': D.box(P.w, P.h, P.d, P.color || '#a26c41', s.c[0], s.c[1] + P.h / 2, s.c[2], s.ry || 0); D.box(P.w + 0.01, 0.015, P.d + 0.01, '#8a5a32', s.c[0], s.c[1] + P.h - 0.0075, s.c[2], s.ry || 0); break;
    case 'tray': {
      const [x, y, z] = s.c, { w, h, d } = P, f = 0.012, t = 0.012;
      D.box(w, f, d, '#c99a63', x, y + f / 2, z);
      for (const sz of [-1, 1]) D.box(w, h, t, '#b98a55', x, y + h / 2, z + sz * (d / 2 - t / 2));
      for (const sx of [-1, 1]) D.box(t, h, d - 2 * t, '#b98a55', x + sx * (w / 2 - t / 2), y + h / 2, z);
      break;
    }
    case 'bucket': { // 함석 양동이: 테 · 골 · 손잡이
      const [x, y, z] = s.c, { r, h, t, f } = P;
      ringed(D, x, y, z, r, r - t, h, f, ['#b9c1c6', '#a3acb2'], 3, 20);
      for (const yy of [0.3, 0.7]) D.mat(new THREE.TorusGeometry(r + 0.001, 0.004, 3, 20).rotateX(Math.PI / 2), '#98a1a8', M4(x, y + h * yy, z));
      D.mat(new THREE.TorusGeometry(r * 0.98, 0.0035, 3, 16, Math.PI), '#8f989e', M4(x, y + h, z, 0, 0.6, 0));
      break;
    }
    case 'pot': { // 테라코타 화분 + 흙
      const [x, y, z] = s.c, { r, h, t, f } = P;
      D.mat(lathe([[r * 0.74, 0], [r * 0.95, h * 0.82], [r, h * 0.84], [r, h]], 14), '#c8664a', M4(x, y, z));
      D.mat(inward(lathe([[r * 0.74 - t, f], [r - t, h]], 14)), '#a9533c', M4(x, y, z));
      D.cyl(r * 0.74, r * 0.74, f, '#b85c43', x, y + f / 2, z, 12);
      D.cyl(r - t - 0.002, r - t - 0.002, 0.006, '#5d4130', x, it.soil - 0.003, z, 12); // 흙
      break;
    }
    case 'sokuri': { const [x, y, z] = s.c, { r, h, t, f } = P; ringed(D, x, y, z, r, r - t, h, f, BAMBOO, 2, 22); for (let k = 0; k < 3; k++) D.mat(new THREE.TorusGeometry(r * (0.35 + k * 0.22), 0.0025, 3, 18).rotateX(Math.PI / 2), BAMBOO[1], M4(x, y + f + 0.001, z)); break; }
    case 'basket': { const [x, y, z] = s.c, { r, h, t, f } = P; ringed(D, x, y, z, r, r - t, h, f, BAMBOO, 5, 20); break; }
    case 'bowl': { const [x, y, z] = s.c, { r, h, t, f, tone } = P; D.mat(lathe([[r * 0.55, 0], [r * 0.85, h * 0.35], [r, h]], 16), WOODS[tone || 0], M4(x, y, z)); D.mat(inward(lathe([[r * 0.5, f], [r * 0.85 - t, h * 0.4], [r - t, h]], 16)), WOODS[(tone || 0) ^ 1], M4(x, y, z)); D.cyl(r * 0.55, r * 0.55, f, WOODS[tone || 0], x, y + f / 2, z, 12); break; }
    case 'barrel': { const [x, y, z] = s.c, { r, h, t, f } = P; D.mat(lathe([[r * 0.9, 0], [r, h * 0.5], [r * 0.92, h]], 16), '#a0693c', M4(x, y, z)); D.mat(inward(new THREE.CylinderGeometry(r - t, r - t, h - f, 16, 1, true)), '#7d5130', M4(x, y + f + (h - f) / 2, z)); D.cyl(r * 0.9, r * 0.9, f, '#8a5a32', x, y + f / 2, z, 12); for (const yy of [0.18, 0.82]) D.mat(new THREE.TorusGeometry(r * 0.99, 0.006, 3, 18).rotateX(Math.PI / 2), '#4f3a2a', M4(x, y + h * yy, z)); break; }
    case 'shelf': { const { w, h, d, x, z } = P, y = s?.c?.[1] ?? it.p[1]; for (const sx of [-1, 1]) D.box(0.02, h, d, '#9b6741', x + sx * (w / 2 - 0.01), y + h / 2, z); D.box(w, 0.015, d, '#8a5a32', x, y + h / 2, z - d / 2 + 0.0075 + 0.0005); D.box(w, 0.02, d, '#9b6741', x, y + h - 0.01, z); D.box(w - 0.04, 0.025, d - 0.015, '#b07849', x, y + 0.03 - 0.0125, z + 0.0075); D.box(w - 0.04, 0.025, d - 0.015, '#b07849', x, y + 0.29 - 0.0125, z + 0.0075); break; }
    case 'bar': D.mat(new THREE.CylinderGeometry(BAR_R(it), BAR_R(it), 2.0, 8).rotateZ(Math.PI / 2), '#5f3824', M4(0, s.a[1], s.a[2])); break;
    case 'rope': { const [a, b] = [s.a, s.b], L = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); D.mat(new THREE.CylinderGeometry(s.r, s.r, L, 4), '#d9c08a', M4((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2)); D.mat(new THREE.TorusGeometry(0.026, 0.006, 4, 10), '#d9c08a', M4(a[0], a[1] - 0.022, a[2], 0, Math.PI / 2, 0)); break; }
    case 'hook': { const [a, b] = [s.a, s.b], L = a[1] - b[1]; D.mat(new THREE.TorusGeometry(0.026, 0.004, 4, 10, Math.PI * 1.3), '#7d8389', M4(a[0], a[1] - 0.022, a[2], 0, Math.PI / 2, -0.4)); D.mat(new THREE.CylinderGeometry(0.004, 0.004, L - 0.04, 4), '#7d8389', M4(a[0], b[1] + (L - 0.04) / 2 + 0.012, a[2])); D.mat(new THREE.TorusGeometry(0.012, 0.004, 4, 10, Math.PI * 1.2), '#7d8389', M4(b[0], b[1] + 0.012, b[2], 0, Math.PI / 2, Math.PI)); break; }
    case 'pepperHeap': D.mat(new THREE.SphereGeometry(1, 12, 7), '#a8281f', M4(s.c[0], s.c[1], s.c[2], 0, 0, 0, s.rx * 0.98, s.ry * 0.98, s.rz * 0.98)); break;
    case 'bouquet': drawBouquet(D, it); break;
    default: break;
  }
}
const BAR_R = (it) => it.shape.r;
/** 꽃다발: 포장지 원뿔(눕힘) + 넓은 쪽에 꽃송이 · 리본 — 몸통 캡슐 안. */
function drawBouquet(D, it) {
  const { a, b, r } = it.shape, ax = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...ax), u = ax.map((v) => v / L);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...u));
  const at = (t, off = [0, 0, 0]) => new THREE.Vector3(...a.map((v, i) => v + ax[i] * t)).add(new THREE.Vector3(...off).applyQuaternion(q));
  const m = (pos, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(pos, q, new THREE.Vector3(sx, sy, sz));
  // 포장지: 줄기 쪽 좁고 꽃 쪽 넓은 원뿔 · 굵기가 줄어든 만큼 아래로 내려 판에 길게 닿게 (몸통 캡슐 안)
  const down = new THREE.Vector3(0, -1, 0).applyQuaternion(q.clone().invert()), prof = [[0.3, 0], [0.5, 0.35], [0.95, 0.8], [0.98, 0.84]];
  const radiusAt = (y) => { for (let k = 1; k < prof.length; k++) if (y <= prof[k][1] * L + 1e-9) { const [r0, y0] = prof[k - 1], [r1, y1] = prof[k], t = (y / L - y0) / (y1 - y0 || 1); return r * (r0 + (r1 - r0) * t); } return r * prof[prof.length - 1][0]; };
  const lower = (g) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = r - radiusAt(Math.max(0, p.getY(i))) - 0.002; p.setXYZ(i, p.getX(i) + down.x * k, p.getY(i) + down.y * k, p.getZ(i) + down.z * k); } return g; };
  D.mat(lower(lathe(prof.map(([rr, y]) => [rr * r, y * L]), 12)), it.params.paper, m(at(0)));
  D.mat(lower(new THREE.TorusGeometry(r * 0.42, 0.006, 4, 12).rotateX(Math.PI / 2).translate(0, L * 0.3, 0)), '#e66a7a', m(at(0))); // 리본
  // 꽃송이: 넓은 쪽 둘레 + 가운데 (몸통 안)
  const C = { tulip: '#ff9b86', daisy: '#ffffff', pompom: '#fff1d2', hyacinth: '#ffc4d2', cosmos: '#ffc6a3' };
  it.params.kinds.forEach((kind, k) => {
    for (let j = 0; j < 3; j++) {
      const ang = (j / 3) * Math.PI * 2 + k * 0.9, rr = r * 0.5;
      const pos = at(0.86, [Math.cos(ang) * rr, 0, Math.sin(ang) * rr]);
      D.sphere(r * 0.3, C[kind], pos.x, pos.y, pos.z, 1, 1, 1);
    }
  });
  const tip = at(0.9); D.sphere(r * 0.34, C[it.params.kinds[0]], tip.x, tip.y, tip.z);
}
