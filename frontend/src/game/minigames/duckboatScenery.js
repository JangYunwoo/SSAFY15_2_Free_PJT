import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { soft, toonMat, basic } from '../toon.js';
import { vcMat, treeGeometry } from '../city.js';
import { canvasTexture, FONT } from '../textures.js';

// ============================================================
//  오리배 레이스 무대 (duckboat.js 전용) — 한강 한가운데 레인
//   왼쪽: 넓은 한강 + 건너편 둔치 · 오른쪽: 강변 공원(잔디·모래·산책로·나무·관중)
//   하늘엔 남산타워·롯데타워·강변 아파트 실루엣 (카메라를 따라오는 그림 두 겹)
//   가볍게: 같은 모양은 InstancedMesh 한 번, 조각은 정점색 한 덩어리 → vcMat
// ============================================================
const V = THREE.Vector3;
const M = (x, y, z, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new V(sx, sy, sz));
// 서울섬 한강 다리와 같은 색 (city.js)
const STONE = '#f1dcbc', STONE_DK = '#e2c6a0', BRICK_DK = '#c47f57';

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

// ---------- 레인 부표 줄: 빨강·흰 동글 부표 220개를 한 번에 ----------
export function laneBuoys(scene, L, HW) {
  const geo = merged((p) => {
    piece(p, new THREE.SphereGeometry(1, 8, 6), '#ffffff', M(0, 0, 0, 0.18, 0.15, 0.18)); // 작아서 낮은 다각형으로 충분 (220개)
  });
  const xs = [-HW, HW], n = Math.ceil(L / 2) * 2;
  const mesh = new THREE.InstancedMesh(geo, vcMat(), n);
  const red = soft('#e8413a'), white = new THREE.Color(1, 1, 1);
  let k = 0;
  for (let z = 0; z > -L; z -= 2) for (const x of xs) {
    mesh.setMatrixAt(k, M(x, 0, z)); mesh.setColorAt(k, (z / 2) % 2 ? white : red); k++;
  }
  mesh.count = k;
  scene.add(mesh);
  return mesh;
}

