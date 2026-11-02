import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { soft, toonMat, basic } from '../toon.js';
import { vcMat, treeGeometry } from '../city.js';
import { canvasTexture, FONT } from '../textures.js';
import { centerX, courseSlope } from './duckboatCourse.js';

// ============================================================
//  오리배 레이스 무대 (duckboat.js 전용) — 한강을 가로질러 건너는 레인
//   출발: 이쪽 둔치 물가 · 결승 너머: 건너편 둔치(돌 호안·모래·산책로·잔디·나무·관중) · 강물은 레인을 가로질러 옆으로 흐름
//   하늘엔 남산타워·롯데타워·강변 아파트 실루엣 (카메라를 따라오는 그림 두 겹)
//   가볍게: 같은 모양은 InstancedMesh 한 번, 조각은 정점색 한 덩어리 → vcMat
// ============================================================
const V = THREE.Vector3;
const M = (x, y, z, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V(sx, sy, sz));
// 호안 돌 색 (동글스울 한강 다리와 같은 색 · city.js)
const STONE_DK = '#e2c6a0';

// 조각 하나에 색 입히기 (color: 색 또는 (c, x, y, z) => 색)
function piece(parts, g, color, m) {
  g = g.index ? g.toNonIndexed() : g.clone();
  if (g.attributes.uv) g.deleteAttribute('uv');
  if (m) g.applyMatrix4(m);
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color(), base = typeof color === 'function' ? null : soft(color);
  for (let i = 0; i < pos.count; i++) { if (base) c.copy(base); else color(c, pos.getX(i), pos.getY(i), pos.getZ(i)); col.set([c.r, c.g, c.b], i * 3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  parts.push(g);
}
const merged = (build) => { const parts = []; build(parts); return mergeGeometries(parts); };
const SPH = new THREE.SphereGeometry(1, 14, 10);
const CYL = new THREE.CylinderGeometry(1, 1, 1, 12);
const BOX = new THREE.BoxGeometry(1, 1, 1);
const rr = (x, ...a) => (x.roundRect ? x.roundRect(...a) : x.rect(...a.slice(0, 4)));

// ---------- 레인 부표 줄: 빨강·흰 동글 부표 수백 개를 한 번에 (굽은 물길을 따라감 · centerX) ----------
export function laneBuoys(scene, L, HW) {
  const geo = merged((p) => {
    piece(p, new THREE.SphereGeometry(1, 8, 6), '#ffffff', M(0, 0, 0, 0.18, 0.15, 0.18)); // 작아서 낮은 다각형으로 충분 (220개)
  });
  const xs = [-HW, HW], n = Math.ceil(L / 2) * 2;
  const mesh = new THREE.InstancedMesh(geo, vcMat(), n);
  const red = soft('#e8413a'), white = new THREE.Color(1, 1, 1);
  let k = 0;
  for (let z = 0; z > -L; z -= 2) for (const x of xs) {
    mesh.setMatrixAt(k, M(centerX(z) + x, 0, z)); mesh.setColorAt(k, (z / 2) % 2 ? white : red); k++;
  }
  mesh.count = k;
  scene.add(mesh);
  return mesh;
}

// ---------- 둔치: 물가(z)에서 뭍 쪽(dir: +1 → +z, -1 → -z)으로 돌 호안 · 모래 · 산책로 · 잔디 (한 덩어리) ----------
export function riverBank(scene, { z, dir, w = 400, depth = 70 }) {
  const at = (d) => z + dir * d; // 물가에서 뭍으로 d 만큼
  const geo = merged((p) => {
    piece(p, BOX, STONE_DK, M(0, -0.05, at(0.7), w, 0.3, 1.4));               // 물가 돌 호안
    piece(p, BOX, '#ecd89c', M(0, -0.05, at(2.3), w, 0.4, 1.8));              // 모래
    piece(p, BOX, '#c9a26b', M(0, 0.01, at(4.5), w, 0.62, 2.6));              // 산책로
    piece(p, BOX, '#6cbb48', M(0, 0.0, at(5.8 + depth / 2), w, 0.6, depth));  // 잔디
  });
  const m = new THREE.Mesh(geo, vcMat()); m.receiveShadow = true;
  scene.add(m);
  return m;
}

// ---------- 둔치 나무: 물가와 나란한 몇 줄 · 모양별 InstancedMesh, 멀면 숨김 (cullChunks) ----------
const SHAPES = ['pine', 'ginkgo', 'maple', 'round'];
const blobGeo = (() => { const g = new THREE.CircleGeometry(1, 16); g.rotateX(-Math.PI / 2); return g; })();
export function bankTrees(scene, r, { z0, z1, x0, x1, spacing = 3.5, skip = 0.3, y = 0.3 }) {
  const shadowMat = basic({ color: '#2c4a2a', transparent: true, opacity: 0.16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const spots = { pine: [], ginkgo: [], maple: [], round: [] }, blobs = [];
  for (let z = z0; z > z1; z -= spacing * 1.6) for (let x = x0; x < x1; x += spacing) {
    if (r() < skip) continue;
    const k = r(), shape = k < 0.3 ? 'pine' : k < 0.6 ? 'ginkgo' : r() < 0.35 ? 'maple' : 'round';
    const s = 0.75 + r() * 0.3, xx = x + r() * spacing * 0.6, zz = z - r() * spacing * 0.6;
    spots[shape].push(M(xx, y, zz, s, s, s, 0, r() * Math.PI * 2));
    blobs.push(M(xx, y + 0.03, zz, 1.35 * s, 1, 1.35 * s));
  }
  const g = new THREE.Group();
  for (const shape of SHAPES) {
    if (!spots[shape].length) continue;
    const m = new THREE.InstancedMesh(treeGeometry(shape), vcMat(), spots[shape].length);
    spots[shape].forEach((mt, i) => m.setMatrixAt(i, mt));
    m.castShadow = true; m.computeBoundingSphere(); g.add(m);
  }
  if (blobs.length) { const b = new THREE.InstancedMesh(blobGeo, shadowMat, blobs.length); blobs.forEach((mt, i) => b.setMatrixAt(i, mt)); b.renderOrder = 1; b.computeBoundingSphere(); g.add(b); }
  scene.add(g);
  return [{ g, zTop: z0, zBot: z1 }];
}
// 안개(95m) 너머·카메라 뒤 마디는 숨김
export function cullChunks(chunks, camZ, ahead = 100, behind = 6) {
  for (const c of chunks) c.g.visible = c.zBot < camZ + behind && c.zTop > camZ - ahead;
}

// ---------- 하늘의 서울 실루엣: 카메라를 따라오는 그림 두 겹 ----------
function skylineTexture(layer) {
  const W = 2048, H = layer ? 128 : 192, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const rnd = (() => { let k = layer ? 71 : 29; return () => ((k = (k * 16807) % 2147483647) / 2147483647); })();
  if (layer === 0) {
    // 먼 겹: 부드러운 산줄기 + 남산(둥근 산 + 타워) + 롯데타워 (옅은 하늘빛)
    x.fillStyle = '#bcdcee';
    x.beginPath(); x.moveTo(0, H);
    for (let i = 0; i <= 64; i++) x.lineTo((i / 64) * W, H * (0.62 - 0.14 * Math.sin(i * 0.37) - 0.08 * Math.sin(i * 0.11 + 1) - 0.04 * rnd()));
    x.lineTo(W, H); x.fill();
    x.fillStyle = '#a9cfe4';
    x.beginPath(); x.ellipse(620, H, 200, H * 0.62, 0, Math.PI, 0); x.fill();
    x.fillRect(613, H * 0.12, 14, H * 0.3); x.beginPath(); x.ellipse(620, H * 0.15, 26, 11, 0, 0, Math.PI * 2); x.fill(); x.fillRect(618, 0, 4, H * 0.12);
    x.beginPath(); x.moveTo(1476, H); x.lineTo(1498, H * 0.1); x.lineTo(1506, 0); x.lineTo(1514, H * 0.1); x.lineTo(1536, H); x.fill();
  } else {
    // 가까운 겹: 강변 아파트·빌딩 (창 줄무늬) + 건너편 둔치 띠
    for (let px = 0; px < W;) {
      const w = 36 + rnd() * 60, h = H * (0.3 + rnd() * 0.5), top = H * 0.78 - h;
      x.fillStyle = ['#f3e3c8', '#f6d0bd', '#cfe3f1', '#d8ecd0', '#ead9f0', '#fbeccb'][Math.floor(rnd() * 6)];
      x.beginPath(); rr(x, px, top, w, H - top, [7, 7, 0, 0]); x.fill();
      x.fillStyle = 'rgba(120,150,185,0.28)';
      for (let wy = top + 7; wy < H * 0.74; wy += 9) x.fillRect(px + 5, wy, w - 10, 3);
      px += w + 4 + rnd() * 34;
    }
    x.fillStyle = '#8fc27a'; x.fillRect(0, H * 0.78, W, H * 0.1); // 건너편 둔치 잔디
    x.fillStyle = '#d9c9a0'; x.fillRect(0, H * 0.88, W, H * 0.12); // 강둑
  }
  const t = canvasTexture(c); t.wrapS = THREE.RepeatWrapping;
  return t;
}
export function skyline(scene) {
  return [[0, 89, 280, 16], [1, 84, 240, 8.5]].map(([k, dist, w, h]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), basic({ map: skylineTexture(k), transparent: true, alphaTest: 0.02, fog: false }));
    scene.add(m);
    return { m, dist, y: h / 2 - 0.2, par: k ? 0.25 : 0.1 };
  });
}
// 카메라 앞 dist 에 세움 (옆으로 움직이면 조금씩 밀려 가까운 겹이 더 움직임)
//  빛을 안 받는 그림이라 노을·밤엔 안개 색이 바뀐 만큼 같이 물들임 (fog0 = 낮 안개 색)
export function placeSkyline(layers, cam, fog, fog0) {
  for (const l of layers) {
    l.m.position.set(cam.position.x * (1 - l.par), l.y - 0.15, cam.position.z - l.dist);
    if (fog) l.m.material.color.setRGB(Math.min(1, fog.r / fog0.r), Math.min(1, fog.g / fog0.g), Math.min(1, fog.b / fog0.b));
  }
}

// ---------- 장애물·물살 (종류마다 정점색 한 덩어리를 같이 씀) ----------
let ITEM = null;
export function itemGeometries() {
  if (ITEM) return ITEM;
  // 부표: 빨강 공에 흰 띠, 꼭대기 노랑 깃발 (멀리서도 보이게 키 큰 깃대)
  const buoy = merged((p) => {
    piece(p, SPH, (c, x, y) => c.copy(soft(Math.abs(y - 0.25) < 0.1 ? '#ffffff' : '#ef5a3c')), M(0, 0.2, 0, 0.5, 0.48, 0.5));
    piece(p, CYL, '#ffffff', M(0, 0.62, 0, 0.12, 0.3, 0.12));
    piece(p, CYL, '#5a4a3a', M(0, 1.15, 0, 0.035, 0.8, 0.035));
    const flag = new THREE.BufferGeometry().setFromPoints([new V(0, 1.55, 0), new V(0, 1.2, 0), new V(0.45, 1.38, 0), new V(0, 1.55, 0), new V(0.45, 1.38, 0), new V(0, 1.2, 0)]);
    piece(p, flag, '#ffd23f');
    piece(p, new THREE.TorusGeometry(0.62, 0.05, 6, 24).rotateX(Math.PI / 2), '#e8f8ff', M(0, -0.08, 0)); // 물에 닿는 하얀 물결 고리
  });
  // 통나무: 둥근 원기둥 + 밝은 나이테 마구리
  const log = merged((p) => {
    const cyl = new THREE.CylinderGeometry(0.26, 0.26, 2.2, 12).rotateZ(Math.PI / 2);
    piece(p, cyl, (c, x) => c.copy(soft(Math.abs(x) > 1.08 ? '#e8c48e' : '#7a4520')));
    piece(p, SPH, '#6f4220', M(0.3, 0.2, 0.05, 0.1, 0.08, 0.1)); // 옹이
    piece(p, new THREE.TorusGeometry(0.5, 0.04, 6, 20).rotateX(Math.PI / 2), '#e8f8ff', M(0, -0.12, 0, 2.6, 1, 0.9));
  });
  // 물살: 청록 갈매기(⌃) 화살표 세 개 + 거품 띠 · 꼭짓점이 앞(-z, 배가 가는 쪽) · 맨 앞이 가장 밝음
  const boost = merged((p) => {
    for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) piece(p, BOX, i === 2 ? '#c8fff0' : '#3fe0c0', M(sx * 0.3, 0.02, -i * 0.75 + 0.15, 0.85, 0.08, 0.22, 0, -sx * 0.75));
    piece(p, new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), '#bff6ff', M(0, -0.03, -0.75, 0.75, 1, 1.6));
  });
  // 소용돌이: 납작한 짙은 물 원판 + 안쪽으로 작아지는 하얀 물결 고리 (scenery 가 빙글빙글 돌림)
  const whirl = merged((p) => {
    piece(p, new THREE.CircleGeometry(1.7, 28).rotateX(-Math.PI / 2), '#2b6f9c', M(0, -0.05, 0));
    for (let i = 0; i < 4; i++) {
      const r = 1.55 - i * 0.36;
      piece(p, new THREE.TorusGeometry(r, 0.05, 5, 22, Math.PI * 1.4).rotateX(Math.PI / 2), i % 2 ? '#bfe9ff' : '#ffffff', M(0, -0.02 - i * 0.04, 0, 1, 1, 1, 0, i * 1.3));
    }
  });
  // 물대포 상자: 떠 있는 노랑 나무 상자 + 파란 물대포 총구 + 물방울 표시
  const cannon = merged((p) => {
    piece(p, BOX, '#ffcf4a', M(0, 0.3, 0, 0.9, 0.6, 0.9));
    piece(p, BOX, '#c98f1e', M(0, 0.62, 0, 0.95, 0.06, 0.95));
    piece(p, CYL, '#3f8fe0', M(0, 0.85, -0.1, 0.16, 0.5, 0.16, Math.PI / 2.6));
    piece(p, SPH, '#9fe0ff', M(0, 1.35, 0, 0.22, 0.3, 0.22));
    piece(p, new THREE.TorusGeometry(0.75, 0.05, 6, 20).rotateX(Math.PI / 2), '#e8f8ff', M(0, -0.08, 0));
  });
  // 아이템 상자: 무지개 테두리 '?' 상자 (글자는 그림) · 가짜 상자는 '?' 가 거꾸로 + 살짝 다른 색 (눈치채면 피하기!)
  const cube = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.6, 0);
  const ring = new THREE.TorusGeometry(0.75, 0.05, 6, 20).rotateX(Math.PI / 2);
  ITEM = { buoy, log, boost, whirl, cannon, cube, ring, boostMat: toonMat({ vertexColors: true, emissive: '#2fbfa0', emissiveIntensity: 0.6 }) };
  return ITEM;
}
function boxTexture(fake) {
  const S = 128, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, S, S);
  ['#ff6b6b', '#ffd23f', '#7fd14f', '#7fc8f0', '#c39bf0'].forEach((col, i) => gr.addColorStop(i / 4, col));
  x.fillStyle = gr; x.fillRect(0, 0, S, S);
  x.fillStyle = fake ? 'rgba(255,240,220,0.85)' : 'rgba(255,255,255,0.85)'; x.beginPath(); rr(x, 12, 12, S - 24, S - 24, 18); x.fill();
  x.font = `bold 84px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillStyle = fake ? '#c06030' : '#ff8a00';
  if (fake) { x.translate(S / 2, S / 2); x.rotate(Math.PI); x.fillText('?', 0, 4); } else x.fillText('?', S / 2, S / 2 + 4);
  return canvasTexture(c);
}
let BOX_MAT = null;
export function makeItem(kind) {
  const G = itemGeometries();
  if (kind === 'box' || kind === 'fake') {
    BOX_MAT ||= { box: toonMat({ map: boxTexture(false), emissive: '#ffffff', emissiveIntensity: 0.15 }), fake: toonMat({ map: boxTexture(true) }), ring: basic({ color: '#e8f8ff' }) };
    const g = new THREE.Group();
    const m = new THREE.Mesh(G.cube, BOX_MAT[kind]); m.scale.setScalar(0.95); m.castShadow = true; g.add(m);
    const r = new THREE.Mesh(G.ring, BOX_MAT.ring); r.position.y = -0.08; g.add(r);
    g.userData.spin = m;
    return g;
  }
  const m = new THREE.Mesh(G[kind], kind === 'boost' ? G.boostMat : vcMat());
  m.castShadow = kind !== 'boost' && kind !== 'whirl'; // 소용돌이는 물에 붙은 납작한 무늬
  return m;
}

// ---------- 물살 구간: 굽은 물길을 따라 깐 띠 (u = 물길 왼쪽→오른쪽, v = 길이 방향 미터/8) ----------
//  up(거슬러 오르기): 흰 거품 화살표가 뒤(+z)로 흐름, 센 쪽일수록 진함 · 순풍: 청록 화살표가 앞으로
function currentTexture(up) {
  const W = 128, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  for (let i = 0; i < W; i++) { // 잔잔한 쪽(왼쪽 u=0) → 센 쪽(오른쪽)
    const k = i / W;
    x.fillStyle = up ? `rgba(${(200 + 55 * k) | 0},${(235 + 20 * k) | 0},255,${0.12 + 0.5 * k})` : `rgba(80,${(220 + 35 * k) | 0},200,${0.12 + 0.45 * k})`;
    x.fillRect(i, 0, 1, H);
  }
  x.strokeStyle = up ? 'rgba(255,255,255,0.95)' : 'rgba(200,255,240,0.95)'; x.lineCap = 'round'; x.lineJoin = 'round';
  for (let col = 0; col < 4; col++) for (let row = 0; row < 2; row++) {
    const cx = 16 + col * 32, cy = 32 + row * 64, w = 4 + col * 2.5, h = 9 * (up ? 1 : -1);
    x.lineWidth = 2 + col * 1.3; x.beginPath(); x.moveTo(cx - w * 1.6, cy - h); x.lineTo(cx, cy + h); x.lineTo(cx + w * 1.6, cy - h); x.stroke();
  }
  return canvasTexture(c, true);
}
function ribbon(z0, z1, x0, x1, step = 2) {
  const pos = [], uv = [], idx = [];
  const n = Math.max(1, Math.ceil(Math.abs(z0 - z1) / step));
  for (let k = 0; k <= n; k++) {
    const z = z0 + (z1 - z0) * k / n, cx = centerX(z), v = (z0 - z) / 8;
    pos.push(cx + x0, 0, z, cx + x1, 0, z); uv.push(0, v, 1, v);
    if (k) { const a = (k - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}
// 물살 구간 띠: c.side = 잔잔한 쪽 (-1 왼쪽 · +1 오른쪽) — 그림의 잔잔한 쪽(u=0)을 그쪽으로 뒤집음
export function currentZone(c, HW) {
  const tex = currentTexture(c.push > 0);
  tex.repeat.set(c.side > 0 ? -1 : 1, 1); tex.offset.x = c.side > 0 ? 1 : 0;
  const m = new THREE.Mesh(ribbon(c.z0, c.z1, -HW, HW), basic({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  m.position.y = -0.1; m.renderOrder = 1;
  return { m, tex, up: c.push > 0 };
}
// 보(작은 둑): 거슬러 오르는 구간 꼭대기에 낮은 콘크리트 턱 + 넘쳐흐르는 흰 물 (연어가 뛰어오르는 곳)
export function weir(z, HW) {
  const geo = merged((p) => {
    piece(p, BOX, '#cfc6b8', M(0, -0.05, 0, 2 * HW + 1.6, 0.3, 0.9));
    piece(p, BOX, '#ffffff', M(0, 0.0, 0.75, 2 * HW + 1.2, 0.08, 0.7));
    for (let i = 0; i < 9; i++) piece(p, SPH, '#e8f8ff', M(-HW + i * HW / 4, 0.05, 1.15, 0.45, 0.16, 0.3));
    for (const sx of [-1, 1]) piece(p, BOX, '#b8ad9c', M(sx * (HW + 1.1), 0.2, 0, 0.8, 0.8, 1.4));
  });
  const m = new THREE.Mesh(geo, vcMat());
  m.position.set(centerX(z), 0, z); m.rotation.y = -Math.atan(courseSlope(z));
  return m;
}
// 물가 표지판 (글자 그림 · 카메라를 봄)
export function signSprite(text, color = '#2f7bd8') {
  const W = 512, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.beginPath(); rr(x, 4, 4, W - 8, H - 8, 36); x.fill();
  x.fillStyle = color; x.beginPath(); rr(x, 14, 14, W - 28, H - 28, 28); x.fill();
  x.fillStyle = '#ffffff'; x.font = `44px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, W / 2, H / 2 + 2);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: canvasTexture(c), depthWrite: false }));
  s.scale.set(6, 1.5, 1);
  return s;
}

