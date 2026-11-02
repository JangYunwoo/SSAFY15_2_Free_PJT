// ============================================================
//  주민 만들기 무대: 섬과 따로 있는 작은 장면
//  (광화문광장 바로 앞으로 순환열차가 지나가고 나무·건물이 많아서, 꾸밀 때는 늘 깔끔하게 보이는 무대를 따로 씀)
//  - 하늘: 섬과 같은 하늘 그림 + 흘러가는 뭉게구름 (daynight.js)
//  - 동그란 돌 광장 (둥글게 깐 보도블록 · 돌 테두리) · 뒤로 반원 덤불 울타리 + 튤립 · 코스모스 꽃밭
//  - 섬과 같은 나무 (둥근 · 벚꽃 · 침엽수 · 미루나무) 가까이 · 뒤 숲 띠 · 겹겹 언덕 · 멀리 남산과 N서울타워
//  - 광장에서 언덕으로 굽어 가는 흙길 · "주민 등록소" 안내판 (화분 · 등) · 나비 · 벚꽃잎
//  캐릭터는 가운데(0, 0, 0)에서 +z(카메라 쪽)를 봄 · 카메라는 +z 쪽에서 -z 를 봄 → 뒤(-z)가 배경
// ============================================================
import * as THREE from 'three';
import { toonMat, rbox, basic } from './toon.js';
import { signTexture } from './textures.js';
import { treeGeometry, leafBushGeometry, vcMat, vcMatFor } from './city.js';
import { flowerGeometries } from './nature.js';
import { skyLayer, cloudLayer, SW, SH, CW, CLOUD_SPEED } from './daynight.js';
import { rng } from './rng.js';

// 광장 판 윗면 높이 (판 두께 0.12 · 가운데 0.06) — 주민 만들기에서 캐릭터를 이 위에 세움 (engine setMode 'make')
export const STAGE_FLOOR_Y = 0.12;
const FLOWERS = ['#ff8fa3', '#ffd166', '#ffffff', '#c3a6ff', '#ff9f43', '#ff6f91'];
const HORIZON = '#cfe6f5'; // 하늘 아래쪽과 맞춘 안개 색 (먼 언덕이 하늘로 녹아듦)

