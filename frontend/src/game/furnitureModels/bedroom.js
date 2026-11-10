// 논현 가구점 4차 [침실 · 큰 원목 가구] 모형 4종: 원목 통나무 침대 · 원목 벽 선반장 (단 0.75 · 선반 1.3 · 1.8) · 원목 앤티크 서랍장 (유리 윗면 0.82)
//  원목 라이팅 데스크 (윗면 0.62) · 넷 모두 옅은 원목 한 벌 (같은 나뭇결 무늬 · 같은 단면)
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { THREE, box, sphere, cylinder, toonMat, glass } from './kit.js';
import { QUILT_PATTERNS, drawQuiltPattern } from './quiltPatterns.js';

const dim = (c, k) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;
// 통통한 둥근 상자 (x0~x1 · y0~y1 · z0~z1 · 모서리 반지름 r)
function puff(x0, x1, y0, y1, z0, z1, r, color, parent) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(x1 - x0, y1 - y0, z1 - z0, 3, r), typeof color === 'string' ? toonMat(color) : color);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); parent.add(m); return m;
}
// 같은 재질 작은 조각 여럿을 한 메시로: [geometry, x, y, z, sx, sy, sz, rx, ry, rz]
function merged(list, mat, parent) {
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const geos = list.map(([geo, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0]) => geo.clone().applyMatrix4(m4.compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz))));
  const m = new THREE.Mesh(mergeGeometries(geos), mat); parent.add(m); return m;
}
const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
// 캔버스 무늬 (브라우저에서만 · 아니면 null)
function canvasTex(w, h, draw) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}
// 옅은 원목 결: 바탕에 길게 흐르는 결 줄 (u = 가로) · 통나무는 둘레로 감김
const woodTexCache = new Map();
function woodMat(base, line, rep = [1, 1]) {
  const key = `${base}${line}${rep}`;
  if (woodTexCache.has(key)) return woodTexCache.get(key);
  const t = canvasTex(128, 128, (x, w, h) => {
    x.fillStyle = base; x.fillRect(0, 0, w, h);
    x.strokeStyle = line; x.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const y = (i + 0.5) * (h / 9) + Math.sin(i * 2.1) * 3;
      x.globalAlpha = 0.35 + 0.25 * ((i * 7) % 3) / 2; x.lineWidth = 1.5 + (i % 3);
      x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(w * 0.3, y + 3, w * 0.6, y - 3, w, y); x.stroke();
    }
  });
  if (t) t.repeat.set(...rep);
  const m = t ? toonMat({ map: t }) : toonMat(base);
  woodTexCache.set(key, m); return m;
}
// 통나무 단면 (자른 끝): 밝은 원판 · 나이테 고리 2 (+y 를 봄)
function logEnd(r, cut, ringC, x, y, z, parent) {
  const d = new THREE.Mesh(new THREE.CircleGeometry(r, 20), toonMat(cut)); d.rotation.x = -Math.PI / 2; d.position.set(x, y, z); parent.add(d);
  const ring = new THREE.Mesh(mergeGeometries([new THREE.RingGeometry(r * 0.38, r * 0.48, 20), new THREE.RingGeometry(r * 0.72, r * 0.8, 20)]), toonMat(ringC));
  ring.rotation.x = -Math.PI / 2; ring.position.set(x, y + 0.002, z); parent.add(ring);
}