// ---------- 유람선: 흰 배 + 파란 띠 + 2층 선실 + 빨간 굴뚝 (뱃머리 +x) · 뒤쪽 물결 ----------
let SHIP = null;
export function cruiseShip(halfLength, halfWidth) {
  SHIP ||= merged((p) => {
    const Lx = halfLength * 2, Wz = halfWidth * 2;
    piece(p, BOX, '#ffffff', M(0, 0.35, 0, Lx, 0.9, Wz));
    piece(p, BOX, '#2f7bd8', M(0, 0.55, 0, Lx + 0.02, 0.18, Wz + 0.02));
    piece(p, new THREE.CylinderGeometry(halfWidth, halfWidth, 0.9, 12, 1, false, 0, Math.PI), '#ffffff', M(halfLength, 0.35, 0)); // 둥근 뱃머리
    piece(p, BOX, '#f6f3ea', M(-0.4, 1.25, 0, Lx * 0.7, 0.9, Wz * 0.8));
    piece(p, BOX, '#3a4a5a', M(-0.4, 1.35, 0, Lx * 0.7 + 0.04, 0.35, Wz * 0.8 + 0.04)); // 창문 띠
    piece(p, BOX, '#f6f3ea', M(-0.9, 2.0, 0, Lx * 0.4, 0.6, Wz * 0.7));
    piece(p, CYL, '#e8413a', M(-2.2, 2.7, 0, 0.32, 0.9, 0.32));
    piece(p, CYL, '#ffd23f', M(-2.2, 3.2, 0, 0.34, 0.12, 0.34));
    for (let i = 0; i < 6; i++) piece(p, SPH, '#ffd23f', M(-2.4 + i * 1.0, 2.38, Wz * 0.36, 0.12)); // 난간 등
  });
  const g = new THREE.Group();
  const hull = new THREE.Mesh(SHIP, vcMat()); hull.castShadow = true; g.add(hull);
  const wake = makeWake(); wake.rotation.y = -Math.PI / 2; wake.scale.set(2.2, 1, 2.4); wake.position.set(-halfLength + 1, 0, 0); wake.material.opacity = 0.8; g.add(wake);
  return g;
}

