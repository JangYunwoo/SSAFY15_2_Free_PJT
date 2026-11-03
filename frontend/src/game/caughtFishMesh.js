import * as THREE from 'three';
import { fishArt } from '../fishdex/fishArt.js';
import { basic, toonMat } from './toon.js';
import { familyOf, fishSideOutline, fishSilhouette } from '../fishdex/fishSilhouette.js';

// 낚아 올린 물고기 (필드 낚시): 줄 끝에 입이 걸려 매달린 모습. 머리 = +X 로 만들고 매달 때 세운다.
//  섬 그림체(toon.js)로 그린다: 3단 툰 재질 · 파스텔 색 · 외곽선 없음 · 콩알 눈 (주민 기본 얼굴과 같은 결).
//  몸통: 2D 도감 옆모습 윤곽(fishSideOutline)의 등 · 배 높이를 앞모습 너비 비율(aspect)로 부풀린 회전체.
//   무늬 · 아가미 · 눈두덩 · 입 · 볼은 몸 정점색으로 칠한다 (판을 따로 붙이지 않아 이음새가 없음).
//  지느러미 · 꼬리: 2D 도감 옆모습의 지느러미 경로를 그대로 두께 있는 판으로 뽑는다 → 어종마다 모양이 도감과 같고
//   뿌리는 몸 안에 묻혀 자연스럽게 이어진다. 뿌리 쪽은 진하고 끝으로 갈수록 밝으며 살(줄기) 무늬가 있다.
//  정점 몇천 개 수준이라 한 마리만 띄우는 필드 낚시에서 가볍다.

// 길이(m)는 실제 길이(cm)를 보기 좋게 줄인 값.
// 사람 비율: 섬 주민 키 1.36(월드) = 160cm → 1cm ≈ 0.0085. 작은 물고기는 손바닥(약 17cm), 큰 물고기는 사람 몸(160cm)까지
export const PERSON_HEIGHT = 1.36;
export const CM = PERSON_HEIGHT / 160;
export const caughtFishLength = (lengthCm) => THREE.MathUtils.clamp((Number(lengthCm) || 20) * CM, 17 * CM, 160 * CM);
// 귀엽게: 몸을 조금 통통하게 (높이 · 두께)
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

// 꼬리(u=0)부터 주둥이(u=1)까지 몸 반지름 (0~1) — 수염 자리 계산용
function profile(u, p) {
  const tailEnd = 0.16;
  if (u <= p.peak) return tailEnd + (1 - tailEnd) * Math.sin((u / p.peak) * Math.PI / 2);
  const k = (u - p.peak) / (1 - p.peak);
  return Math.max(0.02, Math.pow(Math.cos(k * Math.PI / 2), 0.35 + p.nose * 0.9));
}

// 높이에 따라 등 → 옆 → 배 색 (c: 1 등 꼭대기 ~ -1 배 바닥)
function shade(c, colors, out) {
  if (c >= 0.1) return out.copy(colors.base).lerp(colors.back, Math.min(1, (c - 0.1) / 0.8));
  if (c <= -0.15) return out.copy(colors.base).lerp(colors.belly, Math.min(1, (-0.15 - c) / 0.6));
  return out.copy(colors.base);
}

const STEPS = 30, RING = 20;
const smooth = (a, b, x) => { const k = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };

/** 2D 옆모습 윤곽 → 모델 좌표 (몸 길이 1, 몸 가운데 = 0, 머리 = +X, 위 = +Y) */
function outlineFrame(shape) {
  const o = fishSideOutline(shape, STEPS);
  const S = 1 / o.len, cx = (o.base + o.head) / 2;
  const mx = (x) => (x - cx) * S, my = (y) => -(y - o.cy) * S;
  // 모델 x 에서 몸 단면 (가운데 높이 yc · 반높이 ry · 반두께 rz) — 지느러미 뿌리 · 눈 자리 계산용
  const at = (x) => {
    const s = o.samples, sx = (q) => mx(q.x);
    if (x <= sx(s[0])) return section(s[0]);
    for (let i = 1; i < s.length; i++) {
      if (x <= sx(s[i])) {
        const a = section(s[i - 1]), b = section(s[i]), k = (x - sx(s[i - 1])) / Math.max(1e-6, sx(s[i]) - sx(s[i - 1]));
        return { yc: a.yc + (b.yc - a.yc) * k, ry: a.ry + (b.ry - a.ry) * k, rz: a.rz + (b.rz - a.rz) * k, u: a.u + (b.u - a.u) * k };
      }
    }
    return section(s[s.length - 1]);
  };
  function section(q) {
    const ry = ((q.bot - q.top) / 2) * CHUBBY_H * S;
    return { yc: my((q.top + q.bot) / 2), ry, rz: ry * Math.min(1, o.aspect * CHUBBY_W), u: q.u };
  }
  return { o, S, mx, my, at };
}