// ---------- ① 원목 통나무 침대 ----------
//  통나무 기둥 4 (머리 쪽 -z 1.0 · 발 쪽 0.75 · 둥글게 깎은 끝 + 단면) · 옆 통나무 가로대 · 머리판 통나무 3 단 · 발판 통나무 2 + 세로 살 4
//  흰 시트 매트리스 (윗면 0.45) · 앞 2/3 덮는 세이지 장미 무늬 이불 (log_bed_<무늬> 는 무늬만 바꿈) (옆으로 살짝 늘어짐) · 같은 무늬 베개 2
function roseTex(base, shade, rose, roseS, leaf) {
  return canvasTex(256, 256, (x, w) => {
    x.fillStyle = base; x.fillRect(0, 0, w, w);
    // 옅은 바탕 결 (짠 천)
    x.globalAlpha = 0.25; x.fillStyle = shade;
    for (let i = 0; i < w; i += 8) x.fillRect(0, i, w, 2);
    x.globalAlpha = 1;
    const leafAt = (px, py, a, L, W) => {
      x.save(); x.translate(px, py); x.rotate(a); x.beginPath(); x.moveTo(0, 0);
      x.quadraticCurveTo(L * 0.5, -W, L, 0); x.quadraticCurveTo(L * 0.5, W, 0, 0); x.fillStyle = leaf; x.fill(); x.restore();
    };
    // 장미: 둘레 잎 3 · 겹 꽃잎 (밝음 → 꽃 음영 가운데 소용돌이)
    const roseAt = (px, py, R) => {
      for (const a of [0.4, 2.5, 4.4]) leafAt(px + Math.cos(a) * R * 0.7, py + Math.sin(a) * R * 0.7, a, R * 1.3, R * 0.45);
      for (const [sx, sy] of [[0, 0], [w, 0], [-w, 0], [0, w], [0, -w]]) {
        x.fillStyle = rose; x.beginPath(); x.arc(px + sx, py + sy, R, 0, Math.PI * 2); x.fill();
        x.strokeStyle = roseS; x.lineWidth = R * 0.16; x.lineCap = 'round';
        x.beginPath(); x.arc(px + sx, py + sy, R * 0.62, 0.3, 4.6); x.stroke();
        x.beginPath(); x.arc(px + sx + R * 0.08, py + sy - R * 0.05, R * 0.3, 2.2, 7.2); x.stroke();
        x.fillStyle = roseS; x.beginPath(); x.arc(px + sx, py + sy, R * 0.14, 0, Math.PI * 2); x.fill();
      }
    };
    // 작은 잎 가지 (꽃 사이)
    for (const [px, py, a] of [[200, 60, 0.6], [60, 180, 3.6], [150, 230, 5.2], [230, 160, 2.2]]) for (let k = 0; k < 3; k++) leafAt(px + k * 7 * Math.cos(a), py + k * 7 * Math.sin(a), a + (k % 2 ? 0.6 : -0.6), 18, 7);
    roseAt(64, 70, 26); roseAt(190, 120, 22); roseAt(110, 200, 24); roseAt(236, 236, 16);
  });
}
// 이불 무늬: 장미 (기본) 또는 quiltPatterns.js 무늬 (stripe · pinstripe · dot · gingham · solid)
function quiltTex(pattern, base, shade, a, b, c) {
  if (QUILT_PATTERNS.includes(pattern)) return canvasTex(256, 256, (x) => drawQuiltPattern(x, pattern, base, shade, a, b));
  return roseTex(base, shade, a, b, c);
}
function logBedSageFloral(g, item, pattern = 'rose') {
  const [log, logS, grainC, cut, quilt, quiltS, rose, roseS, leaf, sheet] = item.colors || ['#e8d6b4', '#cdb48e', '#d8c29c', '#f2e4c8', '#8e9a8e', '#727e72', '#d8a890', '#b88a74', '#6e7e68', '#f6f2ea'];
  const L = woodMat(log, grainC, [1, 2]), LS = woodMat(logS, dim(grainC, 0.9), [1, 2]);
  const PX = 0.88, ZH = -1.38, ZF = 1.38, PR = 0.1;
  // 기둥 4: 통나무 · 끝을 둥글게 깎은 테 · 단면
  for (const [z, H] of [[ZH, 1.0], [ZF, 0.75]]) for (const s of [-1, 1]) {
    cylinder(PR, PR + 0.006, H - 0.035, L, s * PX, (H - 0.035) / 2, z, g, 18);
    cylinder(PR - 0.022, PR, 0.035, L, s * PX, H - 0.0175, z, g, 18);
    logEnd(PR - 0.022, cut, grainC, s * PX, H + 0.001, z, g);
  }
  // 가로 통나무 (x 방향 · z 방향)
  const logX = (y, z, r, m = L) => { const c = cylinder(r, r, 2 * PX, m, 0, y, z, g, 14); c.rotation.z = Math.PI / 2; };
  const logZ = (x, y, r) => { const c = cylinder(r, r, ZF - ZH, LS, x, y, (ZF + ZH) / 2, g, 14); c.rotation.x = Math.PI / 2; };
  for (const s of [-1, 1]) logZ(s * PX, 0.26, 0.07);
  // 머리판: 통나무 3 단 (위로 갈수록 살짝 가늘게)
  for (const [y, r] of [[0.52, 0.075], [0.67, 0.072], [0.82, 0.07]]) logX(y, ZH, r);
  // 발판: 아래 · 위 통나무 + 세로 살 4
  logX(0.3, ZF, 0.065, LS); logX(0.62, ZF, 0.07);
  const spind = new THREE.CylinderGeometry(0.042, 0.042, 1, 12);
  merged([-0.48, -0.16, 0.16, 0.48].map((x) => [spind, x, 0.46, ZF, 1, 0.32, 1]), L, g);
  // 매트리스 받침 · 흰 시트 매트리스 (윗면 0.45)
  box(1.66, 0.06, 2.62, logS, 0, 0.25, 0, g);
  puff(-0.8, 0.8, 0.27, 0.45, -1.3, 1.3, 0.06, sheet, g);
  // 이불: 앞 2/3 (z -0.42 ~ 1.34) · 옆으로 늘어져 덮음 · 머리 쪽 접힌 끝
  const tex = quiltTex(pattern, quilt, quiltS, rose, roseS, leaf);
  if (tex) tex.repeat.set(2, 2);
  const QM = tex ? toonMat({ map: tex }) : toonMat(quilt);
  puff(-0.86, 0.86, 0.33, 0.48, -0.42, 1.34, 0.07, QM, g);
  const fold = cylinder(0.05, 0.05, 1.7, QM, 0, 0.475, -0.42, g, 14); fold.rotation.z = Math.PI / 2;
  // 이불 가장자리 그늘 띠 (발 쪽 아래)
  box(1.7, 0.02, 0.02, quiltS, 0, 0.34, 1.335, g);
  // 베개 2 (같은 무늬 · 머리판에 살짝 기댐)
  for (const s of [-1, 1]) {
    const p = puff(-0.3, 0.3, -0.17, 0.17, -0.07, 0.07, 0.065, QM, g);
    p.position.set(s * 0.38, 0.6, -1.17); p.rotation.set(-0.75, s * -0.08, s * 0.04);
  }
}