// ---------- 바나나 껍질 · 비둘기 · 구조대 보트 (작은 정점색 덩어리) ----------
let SMALL = null;
function smallGeometries() {
  SMALL ||= {
    banana: merged((p) => {
      for (let k = 0; k < 3; k++) piece(p, new THREE.TorusGeometry(0.32, 0.09, 6, 10, Math.PI * 0.8), '#ffd84a', M(0, 0.08, 0, 1, 1, 1, Math.PI / 2, k * 2.1, 0));
      piece(p, SPH, '#6b4a1e', M(0, 0.1, 0, 0.1));
    }),
    pigeon: merged((p) => {
      piece(p, SPH, '#9aa3ad', M(0, 0, 0, 0.18, 0.15, 0.24));
      piece(p, SPH, '#7f8b96', M(0, 0.12, -0.18, 0.1));
      piece(p, SPH, '#ffb347', M(0, 0.11, -0.28, 0.035));
      for (const sx of [-1, 1]) piece(p, BOX, '#b8c0c8', M(sx * 0.22, 0.04, 0, 0.3, 0.03, 0.16, 0, 0, sx * 0.3));
    }),
    rescue: merged((p) => {
      piece(p, BOX, '#ff8a2a', M(0, 0.2, 0, 1.1, 0.4, 2.0));
      piece(p, BOX, '#ffffff', M(0, 0.5, 0.2, 0.8, 0.4, 0.8));
      piece(p, CYL, '#2b2b2b', M(0, 0.25, 1.1, 0.12, 0.4, 0.12));
      piece(p, new THREE.TorusGeometry(0.25, 0.07, 6, 12), '#ff4040', M(0.6, 0.45, -0.4, 1, 1, 1, 0, Math.PI / 2, 0));
    }),
  };
  return SMALL;
}
export function bananaPeel() { const m = new THREE.Mesh(smallGeometries().banana, vcMat()); m.castShadow = true; return m; }
// 비둘기 떼 (네 마리 · 배 위를 빙글빙글 — duckboat.js 가 돌림)
export function pigeonFlock() {
  const g = new THREE.Group(), geo = smallGeometries().pigeon, mat = vcMat();
  for (let k = 0; k < 4; k++) g.add(new THREE.Mesh(geo, mat));
  g.visible = false;
  return g;
}
export function rescueBoat() { const m = new THREE.Mesh(smallGeometries().rescue, vcMat()); m.castShadow = true; m.visible = false; return m; }

