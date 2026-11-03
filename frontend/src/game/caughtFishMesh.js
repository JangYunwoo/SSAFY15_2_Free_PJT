import * as THREE from 'three';
import { fishArt, fishSvg } from '../fishdex/fishArt.js';
import { fishSideOutline } from '../fishdex/fishSilhouette.js';

// 낚아 올린 물고기 (필드 낚시): 줄 끝에 입이 걸려 매달린 모습. 머리 = +X 로 만들고 매달 때 세운다.
//  입체는 2D 도감 그림에서 만든다: 옆모습 윤곽(fishSideOutline)의 등 · 배 높이를 앞모습 너비 비율(aspect)로 부풀린 몸통.
//  그 위에 2D 옆모습 그림(fishSvg)을 옆에서 비춰 입힌다 → 도감 · 카드와 같은 무늬 · 볼터치 · 지느러미 (우리 게임 그림 결).
//  지느러미 · 꼬리는 같은 그림을 오린 얇은 판 (꼬리판은 따로 퍼덕임). 그림을 못 그리는 곳(테스트 · 오래된 브라우저)은
//  등 · 옆 · 배 색(fishArt 와 같은 값) + 단순 지느러미로 보인다.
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
const SVG_W = 120, SVG_H = 60;

/** 2D 옆모습 윤곽 → 모델 좌표 (몸 길이 1, 몸 가운데 = 0, 머리 = +X, 위 = +Y) */
function outlineFrame(shape) {
  const o = fishSideOutline(shape);
  const S = 1 / o.len, cx = (o.base + o.head) / 2;
  return { o, S, mx: (x) => (x - cx) * S, my: (y) => -(y - o.cy) * S };
}