function mesh(geo, material, x, y, z, parent) {
  const m = new THREE.Mesh(geo, typeof material === 'string' ? toonMat(material) : material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}
// 여러 자리에 같은 모양 (정점색 모양은 vcMat · 색을 칠할 땐 instanceColor)
function instanced(geo, material, list, parent, { shadow = true } = {}) {
  const im = new THREE.InstancedMesh(geo, material, list.length), o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach((p, i) => {
    o.position.set(p.x, p.y || 0, p.z); o.rotation.set(0, p.ry || 0, 0); o.scale.setScalar(p.s || 1); o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
    if (p.c) im.setColorAt(i, c.set(p.c));
  });
  im.material = vcMatFor(im);
  im.castShadow = shadow; im.receiveShadow = true;
  parent.add(im);
  return im;
}

export class MakeStage {
  constructor() {
    const S = (this.scene = new THREE.Scene()), R = rng(20261102);
    this.t = 0;
    // 하늘: 섬 낮 하늘 그림 위로 구름 띠가 천천히 흘러감
    this.skyBase = skyLayer('day'); this.cloudBand = cloudLayer('day');
    this.sky = document.createElement('canvas'); this.sky.width = SW; this.sky.height = SH;
    this.skyTex = new THREE.CanvasTexture(this.sky); this.skyTex.colorSpace = THREE.SRGBColorSpace;
    S.background = this.skyTex; this.drawSky(0);
    S.fog = new THREE.Fog(HORIZON, 26, 78);

    S.add(new THREE.HemisphereLight('#ffffff', '#8fcf8a', 1.9));
    S.add(new THREE.AmbientLight('#ffffff', 0.22));
    const sun = new THREE.DirectionalLight('#fff1d6', 1.6); sun.position.set(5, 10, 6); sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 1, far: 40 });
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
    S.add(sun, sun.target);

    this.ground(R);
    this.plaza();
    this.path();
    this.gardens(R);
    this.trees(R);
    this.hills(R);
    this.namsan();
    this.signboard();
    this.critters(R);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, 160);
  }

  drawSky(t) {
    const off = Math.floor((t * CLOUD_SPEED) % CW);
    if (off === this._off) return;
    this._off = off;
    const g = this.sky.getContext('2d');
    g.drawImage(this.skyBase, 0, 0);
    g.drawImage(this.cloudBand, -off, 0); g.drawImage(this.cloudBand, CW - off, 0);
    this.skyTex.needsUpdate = true;
  }

  // 잔디: 넓은 원판 · 정점색으로 밝고 어두운 잔디 얼룩 (멀수록 살짝 연하게)
  ground(R) {
    const g = new THREE.CircleGeometry(90, 96, 0, Math.PI * 2);
    // 원판을 고리 여러 겹으로 잘게 (정점색 얼룩이 보이게)
    const ring = new THREE.RingGeometry(0.01, 90, 96, 48).rotateX(-Math.PI / 2); g.dispose();
    const p = ring.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color(), a = new THREE.Color('#9ed883'), b = new THREE.Color('#7fc46e'), far = new THREE.Color('#b6dfa0');
    const blob = Array.from({ length: 40 }, () => [(R() - 0.5) * 60, (R() - 0.5) * 60, 2 + R() * 5]);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      let k = 0; for (const [bx, bz, br] of blob) k = Math.max(k, 1 - Math.hypot(x - bx, z - bz) / br);
      c.copy(a).lerp(b, THREE.MathUtils.smoothstep(k, 0.1, 0.8) * 0.6).lerp(far, THREE.MathUtils.smoothstep(Math.hypot(x, z), 14, 50) * 0.6);
      col.set([c.r, c.g, c.b], i * 3);
    }
    ring.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = mesh(ring, toonMat({ vertexColors: true }), 0, 0, 0, this.scene); m.receiveShadow = true;
  }

  // 광장: 둥글게 돌려 깐 보도블록 판 (가장자리는 매끈하게 · 톱니처럼 보이던 테두리 돌은 뺌)
  plaza() {
    const S = this.scene;
    const top = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.28, STAGE_FLOOR_Y, 64), [toonMat('#e9d6b8'), toonMat({ map: pavingTexture() }), toonMat('#e9d6b8')]);
    top.position.y = STAGE_FLOOR_Y / 2; top.receiveShadow = true; S.add(top);
  }

  // 흙길: 광장 뒤 왼쪽에서 언덕 쪽으로 굽어 멀어짐 (갈수록 좁게)
  path() {
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-2.2, 0, -2.6), new THREE.Vector3(-3.6, 0, -6.5), new THREE.Vector3(-2.4, 0, -11), new THREE.Vector3(-5.5, 0, -17), new THREE.Vector3(-4, 0, -26)]);
    // 길 위 판정 (gardens 가 덤불을 길 위에 심지 않게): 길 가운데 점들과 그 자리 길 반폭
    this.pathPts = Array.from({ length: 81 }, (_, i) => { const t = i / 80, p = curve.getPointAt(t); return [p.x, p.z, 0.75 * (1 - 0.55 * t)]; });
    const N = 60, pos = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, p = curve.getPointAt(t), d = curve.getTangentAt(t), w = 0.75 * (1 - 0.55 * t);
      pos.push(p.x - d.z * w, 0.015, p.z + d.x * w, p.x + d.z * w, 0.015, p.z - d.x * w);
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const m = mesh(g, toonMat({ color: '#efdcb4', side: THREE.DoubleSide }), 0, 0, 0, this.scene); m.receiveShadow = true;
    // 길가 디딤돌
    const steps = []; for (let i = 0; i < 9; i++) { const p = curve.getPointAt(0.05 + i * 0.09); steps.push({ x: p.x + (i % 2 ? 0.18 : -0.15), z: p.z, y: 0.02, ry: i, s: 1 - i * 0.05 }); }
    instanced(new THREE.CylinderGeometry(0.22, 0.24, 0.05, 9), toonMat('#f7ecd6'), steps, this.scene, { shadow: false });
  }

  // 광장 뒤 반원 덤불 울타리 + 꽃밭 (튤립 · 코스모스) · 앞(카메라 쪽)은 비움
  gardens(R) {
    const S = this.scene, bushes = [], tulips = [], cosmos = [], stems = [];
    for (let i = 0; i < 26; i++) {
      const a = Math.PI * (0.62 + (i / 25) * 0.76) + Math.PI / 2; // 뒤쪽 반원 (-z)
      if (Math.abs(Math.sin(a) * 4.6 + 2.6) < 0.9 && Math.cos(a) < 0) continue; // 예전 흙길 자리 판정 (난수 순서 유지용으로 그대로)
      const x = Math.cos(a) * 4.7, z = Math.sin(a) * 4.7, ry = R() * 6, s = 1.05 + R() * 0.35;
      // 흙길 위(길 반폭 + 덤불 반지름 안)에 걸치는 덤불은 심지 않음 · 난수는 위에서 이미 써서 다른 덤불 · 꽃 자리는 그대로
      if (this.pathPts.some(([px, pz, w]) => Math.hypot(x - px, z - pz) < w + 0.75 * s)) continue;
      bushes.push({ x, z, ry, s });
    }
    const bushGeo = leafBushGeometry(3);
    instanced(bushGeo, vcMat(), bushes, S);
    // 꽃밭: 덤불 안쪽 띠 · 양옆 둥근 화단 · 먼 들꽃
    const flower = (x, z, k) => {
      const s = 1.05 + R() * 0.35, c = FLOWERS[(R() * FLOWERS.length) | 0];
      (R() < 0.55 ? tulips : cosmos).push({ x, z, s, ry: R() * 6, c: k === 'cosmos' ? '#ffffff' : c });
      stems.push({ x, z, s, ry: R() * 6 });
    };
    // 덤불과 광장 사이 꽃띠는 심지 않음 (광장 둘레를 깔끔하게) · 난수는 예전과 똑같이 소비해 다른 꽃 · 나무 자리는 그대로
    for (let i = 0; i < 120; i++) {
      const a = Math.PI * (0.6 + R() * 0.8) + Math.PI / 2, r = 3.75 + R() * 0.55;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (x < -1.2 && x > -3.4 && z < -1.5) continue; // 흙길 입구 (예전에도 건너뛰던 자리)
      for (let k = 0; k < 5; k++) R(); // flower() 가 쓰던 난수 5개
    }
    for (const [cx, cz] of [[-5.6, -1.6], [5.8, -1.2], [-6.5, -8.5], [4.5, -7.5]]) for (let i = 0; i < 40; i++) { const a = R() * 6.28, r = Math.sqrt(R()) * 1.3; flower(cx + Math.cos(a) * r, cz + Math.sin(a) * r); }
    for (let i = 0; i < 110; i++) { const a = R() * 6.28, r = 8 + R() * 14; const x = Math.cos(a) * r, z = Math.sin(a) * r; if (z > -3) continue; flower(x, z); }
    const F = flowerGeometries();
    instanced(F.tulip, vcMat(), tulips, S, { shadow: false });
    instanced(F.cosmos, vcMat(), cosmos.map((p) => ({ ...p, c: FLOWERS[(R() * FLOWERS.length) | 0] })), S, { shadow: false });
    instanced(F.stem, vcMat(), stems, S, { shadow: false });
  }

  // 섬과 같은 나무: 가까이 몇 그루 (벚꽃 하나) · 뒤로 빙 둘러선 숲 띠 (멀수록 성긴 lod)
  trees(R) {
    const S = this.scene, near = {
      round: [[-8, -6.5, 0.75], [10.5, -4.5, 0.8]],
      maple: [[7.2, -10.5, 0.8], [-13.5, -12, 0.75]],
      pine: [[-11, -13.5, 0.7], [13.5, -14.5, 0.75]],
      poplar: [[-12.5, -3.5, 0.75]],
    };
    this.maple = near.maple[0];
    for (const [kind, list] of Object.entries(near)) instanced(treeGeometry(kind), vcMat(), list.map(([x, z, s]) => ({ x, z, s, ry: R() * 6 })), S);
    // 숲 띠: 뒤쪽 반원 (반지름 18 ~ 34) · 앞쪽은 카메라 뒤라 비움
    const ring = { round: [], pine: [], maple: [], poplar: [] }, kinds = ['round', 'pine', 'round', 'pine', 'poplar', 'maple'];
    // 양옆 숲 (가운데는 터서 언덕 · 남산이 보이게) + 가운데 먼 언덕 위 작은 나무 무리
    for (let i = 0; i < 140; i++) {
      const a = Math.PI + (R() - 0.5) * Math.PI * 1.3, r = 20 + Math.pow(R(), 0.7) * 22;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (z > -8 || Math.abs(x) < 15 + (z + 20) * 0.25) continue;
      ring[kinds[(R() * kinds.length) | 0]].push({ x, z, s: 0.55 + R() * 0.35, ry: R() * 6 });
    }
    for (const [cx, cz] of [[-6, -30], [4, -33], [-14, -38]]) for (let i = 0; i < 5; i++) ring[i % 2 ? 'round' : 'pine'].push({ x: cx + (R() - 0.5) * 5, z: cz + (R() - 0.5) * 3, s: 0.35 + R() * 0.15, ry: R() * 6 });
    for (const [kind, list] of Object.entries(ring)) if (list.length) instanced(treeGeometry(kind, true), vcMat(), list, S, { shadow: false });
  }

  // 겹겹 언덕: 가까운 언덕은 짙은 초록 · 멀수록 연하고 푸르게 (안개와 함께 깊이감)
  hills(R) {
    const S = this.scene, geo = new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2);
    const layers = [
      // 카메라가 내려다봐서 하늘은 화면 위 몇 도뿐 → 언덕은 낮게 (지평선 위로 2 ~ 4도)
      { z: -34, n: 7, w: [8, 13], h: [1.2, 2.2], c: '#8fcc84' },
      { z: -46, n: 6, w: [12, 18], h: [2.2, 3.4], c: '#a3d197' },
      { z: -60, n: 5, w: [16, 24], h: [3.2, 4.8], c: '#b9dcc0' },
    ];
    for (const L of layers) for (let i = 0; i < L.n; i++) {
      const x = -50 + (i + R() * 0.6) * (100 / L.n), w = L.w[0] + R() * (L.w[1] - L.w[0]), h = L.h[0] + R() * (L.h[1] - L.h[0]);
      const m = mesh(geo, L.c, x, -0.2, L.z + (R() - 0.5) * 6, S); m.scale.set(w, h, w * 0.55);
    }
  }

  // 멀리 남산 + N서울타워 (섬 타워 모양을 단순하게)
  namsan() {
    const S = this.scene, g = new THREE.Group(); g.position.set(9, 0, -46); S.add(g);
    const hill = mesh(new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), '#9fcf95', 0, -0.2, 0, g); hill.scale.set(10, 3.6, 7);
    const T = 0.5, y0 = 3.3;
    mesh(new THREE.CylinderGeometry(0.85 * T, 1.0 * T, 0.6 * T, 14), '#e8e2d6', 0, y0 + 0.3 * T, 0, g);
    mesh(new THREE.CylinderGeometry(0.3 * T, 0.42 * T, 6 * T, 12), '#f4f4f2', 0, y0 + 3.6 * T, 0, g);
    mesh(new THREE.CylinderGeometry(1.0 * T, 0.8 * T, 0.75 * T, 16), '#e9e6df', 0, y0 + 6.9 * T, 0, g);
    mesh(new THREE.CylinderGeometry(1.03 * T, 1.03 * T, 0.2 * T, 16), '#6fa8d6', 0, y0 + 7.0 * T, 0, g);
    mesh(new THREE.CylinderGeometry(0.6 * T, 0.75 * T, 0.45 * T, 12), '#f0ede6', 0, y0 + 7.55 * T, 0, g);
    for (let i = 0; i < 5; i++) mesh(new THREE.CylinderGeometry(0.09 * T, 0.11 * T, 0.6 * T, 6), i % 2 ? '#ffffff' : '#e8413a', 0, y0 + (8.05 + i * 0.6) * T, 0, g);
    const R = rng(7), pines = [];
    for (let i = 0; i < 26; i++) { const a = R() * Math.PI * 2, r = 2.5 + R() * 6, x = Math.cos(a) * r, z = Math.sin(a) * r * 0.7; pines.push({ x, z, y: Math.max(0, 3.6 * Math.sqrt(Math.max(0, 1 - (x / 10) ** 2 - (z / 7) ** 2))) - 0.3, s: 0.35 + R() * 0.15, ry: R() * 6 }); }
    instanced(treeGeometry('pine', true), vcMat(), pines, g, { shadow: false });
  }

  // 주민 등록소 안내판: 나무 기둥 둘 + 판 + 작은 지붕 · 기둥 밑 꽃 화분 · 옆 정원등
  signboard() {
    const S = this.scene, sign = new THREE.Group(); sign.position.set(2.7, 0, -2.4); sign.rotation.y = -0.45; S.add(sign);
    // 기둥은 판 뒤에 (앞으로 나와 글자를 가리지 않게 · 판 두께 0.1 뒤로 붙임)
    for (const x of [-0.75, 0.75]) { const p = mesh(rbox(0.12, 1.55, 0.12), '#b98a5a', x, 0.775, -0.11, sign); p.castShadow = true; }
    const board = new THREE.Mesh(rbox(2, 0.62, 0.1), toonMat({ map: signTexture('동글스울 주민 등록소', { w: 128, h: 40, size: 13 }) }));
    board.position.y = 1.25; board.castShadow = true; sign.add(board);
    const roof = mesh(rbox(2.3, 0.08, 0.42), '#e07a5f', 0, 1.66, 0, sign); roof.rotation.x = 0.12; roof.castShadow = true;
    mesh(rbox(2.36, 0.05, 0.46), '#ffffff', 0, 1.61, 0.01, sign).rotation.x = 0.12;
    // 기둥 밑 땅에 심은 튤립 (화분 없이)
    const F = flowerGeometries(), fl = [];
    for (const x of [-0.75, 0.75]) {
      for (let k = 0; k < 4; k++) fl.push({ x: x - 0.16 + k * 0.11, z: 0.25, y: 0, s: 1.3, c: FLOWERS[(k + (x > 0 ? 2 : 0)) % FLOWERS.length] });
    }
    instanced(F.tulip, vcMat(), fl, sign, { shadow: false }); instanced(F.stem, vcMat(), fl.map((p) => ({ ...p, c: undefined })), sign, { shadow: false });
    // 정원등 (안내판 옆)
    const lamp = new THREE.Group(); lamp.position.set(-1.5, 0, 0.3); sign.add(lamp);
    mesh(new THREE.CylinderGeometry(0.04, 0.06, 1.5, 8), '#4a5560', 0, 0.75, 0, lamp).castShadow = true;
    mesh(new THREE.CylinderGeometry(0.13, 0.1, 0.24, 6), basic({ color: '#fff3c4' }), 0, 1.6, 0, lamp);
    mesh(new THREE.ConeGeometry(0.19, 0.16, 6), '#4a5560', 0, 1.79, 0, lamp);
  }

  // 나비 셋 (꽃밭 위를 팔랑) · 벚꽃 나무에서 꽃잎이 날림
  critters(R) {
    const S = this.scene, wing = new THREE.CircleGeometry(0.09, 10).scale(1, 1.3, 1).translate(0.08, 0, 0);
    this.butterflies = ['#ffd166', '#ff8fa3', '#ffffff'].map((c, i) => {
      const g = new THREE.Group(), m = basic({ color: c, side: THREE.DoubleSide });
      const l = new THREE.Mesh(wing, m), r = new THREE.Mesh(wing, m); r.scale.x = -1;
      l.rotation.x = r.rotation.x = -Math.PI / 2; g.add(l, r); S.add(g);
      return { g, l, r, cx: [-3.2, 3.6, -1][i], cz: [-3.6, -3.2, -4.4][i], ph: R() * 6 };
    });
    const petal = new THREE.CircleGeometry(0.05, 6).scale(1, 0.6, 1), pm = basic({ color: '#ffc6d9', side: THREE.DoubleSide });
    this.petals = Array.from({ length: 14 }, () => { const m = new THREE.Mesh(petal, pm); S.add(m); return { m, ph: R(), sp: 0.12 + R() * 0.08, dx: (R() - 0.5) * 2, dz: (R() - 0.5) * 2 }; });
  }

  update(dt, t) {
    this.t = t;
    this.drawSky(t);
    for (const b of this.butterflies) {
      const u = t * 0.5 + b.ph;
      b.g.position.set(b.cx + Math.sin(u) * 1.1, 0.75 + Math.sin(u * 2.3) * 0.18, b.cz + Math.sin(u * 0.7) * 0.6);
      b.g.rotation.y = Math.atan2(Math.cos(u) * 1.1, Math.cos(u * 0.7) * 0.42);
      const f = Math.sin(t * 18 + b.ph) * 0.9; b.l.rotation.y = f; b.r.rotation.y = -f;
    }
    const [mx, mz] = this.maple;
    for (const p of this.petals) {
      const k = (t * p.sp + p.ph) % 1;
      p.m.position.set(mx + p.dx + k * 1.6 + Math.sin(t * 2 + p.ph * 9) * 0.2, 3.2 - k * 3.2, mz + p.dz + Math.cos(t * 1.5 + p.ph * 7) * 0.2);
      p.m.rotation.set(t * 2 + p.ph * 5, t * 1.3, 0);
    }
  }

  resize(aspect) {
    this.camera.aspect = aspect;
    this.camera.fov = aspect < 0.9 ? 56 : 42;
    this.camera.updateProjectionMatrix();
  }
}