// ---------- 몸 무늬 (정점색) ----------
//  pattern 은 2D 도감과 같은 종류: spots 얼룩 · freckles 주근깨 · wavy 물결 · stripe 은빛 띠 · line 옆줄 · scales 비늘 · spines 가시점
function patternMix(kind, u, c, sn) {
  const w = 1 - Math.pow(Math.abs(c), 6); // 등 꼭대기 · 배 바닥은 무늬 없이 (등 · 배 색 그대로)
  if (kind === 'spots') return Math.sin(u * 26 + sn * 3) * Math.sin(c * 6 + u * 13) > 0.42 ? 0.42 * w : 0;
  if (kind === 'freckles') return Math.sin(u * 70 + c * 5) * Math.sin(c * 21 + sn * 9 + u * 7) > 0.78 ? 0.3 * w : 0;
  if (kind === 'wavy') return c > 0.2 && Math.sin(u * 46 + Math.sin(c * 10) * 2.4) > 0.45 ? 0.38 * w : 0;
  if (kind === 'line') return Math.abs(c - 0.06) < 0.05 && u > 0.08 && u < 0.76 ? 0.28 * w : 0;
  if (kind === 'scales') { const row = Math.floor(c * 7); return ((u * 34 + row * 0.5) % 1) > 0.84 && Math.abs(c) < 0.8 ? 0.14 * w : 0; }
  if (kind === 'spines') return c < 0.1 && Math.sin(u * 52) * Math.sin(c * 30 + sn * 6) > 0.8 ? 0.35 * w : 0;
  return 0;
}

