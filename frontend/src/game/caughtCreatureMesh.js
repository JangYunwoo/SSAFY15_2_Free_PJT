import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ============================================================
//  물고기가 아닌 수산생물 3D (갑각류 · 두족류) — caughtFishMesh.js 의 buildCaughtFish 가 shape 로 고른다.
//   shrimp  = 새우 · 대하 · 닭새우 · 가재 · 갯가재 (마디 진 배 · 꼬리 부채 · 더듬이 · 걷는 다리, 종에 따라 집게)
//   crab    = 꽃게 · 대게 · 털게 · 참게 (넓은 등딱지 · 눈자루 · 집게 한 쌍 · 다리 네 쌍, 꽃게류는 노 같은 뒷다리)
//   squid   = 오징어 · 한치 · 갑오징어 · 꼴뚜기 (외투막 · 지느러미 · 큰 눈 · 팔 여덟 + 촉완 둘)
//   octopus = 문어 · 낙지 · 주꾸미 (둥근 외투막 · 큰 눈 · 팔 여덟)
//  좌표는 물고기와 같다: 몸 길이 약 1, 머리(앞) = +X, 위 = +Y, 옆 = ±Z. 두족류는 외투막 끝이 +X(낚싯줄 쪽), 팔이 -X 로 늘어진다.
//  몸통은 x 축을 도는 회전체(물고기 몸통과 같은 감는 순서) → 'body'. 눈은 물고기와 같은 콩알 눈 'eye' · 'glint' 두 개.
//  2D(fishSilhouette.js 의 같은 shape)와 같은 비율 · 같은 색(fishArt)을 쓴다.
// ============================================================

const V = THREE.Vector3;
const C = THREE.Color;
const clamp = THREE.MathUtils.clamp;

/** 체형 기본값 (어종 생김새 caughtFishSpecies.js 가 덮어씀) */
export const CREATURE_SPEC = {
  shrimp: { h: 0.2, w: 0.85, curl: 0.18, antenna: 1.2, thick: 0, legLen: 0.18, bands: 0, claws: 0, lobster: false, mantis: false, spines: false, spots: false },
  crab: { cw: 1.1, legLen: 0.8, claw: 0.36, paddle: false, hairy: false, spiky: false, eyeStalk: 0.07, spots: false },
  squid: { h: 0.2, w: 1, fin: 'tip', finLen: 0.35, armLen: 0.26, tentacle: 0.4, pattern: 'speckle', glow: false },
  octopus: { mantle: 0.34, armLen: 1.1, pattern: 'mottle', thin: false, ocelli: false },
};
export const CREATURE_SHAPES = Object.keys(CREATURE_SPEC);
export const isCreature = (shape) => shape in CREATURE_SPEC;

