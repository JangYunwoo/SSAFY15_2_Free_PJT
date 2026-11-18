import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ============================================================
//  차 모양 생성기 (매장 차 라인업 · carLineup.js)
//  - 모양 값(spec) 하나 → realCars 가 받는 { parts: [{ slot, geometry }], chassis } (GLB 차와 같은 꼴)
//    그래서 섬 · 차고 · 다른 주민 화면 · 옆면 꾸미기 영역이 GLB 차와 같은 길로 그린다 (파일을 받지 않아 바로 생김)
//  - 앞 +Z · 바닥 y=0 · 바퀴 제외 (템플릿 바퀴가 chassis.wheelX · wheelZ · wheelRadius 자리에 붙음)
//  - 옆모습(측면 윤곽)을 폭만큼 밀어 차체를 만든다: 바퀴 아치 · 보닛 · 트렁크 · 앞뒤 기울기 · 지붕 · 앞유리 각이 차마다 다르다
//  - 조각은 칠할 자리(slot)마다 하나로 합친다: body(차체색) · secondary(보조색) · trim(검은 부품) · glass · light-head · light-tail
//  - 크기 한도: 길이 ≤ 2.70 · 폭 ≤ 1.74 · 높이 ≤ 1.36 (충돌 크기는 차종 값 그대로)
// ============================================================

export const LOOK_MAX = Object.freeze({ length: 2.70, width: 1.74, height: 1.36 });
export const EXTRAS = Object.freeze(['wing', 'lip', 'rack', 'scoop', 'flares', 'skirts', 'bullbar', 'stripe', 'twoTone', 'fins',
  'exhaust', 'lightbar', 'spare', 'beacon', 'mirrors', 'canopy', 'bed', 'sideVents', 'hoodPins']);
export const LIGHTS = Object.freeze(['square', 'round', 'bar', 'strip', 'slit']);

const SLOT_ORDER = ['body', 'secondary', 'trim', 'glass', 'light-head', 'light-tail'];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const r3 = (v) => Math.round(v * 1000) / 1000;

/** 기본값을 채운 모양 값 (모르는 값 · 넘치는 값은 한도 안으로) */
export function normalizeSpec(spec = {}) {
  const L = clamp(spec.L ?? 2.6, 2.0, LOOK_MAX.length - 0.02);
  const W = clamp(spec.W ?? 1.6, 1.3, LOOK_MAX.width - 0.02);
  const r = clamp(spec.r ?? 0.26, 0.18, 0.34);
  const c = clamp(spec.c ?? 0.16, 0.06, r - 0.02);
  const wb = clamp(spec.wb ?? L * 0.62, L * 0.45, L - 2 * (r + 0.08));
  const wo = clamp(spec.wo ?? 0, -(L / 2 - wb / 2 - r - 0.08), L / 2 - wb / 2 - r - 0.08);
  const nose = clamp(spec.nose ?? 0.55, c + 0.16, 1.1);
  const cowl = clamp(spec.cowl ?? nose + 0.12, nose - 0.05, 1.15);
  const deck = clamp(spec.deck ?? cowl, c + 0.2, 1.2);
  const tail = clamp(spec.tail ?? deck - 0.04, c + 0.16, deck + 0.05);
  const hood = clamp(spec.hood ?? L * 0.3, 0.12, L * 0.55);
  const trunk = clamp(spec.trunk ?? L * 0.2, 0.06, L * 0.55);
  const roofMax = LOOK_MAX.height - 0.04;
  const roof = spec.roof === 0 ? 0 : clamp(spec.roof ?? 1.2, Math.max(cowl, deck) + 0.22, roofMax);
  const cabinLen = L - hood - trunk;
  const aRun = clamp(spec.aRun ?? 0.35, 0.02, cabinLen * 0.6);
  const cRun = clamp(spec.cRun ?? 0.25, 0.0, Math.max(0, cabinLen - aRun - 0.25));
  return {
    key: spec.key ?? 'car', L, W, r, c, wb, wo, nose, cowl, deck, tail, hood, trunk, roof, aRun, cRun,
    noseRake: clamp(spec.noseRake ?? 0.08, 0, 0.45), tailRake: clamp(spec.tailRake ?? 0.06, 0, 0.45),
    hoodCurve: clamp(spec.hoodCurve ?? 0.5, 0, 1), round: clamp(spec.round ?? 0.05, 0.015, Math.min(0.14, (c - 0.015) / 0.8)), // 둥글림이 바닥 밑으로 내려가지 않게
    cab: clamp(spec.cab ?? 0.86, 0.6, 0.97), pillars: clamp(spec.pillars ?? 1, 0, 2),
    grille: clamp(spec.grille ?? 1, 0, 3), lights: LIGHTS.includes(spec.lights) ? spec.lights : 'square',
    extras: (spec.extras ?? []).filter((e) => EXTRAS.includes(e)),
  };
}