// 광장 보도블록: 가운데 꽃 무늬 원판 → 바깥으로 둥글게 돌려 깐 블록 (크림 · 연분홍 번갈아) · 고리마다 줄눈
function pavingTexture() {
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'), C = N / 2;
  g.fillStyle = '#f6e9da'; g.fillRect(0, 0, N, N);
  const rings = 9;
  for (let k = rings - 1; k >= 1; k--) {
    const r1 = (C * (k + 1)) / rings, r0 = (C * k) / rings, n = 8 + k * 6;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2 + k * 0.2, a1 = ((i + 1) / n) * Math.PI * 2 + k * 0.2;
      g.beginPath(); g.arc(C, C, r1, a0, a1); g.arc(C, C, r0, a1, a0, true); g.closePath();
      g.fillStyle = (i + k) % 2 ? '#fbefe4' : (k % 3 === 0 ? '#f7d9d9' : '#f3e3cf'); g.fill();
      g.strokeStyle = 'rgba(176,138,104,0.35)'; g.lineWidth = 2; g.stroke();
    }
  }
  // 가운데 꽃 무늬
  g.fillStyle = '#f2c7cf';
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; g.beginPath(); g.ellipse(C + Math.cos(a) * 18, C + Math.sin(a) * 18, 16, 8, a, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#ffd98a'; g.beginPath(); g.arc(C, C, 11, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
