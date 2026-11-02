import * as THREE from 'three';
import { fishArt } from '../fishdex/fishArt.js';

// 낚아 올린 물고기 (필드 낚시): 줄 끝에 입이 걸려 매달린 모습. 머리 = +X 로 만들고 매달 때 세운다.
//  색은 2D 그림(fishArt.js)과 같은 규칙 — 등 = back(진함) · 옆 = base · 배 = belly(크림).
//  체형은 도감 실루엣(fishSilhouette.js)의 shape 묶음마다 높이 · 두께 · 꼬리 · 지느러미를 다르게 한다.
//  저폴리(몸 10×10 회전체 + 지느러미 몇 장)라 한 마리만 띄우는 필드 낚시에서 가볍다.

// 길이(m)는 실제 길이(cm)를 보기 좋게 줄인 값.
export const caughtFishLength = (lengthCm) => THREE.MathUtils.clamp(0.35 + (Number(lengthCm) || 20) * 0.012, 0.4, 1.4);

// 몸 길이 1 기준. h: 몸 높이 · w: 몸 두께 · tail: 꼬리 크기 · dorsal: 등지느러미 높이 · nose: 주둥이 뾰족함(0 둥금 ~ 1 뾰족)
// belly: 배 처짐 · peak: 가장 두꺼운 곳(0 꼬리 ~ 1 머리) · whiskers: 수염
const BODY = {
  stream: { h: 0.3, w: 0.2, tail: 0.17, dorsal: 0.09, nose: 0.6, belly: 0, peak: 0.6 },
  slender: { h: 0.2, w: 0.15, tail: 0.13, dorsal: 0.06, nose: 0.7, belly: 0, peak: 0.6 },
  deep: { h: 0.48, w: 0.17, tail: 0.18, dorsal: 0.13, nose: 0.4, belly: 0.1, peak: 0.55 },
  stout: { h: 0.36, w: 0.26, tail: 0.16, dorsal: 0.11, nose: 0.45, belly: 0.1, peak: 0.6 },
  grouper: { h: 0.42, w: 0.3, tail: 0.15, dorsal: 0.12, nose: 0.3, belly: 0.15, peak: 0.6 },
  tuna: { h: 0.36, w: 0.3, tail: 0.24, dorsal: 0.1, nose: 0.75, belly: 0.05, peak: 0.55 },
  round: { h: 0.56, w: 0.5, tail: 0.13, dorsal: 0.06, nose: 0.2, belly: 0.25, peak: 0.55 },
  ribbon: { h: 0.11, w: 0.05, tail: 0.05, dorsal: 0.04, nose: 0.9, belly: 0, peak: 0.7 },
  eel: { h: 0.14, w: 0.13, tail: 0.07, dorsal: 0.03, nose: 0.5, belly: 0, peak: 0.6 },
  flat: { h: 0.54, w: 0.09, tail: 0.14, dorsal: 0.05, nose: 0.25, belly: 0, peak: 0.5 },
  catfish: { h: 0.28, w: 0.28, tail: 0.14, dorsal: 0.06, nose: 0.15, belly: 0.1, peak: 0.7, whiskers: true },
  carp: { h: 0.38, w: 0.24, tail: 0.17, dorsal: 0.11, nose: 0.3, belly: 0.1, peak: 0.6, whiskers: true },
  goby: { h: 0.28, w: 0.24, tail: 0.13, dorsal: 0.09, nose: 0.1, belly: 0.15, peak: 0.7 },
};
export const CAUGHT_FISH_BODIES = Object.keys(BODY);
export const bodyOf = (shape) => BODY[shape] || BODY.stream;
const RARE = new Set(['S', 'S+']);
const PROFILE_STEPS = 10;
const RADIAL_SEGMENTS = 10;

// 꼬리(u=0)부터 주둥이(u=1)까지 몸 반지름 (0~1). 꼬리자루는 가늘게 남기고 주둥이 끝은 모은다
function profile(u, p) {
  const tailEnd = 0.16;
  if (u <= p.peak) return tailEnd + (1 - tailEnd) * Math.sin((u / p.peak) * Math.PI / 2);
  const k = (u - p.peak) / (1 - p.peak);
  return Math.max(0.02, Math.pow(Math.cos(k * Math.PI / 2), 0.35 + p.nose * 0.9));
}