// 옆모습 등 · 배 높이를 앞모습 너비 비율로 부풀린 몸통. UV 는 옆모습 그림 좌표 (옆에서 비춘 그림)
function bodyGeometry(shape, colors) {
  const { o, mx, my } = outlineFrame(shape);
  const pos = [], uv = [], col = [], index = [], color = new THREE.Color();
  for (const s of o.samples) {
    const yc = (s.top + s.bot) / 2, ry = ((s.bot - s.top) / 2) * CHUBBY_H, rz = ry * Math.min(1, o.aspect * CHUBBY_W);
    for (let j = 0; j <= RING; j++) {
      const a = (j / RING) * Math.PI * 2, c = Math.cos(a);
      const ySvg = yc - ry * c;
      pos.push(mx(s.x), my(ySvg), (Math.sin(a) * rz) / o.len);
      uv.push(s.x / SVG_W, 1 - ySvg / SVG_H);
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
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// 옆모습 그림을 오린 판: SVG x 구간 [x0, x1] 만 (꼬리판 · 지느러미판)
function cardGeometry(shape, x0, x1) {
  const { mx, my } = outlineFrame(shape);
  const g = new THREE.PlaneGeometry(mx(x1) - mx(x0), my(0) - my(SVG_H));
  g.translate((mx(x0) + mx(x1)) / 2, (my(0) + my(SVG_H)) / 2, 0);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, (x0 + uv.getX(i) * (x1 - x0)) / SVG_W);
  return g;
}

/** 옆모습 그림을 텍스처로 (브라우저만 · 다 그리면 onReady(texture)). 그릴 수 없으면 아무것도 안 함 */
export function loadFishSideTexture(fish, onReady) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return;
  const svg = fishSvg(fish, 'fish3d', 'side').replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_W * 4}" height="${SVG_H * 4}" `);
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = SVG_W * 4; c.height = SVG_H * 4;
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    onReady(tex);
  };
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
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

  const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0 }); // 번들거리지 않게 (말랑한 인형 느낌)
  const finMat = new THREE.MeshStandardMaterial({ color: art.back, roughness: 0.7, side: THREE.DoubleSide });
  const softFinMat = new THREE.MeshStandardMaterial({ color: art.base, roughness: 0.7, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const shape = BODY[fish?.shape] ? fish.shape : 'stream';
  const frame = outlineFrame(shape);
  const body = new THREE.Mesh(bodyGeometry(shape, colors), bodyMat);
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

  // 눈: 2D 옆모습 눈 자리에 흰자 · 눈동자 · 하이라이트 (그림의 눈과 겹쳐 튀어나온 눈)
  const [ex, ey, er] = frame.o.eyes[0];
  const eyeR = THREE.MathUtils.clamp(er * frame.S * 1.6, 0.04, 0.09); // 큰 눈 (그림의 눈보다 크게 덮어 또렷하게)
  const near = frame.o.samples.reduce((m, q) => (Math.abs(q.x - ex) < Math.abs(m.x - ex) ? q : m));
  const ry = (near.bot - near.top) / 2, k = THREE.MathUtils.clamp((ey - (near.top + near.bot) / 2) / Math.max(1e-6, ry), -0.95, 0.95);
  const eyeZ = Math.sqrt(1 - k * k) * ry * frame.o.aspect * frame.S;
  const scleraGeo = new THREE.SphereGeometry(eyeR, 8, 6);
  const pupilGeo = new THREE.SphereGeometry(eyeR * 0.7, 8, 6);
  const glintGeo = new THREE.SphereGeometry(eyeR * 0.3, 6, 4);
  const glint2Geo = new THREE.SphereGeometry(eyeR * 0.14, 6, 4);
  const scleraMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.3 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: '#241b12', roughness: 0.2 });
  const glintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.name = 'eye';
    eye.position.set(frame.mx(ex), frame.my(ey), side * Math.max(eyeZ - eyeR * 0.35, eyeR * 0.5));
    eye.add(new THREE.Mesh(scleraGeo, scleraMat));
    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(eyeR * 0.1, 0, side * eyeR * 0.5);
    const glint = new THREE.Mesh(glintGeo, glintMat);
    glint.position.set(eyeR * 0.3, eyeR * 0.3, side * eyeR * 0.9);
    glint.name = 'glint';
    const glint2 = new THREE.Mesh(glint2Geo, glintMat); // 아래쪽 작은 반짝 (만화 눈)
    glint2.position.set(-eyeR * 0.15, -eyeR * 0.3, side * eyeR * 0.95);
    eye.add(pupil, glint, glint2);
    group.add(eye);
  }

  // 2D 그림 판 (텍스처가 오면 켜고 단순 지느러미 · 꼬리는 끈다)
  const cut = frame.o.base + 3;
  const cardMat = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide, transparent: true, alphaTest: 0.45 });
  const finCard = new THREE.Mesh(cardGeometry(shape, cut, SVG_W), cardMat);
  finCard.name = 'finCard';
  const tailCard = new THREE.Mesh(cardGeometry(shape, 0, cut), cardMat);
  tailCard.name = 'tailCard';
  tailCard.position.x = -tailPivot.position.x; // 꼬리 축(tailPivot) 기준으로 되돌려 같은 자리에
  finCard.visible = tailCard.visible = false;
  group.add(finCard);
  tailPivot.add(tailCard);
  const simple = [tail, ventral, anal, group.getObjectByName('dorsal')].filter(Boolean);
  const applyTexture = (tex) => {
    if (!tex) return;
    if (pivot.userData.disposed) { tex.dispose(); return; }
    bodyMat.map = tex; bodyMat.vertexColors = false; bodyMat.needsUpdate = true;
    cardMat.map = tex; cardMat.needsUpdate = true;
    finCard.visible = tailCard.visible = true;
    for (const m of simple) m.visible = false;
    pivot.userData.texture = tex;
  };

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
  pivot.userData = { length, shape, inner: group, tail: tailPivot, pectorals, sparkle, applyTexture };
  loadFishSideTexture(fish, applyTexture);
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
  if (pivot?.userData) { pivot.userData.disposed = true; pivot.userData.texture?.dispose(); }
  const done = new Set();
  pivot?.traverse((obj) => {
    for (const item of [obj.geometry, obj.material]) if (item && !done.has(item)) { done.add(item); item.dispose(); }
  });
}
