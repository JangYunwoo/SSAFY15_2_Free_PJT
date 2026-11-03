import * as THREE from 'three';
import { fishArt } from '../fishdex/fishArt.js';
import { basic, toonMat } from './toon.js';
import { fishSideOutline } from '../fishdex/fishSilhouette.js';

// 낚아 올린 물고기 (필드 낚시): 줄 끝에 입이 걸려 매달린 모습. 머리 = +X 로 만들고 매달 때 세운다.
//  섬 그림체(toon.js)로 그린다: 3단 툰 재질 · 파스텔 색 · 외곽선 없음 · 콩알 눈 + 발그레 볼 (주민 기본 얼굴과 같은 결).
//  입체는 2D 도감 옆모습 윤곽(fishSideOutline)의 등 · 배 높이를 앞모습 너비 비율(aspect)로 부풀린 몸통.
//  등 · 옆 · 배 색은 fishArt 와 같은 값 (정점색), 지느러미 · 꼬리는 살짝 두께가 있는 둥근 판 (꼬리판은 따로 살랑).
//  저폴리(몸 16×12 + 판 몇 장)라 한 마리만 띄우는 필드 낚시에서 가볍다.

// 길이(m)는 실제 길이(cm)를 보기 좋게 줄인 값.
// 사람 비율: 섬 주민 키 1.36(월드) = 160cm → 1cm ≈ 0.0085. 작은 물고기는 손바닥(약 17cm), 큰 물고기는 사람 몸(160cm)까지
export const PERSON_HEIGHT = 1.36;
export const CM = PERSON_HEIGHT / 160;
export const caughtFishLength = (lengthCm) => THREE.MathUtils.clamp((Number(lengthCm) || 20) * CM, 17 * CM, 160 * CM);
// 귀엽게: 몸을 조금 통통하게 (높이 · 두께), 눈은 크게
const CHUBBY_H = 1.12, CHUBBY_W = 1.15;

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
  shark: { h: 0.3, w: 0.26, tail: 0.24, dorsal: 0.17, nose: 0.85, belly: 0.05, peak: 0.55 },
  goby: { h: 0.28, w: 0.24, tail: 0.13, dorsal: 0.09, nose: 0.1, belly: 0.15, peak: 0.7 },
};
export const CAUGHT_FISH_BODIES = Object.keys(BODY);
export const bodyOf = (shape) => BODY[shape] || BODY.stream;
const RARE = new Set(['S', 'S+']);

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

const RING = 12;

/** 2D 옆모습 윤곽 → 모델 좌표 (몸 길이 1, 몸 가운데 = 0, 머리 = +X, 위 = +Y) */
function outlineFrame(shape) {
  const o = fishSideOutline(shape);
  const S = 1 / o.len, cx = (o.base + o.head) / 2;
  return { o, S, mx: (x) => (x - cx) * S, my: (y) => -(y - o.cy) * S };
}