// 높이에 따라 등 → 옆 → 배 색 (fishSvg 그라데이션: 0 back · .55 base · 1 belly)
function shade(y, colors, out) {
  if (y >= 0.1) return out.copy(colors.base).lerp(colors.back, Math.min(1, (y - 0.1) / 0.8));
  if (y <= -0.15) return out.copy(colors.base).lerp(colors.belly, Math.min(1, (-0.15 - y) / 0.6));
  return out.copy(colors.base);
}

function bodyGeometry(p, colors) {
  const points = [];
  for (let i = 0; i <= PROFILE_STEPS; i++) {
    const u = i / PROFILE_STEPS;
    points.push(new THREE.Vector2(0.5 * profile(u, p), u - 0.5));
  }
  const g = new THREE.LatheGeometry(points, RADIAL_SEGMENTS);
  g.rotateZ(-Math.PI / 2); // 회전축 +Y → +X (머리 = +X)
  const pos = g.attributes.position, color = new THREE.Color(), colorsAttr = [];
  for (let i = 0; i < pos.count; i++) {
    let y = pos.getY(i) * 2; // -1 ~ 1 (반지름 0.5 기준)
    const yn = y / Math.max(1e-6, profile(pos.getX(i) + 0.5, p)); // 그 자리 둘레에서의 높이 비율
    if (y < 0) y *= 1 + p.belly; // 배 처짐
    pos.setXYZ(i, pos.getX(i), (y / 2) * p.h, pos.getZ(i) * p.w);
    shade(yn, colors, color);
    colorsAttr.push(color.r, color.g, color.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colorsAttr, 3));
  g.computeVertexNormals();
  return g;
}

function flatPart(points, material) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  return new THREE.Mesh(new THREE.ShapeGeometry(shape), material);
}