function bodyGeometry(frame, colors, kind, face) {
  const { o, mx, my } = frame;
  const pos = [], col = [], index = [], color = new THREE.Color(), dark = colors.back.clone().lerp(new THREE.Color('#2e2218'), 0.35);
  const p = new THREE.Vector3();
  for (const s of o.samples) {
    const yc = (s.top + s.bot) / 2, ry = ((s.bot - s.top) / 2) * CHUBBY_H, rz = ry * Math.min(1, o.aspect * CHUBBY_W);
    for (let j = 0; j <= RING; j++) {
      const a = (j / RING) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      p.set(mx(s.x), my(yc - ry * c), (sn * rz) / o.len);
      pos.push(p.x, p.y, p.z);
      shade(c, colors, color);
      // 무늬
      const pm = patternMix(kind, s.u, c, sn);
      if (pm) color.lerp(kind === 'stripe' ? colors.belly : dark, pm);
      if (kind === 'stripe' && Math.abs(c - 0.02) < 0.1 && s.u > 0.06 && s.u < 0.78) color.lerp(colors.belly, 0.5);
      // 아가미 뚜껑 선: 눈 뒤로 살짝 휜 띠, 그 앞(뺨)은 조금 밝게
      const gu = 0.74 + 0.03 * c * c;
      if (Math.abs(s.u - gu) < 0.011 && Math.abs(c) < 0.82) color.lerp(dark, 0.32);
      else if (s.u > gu && s.u < gu + 0.08 && Math.abs(c) < 0.7) color.lerp(colors.belly, 0.12);
      // 눈두덩: 눈 둘레는 밝은 테 (콩알 눈이 몸에 박혀 보이게)
      for (const e of face.eyes) {
        const d = Math.hypot(p.x - e.x, p.y - e.y, Math.abs(p.z) - e.z);
        if (d < e.r * 1.75) color.lerp(colors.belly, 0.45 * (1 - smooth(e.r * 1.1, e.r * 1.75, d)));
      }
      // 볼: 눈 아래 앞쪽이 발그레 (정점색이라 판이 뜨지 않음)
      if (face.blush) {
        const b = face.blush, d = Math.hypot((p.x - b.x) / b.r, (p.y - b.y) / (b.r * 0.62), (Math.abs(p.z) - b.z) / b.r);
        if (d < 1) color.lerp(face.pink, 0.55 * (1 - smooth(0.45, 1, d)));
      }
      // 입: 주둥이 끝 가운데보다 조금 아래, 가는 진한 선
      if (s.u > 0.955 && Math.abs(c + face.mouthC) < 0.13 && Math.abs(sn) > 0.25) color.lerp(dark, 0.6);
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

// ---------- 지느러미: 2D 경로(M L C Q Z, 절대 좌표) → 두께 있는 판 ----------
function pathShapes(d, mx, my) {
  const tokens = String(d).match(/[MLCQZ]|-?\d*\.?\d+(?:e[-+]?\d+)?/gi) || [];
  const shapes = [];
  let shape = null, i = 0, cmd = null;
  const num = () => Number(tokens[i++]);
  const P = () => { const x = num(), y = num(); return [mx(x), my(y)]; };
  while (i < tokens.length) {
    if (/[MLCQZ]/i.test(tokens[i])) cmd = tokens[i++].toUpperCase();
    if (cmd === 'M') { shape = new THREE.Shape(); shapes.push(shape); shape.moveTo(...P()); cmd = 'L'; }
    else if (cmd === 'L') shape.lineTo(...P());
    else if (cmd === 'C') { const a = P(), b = P(), c = P(); shape.bezierCurveTo(...a, ...b, ...c); }
    else if (cmd === 'Q') { const a = P(), b = P(); shape.quadraticCurveTo(...a, ...b); }
    else if (cmd === 'Z') { shape?.closePath(); cmd = null; }
    else i++;
  }
  return shapes;
}

// 지느러미 정점색: 뿌리(몸에 붙은 쪽) 진하게 → 끝 밝게, 그 위에 살(줄기) 무늬
function finColors(g, frame, colors, tail) {
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
  const root = colors.back, tip = colors.fin, ray = colors.back.clone().lerp(new THREE.Color('#2e2218'), 0.25);
  let size = 0;
  const dist = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), s = frame.at(x);
    const d = tail ? Math.max(0, frame.tailX - x) : Math.max(0, Math.abs(y - s.yc) - s.ry * 0.85);
    dist.push(d); size = Math.max(size, d);
  }
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), k = smooth(0, 1, dist[i] / Math.max(1e-6, size));
    c.copy(root).lerp(tip, 0.25 + k * 0.75);
    const stripe = tail ? Math.cos(Math.atan2(y - frame.tailY, frame.tailX - x) * 14) : Math.cos(x * 150);
    if (stripe > 0.55) c.lerp(ray, 0.28 * k);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function finMesh(d, frame, colors, material, { thick = 0.014, tail = false } = {}) {
  const shapes = pathShapes(d, frame.mx, frame.my);
  if (!shapes.length) return null;
  const curves = shapes.reduce((n, sh) => n + sh.curves.length, 0); // 띠 지느러미(장어 · 넙치)는 곡선이 많아 덜 잘게
  const g = new THREE.ExtrudeGeometry(shapes, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.6, bevelSize: thick * 0.5, bevelSegments: 1, curveSegments: curves > 20 ? 1 : curves > 12 ? 2 : 5 });
  g.deleteAttribute('uv');
  g.translate(0, 0, -thick / 2);
  finColors(g, frame, colors, tail);
  g.computeVertexNormals();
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
  const colors = { base: new THREE.Color(art.base), back: new THREE.Color(art.back), belly: new THREE.Color(art.belly), fin: new THREE.Color(art.fin) };
  const pivot = new THREE.Group();
  const group = new THREE.Group();
  const shape = BODY[fish?.shape] ? fish.shape : 'stream';
  const fam = familyOf(shape);
  const sil = fishSilhouette(shape);
  const frame = outlineFrame(shape);
  const { mx, my, at } = frame;

  // 얼굴 자리 (2D 옆모습의 눈 · 볼 자리를 몸 겉면으로)
  const surfaceZ = (x, y) => { const s = at(x); const k = THREE.MathUtils.clamp((y - s.yc) / Math.max(1e-6, s.ry), -0.97, 0.97); return Math.sqrt(1 - k * k) * s.rz; };
  const eyes = sil.eyes.slice(0, fam.eyes === 'flat' ? 2 : 1).map(([x, y, r]) => {
    const ex = mx(x), ey = my(y);
    return { x: ex, y: ey, z: surfaceZ(ex, ey), r: THREE.MathUtils.clamp(r * frame.S * 0.78, 0.024, 0.05) };
  });
  const blush = sil.blush[0] ? (() => { const [x, y, r] = sil.blush[0]; const bx = mx(x), by = my(y); return { x: bx, y: by, z: surfaceZ(bx, by), r: r * frame.S * 1.25 }; })() : null;
  const face = { eyes, blush, pink: new THREE.Color('#ff8fa3'), mouthC: fam.mouth > 0.5 ? 0.12 : 0.06 };

  // 섬 재질 (3단 툰 · 지평선 휨 · 낮/노을 색 보정). 이 물고기만 쓰는 재질이라 dispose 해도 다른 것에 영향 없음
  const bodyMat = toonMat({ vertexColors: true });
  const finMat = toonMat({ vertexColors: true, side: THREE.DoubleSide });
  const body = new THREE.Mesh(bodyGeometry(frame, colors, fam.pattern, face), bodyMat);
  body.name = 'body';
  group.add(body);

  // 꼬리: 꼬리자루(2D 꼬리 경로 시작점)에서 살랑이도록 따로 돈다
  frame.tailX = mx(frame.o.base + 2);
  frame.tailY = at(frame.tailX).yc;
  const tailPivot = new THREE.Group();
  tailPivot.position.set(frame.tailX, frame.tailY, 0);
  const tail = finMesh(sil.tail, frame, colors, finMat, { thick: 0.016, tail: true });
  tail.geometry.translate(-frame.tailX, -frame.tailY, 0);
  tail.name = 'tail';
  tailPivot.add(tail);
  group.add(tailPivot);

  // 등 · 배 · 뒷지느러미 (도감 경로 그대로). 뿌리는 몸 안으로 묻힌다
  for (const d of [...sil.fins, ...sil.anal]) {
    const fin = finMesh(d, frame, colors, finMat);
    if (!fin) continue;
    fin.geometry.computeBoundingBox();
    const bb = fin.geometry.boundingBox, cx = (bb.min.x + bb.max.x) / 2, cy = (bb.min.y + bb.max.y) / 2;
    fin.name = cy > at(cx).yc ? 'dorsal' : 'ventral';
    group.add(fin);
  }

  // 가슴지느러미 (양옆 아가미 뒤): 도감 가슴지느러미 모양을 몸 겉면에 붙이고 뒤쪽 끝을 바깥으로 벌린다
  const pecShapes = pathShapes(sil.pectoral, mx, my);
  const pectorals = [];
  if (pecShapes.length) {
    const start = pecShapes[0].getPoint(0);
    const g = new THREE.ExtrudeGeometry(pecShapes, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 1, curveSegments: 5 });
    g.deleteAttribute('uv');
    g.translate(-start.x, -start.y, -0.004);
    const pc = new Float32Array(g.attributes.position.count * 3), c = new THREE.Color();
    let far = 0;
    for (let i = 0; i < g.attributes.position.count; i++) far = Math.max(far, Math.hypot(g.attributes.position.getX(i), g.attributes.position.getY(i)));
    for (let i = 0; i < g.attributes.position.count; i++) {
      const x = g.attributes.position.getX(i), y = g.attributes.position.getY(i), k = Math.hypot(x, y) / Math.max(1e-6, far);
      c.copy(colors.back).lerp(colors.fin, 0.3 + k * 0.7);
      if (Math.cos(Math.atan2(y, -x) * 12) > 0.6) c.lerp(colors.back, 0.22 * k);
      pc.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    g.computeVertexNormals();
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(g, finMat);
      fin.position.set(start.x, start.y, side * surfaceZ(start.x, start.y) * 0.96);
      if (side < 0) fin.scale.z = -1;
      fin.rotation.y = side * 0.5;
      fin.userData.side = side;
      fin.name = 'pectoral';
      pectorals.push(fin);
      group.add(fin);
    }
  }

  // 콩알 눈: 몸 겉면에 반쯤 박힌 까만 알 + 반사광 하나 (둘레의 밝은 눈두덩은 몸 정점색)
  const beadMat = toonMat({ color: '#1f2226' });
  const glintMat = basic({ color: '#ffffff' });
  for (const e of eyes) {
    const beadGeo = new THREE.SphereGeometry(e.r, 12, 9);
    const glintGeo = new THREE.SphereGeometry(e.r * 0.3, 6, 4);
    for (const side of [-1, 1]) {
      const eye = new THREE.Group();
      eye.name = 'eye';
      const n = new THREE.Vector3(0, (e.y - at(e.x).yc) / Math.max(1e-6, at(e.x).ry) * 0.6, side).normalize(); // 겉면 쪽
      eye.position.set(e.x, e.y, side * e.z).addScaledVector(n, -e.r * 0.3);
      eye.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, side), n);
      const bead = new THREE.Mesh(beadGeo, beadMat);
      bead.scale.set(0.88, 1.12, 0.62); // 세로로 살짝 긴 콩알 · 납작하게 박힘
      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.position.set(e.r * 0.28, e.r * 0.4, side * e.r * 0.42);
      glint.name = 'glint';
      eye.add(bead, glint);
      group.add(eye);
    }
  }

  if (p.whiskers) {
    const nose = 0.5, y = -0.5 * profile(0.95, p) * p.h * 0.3;
    const whiskerMat = toonMat({ color: art.back });
    const whiskers = new THREE.Group();
    whiskers.name = 'whiskers';
    for (const side of [-1, 1]) {
      const from = new THREE.Vector3(nose - 0.03, y, side * 0.02), to = new THREE.Vector3(nose - 0.1, y - 0.1, side * 0.09);
      const w = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.009, from.distanceTo(to), 5), whiskerMat);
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