// ---------- 강변 나무: 25m 마디마다 모양별 InstancedMesh, 카메라 앞뒤 마디만 보임 ----------
const SHAPES = ['pine', 'ginkgo', 'maple', 'round'];
const blobGeo = (() => { const g = new THREE.CircleGeometry(1, 16); g.rotateX(-Math.PI / 2); return g; })();
export function treeRows(scene, r, { z0, z1, x0, x1, spacing = 4, skip = 0.3, y = 0.3 }) {
  const CH = 25, chunks = [];
  const shadowMat = basic({ color: '#2c4a2a', transparent: true, opacity: 0.16, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  for (let c0 = z0; c0 > z1; c0 -= CH) {
    const spots = { pine: [], ginkgo: [], maple: [], round: [] }, blobs = [];
    for (let z = c0; z > Math.max(z1, c0 - CH); z -= spacing) {
      if (r() < skip) continue;
      const k = r(), shape = k < 0.3 ? 'pine' : k < 0.6 ? 'ginkgo' : r() < 0.35 ? 'maple' : 'round';
      const s = 0.75 + r() * 0.3, x = x0 + r() * (x1 - x0), zz = z - r() * spacing * 0.6;
      spots[shape].push(M(x, y, zz, s, s, s, 0, r() * Math.PI * 2));
      blobs.push(M(x, y + 0.03, zz, 1.35 * s, 1, 1.35 * s));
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
    chunks.push({ g, zTop: c0, zBot: c0 - CH });
  }
  return chunks;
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
  // 물살: 청록 갈매기(⌃) 화살표 세 개 + 거품 띠
  const boost = merged((p) => {
    for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) piece(p, BOX, i === 0 ? '#c8fff0' : '#3fe0c0', M(sx * 0.3, 0.02, -i * 0.75 + 0.15, 0.85, 0.08, 0.22, 0, sx * 0.75));
    piece(p, new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), '#bff6ff', M(0, -0.03, -0.75, 0.75, 1, 1.6));
  });
  ITEM = { buoy, log, boost, boostMat: toonMat({ vertexColors: true, emissive: '#2fbfa0', emissiveIntensity: 0.6 }) };
  return ITEM;
}
export function makeItem(kind) {
  const G = itemGeometries();
  const m = new THREE.Mesh(G[kind], kind === 'boost' ? G.boostMat : vcMat());
  m.castShadow = kind !== 'boost';
  return m;
}

// ---------- 한강 다리: 경간마다 하늘색 아치가 상판을 매다는 아치교 (한강대교 느낌) ----------
//  얇은 크림색 상판 + 흰 난간 · 둥근 크림 교각(물에 닿는 돌 받침) · 아치 사이 가로 보 · 매단 줄 · 노란 등 가로등
//  piers: 교각 x (오름차순), 마지막 교각에서 x1 까지는 강둑으로 이어짐
export function bridge(piers, x1) {
  const deckY = 4.2, HZ = 1.45, ARCH = '#5fa8d8', ARCH_DK = '#4a8fc0';
  const geo = merged((p) => {
    const x0 = piers[0] - 8, len = x1 - x0, cx = (x0 + x1) / 2;
    piece(p, BOX, STONE, M(cx, deckY, 0, len, 0.45, 3.2));                 // 상판 옆면
    piece(p, BOX, BRICK_DK, M(cx, deckY - 0.3, 0, len, 0.14, 2.9));        // 상판 밑 그늘 띠
    piece(p, BOX, '#9a958e', M(cx, deckY + 0.24, 0, len, 0.05, 2.7));      // 찻길
    for (const sz of [-1, 1]) {
      piece(p, BOX, '#ffffff', M(cx, deckY + 0.62, sz * 1.5, len, 0.07, 0.07));  // 난간 손잡이
      for (let x = x0 + 0.5; x < x1; x += 1.2) piece(p, BOX, '#f6f1e6', M(x, deckY + 0.42, sz * 1.5, 0.07, 0.36, 0.07));
      // 가로등: 10m 마다, 위로 굽은 기둥 끝에 노란 등
      for (let x = x0 + 5; x < x1; x += 10) {
        piece(p, CYL, '#5a6470', M(x, deckY + 1.2, sz * 1.62, 0.06, 1.9, 0.06));
        piece(p, SPH, '#ffe28a', M(x, deckY + 2.2, sz * 1.45, 0.17));
      }
    }
    const spans = [[x0, piers[0]], ...piers.slice(1).map((x, i) => [piers[i], x]), [piers[piers.length - 1], x1]];
    for (const x of piers) {
      piece(p, new THREE.CylinderGeometry(0.75, 0.9, deckY + 1.0, 16), STONE, M(x, (deckY - 1.0) / 2 - 0.2, 0));
      piece(p, new THREE.CylinderGeometry(1.15, 1.25, 0.5, 16), STONE_DK, M(x, -0.15, 0));
      piece(p, SPH, STONE_DK, M(x, deckY - 0.35, 0, 1.1, 0.4, 1.7));      // 교각 머리 (둥글게 받침)
    }
    for (const [a, b] of spans) {
      const w = b - a, mid = (a + b) / 2, h = Math.abs(mid) < 2 ? 5.2 : w < 12 ? 2 : 3.4; // 레인 위(가운데) 경간은 크게
      for (const sz of [-HZ, HZ]) {
        const curve = new THREE.CatmullRomCurve3(Array.from({ length: 11 }, (_, i) => { const t = i / 10; return new V(a + 0.6 + (w - 1.2) * t, deckY + 0.3 + h * Math.sin(t * Math.PI), sz); }));
        piece(p, new THREE.TubeGeometry(curve, 28, 0.24, 8), ARCH);
        // 매단 줄
        for (let k = 1; k < 8; k++) {
          const t = k / 8, yTop = deckY + 0.3 + h * Math.sin(t * Math.PI);
          piece(p, CYL, '#eaf2f8', M(a + 0.6 + (w - 1.2) * t, (deckY + 0.3 + yTop) / 2, sz, 0.04, yTop - deckY - 0.3, 0.04));
        }
      }
      // 아치 꼭대기 사이 가로 보 두 개
      for (const t of [0.38, 0.62]) piece(p, BOX, ARCH_DK, M(a + 0.6 + (w - 1.2) * t, deckY + 0.3 + h * Math.sin(t * Math.PI), 0, 0.22, 0.22, HZ * 2));
    }
  });
  const m = new THREE.Mesh(geo, vcMat()); m.castShadow = true; m.receiveShadow = true;
  return m;
}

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