// 등급 S · S+ : 몸 둘레를 맴도는 반짝이
function sparkles(p) {
  const n = 14, pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push(Math.cos(a) * 0.62, Math.sin(a * 2) * (p.h * 0.5 + 0.1), Math.sin(a) * (p.w * 0.5 + 0.18));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const m = new THREE.PointsMaterial({ color: '#fff1a0', size: 0.07, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const points = new THREE.Points(g, m);
  points.name = 'sparkle';
  return points;
}

/** 원점 = 입(줄이 걸린 곳). 몸은 그 아래로 머리를 위로 한 채 매달린다 */
export function buildCaughtFish(fish) {
  const p = bodyOf(fish?.shape);
  const art = fishArt(fish);
  const colors = { base: new THREE.Color(art.base), back: new THREE.Color(art.back), belly: new THREE.Color(art.belly) };
  const pivot = new THREE.Group();
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.15 });
  const finMat = new THREE.MeshStandardMaterial({ color: art.back, roughness: 0.7, side: THREE.DoubleSide });
  const softFinMat = new THREE.MeshStandardMaterial({ color: art.base, roughness: 0.7, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const body = new THREE.Mesh(bodyGeometry(p, colors), bodyMat);
  body.name = 'body';
  group.add(body);

  // 꼬리: 꼬리자루에서 퍼덕이도록 따로 돈다
  const tailPivot = new THREE.Group();
  tailPivot.position.x = -0.47;
  const t = p.tail;
  const tail = flatPart([[0.03, 0], [-t, t * 0.95], [-t * 0.55, 0], [-t, -t * 0.95]], finMat);
  tail.name = 'tail';
  tailPivot.add(tail);
  group.add(tailPivot);

  const top = (u) => 0.5 * profile(u, p) * p.h; // 그 자리 등 높이
  const bottom = (u) => top(u) * (1 + p.belly);
  // 등지느러미 · 배지느러미 · 뒷지느러미
  if (p.dorsal > 0) {
    const d = flatPart([[-0.2, top(0.3) - 0.02], [-0.06, top(0.45) + p.dorsal], [0.12, top(0.62) - 0.02]], finMat);
    d.name = 'dorsal';
    group.add(d);
  }
  const ventral = flatPart([[0.02, -bottom(0.52) + 0.02], [-0.06, -bottom(0.5) - p.dorsal * 0.55], [0.1, -bottom(0.6) + 0.02]], finMat);
  ventral.name = 'ventral';
  const anal = flatPart([[-0.28, -bottom(0.22) + 0.01], [-0.3, -bottom(0.2) - p.dorsal * 0.45], [-0.16, -bottom(0.32) + 0.01]], finMat);
  group.add(ventral, anal);

  // 가슴지느러미 (양옆, 아가미 뒤)
  const pectorals = [];
  for (const side of [-1, 1]) {
    const fin = flatPart([[0, 0], [-0.13, 0.03], [-0.11, -0.05]], softFinMat);
    fin.position.set(0.24, -p.h * 0.08, side * 0.5 * profile(0.74, p) * p.w * 0.95);
    fin.rotation.y = side * 0.5;
    fin.userData.side = side;
    fin.name = 'pectoral';
    pectorals.push(fin);
    group.add(fin);
  }

  // 눈: 흰자 · 눈동자 · 하이라이트
  const eyeU = 1 - Math.max(0.09, 0.12 - p.nose * 0.03);
  const eyeR = THREE.MathUtils.clamp(p.h * 0.11, 0.022, 0.05);
  const scleraGeo = new THREE.SphereGeometry(eyeR, 8, 6);
  const pupilGeo = new THREE.SphereGeometry(eyeR * 0.62, 8, 6);
  const glintGeo = new THREE.SphereGeometry(eyeR * 0.24, 6, 4);
  const scleraMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: '#241b12', roughness: 0.2 });
  const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  for (const side of [-1, 1]) {
    const z = side * 0.5 * profile(eyeU, p) * p.w * 0.92;
    const eye = new THREE.Group();
    eye.name = 'eye';
    eye.position.set(eyeU - 0.5, top(eyeU) * 0.3, z);
    eye.add(new THREE.Mesh(scleraGeo, scleraMat));
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(eyeR * 0.1, 0, side * eyeR * 0.5);
    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.position.set(eyeR * 0.3, eyeR * 0.3, side * eyeR * 0.9);
    glint.name = 'glint';
    eye.add(pupil, glint);
    group.add(eye);
  }

  if (p.whiskers) {
    const nose = 0.5, y = -top(0.95) * 0.3;
    const pts = [];
    for (const side of [-1, 1]) pts.push(nose - 0.03, y, side * 0.02, nose - 0.1, y - 0.1, side * 0.09);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const w = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: art.line }));
    w.name = 'whiskers';
    group.add(w);
  }

  const sparkle = RARE.has(fish?.grade) ? sparkles(p) : null;
  if (sparkle) group.add(sparkle);

  const length = caughtFishLength(fish?.lengthCm);
  group.scale.setScalar(length);
  group.rotation.z = Math.PI / 2;
  group.position.y = -0.5 * length;
  pivot.add(group);
  pivot.userData = { length, shape: BODY[fish?.shape] ? fish.shape : 'stream', inner: group, tail: tailPivot, pectorals, sparkle };
  return pivot;
}

/** 매달린 채 천천히 돌며 꼬리 · 가슴지느러미를 살랑살랑, 귀한 물고기는 반짝 */
export function animateCaughtFish(pivot, t) {
  const { inner, tail, pectorals, sparkle } = pivot.userData || {};
  pivot.rotation.y = Math.sin(t * 1.1) * 0.6;
  pivot.rotation.z = Math.sin(t * 2.3) * 0.06;
  if (tail) tail.rotation.y = Math.sin(t * 8) * 0.45;
  if (inner) inner.rotation.x = Math.sin(t * 8 + 0.8) * 0.08; // 몸통도 꼬리를 따라 살짝
  for (const fin of pectorals || []) fin.rotation.y = fin.userData.side * (0.5 + Math.sin(t * 11) * 0.25);
  if (sparkle) {
    sparkle.rotation.x = t * 1.4;
    sparkle.material.opacity = 0.55 + Math.abs(Math.sin(t * 5)) * 0.45;
  }
}

export function disposeCaughtFish(pivot) {
  pivot?.removeFromParent();
  const done = new Set();
  pivot?.traverse((obj) => {
    for (const item of [obj.geometry, obj.material]) if (item && !done.has(item)) { done.add(item); item.dispose(); }
  });
}