// 옆모습 등 · 배 높이를 앞모습 너비 비율로 부풀린 몸통 (정점색: 등 → 옆 → 배)
function bodyGeometry(shape, colors) {
  const { o, mx, my } = outlineFrame(shape);
  const pos = [], col = [], index = [], color = new THREE.Color();
  for (const s of o.samples) {
    const yc = (s.top + s.bot) / 2, ry = ((s.bot - s.top) / 2) * CHUBBY_H, rz = ry * Math.min(1, o.aspect * CHUBBY_W);
    for (let j = 0; j <= RING; j++) {
      const a = (j / RING) * Math.PI * 2, c = Math.cos(a);
      pos.push(mx(s.x), my(yc - ry * c), (Math.sin(a) * rz) / o.len);
      shade(c, colors, color);
      col.push(color.r, color.g, color.b);
    }
  }
  for (let i = 0; i < o.samples.length - 1; i++) {
    for (let j = 0; j < RING; j++) {
      const a = i * (RING + 1) + j, b = a + RING + 1;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// 지느러미 · 꼬리: 살짝 두께가 있고 모서리가 둥근 판 (섬 소품처럼 말랑한 장난감 결)
function finPart(points, material, thick = 0.018) {
  const shape = new THREE.Shape();
  shape.moveTo(...points[0]);
  for (const point of points.slice(1)) shape.lineTo(...point);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.5, bevelSize: thick * 0.45, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -thick / 2);
  return new THREE.Mesh(g, material);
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

  // 섬 재질 (3단 툰 · 지평선 휨 · 낮/노을 색 보정). 이 물고기만 쓰는 재질이라 dispose 해도 다른 것에 영향 없음
  const bodyMat = toonMat({ vertexColors: true });
  const finMat = toonMat({ color: art.fin, side: THREE.DoubleSide });
  const tailMat = toonMat({ color: art.back, side: THREE.DoubleSide });
  const shape = BODY[fish?.shape] ? fish.shape : 'stream';
  const frame = outlineFrame(shape);
  const body = new THREE.Mesh(bodyGeometry(shape, colors), bodyMat);
  body.name = 'body';
  group.add(body);

  // 꼬리: 꼬리자루에서 살랑이도록 따로 돈다
  const tailPivot = new THREE.Group();
  tailPivot.position.x = -0.47;
  const t = p.tail;
  const tail = finPart([[0.03, 0], [-t, t * 0.95], [-t * 0.55, 0], [-t, -t * 0.95]], tailMat, 0.022);
  tail.name = 'tail';
  tailPivot.add(tail);
  group.add(tailPivot);

  const top = (u) => 0.5 * profile(u, p) * p.h; // 그 자리 등 높이
  const bottom = (u) => top(u) * (1 + p.belly);
  // 등지느러미 · 배지느러미 · 뒷지느러미
  if (p.dorsal > 0) {
    const d = finPart([[-0.2, top(0.3) - 0.02], [-0.06, top(0.45) + p.dorsal], [0.12, top(0.62) - 0.02]], finMat);
    d.name = 'dorsal';
    group.add(d);
  }
  const ventral = finPart([[0.02, -bottom(0.52) + 0.02], [-0.06, -bottom(0.5) - p.dorsal * 0.55], [0.1, -bottom(0.6) + 0.02]], finMat);
  ventral.name = 'ventral';
  const anal = finPart([[-0.28, -bottom(0.22) + 0.01], [-0.3, -bottom(0.2) - p.dorsal * 0.45], [-0.16, -bottom(0.32) + 0.01]], finMat);
  group.add(ventral, anal);

  // 가슴지느러미 (양옆, 아가미 뒤)
  const pectorals = [];
  for (const side of [-1, 1]) {
    const fin = finPart([[0, 0], [-0.13, 0.03], [-0.11, -0.05]], finMat, 0.012);
    fin.position.set(0.24, -p.h * 0.08, side * 0.5 * profile(0.74, p) * p.w * 0.95);
    fin.rotation.y = side * 0.5;
    fin.userData.side = side;
    fin.name = 'pectoral';
    pectorals.push(fin);
    group.add(fin);
  }

  // 얼굴: 주민 기본 얼굴처럼 콩알 눈(반사광 하나) + 발그레 볼
  const [ex, ey, er] = frame.o.eyes[0];
  const eyeR = THREE.MathUtils.clamp(er * frame.S * 0.95, 0.028, 0.055);
  const near = frame.o.samples.reduce((m, q) => (Math.abs(q.x - ex) < Math.abs(m.x - ex) ? q : m));
  const ry = ((near.bot - near.top) / 2) * CHUBBY_H;
  const k = THREE.MathUtils.clamp((ey - (near.top + near.bot) / 2) / Math.max(1e-6, ry), -0.95, 0.95);
  const eyeZ = Math.sqrt(1 - k * k) * ry * Math.min(1, frame.o.aspect * CHUBBY_W) * frame.S;
  const beadGeo = new THREE.SphereGeometry(eyeR, 8, 6);
  const glintGeo = new THREE.SphereGeometry(eyeR * 0.32, 6, 4);
  const blushGeo = new THREE.CircleGeometry(eyeR * 1.15, 10);
  const beadMat = toonMat({ color: '#1f2226' });
  const glintMat = basic({ color: '#ffffff' });
  const blushMat = basic({ color: '#ff8fa3', transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.name = 'eye';
    eye.position.set(frame.mx(ex), frame.my(ey), side * Math.max(eyeZ - eyeR * 0.45, eyeR * 0.5));
    const bead = new THREE.Mesh(beadGeo, beadMat);
    bead.scale.set(0.9, 1.15, 0.7); // 세로로 살짝 긴 콩알
    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.position.set(eyeR * 0.3, eyeR * 0.42, side * eyeR * 0.55);
    glint.name = 'glint';
    eye.add(bead, glint);
    group.add(eye);
    const blush = new THREE.Mesh(blushGeo, blushMat);
    blush.name = 'blush';
    blush.scale.set(1, 0.6, 1);
    blush.position.set(frame.mx(ex) - eyeR * 0.6, frame.my(ey) - eyeR * 2.2, side * eyeZ * 0.94);
    blush.rotation.y = side > 0 ? 0 : Math.PI;
    group.add(blush);
  }

  if (p.whiskers) {
    const nose = 0.5, y = -top(0.95) * 0.3;
    const whiskerMat = toonMat({ color: art.back });
    const whiskers = new THREE.Group();
    whiskers.name = 'whiskers';
    for (const side of [-1, 1]) {
      const from = new THREE.Vector3(nose - 0.03, y, side * 0.02), to = new THREE.Vector3(nose - 0.1, y - 0.1, side * 0.09);
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.01, from.distanceTo(to), 5), whiskerMat);
      w.position.copy(from).add(to).multiplyScalar(0.5);
      w.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      whiskers.add(w);
    }
    group.add(whiskers);
  }

  const sparkle = RARE.has(fish?.grade) ? sparkles(p) : null;
  if (sparkle) group.add(sparkle);

  const length = caughtFishLength(fish?.lengthCm);
  group.scale.setScalar(length);
  group.rotation.z = Math.PI / 2;
  group.position.y = -0.5 * length;
  pivot.add(group);
  pivot.userData = { length, shape, inner: group, tail: tailPivot, pectorals, sparkle };
  return pivot;
}

/** 매달린 채 천천히 돌며 꼬리 · 가슴지느러미를 살랑살랑, 귀한 물고기는 반짝 */
export function animateCaughtFish(pivot, t) {
  const { inner, tail, pectorals, sparkle } = pivot.userData || {};
  pivot.rotation.y = Math.sin(t * 1.1) * 0.6;
  pivot.rotation.z = Math.sin(t * 2.3) * 0.06;
  if (tail) tail.rotation.y = Math.sin(t * 5) * 0.3; // 살랑살랑 (파닥거림은 징그러워 보여 줄임)
  if (inner) inner.rotation.x = Math.sin(t * 5 + 0.8) * 0.04; // 몸통도 꼬리를 따라 살짝
  for (const fin of pectorals || []) fin.rotation.y = fin.userData.side * (0.5 + Math.sin(t * 11) * 0.25);
  if (sparkle) {
    sparkle.rotation.x = t * 1.4;
    sparkle.material.opacity = 0.55 + Math.abs(Math.sin(t * 5)) * 0.45;
  }
}

export function disposeCaughtFish(pivot) {
  pivot?.removeFromParent();
  if (pivot?.userData) pivot.userData.disposed = true;
  const done = new Set();
  pivot?.traverse((obj) => {
    for (const item of [obj.geometry, obj.material]) if (item && !done.has(item)) { done.add(item); item.dispose(); }
  });
}