// ---------- ② 원목 벽 선반장 ----------
//  뒤는 z -0.5 에 붙음 · 아래 수납장 (여닫이 2 · 손잡이) · 넓은 단 (윗면 0.75 · z -0.5 ~ 0.45)
//  위: 뒤판 (세로 널 홈) · 옆판 2 (아래가 앞으로 둥글게 나옴) · 선반 2 (윗면 1.3 · 1.8 · z -0.5 ~ 0.25) · 꼭대기 갓판 (≈2.32)
function woodWallHutch(g, item) {
  const [wood, shade, hi] = item.colors || ['#e6d2b0', '#c9b08a', '#f2e4c8'];
  const W = woodMat(wood, shade, [2, 1]), WV = woodMat(wood, shade, [1, 2]);
  const XI = 0.93, ZB = -0.5;
  // 아래 수납장: 받침 · 몸통 · 여닫이문 2 (밝은 판 · 안쪽 판 테) · 동그란 손잡이
  box(1.9, 0.08, 0.86, shade, 0, 0.04, -0.06, g);
  box(1.96, 0.62, 0.9, W, 0, 0.39, -0.05, g);
  for (const s of [-1, 1]) {
    box(0.88, 0.5, 0.02, hi, s * 0.47, 0.39, 0.405, g);
    box(0.7, 0.34, 0.012, wood, s * 0.47, 0.39, 0.418, g);
    sphere(0.028, dim(shade, 0.8), s * 0.1, 0.48, 0.432, g, 1, 1, 0.75);
  }
  box(0.02, 0.5, 0.012, shade, 0, 0.39, 0.41, g);
  // 넓은 단 (윗면 0.75): 전체 너비 · z -0.5 ~ 0.45
  box(2.0, 0.05, 0.95, W, 0, 0.725, -0.025, g);
  box(1.96, 0.012, 0.012, hi, 0, 0.744, 0.452, g);
  // 위 뒤판 · 세로 널 홈
  box(2 * XI, 1.55, 0.03, WV, 0, 0.75 + 0.775, ZB + 0.015, g);
  merged([-0.62, -0.31, 0, 0.31, 0.62].map((x) => [UNIT_BOX, x, 1.525, ZB + 0.032, 0.012, 1.5, 0.004]), toonMat(shade), g);
  // 옆판 2: 옆에서 본 모양 (z, y) — 아래 (단 위) 는 z 0.42 까지 나오고 둥글게 0.25 로 들어감
  const sh = new THREE.Shape();
  sh.moveTo(ZB, 0.75); sh.lineTo(0.42, 0.75); sh.quadraticCurveTo(0.42, 0.98, 0.26, 1.05);
  sh.lineTo(0.26, 2.26); sh.lineTo(ZB, 2.26); sh.closePath();
  const side = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false, curveSegments: 10 });
  // 모양 (z, y) → 세상 (x 두께 · y · z): y 축 둘레 -90° 돌림 (모양 x → 세상 z)
  side.rotateY(-Math.PI / 2);
  for (const s of [-1, 1]) { const m = new THREE.Mesh(side, WV); m.position.x = s > 0 ? XI + 0.05 : -XI; g.add(m); }
  // 선반 2 (윗면 1.3 · 1.8): 안쪽 너비 전체 · z -0.47 ~ 0.25 · 앞 모서리 빛
  for (const y of [1.3, 1.8]) {
    box(2 * XI, 0.04, 0.72, W, 0, y - 0.02, -0.11, g);
    box(2 * XI - 0.04, 0.01, 0.01, hi, 0, y - 0.004, 0.252, g);
  }
  // 꼭대기 갓판 · 앞 몰딩
  box(2.0, 0.05, 0.84, W, 0, 2.285, -0.08, g);
  box(1.96, 0.035, 0.05, shade, 0, 2.245, 0.31, g);
}