// ---------- 조각 모으기 ----------
function collector() {
  const bins = Object.fromEntries(SLOT_ORDER.map((s) => [s, []]));
  const add = (slot, geo, matrix = null) => {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g === geo) g = geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((g.attributes.position.count) * 2), 2));
    g.clearGroups();
    bins[slot].push(g);
    geo.dispose?.();
  };
  const box = (slot, w, h, d, x, y, z, rotX = 0) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX), new THREE.Vector3(1, 1, 1));
    add(slot, new THREE.BoxGeometry(w, h, d), m);
  };
  // 양쪽(±x) 한 쌍
  const pair = (slot, w, h, d, x, y, z, rotX = 0) => { box(slot, w, h, d, -x, y, z, rotX); box(slot, w, h, d, x, y, z, rotX); };
  // (z0, y0) → (z1, y1) 를 잇는 막대 (기둥 · 지지대)
  const strut = (slot, x, z0, y0, z1, y1, t = 0.06, tx = t) => {
    const dz = z1 - z0, dy = y1 - y0, len = Math.hypot(dz, dy);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, (y0 + y1) / 2, (z0 + z1) / 2),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.atan2(dz, dy)), new THREE.Vector3(1, 1, 1));
    add(slot, new THREE.BoxGeometry(tx, len, t), m);
  };
  const parts = () => SLOT_ORDER.filter((s) => bins[s].length).map((slot) => {
    const geometry = mergeGeometries(bins[slot], false);
    bins[slot].forEach((g) => g.dispose());
    geometry.computeVertexNormals();
    geometry.computeBoundingBox(); geometry.computeBoundingSphere();
    geometry.userData.shared = true;
    return { slot, geometry };
  });
  return { add, box, pair, strut, parts };
}

// 옆모습 윤곽(z 가로 · y 세로)을 폭 width 로 민다 (x 가운데 0)
function extrudeSide(shape, width, bevel, curveSegments = 6) {
  const t = Math.min(bevel, width / 3);
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.01, width - 2 * t), bevelEnabled: true, bevelThickness: t, bevelSize: t * 0.8, bevelSegments: 2, curveSegments });
  g.rotateY(-Math.PI / 2); // shape x → z(앞) · 미는 방향 → -x
  g.translate((width - 2 * t) / 2, 0, 0);
  return g;
}

/** 옆 윤곽 위 높이: 앞유리 밑(zA) ~ 뒷유리 밑(zC) 사이 허리선 */
const beltAt = (s, z, zA, zC) => (zA === zC ? s.cowl : s.deck + ((z - zC) / (zA - zC)) * (s.cowl - s.deck));

/**
 * 모양 값 → { parts: [{ slot, geometry }], chassis: { look, wheelRadius, wheelX, wheelZ } }
 * (realCars readRealCar 와 같은 꼴 · geometry.userData.shared)
 */