// ---------- 출발·결승 풍선 아치 ----------
export function balloonArch(HW, colors, { banner = null, size = 0.42 } = {}) {
  const g = new THREE.Group(), n = Math.round(34 * 0.42 / size), span = HW + 0.8, h = 5.2;
  const rows = size < 0.3 ? [0] : [-0.18, 0.18]; // 작은 풍선은 한 줄 (개수가 너무 늘지 않게)
  const mesh = new THREE.InstancedMesh(SPH, toonMat('#ffffff'), n * rows.length);
  let k = 0;
  for (let i = 0; i < n; i++) {
    const a = (i / (n - 1)) * Math.PI, x = -span * Math.cos(a), y = h * Math.sin(a);
    for (const dz of rows) {
      const s = size * (1 + (k % 2) * 0.14);
      mesh.setMatrixAt(k, M(x, y + 0.2, dz, s, s * 1.08, s));
      mesh.setColorAt(k, soft(colors[(i + (dz > 0 ? 1 : 0)) % colors.length])); k++;
    }
  }
  mesh.castShadow = true; g.add(mesh);
  if (banner) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.5), toonMat({ map: banner, transparent: true }));
    b.position.set(0, h - 0.75, 0.5); g.add(b);
  }
  return g;
}
export function finishBanner() {
  const W = 512, H = 96, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.beginPath(); rr(x, 0, 0, W, H, 40); x.fill();
  x.fillStyle = '#7fd14f'; x.beginPath(); rr(x, 10, 10, W - 20, H - 20, 30); x.fill();
  for (let i = 0; i < 20; i++) { x.fillStyle = i % 2 ? '#2b2b2b' : '#ffffff'; x.fillRect(10 + i * ((W - 20) / 20), H - 26, (W - 20) / 20, 16); x.fillStyle = i % 2 ? '#ffffff' : '#2b2b2b'; x.fillRect(10 + i * ((W - 20) / 20), 10, (W - 20) / 20, 16); }
  x.fillStyle = '#ffffff'; x.font = `44px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 8; x.strokeStyle = '#3f8a2a'; x.strokeText('🏁 결승선', W / 2, H / 2 + 2); x.fillText('🏁 결승선', W / 2, H / 2 + 2);
  return canvasTexture(c);
}

// ---------- 깃발 줄 (삼각 깃발을 한 번에) ----------
export function bunting(points, colors) {
  const tri = new THREE.BufferGeometry().setFromPoints([new V(-0.22, 0, 0), new V(0.22, 0, 0), new V(0, -0.5, 0)]);
  tri.computeVertexNormals();
  const per = 6, mesh = new THREE.InstancedMesh(tri, toonMat({ color: '#ffffff', side: THREE.DoubleSide }), (points.length - 1) * per);
  let k = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    for (let j = 0; j < per; j++) {
      const t = (j + 0.5) / per, sag = Math.sin(t * Math.PI) * 0.6;
      const p = a.clone().lerp(b, t); p.y -= sag;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z) + Math.PI / 2;
      mesh.setMatrixAt(k, M(p.x, p.y, p.z, 1, 1, 1, 0, yaw)); mesh.setColorAt(k, soft(colors[k % colors.length])); k++;
    }
  }
  return mesh;
}

// ---------- 관중: 손 흔드는 동글 사람들 그림 (두 장을 번갈아 → 손 흔들기) ----------
function crowdTexture(up) {
  const W = 512, H = 128, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const shirts = ['#ff8fa3', '#3f7fe0', '#ffd23f', '#3fbf6a', '#f28c28', '#9b5de5', '#7fc8f0', '#e04a3a'];
  const skins = ['#f7d3b5', '#eec19a', '#d9a47a', '#f3c9a8'];
  for (let i = 0; i < 8; i++) {
    const cx = 32 + i * 64, bob = (i % 2) * 6, sh = shirts[i], up2 = up !== !!(i % 3);
    x.fillStyle = sh; x.beginPath(); rr(x, cx - 20, 64 + bob, 40, 64, 18); x.fill();
    x.strokeStyle = sh; x.lineWidth = 10; x.lineCap = 'round';
    for (const s of [-1, 1]) { x.beginPath(); x.moveTo(cx + s * 16, 78 + bob); x.lineTo(cx + s * (up2 ? 28 : 30), up2 ? 44 + bob : 104 + bob); x.stroke(); }
    x.fillStyle = skins[i % 4]; x.beginPath(); x.arc(cx, 46 + bob, 19, 0, Math.PI * 2); x.fill();
    for (const s of [-1, 1]) { x.beginPath(); x.arc(cx + s * (up2 ? 28 : 30), up2 ? 42 + bob : 106 + bob, 6, 0, Math.PI * 2); x.fill(); }
    x.fillStyle = ['#3a2a1e', '#6b4a2a', '#1e1a18', '#a86a3a'][i % 4]; x.beginPath(); x.arc(cx, 40 + bob, 19, Math.PI, 0); x.fill();
    x.fillStyle = '#2b1d14'; for (const s of [-1, 1]) { x.beginPath(); x.arc(cx + s * 7, 48 + bob, 2.6, 0, Math.PI * 2); x.fill(); }
  }
  return canvasTexture(c);
}
export function crowd(scene, spots) {
  const tex = [crowdTexture(false), crowdTexture(true)];
  const mat = toonMat({ map: tex[0], transparent: true, alphaTest: 0.3, side: THREE.DoubleSide });
  const geo = new THREE.PlaneGeometry(6, 1.5);
  const rows = spots.map(([x, z, yaw], i) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, 1.05, z); m.rotation.y = yaw; m.userData.phase = i * 1.3; scene.add(m); return m; });
  return { rows, mat, tex, f: 0 };
}
export function animateCrowd(c, t, cheer) {
  const f = Math.floor(t * (cheer ? 5 : 2.2)) % 2;
  if (f !== c.f) { c.f = f; c.mat.map = c.tex[f]; c.mat.needsUpdate = true; }
  for (const r of c.rows) r.position.y = 1.05 + Math.abs(Math.sin(t * (cheer ? 7 : 3) + r.userData.phase)) * (cheer ? 0.18 : 0.06);
}

// ---------- 배 뒤 V 자 물결 자국 ----------
let WAKE = null;
function wakeTexture() {
  const W = 128, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  for (const s of [-1, 1]) {
    const gr = x.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.strokeStyle = gr; x.lineCap = 'round';
    for (const [lw, off] of [[9, 0], [4, 14]]) { x.lineWidth = lw; x.beginPath(); x.moveTo(W / 2 + s * (10 + off), 6); x.quadraticCurveTo(W / 2 + s * (30 + off), H * 0.5, W / 2 + s * (58 - (off ? 4 : 0)), H - 4); x.stroke(); }
  }
  x.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 26; i++) { const t = i / 26; x.beginPath(); x.arc(W / 2 + (Math.sin(i * 7.3) * 0.5) * 40 * t, 10 + t * (H - 20), 3 - t * 2, 0, Math.PI * 2); x.fill(); }
  return canvasTexture(c);
}
export function makeWake() {
  WAKE ||= { geo: new THREE.PlaneGeometry(2.6, 4.2).rotateX(-Math.PI / 2).translate(0, 0, 3.0), tex: wakeTexture() };
  const m = new THREE.Mesh(WAKE.geo, basic({ map: WAKE.tex, transparent: true, depthWrite: false, opacity: 0 }));
  m.renderOrder = 2; m.position.y = -0.08;
  return m;
}

// ---------- 출발·결승 체크무늬 띠 (판 하나) ----------
export function checkerStrip(width) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 16;
  const x = c.getContext('2d');
  for (let i = 0; i < 32; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#2b2b2b' : '#ffffff'; x.fillRect(i * 8, j * 8, 8, 8); }
  const t = canvasTexture(c); t.magFilter = THREE.NearestFilter;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(width, 0.9).rotateX(-Math.PI / 2), toonMat({ map: t }));
  m.position.y = -0.1; m.receiveShadow = true;
  return m;
}

// ---------- 물 위 반짝임 (물 무늬와 다른 빠르기로 흘러서 물결이 겹쳐 보임) ----------
export function sparkleLayer(w, d) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  let k = 5; const rnd = () => ((k = (k * 16807) % 2147483647) / 2147483647);
  x.strokeStyle = 'rgba(255,255,255,0.9)'; x.lineCap = 'round';
  for (let i = 0; i < 14; i++) {
    const px = rnd() * 128, py = rnd() * 128, len = 4 + rnd() * 8;
    x.lineWidth = 1.2 + rnd(); x.beginPath(); x.moveTo(px, py); x.lineTo(px + len, py); x.stroke();
  }
  const t = canvasTexture(c, true);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), basic({ map: t, transparent: true, opacity: 0.55, depthWrite: false }));
  m.renderOrder = 1;
  return { m, t };
}