// ---------- ③ 원목 앤티크 서랍장 ----------
//  물결 앞면 (가운데 볼록 · 양옆 오목 · 끝 볼록) · 서랍 2 × 2 (갈색 고리 손잡이 · 열쇠 구멍) · 물결 앞치마 · 휜 다리 4
//  나무 상판 (윗면 0.80 · 앞으로 조금 나옴) · 반투명 유리판 (윗면 0.82 · 상판 전체 덮음)
const front = (x) => 0.33 + 0.045 * Math.cos((Math.PI * x) / 0.6);
const frontD = (x) => -0.045 * (Math.PI / 0.6) * Math.sin((Math.PI * x) / 0.6);
// 위에서 본 몸 모양 (x · -z): 뒤 z = zb · 앞 물결 + off · 너비 ±hx
function chestShape(hx, zb, off) {
  const s = new THREE.Shape(), N = 40;
  s.moveTo(-hx, -zb);
  for (let i = 0; i <= N; i++) { const x = -hx + (2 * hx * i) / N; s.lineTo(x, -(front(x) + off)); }
  s.lineTo(hx, -zb); s.closePath(); return s;
}
// 위에서 본 모양을 y0 ~ y1 로 세움 (모양 y = -z)
function slab(shape, y0, y1, mat, parent, bevel = 0) {
  const geo = new THREE.ExtrudeGeometry(shape, bevel ? { depth: y1 - y0 - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6 } : { depth: y1 - y0, bevelEnabled: false });
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mat); m.position.y = y0 + bevel; parent.add(m); return m;
}
function antiqueChest(g, item) {
  const [wood, shade, knob, glassC] = item.colors || ['#e2cca6', '#c4ac84', '#8a6a48', '#e6eeea'];
  const W = woodMat(wood, shade, [2, 1]), Sh = toonMat(shade), K = toonMat(knob);
  const HX = 0.88, ZB = -0.4, Y0 = 0.2, Y1 = 0.74;
  // 휜 다리 4: 무릎은 바깥으로 · 발목은 안으로 · 발끝 둥근 발
  const legs = [];
  for (const sx of [-1, 1]) for (const back of [0, 1]) {
    const x = sx * (HX - 0.06), z = back ? ZB + 0.06 : front(x) - 0.07, oz = back ? -1 : 1;
    const o = (k) => new THREE.Vector3(x + sx * k * 0.7, 0, z + oz * k * 0.7);
    const pts = [[0, Y0 + 0.02], [0.03, 0.15], [-0.005, 0.07], [0.02, 0.03]].map(([k, y]) => o(k).setY(y));
    legs.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, 0.034, 8, false));
    legs.push(new THREE.SphereGeometry(0.04, 10, 8).scale(1.1, 0.6, 1.1).translate(...o(0.022).setY(0.024).toArray()));
    legs.push(new THREE.SphereGeometry(0.045, 10, 8).translate(...o(0.012).setY(Y0 + 0.005).toArray()));
  }
  g.add(new THREE.Mesh(mergeGeometries(legs), W));
  // 앞치마: 몸 아래 물결 판 (가운데 볼록 꽃 모양 · 양옆 둥근 파임)
  const ap = new THREE.Shape();
  ap.moveTo(-HX + 0.04, Y0 + 0.01); ap.lineTo(HX - 0.04, Y0 + 0.01); ap.lineTo(HX - 0.04, 0.13);
  ap.quadraticCurveTo(0.55, 0.17, 0.2, 0.15); ap.quadraticCurveTo(0.08, 0.09, 0, 0.08);
  ap.quadraticCurveTo(-0.08, 0.09, -0.2, 0.15); ap.quadraticCurveTo(-0.55, 0.17, -HX + 0.04, 0.13); ap.closePath();
  const apron = new THREE.Mesh(new THREE.ExtrudeGeometry(ap, { depth: 0.03, bevelEnabled: false, curveSegments: 8 }), W);
  apron.position.z = 0.27; g.add(apron);
  const apS = new THREE.Mesh(new THREE.ExtrudeGeometry(ap, { depth: 0.03, bevelEnabled: false, curveSegments: 8 }), W);
  apS.scale.set(0.45, 1, 1); apS.rotation.y = Math.PI / 2;
  for (const s of [-1, 1]) { const m = apS.clone(); m.position.set(s * (HX - 0.035), 0, -0.04); g.add(m); }
  // 몸통 (물결 앞면)
  slab(chestShape(HX, ZB, 0), Y0, Y1, W, g);
  // 서랍 4: 서랍 사이 홈 (가로 물결 띠 · 가운데 세로 홈) · 위아래 테
  const band = (y, h, off, mat) => { const s = new THREE.Shape(), N = 40; for (let i = 0; i <= N; i++) { const x = -HX + 0.03 + ((2 * HX - 0.06) * i) / N; i ? s.lineTo(x, -(front(x) + off)) : s.moveTo(x, -(front(x) + off)); } for (let i = N; i >= 0; i--) { const x = -HX + 0.03 + ((2 * HX - 0.06) * i) / N; s.lineTo(x, -(front(x) - 0.02)); } slab(s, y - h / 2, y + h / 2, mat, g); };
  band(0.47, 0.018, 0.006, Sh); band(Y0 + 0.03, 0.02, 0.008, W); band(Y1 - 0.025, 0.02, 0.008, W);
  box(0.016, Y1 - Y0 - 0.06, 0.02, shade, 0, (Y0 + Y1) / 2, front(0) - 0.004, g);
  // 손잡이 (반고리 · 양끝 받침) · 열쇠 구멍
  const bail = new THREE.TorusGeometry(0.055, 0.011, 6, 14, Math.PI), post = new THREE.SphereGeometry(0.017, 8, 6), key = new THREE.CircleGeometry(0.014, 10);
  const hs = [], ks = [];
  for (const x of [-0.45, 0.45]) for (const y of [0.33, 0.6]) {
    const z = front(x) + 0.012, ry = -Math.atan(frontD(x));
    hs.push([bail, x, y + 0.012, z + 0.012, 1, 1, 1, -Math.PI * 0.3, ry, Math.PI]);
    for (const d of [-0.055, 0.055]) hs.push([post, x + d * Math.cos(ry), y + 0.012, z - d * Math.sin(ry)]);
    ks.push([key, x, y + 0.075, z - 0.002, 1, 1.4, 1, 0, ry]);
  }
  merged(hs, K, g); merged(ks, toonMat(dim(knob, 0.6)), g);
  // 상판 (윗면 0.80 · 조금 나옴) · 앞 모서리 빛 · 유리판 (윗면 0.82)
  slab(chestShape(HX + 0.06, ZB - 0.04, 0.05), Y1, 0.8, W, g, 0.012);
  slab(chestShape(HX + 0.055, ZB - 0.035, 0.045), 0.8, 0.82, glass(glassC, 0.4), g);
}