export function buildCarShape(input) {
  const s = normalizeSpec(input), X = new Set(s.extras), out = collector();
  const zF = s.L / 2, zR = -s.L / 2, bev = s.round, bs = bev * 0.8;
  const zf = r3(s.wo + s.wb / 2), zb = r3(s.wo - s.wb / 2);
  const R = s.r + 0.05, sn = clamp((s.c - s.r) / R, -0.99, 0.99), a = Math.asin(sn), dx = R * Math.cos(a);
  const zA = zF - s.hood, zC = zR + s.trunk; // 앞유리 밑 · 뒷유리(또는 짐칸) 시작
  const fF = zF - bs, fR = zR + bs; // 모서리 둥글림만큼 안쪽 (밀면 bs 만큼 부푼다)
  const k = Math.min(0.08, (s.nose - s.c) / 3);

  // 1) 차체 옆 윤곽: 뒤 아래 → 바닥(바퀴 아치 두 개) → 앞면 → 보닛 → 허리선 → 트렁크 → 뒷면
  const body = new THREE.Shape();
  body.moveTo(fR + k, s.c);
  body.lineTo(zb - dx, s.c); body.absarc(zb, s.r, R, Math.PI - a, a, true);
  body.lineTo(zf - dx, s.c); body.absarc(zf, s.r, R, Math.PI - a, a, true);
  body.lineTo(fF - k, s.c);
  body.quadraticCurveTo(fF, s.c, fF, s.c + k);
  const noseTop = fF - s.noseRake;
  body.lineTo(noseTop, s.nose);
  const cx = noseTop + (zA - noseTop) * (0.5 - 0.42 * s.hoodCurve), cy = s.nose + (s.cowl - s.nose) * (0.5 + 0.5 * s.hoodCurve);
  body.quadraticCurveTo(cx, cy, zA, s.cowl);
  body.lineTo(zC, s.deck);
  const tailTop = fR + s.tailRake;
  body.quadraticCurveTo(tailTop + (zC - tailTop) * 0.25, s.deck, tailTop, s.tail);
  body.lineTo(fR, s.c + k);
  body.quadraticCurveTo(fR, s.c, fR + k, s.c);
  out.add('body', extrudeSide(body, s.W, bev, 8));

  const cabW = s.W * s.cab;
  const roofF = zA - s.aRun, roofB = zC + s.cRun, capT = 0.07;
  const hasRoof = s.roof > 0 && !X.has('canopy');

  // 2) 실내(유리) · 지붕 · 기둥
  if (hasRoof) {
    const gTop = s.roof - capT + 0.01;
    const yA = beltAt(s, zA, zA, zC), yC = beltAt(s, zC, zA, zC);
    const glass = new THREE.Shape();
    glass.moveTo(zC, yC - 0.06); glass.lineTo(zA, yA - 0.06); glass.lineTo(roofF, gTop); glass.lineTo(roofB, gTop); glass.closePath();
    out.add('glass', extrudeSide(glass, cabW, 0.02, 2));
    const cap = new THREE.Shape(), slopeA = s.aRun / Math.max(0.01, s.roof - yA), slopeC = s.cRun / Math.max(0.01, s.roof - yC);
    cap.moveTo(roofB - 0.02 - slopeC * 0.0, s.roof - capT);
    cap.lineTo(roofF + 0.02, s.roof - capT);
    cap.lineTo(roofF - Math.min(0.05, slopeA * capT), s.roof);
    cap.lineTo(roofB + Math.min(0.05, slopeC * capT), s.roof);
    cap.closePath();
    out.add(X.has('twoTone') ? 'secondary' : 'body', extrudeSide(cap, cabW + 0.04, 0.025, 2));
    const px = cabW / 2 + 0.003, pillar = X.has('twoTone') ? 'secondary' : 'body';
    for (const x of [-px, px]) {
      out.strut(pillar, x, zA, yA - 0.02, roofF, s.roof - capT / 2, 0.07, 0.05);
      if (s.cRun > 0.03) out.strut(pillar, x, zC, yC - 0.02, roofB, s.roof - capT / 2, 0.08, 0.05);
      else out.box(pillar, 0.05, s.roof - yC, 0.09, x, (s.roof + yC) / 2 - 0.02, roofB + 0.03);
    }
    const inner = roofF - roofB;
    for (let i = 1; i <= s.pillars; i++) {
      const z = roofB + (inner * i) / (s.pillars + 1), y0 = beltAt(s, z, zA, zC);
      out.pair(pillar, 0.05, s.roof - y0, 0.08, px, (s.roof + y0) / 2 - 0.02, z);
    }
    if (X.has('mirrors')) out.pair('body', 0.12, 0.07, 0.1, s.W / 2 + 0.02, yA + 0.08, zA - 0.08);
    if (X.has('rack')) {
      out.pair('trim', 0.05, 0.05, Math.max(0.2, inner - 0.1), cabW / 2 - 0.06, s.roof + 0.04, (roofF + roofB) / 2);
      out.box('trim', cabW - 0.14, 0.03, 0.05, 0, s.roof + 0.06, roofF - 0.08);
      out.box('trim', cabW - 0.14, 0.03, 0.05, 0, s.roof + 0.06, roofB + 0.08);
    }
    if (X.has('lightbar')) {
      out.box('trim', cabW * 0.7, 0.06, 0.08, 0, s.roof + 0.04, roofF - 0.06);
      for (const x of [-0.2, 0, 0.2]) out.box('light-head', 0.12, 0.05, 0.04, x * cabW, s.roof + 0.04, roofF - 0.01);
    }
    if (X.has('beacon')) {
      out.box('secondary', 0.36, 0.1, 0.16, 0, s.roof + 0.05, (roofF + roofB) / 2);
      out.box('light-tail', 0.3, 0.04, 0.17, 0, s.roof + 0.11, (roofF + roofB) / 2);
    }
  } else if (X.has('canopy')) {
    // 미래형 · 게임 차: 둥근 유리 덮개 (지붕 없이)
    const top = Math.max(s.roof || 0, Math.max(s.cowl, s.deck) + 0.26), mid = (zA + zC) / 2, len = Math.max(0.5, zA - zC);
    const dome = new THREE.SphereGeometry(0.5, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const base = Math.max(s.cowl, s.deck) + bs - 0.04;
    out.add('glass', dome, new THREE.Matrix4().compose(new THREE.Vector3(0, base, mid), new THREE.Quaternion(), new THREE.Vector3(cabW, (top - base) * 2, len)));
    out.box('trim', cabW * 0.92, 0.04, len * 0.92, 0, base + 0.045, mid);
  } else {
    // 오픈카: 앞유리 + 운전석 통 + 머리 받침
    const yA = beltAt(s, zA, zA, zC), wsTop = yA + 0.24;
    out.strut('glass', 0, zA, yA - 0.02, zA - 0.16, wsTop, 0.03, cabW - 0.06);
    out.strut('trim', -(cabW / 2 - 0.02), zA, yA - 0.02, zA - 0.16, wsTop, 0.04, 0.04);
    out.strut('trim', cabW / 2 - 0.02, zA, yA - 0.02, zA - 0.16, wsTop, 0.04, 0.04);
    const len = Math.max(0.4, zA - zC - 0.12), mid = (zA + zC) / 2 - 0.03, yb = beltAt(s, mid, zA, zC);
    out.box('trim', cabW - 0.08, 0.04, len, 0, yb + bs + 0.005, mid);
    out.pair('body', 0.26, 0.2, 0.08, cabW * 0.22, yb + bs + 0.12, mid - len * 0.28);
  }

  // 3) 앞 · 뒤 얼굴: 범퍼 · 그릴 · 등
  const faceZ = (zEdge, rake, yTop, y, dir) => zEdge - dir * rake * clamp((y - s.c - k) / Math.max(0.01, yTop - s.c - k), 0, 1);
  const bumperY = s.c + 0.07;
  out.box('trim', s.W - 0.06, 0.1, 0.1, 0, bumperY, faceZ(zF, s.noseRake, s.nose, bumperY, 1) + 0.0);
  out.box('trim', s.W - 0.06, 0.1, 0.1, 0, bumperY, faceZ(zR, -s.tailRake, s.tail, bumperY, 1) - 0.0);
  const headY = Math.max(bumperY + 0.1, s.nose - 0.08), tailY = Math.max(bumperY + 0.1, s.tail - 0.08);
  const hz = faceZ(zF, s.noseRake, s.nose, headY, 1) + 0.01, tz = faceZ(zR, -s.tailRake, s.tail, tailY, 1) - 0.01;
  const lx = s.W / 2 - 0.2;
  const lamp = (slot, y, z) => {
    if (s.lights === 'round') {
      for (const x of [-lx, lx]) {
        const g = new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12); g.rotateX(Math.PI / 2);
        out.add(slot, g, new THREE.Matrix4().makeTranslation(x, y, z));
      }
    } else if (s.lights === 'strip') out.box(slot, s.W - 0.24, 0.05, 0.06, 0, y + 0.02, z);
    else if (s.lights === 'bar') out.pair(slot, 0.34, 0.08, 0.06, lx - 0.04, y, z);
    else if (s.lights === 'slit') out.pair(slot, 0.3, 0.04, 0.06, lx - 0.02, y + 0.02, z);
    else out.pair(slot, 0.24, 0.12, 0.06, lx, y, z);
  };
  lamp('light-head', headY, hz);
  lamp('light-tail', tailY, tz);
  if (s.grille > 0) {
    const gy = (bumperY + headY) / 2 + 0.01, gh = clamp(headY - bumperY - 0.06, 0.05, 0.2);
    const gz = faceZ(zF, s.noseRake, s.nose, gy, 1) + 0.005;
    if (s.grille === 1) out.box('trim', s.W * 0.32, gh * 0.7, 0.05, 0, gy, gz);
    else if (s.grille === 2) out.box('trim', s.W * 0.62, gh, 0.05, 0, gy, gz);
    else out.pair('trim', 0.18, gh * 1.2, 0.05, 0.11, gy + 0.02, gz); // 두 칸 세로 그릴
  }

  // 4) 덧붙이는 부품
  const yDeck = s.deck, zWing = zR + Math.min(0.2, s.trunk * 0.5) + 0.04;
  if (X.has('wing')) {
    out.pair('trim', 0.05, 0.2, 0.06, s.W / 2 - 0.3, yDeck + 0.1, zWing);
    out.box('secondary', s.W - 0.08, 0.04, 0.24, 0, yDeck + 0.21, zWing - 0.02, -0.08);
    out.pair('secondary', 0.03, 0.12, 0.26, s.W / 2 - 0.06, yDeck + 0.2, zWing - 0.02);
  }
  if (X.has('lip')) out.box('secondary', s.W - 0.16, 0.04, 0.1, 0, s.tail + bs + 0.025, faceZ(zR, -s.tailRake, s.tail, s.tail, 1) + 0.06);
  if (X.has('scoop')) out.box('trim', 0.36, 0.08, 0.28, 0, s.cowl - (s.cowl - s.nose) * 0.25 + bs + 0.02, zA + Math.min(0.3, s.hood * 0.45), -0.05);
  if (X.has('hoodPins')) out.pair('secondary', 0.04, 0.03, 0.04, 0.3, s.nose + bs + 0.02, zF - s.noseRake - 0.12);
  if (X.has('stripe')) out.pair('secondary', 0.012, 0.06, s.L - 0.3, s.W / 2 + 0.002, s.c + (Math.min(s.nose, s.tail) - s.c) * 0.55, 0);
  if (X.has('skirts')) out.pair('secondary', 0.04, 0.07, Math.max(0.1, s.wb - 2 * R - 0.06), s.W / 2 - 0.005, s.c + 0.03, (zf + zb) / 2);
  if (X.has('sideVents')) out.pair('trim', 0.012, 0.08, 0.22, s.W / 2 + 0.002, s.c + (Math.min(s.nose, s.tail) - s.c) * 0.6, zb + R + 0.18);
  if (X.has('flares')) {
    for (const z of [zf, zb]) for (const x of [-1, 1]) {
      const t = new THREE.TorusGeometry(R + 0.015, 0.045, 4, 10, Math.PI);
      t.rotateY(-Math.PI / 2);
      out.add('trim', t, new THREE.Matrix4().makeTranslation(x * (s.W / 2 - 0.03), s.r, z));
    }
  }
  if (X.has('bullbar')) {
    const z = zF + 0.06, h = Math.max(0.2, headY - s.c);
    out.pair('trim', 0.05, h, 0.05, s.W / 2 - 0.35, s.c + h / 2, z);
    out.box('trim', s.W - 0.6, 0.05, 0.05, 0, s.c + h - 0.02, z);
    out.box('trim', s.W - 0.6, 0.05, 0.05, 0, s.c + h * 0.45, z);
  }
  if (X.has('spare')) {
    const g = new THREE.CylinderGeometry(s.r * 0.95, s.r * 0.95, 0.14, 12); g.rotateX(Math.PI / 2);
    out.add('trim', g, new THREE.Matrix4().makeTranslation(0, Math.max(s.c + s.r, (s.tail + s.c) / 2 + 0.05), zR - 0.06));
  }
  if (X.has('exhaust')) {
    for (const x of [-0.28, 0.28]) {
      const g = new THREE.CylinderGeometry(0.04, 0.04, 0.12, 8); g.rotateX(Math.PI / 2);
      out.add('trim', g, new THREE.Matrix4().makeTranslation(x, s.c + 0.05, zR - 0.02));
    }
  }
  if (X.has('fins')) out.pair('secondary', 0.04, 0.18, Math.min(0.5, s.trunk + 0.2), s.W / 2 - 0.08, s.tail + 0.06, zR + Math.min(0.5, s.trunk + 0.2) / 2 + 0.05, 0.2);
  if (X.has('bed')) {
    // 픽업 짐칸: 검은 바닥 + 양옆 · 뒤 난간
    const len = Math.max(0.2, zC - zR - 0.12), mid = (zC + zR) / 2 + 0.01;
    out.box('trim', s.W - 0.16, 0.02, len, 0, s.deck + bs + 0.012, mid);
    out.pair('body', 0.06, 0.12, len + 0.06, s.W / 2 - 0.05, s.deck + bs + 0.05, mid);
    out.box('body', s.W - 0.04, 0.12, 0.06, 0, s.deck + bs + 0.05, zR + 0.08);
  }

  const parts = out.parts();
  const bb = new THREE.Box3();
  for (const p of parts) bb.union(p.geometry.boundingBox);
  const look = { length: r3(Math.max(bb.max.z - bb.min.z, s.L)), width: r3(Math.max(bb.max.x - bb.min.x, s.W)), height: r3(Math.max(bb.max.y, s.r * 2)) };
  return { parts, chassis: { look, wheelRadius: r3(s.r), wheelX: r3(s.W / 2 - 0.17), wheelZ: [zf, zb] } };
}

/** 모양 비교용 지문 (같은 지문 = 사실상 같은 차): 큰 치수는 5cm · 비율은 0.05 단위로 */
export function shapeSignature(input) {
  const s = normalizeSpec(input), q = (v, u) => Math.round(v / u);
  return [
    q(s.L, 0.05), q(s.W, 0.05), q(s.r, 0.02), q(s.nose, 0.05), q(s.cowl, 0.05), q(s.deck, 0.05), q(s.roof, 0.05),
    q(s.hood / s.L, 0.05), q(s.trunk / s.L, 0.05), q(s.aRun, 0.05), q(s.cRun, 0.05), s.lights, s.grille, [...s.extras].sort().join('+'),
  ].join('|');
}