// ---------- 기본 도형 ----------
/** x 축을 도는 회전체. ring(u) → { x, y, ry, rz }, tint(u, c, sn, out) → 정점색. u 0 → 1 이 -X → +X 쪽이면 면이 바깥을 본다 */
function revolve(nu, na, ring, tint, { caps = true } = {}) {
  const pos = [], col = [], index = [], c = new C();
  for (let i = 0; i <= nu; i++) {
    const u = i / nu, r = ring(u);
    for (let j = 0; j <= na; j++) {
      const a = (j / na) * Math.PI * 2, cc = Math.cos(a), sn = Math.sin(a);
      pos.push(r.x, r.y + r.ry * cc, r.rz * sn);
      tint(u, cc, sn, c); col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < na; j++) {
    const a = i * (na + 1) + j, b = a + na + 1;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  if (caps) for (const [ring0, flip] of [[0, true], [nu, false]]) {
    const r = ring(ring0 / nu), ci = pos.length / 3;
    pos.push(r.x, r.y, 0);
    tint(ring0 / nu, 0, 1, c); col.push(c.r, c.g, c.b);
    for (let j = 0; j < na; j++) {
      const a = ring0 * (na + 1) + j;
      if (flip) index.push(ci, a, a + 1); else index.push(ci, a + 1, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** 끝으로 갈수록 가는 관 (다리 · 더듬이 · 팔). pts 를 따라 r0 → r1, color(t) 정점색 */
function tube(pts, r0, r1, color, radial = 6) {
  const pos = [], col = [], index = [], n = pts.length, c = new C();
  const frames = [];
  let prevN = null;
  for (let i = 0; i < n; i++) {
    const t = pts[Math.min(n - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
    let nrm = prevN ? prevN.clone().addScaledVector(t, -prevN.dot(t)) : new V(0, 1, 0).addScaledVector(t, -t.y);
    if (nrm.lengthSq() < 1e-8) nrm = new V(1, 0, 0).addScaledVector(t, -t.x);
    nrm.normalize();
    frames.push([nrm, new V().crossVectors(t, nrm).normalize()]);
    prevN = nrm;
  }
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1), r = r0 + (r1 - r0) * k, [nn, bb] = frames[i];
    color(k, c);
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const p = pts[i].clone().addScaledVector(nn, Math.cos(a) * r).addScaledVector(bb, Math.sin(a) * r);
      pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
    const a = i * (radial + 1) + j, b = a + radial + 1;
    index.push(a, a + 1, b, b, a + 1, b + 1);
  }
  // 끝 마개
  for (const [i, flip] of [[0, false], [n - 1, true]]) {
    const ci = pos.length / 3; pos.push(pts[i].x, pts[i].y, pts[i].z); color(i ? 1 : 0, c); col.push(c.r, c.g, c.b);
    for (let j = 0; j < radial; j++) { const a = i * (radial + 1) + j; if (flip) index.push(ci, a, a + 1); else index.push(ci, a + 1, a); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** 정점색 한 가지로 칠한 도형 */
function painted(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal'].includes(k)) g.deleteAttribute(k);
  const n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([color.r, color.g, color.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}
const SPHERE = new THREE.SphereGeometry(1, 10, 8);
const BEAD = new THREE.SphereGeometry(1, 6, 4); // 빨판처럼 작고 많은 알갱이
const CONE = new THREE.ConeGeometry(1, 1, 6);
const blob = (at, sx, sy, sz, color, rot = new THREE.Euler(), geo = SPHERE) => painted(geo, color)
  .applyMatrix4(new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromEuler(rot), new V(sx, sy, sz)));
/** 뿔 (from → to, 밑 반지름 r) */
function spike(from, to, r, color) {
  const d = to.clone().sub(from), len = d.length();
  return painted(CONE, color).applyMatrix4(new THREE.Matrix4().compose(from.clone().addScaledVector(d, 0.5),
    new THREE.Quaternion().setFromUnitVectors(new V(0, 1, 0), d.normalize()), new V(r, len, r)));
}
/** 얇은 판 (꼬리 부채 · 지느러미): 점들 둘레를 부채꼴 삼각형으로, 앞뒤 두 장 */
function sheet(center, outline, colorIn, colorOut) {
  const pos = [], col = [];
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    for (const [p, c] of [[center, colorIn], [a, colorOut], [b, colorOut], [center, colorIn], [b, colorOut], [a, colorOut]]) { pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
const mergeAll = (parts) => mergeGeometries(parts.map((g) => {
  const x = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(x.attributes)) if (!['position', 'normal', 'color'].includes(k)) x.deleteAttribute(k);
  if (!x.attributes.normal) x.computeVertexNormals();
  return x;
}));

function mesh(name, geo, mat) { const m = new THREE.Mesh(geo, mat); m.name = name; return m; }

// 등 → 옆 → 배 (물고기 bodyTint 와 같은 규칙)
function shell(colors, c, out) {
  if (c >= 0.1) out.copy(colors.base).lerp(colors.back, Math.min(1, (c - 0.1) / 0.8));
  else if (c <= -0.15) out.copy(colors.base).lerp(colors.belly, Math.min(1, (-0.15 - c) / 0.6));
  else out.copy(colors.base);
  return out;
}
const frac = (x) => x - Math.floor(x);

// ---------- 새우 · 가재 ----------
function buildShrimp(s, colors, add, wiggle, eyes) {
  const half = s.h / 2, w = s.w;
  const X0 = -0.42, XJ = 0.04, X1 = 0.44; // 꼬리 · 머리가슴 경계 · 이마
  const segs = 6;
  // u 0 → 1 = 꼬리 → 이마. 배(복부)는 아래로 말리고 마디마다 살짝 볼록
  const xAt = (u) => X0 + (X1 - X0) * u;
  const uJ = (XJ - X0) / (X1 - X0);
  const drop = (x) => (x < XJ ? -s.curl * 0.55 * ((XJ - x) / (XJ - X0)) ** 2 : 0);
  const rad = (u) => {
    const x = xAt(u);
    if (x < XJ) {
      const k = (x - X0) / (XJ - X0), seg = frac(k * segs);
      return half * (0.38 + 0.62 * Math.sin((0.25 + 0.75 * k) * Math.PI / 2)) * (1 + 0.07 * Math.sin(seg * Math.PI));
    }
    const k = (x - XJ) / (X1 - XJ);
    return half * (1.04 * Math.pow(Math.cos(k * Math.PI / 2), s.lobster ? 0.3 : 0.55) + 0.06);
  };
  const tint = (u, c, sn, out) => {
    shell(colors, c, out);
    const x = xAt(u);
    if (x < XJ) {
      const k = (x - X0) / (XJ - X0), seg = frac(k * segs);
      if (seg < 0.1 && c > -0.6) out.lerp(colors.dark, 0.35); // 마디 이음
      if (s.bands && c > -0.3 && frac(k * s.bands) > 0.62) out.lerp(colors.pc, 0.45);
    } else if (s.bands && c > 0.2 && frac((x - XJ) * 9) > 0.7) out.lerp(colors.pc, 0.3);
    if (s.spots && c > -0.2 && Math.sin(u * 61) * Math.sin(c * 17 + sn * 9) > 0.78) out.lerp(colors.pc, 0.6);
    if (Math.abs(x - XJ) < 0.006 && c > -0.5) out.lerp(colors.dark, 0.4); // 머리가슴 경계
    return out;
  };
  const ring = (u) => { const x = xAt(u), r = rad(u); return { x, y: drop(x), ry: r, rz: r * w }; };
  add.body(revolve(48, 18, ring, tint));

  const legC = colors.fin.clone().lerp(colors.base, 0.35), dark = colors.dark;
  const parts = [], tailParts = [], legParts = [];
  // 이마뿔 · 가시
  if (!s.lobster && !s.mantis) parts.push(spike(new V(X1 - 0.03, half * 0.55, 0), new V(X1 + 0.13, half * 0.75, 0), half * 0.16, colors.back));
  if (s.spines) for (const [x, z] of [[0.38, 0.05], [0.38, -0.05], [0.3, 0.08], [0.3, -0.08], [0.22, 0.09], [0.22, -0.09]]) {
    const r = rad((x - X0) / (X1 - X0));
    parts.push(spike(new V(x, r * 0.75, z * w), new V(x + 0.03, r * 1.15, z * w * 1.3), 0.012, colors.back));
  }
  // 꼬리 부채: 가운데 꼬리마디 + 양쪽 꼬리다리 두 장씩 (뿌리 짙게 · 끝 밝게)
  const tr = rad(0), ty = drop(X0), base = new V(X0 + 0.01, ty, 0);
  const tipC = colors.fin.clone().lerp(new C('#fff6e0'), 0.25);
  const leaf = (angle, len, wid, z) => {
    const dir = new V(-Math.cos(angle), -Math.sin(angle) * 0.35 - s.curl * 0.6, 0).normalize();
    const side = new V(0, 0, 1);
    const tip = base.clone().addScaledVector(dir, len).add(new V(0, 0, z * 1.6));
    const outline = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, a = Math.PI * t;
      outline.push(base.clone().add(new V(0, 0, z)).lerp(tip, (1 - Math.cos(a)) / 2).addScaledVector(side, Math.sin(a) * wid));
    }
    for (let i = 8; i >= 0; i--) {
      const t = i / 8, a = Math.PI * t;
      outline.push(base.clone().add(new V(0, 0, z)).lerp(tip, (1 - Math.cos(a)) / 2).addScaledVector(side, -Math.sin(a) * wid * 0.6));
    }
    tailParts.push(sheet(base.clone().add(new V(0, 0, z)).lerp(tip, 0.25), outline, dark.clone().lerp(colors.base, 0.5), tipC));
  };
  const tl = s.mantis ? 0.12 : 0.15;
  leaf(0, tl * 1.05, tr * 0.7 * w, 0);
  for (const z of [-1, 1]) { leaf(0.1, tl, tr * 0.6 * w, z * tr * 0.55 * w); leaf(0.18, tl * 0.92, tr * 0.5 * w, z * tr * 1.1 * w); }

  // 걷는 다리 다섯 쌍 (머리가슴 밑) · 헤엄다리 (배 밑)
  for (let i = 0; i < 5; i++) for (const side of [-1, 1]) {
    const x = XJ + 0.05 + i * 0.065, r = rad((x - X0) / (X1 - X0));
    const a = new V(x, drop(x) - r * 0.75, side * r * w * 0.45);
    const L = s.legLen * (s.mantis ? 0.6 : 1);
    const pts = [a, a.clone().add(new V(0.02, -L * 0.45, side * L * 0.35)), a.clone().add(new V(0.05 - i * 0.02, -L * 0.95, side * L * 0.5))];
    legParts.push(tube(pts, 0.008, 0.003, (k, c) => c.copy(legC).lerp(dark, 0.2 * (1 - k))));
  }
  for (let i = 0; i < 5; i++) for (const side of [-1, 1]) {
    const x = X0 + 0.1 + i * 0.07, r = rad((x - X0) / (X1 - X0)), y = drop(x) - r * 0.85;
    legParts.push(tube([new V(x, y, side * r * 0.3), new V(x - 0.015, y - 0.045, side * r * 0.5)], 0.007, 0.003, (k, c) => c.copy(legC)));
  }
  // 더듬이: 긴 한 쌍(앞으로 뻗다 뒤로 휨) + 짧은 한 쌍
  const antParts = [];
  const A = s.antenna, thick = s.thick || 0.006;
  for (const side of [-1, 1]) {
    const o = new V(X1 - 0.02, half * 0.15, side * half * 0.4 * w), pts = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pts.push(o.clone().add(new V(A * 0.3 * Math.sin(t * Math.PI * 0.55) - A * 0.25 * t * t, A * 0.12 * Math.sin(t * Math.PI) + 0.02 * t, side * A * 0.22 * t)));
    }
    antParts.push(tube(pts, thick, Math.max(0.0018, thick * 0.15), (k, c) => c.copy(colors.back).lerp(legC, k * 0.6), s.thick ? 7 : 4));
    if (s.thick) for (let i = 1; i < 5; i++) parts.push(spike(pts[i], pts[i].clone().add(new V(0.01, 0.03, side * 0.01)), 0.008, colors.back));
    const p2 = [o.clone().add(new V(0, 0.01, -side * 0.01)), o.clone().add(new V(0.08, 0.04, side * 0.02)), o.clone().add(new V(0.14, 0.03, side * 0.05))];
    antParts.push(tube(p2, 0.004, 0.0015, (k, c) => c.copy(legC), 4));
  }
  // 집게 (가재 · 징거미새우 · 쏙) · 사마귀 앞다리 (갯가재)
  const clawParts = [];
  if (s.claws) for (const side of [-1, 1]) {
    const L = s.claws, r = rad((X1 - 0.06 - X0) / (X1 - X0));
    const root = new V(X1 - 0.08, -r * 0.6, side * r * w * 0.6);
    const thin = s.slim ? 0.45 : 1;
    const elbow = root.clone().add(new V(L * 0.35, -L * 0.05, side * L * 0.3));
    const wrist = elbow.clone().add(new V(L * 0.45, L * 0.03, side * L * 0.05));
    clawParts.push(tube([root, elbow, wrist], 0.016 * thin + L * 0.02 * thin, 0.012 * thin + L * 0.015 * thin, (k, c) => c.copy(colors.base).lerp(colors.back, 0.3)));
    const palm = wrist.clone().add(new V(L * 0.22, 0, side * L * 0.02));
    clawParts.push(blob(wrist.clone().lerp(palm, 0.5), L * 0.2, L * 0.085 * (s.slim ? 0.6 : 1), L * 0.07 * (s.slim ? 0.6 : 1), colors.back.clone().lerp(colors.base, 0.25)));
    clawParts.push(spike(palm.clone().add(new V(0, L * 0.03, 0)), palm.clone().add(new V(L * 0.22, L * 0.02, side * L * 0.02)), L * 0.035 * (s.slim ? 0.6 : 1), colors.back));
    clawParts.push(spike(palm.clone().add(new V(0, -L * 0.03, 0)), palm.clone().add(new V(L * 0.2, -L * 0.03, side * L * 0.02)), L * 0.03 * (s.slim ? 0.6 : 1), colors.back));
  }
  if (s.mantis) for (const side of [-1, 1]) {
    const r = rad((X1 - 0.06 - X0) / (X1 - X0)), root = new V(X1 - 0.05, -r * 0.4, side * r * w * 0.5);
    const knee = root.clone().add(new V(0.1, -0.02, side * 0.06)), tip = knee.clone().add(new V(-0.09, -0.05, side * 0.01));
    clawParts.push(tube([root, knee], 0.014, 0.012, (k, c) => c.copy(colors.base)));
    clawParts.push(tube([knee, tip], 0.012, 0.004, (k, c) => c.copy(colors.fin)));
    for (let i = 1; i <= 4; i++) clawParts.push(spike(knee.clone().lerp(tip, i / 5), knee.clone().lerp(tip, i / 5).add(new V(0, 0.015, 0)), 0.003, colors.back));
  }
  add.part('details', mergeAll(parts.length ? parts : [spike(new V(X1 - 0.02, half * 0.4, 0), new V(X1 + 0.02, half * 0.45, 0), 0.004, colors.back)]));
  add.part('legs', mergeAll(legParts), { wiggle: { axis: 'x', amp: 0.08, speed: 7 } });
  add.part('antennae', mergeAll(antParts), { wiggle: { axis: 'y', amp: 0.06, speed: 3 } });
  if (clawParts.length) add.part('claws', mergeAll(clawParts), { wiggle: { axis: 'z', amp: 0.05, speed: 2.5 } });
  add.tail(mergeAll(tailParts), new V(X0 + 0.01, ty, 0));
  // 눈: 이마 양옆 짧은 눈자루 끝
  for (const side of [-1, 1]) {
    const at = new V(X1 - 0.05, half * 0.42, side * half * 0.62 * w);
    const stalk = at.clone().add(new V(0.025, 0.012, side * 0.02));
    add.extra(tube([at, stalk], 0.009, 0.008, (k, c) => c.copy(colors.back)));
    eyes.push({ p: stalk, n: new V(0.35, 0.25, side).normalize(), r: clamp(half * 0.32, 0.018, 0.04), side, bare: true });
  }
}

// ---------- 게 ----------
function buildCrab(s, colors, add, wiggle, eyes) {
  const L = 0.3, H = 0.12, W = 0.5 * s.cw; // 등딱지 반 길이 · 반 높이 · 반 너비
  const ring = (u) => {
    const x = -L + 2 * L * u, r = Math.pow(Math.max(0, Math.sin(Math.PI * u)), 0.55);
    return { x, y: 0.015 * Math.sin(Math.PI * u), ry: H * r * (0.85 + 0.25 * u), rz: W * r * (0.86 + 0.24 * u) };
  };
  const tint = (u, c, sn, out) => {
    shell(colors, c, out);
    if (c > 0.3 && Math.abs(sn) < 0.25 && u > 0.35 && u < 0.75) out.lerp(colors.dark, 0.15); // 등 가운데 홈
    if ((s.spots || s.hairy) && c > -0.2 && Math.sin(u * 70 + sn * 11) * Math.sin(c * 21 + sn * 15) > (s.hairy ? 0.55 : 0.82)) out.lerp(s.hairy ? colors.dark : colors.belly, s.hairy ? 0.25 : 0.5);
    return out;
  };
  add.body(revolve(28, 28, ring, tint));
  const parts = [], legParts = [], clawParts = [];
  const legC = colors.base.clone().lerp(colors.back, 0.2), tipC = colors.fin.clone().lerp(colors.back, 0.4);
  // 앞 가장자리 · 옆 가시 (꽃게 · 민꽃게)
  if (s.spiky) for (const side of [-1, 1]) {
    parts.push(spike(new V(0.08, 0.01, side * W * 0.95), new V(0.1, 0.02, side * (W * 0.95 + 0.12)), 0.022, colors.back));
    for (let i = 0; i < 4; i++) parts.push(spike(new V(0.25 - i * 0.04, 0.012, side * (W * 0.55 + i * 0.1)), new V(0.3 - i * 0.03, 0.015, side * (W * 0.62 + i * 0.12)), 0.012, colors.back));
  }
  for (const z of [-0.035, 0.035]) parts.push(spike(new V(L * 0.9, 0.02, z), new V(L + 0.035, 0.02, z * 1.2), 0.012, colors.back));
  // 다리 네 쌍: 몸 옆에서 바깥 · 위로 꺾였다 아래로 (마디 셋)
  const legs = [0.12, 0.0, -0.12, -0.22];
  legs.forEach((x, i) => {
    for (const side of [-1, 1]) {
      const r = ring((x + L) / (2 * L)), root = new V(x, -H * 0.2, side * r.rz * 0.92);
      const len = s.legLen * 0.42 * (i === 3 && s.paddle ? 0.75 : 1) * (1 - Math.abs(i - 1.2) * 0.06);
      const back = (i - 1.5) * 0.08;
      const knee = root.clone().add(new V(back * len, len * 0.16, side * len * 0.6));
      const tip = knee.clone().add(new V(back * len * 1.3, -len * 0.62, side * len * 0.42));
      legParts.push(tube([root, knee], 0.024 * Math.min(1, 0.6 + s.legLen * 0.3), 0.018, (k, c) => c.copy(legC).lerp(colors.back, 0.2 * k)));
      if (i === 3 && s.paddle) {
        legParts.push(tube([knee, knee.clone().lerp(tip, 0.6)], 0.016, 0.012, (k, c) => c.copy(legC)));
        const pc = knee.clone().lerp(tip, 0.85), o = [];
        for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; o.push(pc.clone().add(new V(Math.cos(a) * 0.05, Math.sin(a) * 0.012, side * Math.sin(a) * 0.035 + Math.cos(a) * side * 0.01))); }
        legParts.push(sheet(pc, o, legC, tipC));
      } else legParts.push(tube([knee, knee.clone().lerp(tip, 0.55), tip], 0.017, 0.004, (k, c) => c.copy(legC).lerp(tipC, k)));
    }
  });
  // 집게 한 쌍
  for (const side of [-1, 1]) {
    const S = s.claw * 1.3, root = new V(L * 0.7, -H * 0.15, side * W * 0.6);
    const elbow = root.clone().add(new V(S * 0.25, S * 0.05, side * S * 0.35));
    const wrist = elbow.clone().add(new V(S * 0.35, S * 0.02, -side * S * 0.08));
    clawParts.push(tube([root, elbow, wrist], 0.028, 0.03, (k, c) => c.copy(legC)));
    const palm = wrist.clone().add(new V(S * 0.18, 0.005, -side * S * 0.06));
    clawParts.push(blob(wrist.clone().lerp(palm, 0.5), S * 0.2, S * 0.12, S * 0.1, colors.back.clone().lerp(colors.base, 0.15), new THREE.Euler(0, side * 0.35, 0)));
    const fingerC = colors.back.clone().lerp(new C('#2e2218'), 0.25);
    clawParts.push(spike(palm.clone().add(new V(0, S * 0.04, 0)), palm.clone().add(new V(S * 0.2, S * 0.01, -side * S * 0.1)), S * 0.045, fingerC));
    clawParts.push(spike(palm.clone().add(new V(0, -S * 0.04, 0)), palm.clone().add(new V(S * 0.17, -S * 0.04, -side * S * 0.08)), S * 0.04, fingerC));
    if (s.hairy) clawParts.push(blob(palm.clone().add(new V(-S * 0.05, -S * 0.08, 0)), S * 0.1, S * 0.05, S * 0.07, colors.dark));
  }
  add.part('details', mergeAll(parts));
  add.part('legs', mergeAll(legParts), { wiggle: { axis: 'x', amp: 0.06, speed: 6 } });
  add.part('claws', mergeAll(clawParts), { wiggle: { axis: 'y', amp: 0.08, speed: 2.2 } });
  // 눈자루 끝 콩알 눈
  for (const side of [-1, 1]) {
    const root = new V(L * 0.9, H * 0.55, side * 0.07), top = root.clone().add(new V(0.01, s.eyeStalk, side * 0.015));
    add.extra(tube([root, top], 0.011, 0.01, (k, c) => c.copy(colors.back)));
    eyes.push({ p: top.clone().add(new V(0, 0.01, 0)), n: new V(0.5, 0.6, side * 0.6).normalize(), r: 0.024, side, bare: true });
  }
}

// ---------- 오징어 ----------
function buildSquid(s, colors, add, wiggle, eyes) {
  // 외투막 x 0.5(끝) ~ -0.12(입구), 머리 -0.12 ~ -0.22, 팔 -0.22 → -X
  const half = s.h / 2, w = s.w ?? 1;
  const XT = 0.5, XM = -0.12, XH = -0.24;
  const round = s.fin !== 'tip';
  const xAt = (u) => XH + (XT - XH) * u;
  const rad = (u) => {
    const x = xAt(u);
    if (x >= XM) {
      const k = (x - XM) / (XT - XM); // 0 입구 ~ 1 끝
      return half * (round ? Math.pow(Math.max(0, Math.cos(k * Math.PI / 2)), 0.45) * (0.92 + 0.12 * Math.sin(k * Math.PI))
        : (0.95 + 0.08 * Math.sin(Math.min(1, k * 2.5) * Math.PI / 2)) * Math.pow(Math.max(0, 1 - k), 0.62)) + 0.004;
    }
    const k = (x - XH) / (XM - XH); // 0 팔 뿌리 ~ 1 목
    return half * (0.62 + 0.18 * Math.sin(k * Math.PI)) * (k > 0.85 ? 0.85 : 1);
  };
  const tint = (u, c, sn, out) => {
    shell(colors, c, out);
    const x = xAt(u);
    if (s.pattern === 'stripes' && c > 0.1 && x > XM && Math.sin(x * 70 + sn * 3) > 0.35) out.lerp(colors.dark, 0.35);
    else if (c > -0.3 && Math.sin(u * 83 + c * 7) * Math.sin(c * 29 + sn * 13) > 0.8) out.lerp(s.glow ? new C('#8fd3ff') : colors.dark, s.glow ? 0.75 : 0.3);
    return out;
  };
  const ring = (u) => { const r = rad(u); return { x: xAt(u), y: 0, ry: r, rz: r * w }; };
  add.body(revolve(40, 20, ring, tint));
  const finC = colors.fin.clone().lerp(colors.base, 0.3), finTip = colors.fin.clone().lerp(new C('#fff6e0'), 0.2);
  // 지느러미
  const fins = [];
  for (const side of [-1, 1]) {
    if (s.fin === 'tip') {
      const x0 = XT - (XT - XM) * s.finLen, o = [];
      const span = half * 1.9 * (0.7 + s.finLen);
      o.push(new V(XT + 0.005, 0, side * 0.004), new V((x0 + XT) / 2 + 0.03, 0, side * span), new V(x0, 0, side * rad((x0 - XH) / (XT - XH)) * w * 0.9));
      fins.push(sheet(new V((x0 + XT) / 2, 0, side * half * 0.45), o, finC, finTip));
    } else if (s.fin === 'skirt') {
      const o = [];
      for (let i = 0; i <= 14; i++) { const x = XM + 0.02 + (XT - XM - 0.03) * (i / 14); o.push(new V(x, 0, side * (rad((x - XH) / (XT - XH)) * w * 0.98 + 0.05 * Math.sin(Math.PI * (i / 14)) ** 0.5 + 0.006))); }
      for (let i = 14; i >= 0; i--) { const x = XM + 0.02 + (XT - XM - 0.03) * (i / 14); o.push(new V(x, 0, side * rad((x - XH) / (XT - XH)) * w * 0.82)); }
      fins.push(sheet(new V((XM + XT) / 2, 0, side * half * 0.95 * w), o, finC, finTip));
    } else {
      const c = new V(XM + (XT - XM) * 0.55, 0.01, side * (half * w + 0.06)), o = [];
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; o.push(c.clone().add(new V(Math.cos(a) * 0.07, Math.sin(a) * 0.012, Math.sin(a) * 0.055 * side))); }
      fins.push(sheet(c.clone().add(new V(0, 0, -side * 0.03)), o, finC, finTip));
    }
  }
  add.part('fins', mergeAll(fins), { wiggle: { axis: 'x', amp: 0.12, speed: 4 } });
  // 팔 여덟 + 촉완 둘 (팔 뿌리에서 -X 로, 끝이 살짝 말림)
  const arms = [], armC = colors.base.clone().lerp(colors.belly, 0.25);
  const base = rad(0) * 0.85;
  const armLine = (angle, len, r0, r1, club = false) => {
    const pts = [], dir = new V(0, Math.cos(angle), Math.sin(angle) * w);
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pts.push(new V(XH + 0.01 - len * t, 0, 0).addScaledVector(dir, base * (1 - 0.35 * t) + len * 0.12 * Math.sin(t * Math.PI * 0.7) + len * 0.05 * t * t));
    }
    arms.push(tube(pts, r0, r1, (k, c) => c.copy(armC).lerp(colors.belly, k * 0.4), 5));
    if (club) arms.push(blob(pts[pts.length - 1].clone().add(new V(-0.012, 0, 0)), 0.03, r0 * 1.3, r0 * 1.3, armC));
  };
  for (let i = 0; i < 8; i++) armLine(((i + 0.5) / 8) * Math.PI * 2, s.armLen, half * 0.22, 0.003);
  for (const side of [-1, 1]) armLine(Math.PI + side * 0.5, s.armLen + s.tentacle, half * 0.12, 0.003, true);
  add.tail(mergeAll(arms), new V(XH, 0, 0), { axis: 'y', amp: 0.12, speed: 2.4 });
  // 큰 눈: 머리 양옆
  for (const side of [-1, 1]) {
    const x = (XH + XM) / 2, r = rad((x - XH) / (XT - XH));
    eyes.push({ p: new V(x, r * 0.15, side * r * w * 0.95), n: new V(-0.15, 0.15, side).normalize(), r: clamp(r * 0.5, 0.018, 0.06), side });
  }
}

// ---------- 문어 ----------
function buildOctopus(s, colors, add, wiggle, eyes) {
  // 외투막(둥근 머리처럼 보이는 몸) x 0.5 ~ 0.04, 머리(눈) 0.04 ~ -0.08, 팔 -0.08 → -X
  const M = s.mantle, XT = 0.5, XM = 0.06, XH = -0.08;
  const xAt = (u) => XH + (XT - XH) * u;
  const rad = (u) => {
    const x = xAt(u);
    if (x >= XM) { const k = (x - XM) / (XT - XM); return M * 0.5 * Math.pow(Math.max(0, Math.sin((0.3 + 0.7 * k) * Math.PI)), 0.5) * (1 - 0.15 * k) + 0.004; }
    const k = (x - XH) / (XM - XH);
    return M * 0.5 * (0.78 + 0.12 * Math.sin(k * Math.PI));
  };
  const tint = (u, c, sn, out) => {
    shell(colors, c, out);
    if (s.pattern === 'mottle' && Math.sin(u * 23 + sn * 4) * Math.sin(c * 6 + u * 13) + 0.4 * Math.sin(u * 47 + c * 15) > 0.4) out.lerp(colors.dark, 0.3);
    return out;
  };
  const ring = (u) => { const r = rad(u); return { x: xAt(u), y: 0, ry: r, rz: r }; };
  add.body(revolve(32, 22, ring, tint));
  // 팔 뿌리를 감싸는 살막은 팔과 함께 움직인다. 고정된 몸통 쪽으로 충분히 겹쳐
  // 팔이 흔들려도 접합부가 벌어지거나 서로 다른 부품처럼 보이지 않게 한다.
  const rootRadius = rad(0);
  const crown = revolve(16, 24, (u) => {
    const radius = rootRadius * (0.08 + 0.92 * Math.sin(u * Math.PI / 2));
    return { x: XH - 0.10 + u * 0.18, y: 0, ry: radius, rz: radius };
  }, tint);
  const arms = [], armC = colors.base.clone().lerp(colors.back, 0.1), under = colors.belly.clone().lerp(new C('#ffd8d0'), 0.2);
  const r0 = s.thin ? 0.024 : 0.036, base = rad(0) * 0.65;
  for (let i = 0; i < 8; i++) {
    const angle = ((i + 0.5) / 8) * Math.PI * 2, dir = new V(0, Math.cos(angle), Math.sin(angle));
    const len = s.armLen * (0.86 + 0.14 * Math.sin(i * 2.3)), pts = [];
    const swirl = (i % 2 ? 1 : -1) * (0.6 + 0.3 * Math.cos(i));
    for (let k = 0; k <= 16; k++) {
      const t = k / 16, curl = Math.max(0, t - 0.65) / 0.35;
      const p = new V(XH + 0.04 - len * 0.82 * t + len * 0.1 * curl * curl, 0, 0)
        .addScaledVector(dir, base + len * 0.16 * Math.sin(t * Math.PI * 0.8) + len * 0.06 * Math.sin(curl * Math.PI) * swirl);
      p.add(new V(0, 0, 0).addScaledVector(new V(0, -dir.z, dir.y), len * 0.07 * Math.sin(curl * Math.PI * 1.2) * swirl));
      pts.push(p);
    }
    arms.push(tube(pts, r0, 0.003, (k, c) => c.copy(armC).lerp(under, 0.25 + 0.35 * k), 6));
    // 빨판 (팔 안쪽으로 작은 밝은 점)
    for (let k = 3; k < 13; k += 2) {
      const at = pts[k].clone().addScaledVector(dir, -r0 * (1 - k / 16) * 0.95);
      arms.push(blob(at, r0 * (1 - k / 18) * 0.5, r0 * (1 - k / 18) * 0.5, r0 * (1 - k / 18) * 0.5, under, undefined, BEAD));
    }
  }
  // 주꾸미: 팔 사이 금빛 동그라미 (양옆)
  const extras = [];
  if (s.ocelli) for (const side of [-1, 1]) {
    extras.push(blob(new V(XH - 0.01, -0.01, side * (base + 0.012)), 0.03, 0.03, 0.006, new C('#e8c04a')));
    extras.push(blob(new V(XH - 0.01, -0.01, side * (base + 0.016)), 0.016, 0.016, 0.004, new C('#3a2a1a')));
  }
  if (extras.length) add.part('details', mergeAll(extras));
  add.tail(mergeAll(arms), new V(XH, 0, 0), { axis: 'y', amp: 0.1, speed: 1.8 }, crown);
  for (const side of [-1, 1]) {
    const x = (XH + XM) / 2 + 0.01, r = rad((x - XH) / (XT - XH));
    add.extra(blob(new V(x, r * 0.35, side * r * 0.82), r * 0.36, r * 0.3, r * 0.28, colors.base.clone().lerp(colors.belly, 0.3)));
    eyes.push({ p: new V(x, r * 0.42, side * (r * 0.82 + r * 0.22)), n: new V(0, 0.35, side).normalize(), r: clamp(r * 0.32, 0.018, 0.05), side });
  }
}

const BUILDERS = { shrimp: buildShrimp, crab: buildCrab, squid: buildSquid, octopus: buildOctopus };

/**
 * 수산생물 한 마리 (물고기 아님). group 에 'body' · 부위 · 'eye' 를 붙이고 { tail, wiggle, eyes } 를 돌려준다.
 * colors 는 caughtFishMesh 가 fishArt 로 만든 색 (base · back · belly · fin · dark · pc · white).
 */
export function buildCreatureParts(shape, s, colors, group, { bodyMat, finMat, beadMat, glintMat, beadGeo, glintGeo }) {
  const wiggle = [], eyes = [], extra = [];
  let tail = null;
  const add = {
    body: (geo) => group.add(mesh('body', geo, bodyMat)),
    extra: (geo) => extra.push(geo),
    part: (name, geo, opts = {}) => {
      const m = mesh(name, geo, finMat);
      group.add(m);
      if (opts.wiggle) wiggle.push({ obj: m, ...opts.wiggle, phase: wiggle.length * 0.7 });
    },
    tail: (geo, pivotAt, sway = null, crown = null) => {
      tail = new THREE.Group();
      tail.position.copy(pivotAt);
      const m = mesh('tail', geo.translate(-pivotAt.x, -pivotAt.y, -pivotAt.z), finMat);
      tail.add(m);
      if (crown) tail.add(mesh('arm-web', crown.translate(-pivotAt.x, -pivotAt.y, -pivotAt.z), bodyMat));
      tail.userData.sway = sway;
      group.add(tail);
    },
  };
  BUILDERS[shape](s, colors, add, wiggle, eyes);
  if (extra.length) group.add(mesh('skin', mergeAll(extra), bodyMat));
  for (const e of eyes) {
    const eye = new THREE.Group();
    eye.name = 'eye';
    eye.position.copy(e.p).addScaledVector(e.n, e.bare ? 0 : -e.r * 0.36);
    eye.quaternion.setFromUnitVectors(new V(0, 0, 1), e.n);
    const bead = new THREE.Mesh(beadGeo, beadMat);
    bead.scale.set(e.r * 0.95, e.r * 1.1, e.r * (e.bare ? 0.95 : 0.62));
    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.scale.setScalar(e.r * 0.3);
    glint.position.set(e.r * 0.28 * e.side, e.r * 0.42, e.r * 0.5);
    glint.name = 'glint';
    eye.add(bead, glint);
    group.add(eye);
  }
  return { tail, wiggle, eyes };
}