// ---------- ④ 원목 라이팅 데스크 ----------
//  상판 (윗면 0.62 · 다리 밖으로 조금 나옴) · 오른쪽 아래 서랍 1 · 왼쪽 열린 칸 (바닥판 · 칸막이) · 네모 다리 4 · 옆 가로대
function woodWritingDesk(g, item) {
  const [wood, shade] = item.colors || ['#e6d2b0', '#c9b08a'];
  const W = woodMat(wood, shade, [2, 1]), WV = woodMat(wood, shade, [1, 2]);
  const LX = 0.88, LZ = 0.38, Y1 = 0.62, YT = 0.585;
  // 다리 4 · 옆 가로대 (낮게)
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) box(0.075, YT, 0.075, WV, sx * LX, YT / 2, sz * LZ, g);
    box(0.04, 0.05, 2 * LZ, shade, sx * LX, 0.14, 0, g);
  }
  // 앞치마 띠 (뒤 · 양옆) · 상판 아래
  box(2 * LX, 0.09, 0.03, W, 0, YT - 0.045, -LZ, g);
  for (const sx of [-1, 1]) box(0.03, 0.09, 2 * LZ, W, sx * LX, YT - 0.045, 0, g);
  // 왼쪽 열린 칸: 바닥판 (y 0.43) · 앞 가는 띠
  box(1.08, 0.03, 0.74, W, -0.32 - 0.04, 0.43, 0, g);
  box(1.08, 0.02, 0.02, shade, -0.36, YT - 0.01, 0.37, g);
  // 오른쪽 서랍: 서랍 통 · 앞판 (밝은 판 · 둘레 그늘) · 손잡이
  box(0.66, 0.15, 0.74, W, 0.53, 0.5, 0, g);
  box(0.6, 0.12, 0.02, shade, 0.53, 0.5, 0.375, g);
  box(0.58, 0.1, 0.02, W, 0.53, 0.5, 0.383, g);
  sphere(0.026, dim(shade, 0.8), 0.53, 0.5, 0.405, g, 1.3, 1, 0.8);
  // 상판 (윗면 0.62) · 앞 모서리 빛
  box(1.98, Y1 - YT, 0.96, W, 0, (YT + Y1) / 2, 0, g);
  box(1.92, 0.008, 0.01, '#f2e4c8', 0, Y1 - 0.006, 0.481, g);
}

export const BEDROOM_MODELS = {
  log_bed_sage_floral: logBedSageFloral,
  // 같은 통나무 침대 · 이불 무늬만 다름 (색은 가구마다 colors)
  ...Object.fromEntries(QUILT_PATTERNS.map((p) => [`log_bed_${p}`, (g, item) => logBedSageFloral(g, item, p)])),
  wood_wall_hutch: woodWallHutch,
  antique_chest: antiqueChest,
  wood_writing_desk: woodWritingDesk,
};
