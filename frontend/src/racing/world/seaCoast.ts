import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Merger } from '../../game/city.js';
import { TiledInstances } from './TiledInstances';

/**
 * 바다 방파제 해안 도로 테마 (islandTheme `coast`, 노원 카트 블록 서킷): Track.ts 가 땅 · 건물 · 숲 · 섬 벽 대신 쓴다.
 *  - 난간: 충돌 벽 자리(가드레일 조각 행렬)에 흰 돌 난간 (둥근 머리 기둥 + 가로대 둘) · 밝은 돌 방파제 옆면 · 안쪽 검정 가로등
 *  - 화단: 길쭉한 잎 덤불 · 둥근 덤불 · 파랑 · 보라 · 흰 꽃 무리 · 보라 꽃대 (코너 바깥은 좁게)
 *  - 바다: 모래 → 깊은 바닥 한 장 (방파제에서 멀수록 깊고 파랗게) + 반투명 수면 한 장 (물결 · 반짝임 · 노을 · 가로등 빛)
 *    물속: 산호 · 말미잘 · 해초 · 둥근 돌 (방파제 옆 얕은 곳) · 작은 물고기 무리 · 멀리 바위섬
 *  - 나무 부두: 출발선 바깥에 기둥 위 판자 부두 · 잔교 둘 · 사다리 · 통 · 상자 · 밧줄 말뚝 · 벤치 · 등불 · 글씨 없는 나무 간판
 * 재질은 MeshStandardMaterial(world/islandStyle 이 섬 툰 재질로 바꿈) · 빛나는 것은 MeshBasicMaterial · 수면은 자체 셰이더.
 * 개수가 많은 것(난간 · 가로등 · 꽃 · 산호)은 종류마다 TiledInstances 하나 (칸마다 컬링 · 멀면 안 그림).
 */

export const SEA = {
  water: { shallow: '#4fd8d0', deep: '#2a86c4', sky: '#f7bccd', lamp: '#ffd08a', level: -0.55 },
  floor: { sand: '#f3e7c6', mid: '#7fd2c6', deep: '#3d8fbf', near: -1.9, far: -7 },
  stone: ['#eceae6', '#e0ddd8', '#d5d2cc'], rail: '#ffffff',
  bed: 0x6fb257, curb: 0xf3eee4, pave: 0xeceae4, asphalt: 0x5a5b62,
  lamp: '#26252b', bulb: '#ffe7a6', glow: '#ffcf7a',
  wood: ['#d7a676', '#c9966a', '#ddb083'], woodDk: '#8a5e3c',
  coral: ['#ff8fb1', '#b58cff', '#ff9a4d', '#ffd23f', '#ef5a5a', '#ff7fc8'],
};

type Built = { group: THREE.Group; disposables: { dispose(): void }[]; tick?: (time: number) => void };
type Seg = { m: THREE.Matrix4; out: THREE.Vector3 };

const standard = (color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 1, ...extra });
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 방파제(난간 줄)에서 d m 떨어진 곳의 바닥 높이: 옆은 얕은 모래, 멀수록 깊게. */
export const floorY = (d: number) => SEA.floor.near + (SEA.floor.far - SEA.floor.near) * smooth(4, 70, d);

function tiles(group: THREE.Group, name: string, geometry: THREE.BufferGeometry, material: THREE.Material, mats: THREE.Matrix4[], colors: THREE.Color[] | null, far = 0, shadow = true, tileSize = 150): void {
  if (!mats.length) return;
  const levels = far ? [{ geometry, material, distance: 0 }, { geometry: null, material: null, distance: far }] : [{ geometry, material, distance: 0 }];
  group.add(new TiledInstances(levels, mats, colors, { name, castShadow: shadow, receiveShadow: true, tileSize }).group);
}

// --------------------------------------------------------------------------------------------
// 난간 · 방파제 옆면 · 가로등
// --------------------------------------------------------------------------------------------

/** 가드레일 조각마다: 흰 기둥(둥근 머리) · 가로대 둘 · 돌 덮개 · 방파제 옆면. lampEvery 조각마다 안쪽에 가로등. */
export function seaRailing(segs: Seg[], lampEvery: number): Built {
  const group = new THREE.Group();
  group.name = 'SeaRailing';
  const postGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.11, 0.13, 0.95, 6).translate(0, 0.6, 0),
    new THREE.SphereGeometry(0.15, 7, 4).translate(0, 1.13, 0),
    new THREE.CylinderGeometry(0.17, 0.17, 0.08, 6).translate(0, 0.16, 0),
  ])!;
  const barGeo = mergeGeometries([0.52, 0.88].map((y) => new THREE.BoxGeometry(0.09, 0.08, 1).translate(0, y, 0)))!;
  // 덮개(난간 밑 돌 띠) + 방파제 옆면 (바깥으로 바다까지)
  const capGeo = new THREE.BoxGeometry(0.9, 0.14, 1.02).translate(0.1, 0.05, 0);
  const wallGeo = new THREE.BoxGeometry(0.5, 3.3, 1.02).translate(0.45, -1.6, 0);
  const lampGeo = mergeGeometries([
    new THREE.CylinderGeometry(0.2, 0.26, 0.3, 10).translate(0, 0.15, 0),
    new THREE.CylinderGeometry(0.065, 0.085, 3.3, 8).translate(0, 1.9, 0),
    new THREE.CylinderGeometry(0.12, 0.08, 0.16, 8).translate(0, 3.6, 0),
    new THREE.ConeGeometry(0.42, 0.34, 10).translate(0, 4.38, 0), // 종 모양 갓
    new THREE.CylinderGeometry(0.3, 0.42, 0.06, 10).translate(0, 4.2, 0),
    new THREE.SphereGeometry(0.07, 6, 5).translate(0, 4.6, 0),
    new THREE.CylinderGeometry(0.16, 0.12, 0.1, 8).translate(0, 3.7, 0),
  ])!;
  const bulbGeo = new THREE.CylinderGeometry(0.26, 0.2, 0.46, 10).translate(0, 3.97, 0);
  const haloGeo = new THREE.SphereGeometry(0.42, 8, 5).translate(0, 3.97, 0);
  const postMat = standard(SEA.rail), stoneMat = standard(0xffffff), lampMat = standard(SEA.lamp);
  const bulbMat = new THREE.MeshBasicMaterial({ color: SEA.bulb });
  const haloMat = new THREE.MeshBasicMaterial({ color: SEA.glow, transparent: true, opacity: 0.06, depthWrite: false, blending: THREE.AdditiveBlending });

  const q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const posts: THREE.Matrix4[] = [], bars: THREE.Matrix4[] = [], caps: THREE.Matrix4[] = [], lamps: THREE.Matrix4[] = [];
  const stoneColors: THREE.Color[] = [];
  const side = new THREE.Quaternion();
  segs.forEach(({ m, out }, i) => {
    m.decompose(p, q, s);
    // 덮개 · 옆면은 바깥(out) 쪽으로: 조각의 x 축이 out 과 반대면 뒤집음
    const xAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    side.copy(q);
    if (xAxis.dot(out) < 0) side.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    posts.push(new THREE.Matrix4().compose(p, q, one));
    bars.push(m.clone());
    caps.push(new THREE.Matrix4().compose(p, side, s));
    stoneColors.push(new THREE.Color(SEA.stone[(i * 7) % 3]));
    if (i % lampEvery === 0) lamps.push(new THREE.Matrix4().compose(p.clone().addScaledVector(out, -0.6), q, one));
  });
  tiles(group, 'SeaRailPosts', postGeo, postMat, posts, null, 260);
  tiles(group, 'SeaRailBars', barGeo, postMat, bars, null, 260);
  tiles(group, 'SeaRailCap', capGeo, stoneMat, caps, stoneColors, 0, false);
  tiles(group, 'SeaWallFace', wallGeo, stoneMat, caps, stoneColors, 0, false);
  tiles(group, 'SeaLamps', lampGeo, lampMat, lamps, null, 420);
  tiles(group, 'SeaLampBulbs', bulbGeo, bulbMat, lamps, null, 420, false);
  tiles(group, 'SeaLampGlow', haloGeo, haloMat, lamps, null, 260, false);
  return { group, disposables: [postGeo, barGeo, capGeo, wallGeo, lampGeo, bulbGeo, haloGeo, postMat, stoneMat, lampMat, bulbMat, haloMat] };
}

// --------------------------------------------------------------------------------------------
// 화단 식물
// --------------------------------------------------------------------------------------------

export type BedSpot = { x: number; z: number; yaw: number; width: number };

/** 화단 자리(조각마다 가운데 · 폭)에 식물: 길쭉한 잎 덤불 · 둥근 덤불 · 꽃 무리 · 보라 꽃대. */
export function seaBeds(spots: BedSpot[], rand: () => number): Built {
  const group = new THREE.Group();
  group.name = 'SeaFlowerBeds';
  // 길쭉한 잎 덤불: 바깥으로 벌어진 뾰족 잎 여러 장
  const leaves: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2, tilt = 0.35 + (k % 3) * 0.18;
    leaves.push(new THREE.ConeGeometry(0.09, 0.75 - (k % 3) * 0.12, 3).translate(0, 0.33, 0).rotateZ(tilt).rotateY(a));
  }
  const leafGeo = mergeGeometries(leaves)!;
  leaves.forEach((g) => g.dispose());
  const bushGeo = mergeGeometries([
    new THREE.IcosahedronGeometry(0.62, 1).scale(1, 0.85, 1).translate(0, 0.5, 0),
    new THREE.IcosahedronGeometry(0.42, 1).translate(0.35, 0.42, 0.2),
  ])!;
  // 꽃 무리: 작은 꽃 다섯 송이 (위를 보는 오각 꽃잎 판 + 가운데 판) — 색은 인스턴스 · 꽃마다 삼각형 10 개
  const flat = (r: number, seg: number, k: number, lift: number) => { const a = (k / 5) * Math.PI * 2 + k, d = k ? 0.2 : 0; return new THREE.CircleGeometry(r, seg).rotateX(-Math.PI / 2).translate(Math.cos(a) * d, 0.42 + (k % 2) * 0.08 + lift, Math.sin(a) * d); };
  const petals = [0, 1, 2, 3, 4].map((k) => flat(0.12, 5, k, 0)), centers = [0, 1, 2, 3, 4].map((k) => flat(0.045, 4, k, 0.008));
  const flowerGeo = mergeGeometries(petals)!, centerGeo = mergeGeometries(centers)!;
  [...petals, ...centers].forEach((g) => g.dispose());
  // 보라 꽃대 (루피너스): 줄기 위로 가늘어지는 꽃송이 (원뿔 + 끝 방울)
  const spikeGeo = mergeGeometries([new THREE.ConeGeometry(0.12, 0.75, 5).translate(0, 0.78, 0), new THREE.CylinderGeometry(0.02, 0.02, 0.45, 3).translate(0, 0.22, 0)])!;
  const leafMat = standard(0xffffff), bushMat = standard(0xffffff), flowerMat = standard(0xffffff), centerMat = standard(0xfff3c4), spikeMat = standard(0xffffff);

  const m = (x: number, z: number, yaw: number, sc: number) => new THREE.Matrix4().compose(new THREE.Vector3(x, 0.05, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(sc, sc, sc));
  const leafM: THREE.Matrix4[] = [], leafC: THREE.Color[] = [], bushM: THREE.Matrix4[] = [], bushC: THREE.Color[] = [];
  const flowerM: THREE.Matrix4[] = [], flowerC: THREE.Color[] = [], spikeM: THREE.Matrix4[] = [], spikeC: THREE.Color[] = [];
  const FLOWER = ['#7f9cff', '#6f8cf5', '#b48af0', '#ffffff', '#9fb4ff', '#d7a8ff'];
  spots.forEach((sp, i) => {
    const c = Math.cos(sp.yaw), sn = Math.sin(sp.yaw);
    // 화단 안의 한 점: along = 길 방향(±1.2 m), across = 화단 폭 안 (-0.5 ~ 0.5 → 폭)
    const at = (along: number, across: number): [number, number] => [sp.x + sn * along + c * across * sp.width, sp.z + c * along - sn * across * sp.width];
    const wide = sp.width > 1.4;
    if (i % 3 === 0 || !wide) { // 둥근 덤불: 군데군데 (좁은 화단은 작게)
      const [x, z] = at((rand() - 0.5) * 0.8, wide ? 0.15 : 0);
      bushM.push(m(x, z, rand() * 6.3, wide ? 0.9 + rand() * 0.35 : 0.55)); bushC.push(new THREE.Color(rand() < 0.5 ? '#5fae5a' : '#6dbb5e'));
      if (wide) for (let k = 0; k < 3; k++) { // 덤불에 파란 꽃
        const [fx, fz] = at((rand() - 0.5) * 0.9, 0.15 + (rand() - 0.5) * 0.5);
        flowerM.push(new THREE.Matrix4().compose(new THREE.Vector3(fx, 0.55 + rand() * 0.4, fz), new THREE.Quaternion(), new THREE.Vector3(0.8, 0.8, 0.8))); flowerC.push(new THREE.Color(FLOWER[k % 2]));
      }
    }
    for (let k = 0; k < (wide ? 2 : 1); k++) {
      const [x, z] = at((rand() - 0.5) * 2.2, (rand() - 0.5) * 0.8);
      leafM.push(m(x, z, rand() * 6.3, 0.85 + rand() * 0.5)); leafC.push(new THREE.Color(rand() < 0.5 ? '#8fd16a' : '#7cc35e'));
    }
    for (let k = 0; k < (wide ? 2 : 1); k++) {
      const [x, z] = at((rand() - 0.5) * 2.2, (rand() - 0.5) * 0.85);
      flowerM.push(m(x, z, rand() * 6.3, 0.9 + rand() * 0.4)); flowerC.push(new THREE.Color(FLOWER[Math.floor(rand() * FLOWER.length)]));
    }
    if (wide && rand() < 0.45) {
      const [x, z] = at((rand() - 0.5) * 2, -0.25 + rand() * 0.2);
      for (let k = 0; k < 3; k++) { spikeM.push(m(x + (rand() - 0.5) * 0.4, z + (rand() - 0.5) * 0.4, 0, 0.8 + rand() * 0.4)); spikeC.push(new THREE.Color(rand() < 0.7 ? '#9a6be0' : '#c58cf0')); }
    }
  });
  tiles(group, 'SeaBedLeaves', leafGeo, leafMat, leafM, leafC, 150, false, 100);
  tiles(group, 'SeaBedBushes', bushGeo, bushMat, bushM, bushC, 220, true, 100);
  tiles(group, 'SeaBedFlowers', flowerGeo, flowerMat, flowerM, flowerC, 130, false, 100);
  tiles(group, 'SeaBedFlowerCenters', centerGeo, centerMat, flowerM, null, 70, false, 100);
  tiles(group, 'SeaBedSpikes', spikeGeo, spikeMat, spikeM, spikeC, 150, false, 100);
  return { group, disposables: [leafGeo, bushGeo, flowerGeo, centerGeo, spikeGeo, leafMat, bushMat, flowerMat, centerMat, spikeMat] };
}

// --------------------------------------------------------------------------------------------
// 바다: 바닥 · 수면 · 물속 · 물고기 · 바위섬
// --------------------------------------------------------------------------------------------

export interface SeaArea {
  /** 코스를 감싸는 상자 (xz). */
  min: THREE.Vector2; max: THREE.Vector2;
  /** (x, z) 에서 가장 가까운 방파제(난간 줄)까지 (m, 도로 쪽은 음수) — seaDistance 로 만든 격자. */
  wallDistance: (x: number, z: number) => number;
}

/** 바다 격자가 코스 상자 바깥으로 나가는 폭 (m) · 거리 격자 칸 (m). */
const SEA_MARGIN = 220, FIELD_CELL = 4;

/**
 * 방파제까지 거리 격자 (4 m 칸): 중심선 샘플 둘레 몇 칸은 정확한 거리, 나머지는 두 번 훑어 퍼뜨림 (8방향 chamfer).
 * 바닥 · 수면 정점(약 3만) · 산호 자리마다 반경 탐색을 하던 것(약 1.2 s)을 수십 ms 로. 사이는 쌍선형 보간.
 */
export function seaDistance(points: readonly { x: number; z: number }[], min: THREE.Vector2, max: THREE.Vector2, offset: number): (x: number, z: number) => number {
  const C = FIELD_CELL, x0 = min.x - SEA_MARGIN - C, z0 = min.y - SEA_MARGIN - C;
  const nx = Math.ceil((max.x - min.x + 2 * SEA_MARGIN) / C) + 3, nz = Math.ceil((max.y - min.y + 2 * SEA_MARGIN) / C) + 3;
  const d = new Float32Array(nx * nz).fill(1e9);
  const R = 4; // 정확히 재는 칸 반경
  for (const p of points) {
    const gx = Math.round((p.x - x0) / C), gz = Math.round((p.z - z0) / C);
    for (let j = Math.max(0, gz - R); j <= Math.min(nz - 1, gz + R); j++) for (let i = Math.max(0, gx - R); i <= Math.min(nx - 1, gx + R); i++) {
      const v = Math.hypot(x0 + i * C - p.x, z0 + j * C - p.z), k = j * nx + i;
      if (v < d[k]) d[k] = v;
    }
  }
  const D = C * Math.SQRT2;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { // 위 · 왼쪽에서
    const k = j * nx + i; let v = d[k];
    if (i > 0) v = Math.min(v, d[k - 1] + C);
    if (j > 0) { v = Math.min(v, d[k - nx] + C); if (i > 0) v = Math.min(v, d[k - nx - 1] + D); if (i < nx - 1) v = Math.min(v, d[k - nx + 1] + D); }
    d[k] = v;
  }
  for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { // 아래 · 오른쪽에서
    const k = j * nx + i; let v = d[k];
    if (i < nx - 1) v = Math.min(v, d[k + 1] + C);
    if (j < nz - 1) { v = Math.min(v, d[k + nx] + C); if (i < nx - 1) v = Math.min(v, d[k + nx + 1] + D); if (i > 0) v = Math.min(v, d[k + nx - 1] + D); }
    d[k] = v;
  }
  return (x, z) => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - x0) / C)), fz = Math.min(nz - 1.001, Math.max(0, (z - z0) / C));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, w = fz - j, k = j * nx + i;
    return (d[k] * (1 - u) + d[k + 1] * u) * (1 - w) + (d[k + nx] * (1 - u) + d[k + nx + 1] * u) * w - offset;
  };
}

const WATER_VERT = /* glsl */ `
  attribute float depth;
  varying float vDepth;
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  void main() {
    vDepth = depth;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;
const WATER_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uShallow, uDeep, uSky, uLamp;
  varying float vDepth;
  varying vec3 vWorld;
  #include <fog_pars_fragment>
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec2 p = vWorld.xz;
    float d = vDepth;
    // 잔잔한 물결 (서로 다른 방향 세 겹)
    float w = sin(p.x * 0.33 + uTime * 1.1) * 0.5 + sin(p.y * 0.27 - uTime * 0.85 + p.x * 0.11) * 0.5 + sin((p.x * 0.7 - p.y * 0.4) * 0.9 + uTime * 1.6) * 0.2;
    vec3 col = mix(uShallow, uDeep, smoothstep(0.0, 1.0, d));
    // 비스듬히 볼수록 노을 하늘이 비침
    vec3 v = normalize(cameraPosition - vWorld);
    float fres = pow(1.0 - clamp(v.y, 0.0, 1.0), 3.0);
    col = mix(col, uSky, 0.08 + 0.45 * fres) + w * 0.018;
    // 방파제 옆: 가로등 빛이 물결에 흔들리며 은은하게
    float lamp = (1.0 - smoothstep(0.0, 0.07, d)) * (0.6 + 0.4 * w);
    col += uLamp * lamp * 0.22;
    // 반짝임: 칸마다 드문드문 흰 점이 깜빡임
    vec2 g = p * 0.8 + vec2(uTime * 0.25, uTime * 0.18);
    vec2 cell = floor(g);
    float h = hash(cell);
    float tw = 0.5 + 0.5 * sin(uTime * 3.0 + h * 40.0);
    float spark = step(0.965, h) * (1.0 - smoothstep(0.04, 0.13, length(fract(g) - 0.5))) * tw;
    col += spark * 0.75;
    float alpha = mix(0.42, 0.95, smoothstep(0.0, 0.7, d));
    alpha = max(alpha, spark * 0.9);
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

export function seaWater(area: SeaArea, rand: () => number): Built {
  const group = new THREE.Group();
  group.name = 'Sea';
  const disposables: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => { disposables.push(x); return x; };

  // 바닥 + 수면 (가까운 칸: 4 m 격자 · 방파제 거리로 높이 · 색 · 물 깊이)
  const margin = SEA_MARGIN, cell = 8; // 8 m 격자 (바닥 · 수면 각 삼각형 약 3.6만)
  const x0 = area.min.x - margin, z0 = area.min.y - margin, x1 = area.max.x + margin, z1 = area.max.y + margin;
  const nx = Math.ceil((x1 - x0) / cell), nz = Math.ceil((z1 - z0) / cell);
  const floor = own(new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2));
  const surf = own(new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, SEA.water.level, (z0 + z1) / 2));
  const fp = floor.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(fp.count * 3), depth = new Float32Array(fp.count);
  const sand = new THREE.Color(SEA.floor.sand), mid = new THREE.Color(SEA.floor.mid), deep = new THREE.Color(SEA.floor.deep), c = new THREE.Color();
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i), z = fp.getZ(i);
    const d = area.wallDistance(x, z);
    fp.setY(i, d < 0 ? SEA.floor.near : floorY(d) + (rand() - 0.5) * 0.25);
    const t = smooth(10, 26, d), u = smooth(26, 70, d);
    c.copy(sand).lerp(mid, t).lerp(deep, u);
    c.toArray(colors, i * 3);
    depth[i] = smooth(1, 75, Math.max(0, d));
  }
  floor.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  floor.computeVertexNormals();
  surf.setAttribute('depth', new THREE.BufferAttribute(depth, 1));
  const floorMesh = new THREE.Mesh(floor, own(standard(0xffffff, { vertexColors: true })));
  floorMesh.name = 'SeaFloor';
  floorMesh.receiveShadow = true;
  floorMesh.userData.cullDistance = 1e9;
  group.add(floorMesh);

  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uTime: { value: 0 },
    uShallow: { value: new THREE.Color(SEA.water.shallow) }, uDeep: { value: new THREE.Color(SEA.water.deep) },
    uSky: { value: new THREE.Color(SEA.water.sky) }, uLamp: { value: new THREE.Color(SEA.water.lamp) },
  }]);
  const waterMat = own(new THREE.ShaderMaterial({ uniforms, vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, depthWrite: false, fog: true }));
  waterMat.toneMapped = false;
  const water = new THREE.Mesh(surf, waterMat);
  water.name = 'SeaSurface';
  water.userData.cullDistance = 1e9;
  water.renderOrder = 1;
  group.add(water);
  // 먼 바다: 가까운 칸 둘레 네 장 (깊은 물 · 불투명에 가깝게), 수평선까지
  const R = 9000;
  const ring = [[x0 - R, z0 - R, x1 + R, z0], [x0 - R, z1, x1 + R, z1 + R], [x0 - R, z0, x0, z1], [x1, z0, x1 + R, z1]].map(([a, b, c2, d]) => {
    const g = new THREE.PlaneGeometry(c2 - a, d - b, 1, 1).rotateX(-Math.PI / 2).translate((a + c2) / 2, SEA.water.level, (b + d) / 2);
    g.setAttribute('depth', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(1), 1));
    return g;
  });
  const farGeo = own(mergeGeometries(ring)!);
  ring.forEach((g) => g.dispose());
  const far = new THREE.Mesh(farGeo, waterMat);
  far.name = 'SeaFar';
  far.frustumCulled = false;
  far.userData.cullDistance = 1e9;
  group.add(far);

  return { group, disposables, tick: (time) => { uniforms.uTime.value = time; } };
}

/** 물속 꾸미기: 산호(가지 · 뇌 · 부채) · 말미잘 · 해초 · 둥근 돌. spots = 바닥 자리 (방파제 옆 얕은 곳 위주). */
export function seaReef(spots: { x: number; y: number; z: number }[], rand: () => number): Built {
  const group = new THREE.Group();
  group.name = 'SeaReef';
  const branch = mergeGeometries([
    new THREE.CylinderGeometry(0.08, 0.14, 0.9, 5).translate(0, 0.45, 0),
    new THREE.CylinderGeometry(0.06, 0.1, 0.6, 5).translate(0, 0.3, 0).rotateZ(0.6).translate(0.08, 0.3, 0),
    new THREE.CylinderGeometry(0.06, 0.1, 0.55, 5).translate(0, 0.27, 0).rotateZ(-0.7).translate(-0.06, 0.25, 0.05),
    new THREE.CylinderGeometry(0.05, 0.09, 0.5, 5).translate(0, 0.25, 0).rotateX(0.6).translate(0, 0.35, 0.05),
    new THREE.SphereGeometry(0.09, 5, 4).translate(0, 0.92, 0),
  ])!;
  const brain = new THREE.IcosahedronGeometry(0.45, 1).scale(1, 0.6, 1).translate(0, 0.18, 0);
  const fan = mergeGeometries([
    new THREE.CircleGeometry(0.55, 9, 0, Math.PI).translate(0, 0.15, 0),
    new THREE.CircleGeometry(0.55, 9, 0, Math.PI).rotateY(Math.PI).translate(0, 0.15, 0),
  ])!;
  const anemone = mergeGeometries([
    new THREE.CylinderGeometry(0.18, 0.22, 0.25, 8).translate(0, 0.12, 0),
    ...Array.from({ length: 8 }, (_, k) => new THREE.ConeGeometry(0.05, 0.32, 4).translate(0, 0.16, 0).rotateZ(0.5).rotateY((k / 8) * Math.PI * 2).translate(0, 0.25, 0)),
  ])!;
  const weed = mergeGeometries([0, 1, 2].map((k) => new THREE.ConeGeometry(0.08, 1.2 - k * 0.25, 4).translate(0, 0.6 - k * 0.12, 0).rotateZ((k - 1) * 0.2).translate((k - 1) * 0.12, 0, 0)))!;
  const stone = new THREE.DodecahedronGeometry(0.4, 0).scale(1, 0.6, 1).translate(0, 0.1, 0);
  const geos = [branch, brain, fan, anemone, weed, stone];
  const mat = standard(0xffffff, { side: THREE.DoubleSide });
  const kinds: { m: THREE.Matrix4[]; c: THREE.Color[] }[] = geos.map(() => ({ m: [], c: [] }));
  const WEIGHT = [3, 2, 2, 2, 3, 2], total = WEIGHT.reduce((a, b) => a + b, 0);
  const H = [1.0, 0.45, 0.7, 0.45, 1.2, 0.35]; // 종류마다 높이 (m, 크기 1)
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  for (const s of spots) {
    let r = rand() * total, k = 0;
    while ((r -= WEIGHT[k]) > 0) k++;
    const sc = 0.9 + rand() * 1.0;
    const sy = Math.min(sc * (k === 4 ? 1 + rand() : 1), (SEA.water.level - 0.3 - s.y) / H[k]); // 물 밖으로 나오지 않게
    if (sy < 0.3) continue;
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    kinds[k].m.push(new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.y, s.z), q, new THREE.Vector3(sc, sy, sc)));
    const col = k === 4 ? (rand() < 0.5 ? '#4fb06c' : '#78c35a') : k === 5 ? (rand() < 0.5 ? '#c9c2b6' : '#aaa59b') : k === 3 ? (rand() < 0.5 ? '#ff8fb1' : '#ffb35c') : SEA.coral[Math.floor(rand() * SEA.coral.length)];
    kinds[k].c.push(new THREE.Color(col));
  }
  const names = ['SeaCoralBranch', 'SeaCoralBrain', 'SeaCoralFan', 'SeaAnemone', 'SeaWeed', 'SeaStone'];
  geos.forEach((g, k) => tiles(group, names[k], g, mat, kinds[k].m, kinds[k].c, k === 5 ? 120 : 150, false, 100));
  return { group, disposables: [...geos, mat] };
}

/**
 * 작은 물고기 무리: 무리마다 고리 모양으로 늘어선 인스턴스(행렬은 처음 한 번만) · 무리를 담은 그룹을 돌려 천천히 헤엄침.
 * (인스턴스 행렬을 매 프레임 다시 올리면 GPU 가 기다려 프레임이 크게 떨어짐 → 그룹 회전 · 높이만 바꿈)
 */
export function seaFish(schools: { x: number; z: number; y: number; r: number }[], rand: () => number): Built {
  const group = new THREE.Group();
  group.name = 'SeaFish';
  const geo = mergeGeometries([
    new THREE.SphereGeometry(0.16, 7, 5).scale(1, 0.75, 0.45),
    new THREE.ConeGeometry(0.11, 0.18, 4).rotateZ(Math.PI / 2).translate(-0.22, 0, 0),
  ])!;
  const mat = standard(0xffffff);
  const PER = 9, COLORS = ['#ff9a4d', '#ffd23f', '#7fd0ee', '#ff8fb1'];
  const pivots: { o: THREE.Object3D; speed: number; y: number; phase: number }[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(1.4, 1.4, 1.4);
  schools.forEach((s, k) => {
    const pivot = new THREE.Group();
    pivot.position.set(s.x, s.y, s.z);
    const mesh = new THREE.InstancedMesh(geo, mat, PER);
    mesh.name = 'SeaFishSchool';
    const dir = k % 2 ? 1 : -1; // 무리마다 도는 방향
    for (let i = 0; i < PER; i++) {
      const a = i * 0.32 + rand() * 0.1, r = s.r + (rand() - 0.5) * 1.6;
      // 원 위 · 머리(+x)가 접선 방향
      q.setFromAxisAngle(up, -a + (dir > 0 ? -Math.PI / 2 : Math.PI / 2));
      mesh.setMatrixAt(i, m.compose(new THREE.Vector3(Math.cos(a) * r, (rand() - 0.5) * 0.5, Math.sin(a) * r), q, sc));
      mesh.setColorAt(i, new THREE.Color(COLORS[k % 4]));
    }
    mesh.userData.cullDistance = 160;
    pivot.add(mesh);
    group.add(pivot);
    pivots.push({ o: pivot, speed: (0.13 + rand() * 0.05) * dir, y: s.y, phase: rand() * 6 });
  });
  const tick = (time: number) => {
    for (const p of pivots) { p.o.rotation.y = -time * p.speed + p.phase; p.o.position.y = p.y + Math.sin(time * 0.9 + p.phase) * 0.12; }
  };
  return { group, disposables: [geo, mat], tick };
}

/** 멀리 바위섬: 짙은 회색 각진 바위 덩어리 (꼭대기에 풀 조금). */
export function seaRocks(spots: { x: number; z: number; r: number }[], rand: () => number): Built {
  const group = new THREE.Group();
  group.name = 'SeaRocks';
  const M = new Merger({ round: false });
  const ROCK = ['#4b4e57', '#5a5d66', '#666a72', '#43464e'];
  for (const s of spots) {
    const n = 4 + Math.floor(rand() * 4);
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2, d = k ? s.r * (0.25 + rand() * 0.55) : 0;
      const rr = s.r * (k ? 0.3 + rand() * 0.35 : 0.55), h = rr * (0.8 + rand() * 0.9);
      const x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
      M.geom(new THREE.DodecahedronGeometry(1, 0), ROCK[Math.floor(rand() * ROCK.length)], x, SEA.water.level - rr * 0.35 + h * 0.3, z, rand() * 6, rr, h, rr * (0.8 + rand() * 0.3), rand() * 0.3, rand() * 0.3);
      if (!k) M.geom(new THREE.IcosahedronGeometry(1, 0), '#6fae5a', x, SEA.water.level + h * 0.95, z, 0, rr * 0.45, rr * 0.18, rr * 0.4);
    }
  }
  const geo = M.geometry();
  const mat = standard(0xffffff, { vertexColors: true, flatShading: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'SeaRockIslands';
  mesh.castShadow = true;
  mesh.userData.cullDistance = 1e9;
  group.add(mesh);
  return { group, disposables: [geo, mat] };
}

// --------------------------------------------------------------------------------------------
// 나무 부두
// --------------------------------------------------------------------------------------------

export interface PierFrame { p: THREE.Vector3; t: THREE.Vector3; out: THREE.Vector3; wall: number }

/**
 * 출발 · 결승 구간 바깥 나무 부두. frames = 부두가 붙는 코스 샘플 (중심점 · 진행 방향 · 바깥 방향 · 난간까지 거리).
 * 돌려주는 seats: 관중 자리 (부두 안쪽 절반 · 트랙을 봄).
 */
export function seaPier(frames: PierFrame[], rand: () => number): Built & { seats: THREE.Matrix4[] } {
  const group = new THREE.Group();
  group.name = 'SeaPier';
  const DECK = 0.28, W = 16, IN = 0.75; // 판자 높이 · 폭 · 난간에서 떨어진 거리
  const M = new Merger({ round: false });
  const L = new Merger({ round: false }); // 빛나는 등불 유리
  const seats: THREE.Matrix4[] = [];
  const at = (f: PierFrame, along: number, lat: number, y = DECK) => new THREE.Vector3().copy(f.p).addScaledVector(f.t, along).addScaledVector(f.out, f.wall + IN + lat).setY(y);
  const yawOf = (f: PierFrame) => Math.atan2(f.t.x, f.t.z);

  // 판자 바닥: 짧은 판자(길 방향 0.5 m)를 프레임마다 다섯 장 · 세 가지 나무색
  const deckGeo = new THREE.BufferGeometry();
  {
    const pos: number[] = [], col: number[] = [], c = new THREE.Color();
    const quad = (a: THREE.Vector3, b: THREE.Vector3, cc: THREE.Vector3, d: THREE.Vector3, color: string) => {
      c.set(color);
      for (const v of [a, b, cc, b, d, cc]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
    };
    for (let k = 0; k < frames.length - 1; k++) {
      const f = frames[k], g = frames[k + 1];
      for (let s = 0; s < 5; s++) {
        const t0 = s / 5, t1 = (s + 0.92) / 5; // 판자 사이 틈
        const lerp = (lat: number, t: number) => at(f, 0, lat).lerp(at(g, 0, lat), t);
        const color = SEA.wood[(k * 5 + s) % 3];
        quad(lerp(0, t0), lerp(W, t0), lerp(0, t1), lerp(W, t1), color);
        // 판자 앞면 (바다 쪽 끝 두께)
        const o0 = lerp(W, t0), o1 = lerp(W, t1);
        quad(o0, o0.clone().setY(DECK - 0.22), o1, o1.clone().setY(DECK - 0.22), SEA.woodDk);
      }
    }
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    deckGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    deckGeo.computeVertexNormals();
  }
  // 판자 밑 틈새 그늘 (어두운 판 한 장)
  for (let k = 0; k < frames.length - 1; k += 1) {
    const f = frames[k], c = at(f, 1.25, W / 2, DECK - 0.12);
    M.box(W, 0.06, 2.6, '#6e4a2e', c.x, c.y, c.z, yawOf(f) + Math.PI / 2);
  }
  // 기둥 (5 m 마다 세 줄) + 가로 받침
  for (let k = 0; k < frames.length; k += 2) {
    const f = frames[k];
    for (const lat of [0.6, W / 2, W - 0.4]) {
      const b = at(f, 0, lat, 0);
      M.cyl(0.2, 0.24, 7.4, SEA.woodDk, b.x, DECK - 3.85, b.z, 5);
    }
    const c = at(f, 0, W / 2, DECK - 0.4);
    M.box(W, 0.22, 0.3, SEA.woodDk, c.x, c.y, c.z, yawOf(f) + Math.PI / 2);
  }
  // 바다 쪽 끝 난간 (나무 기둥 + 가로대) — 잔교 자리는 비움
  const jetties = [Math.floor(frames.length * 0.22), Math.floor(frames.length * 0.68)];
  for (let k = 0; k < frames.length - 1; k++) {
    if (jetties.some((j) => Math.abs(k - j) <= 1)) continue;
    const f = frames[k], g = frames[k + 1];
    const a = at(f, 0, W - 0.25), b = at(g, 0, W - 0.25);
    M.box(0.16, 1.0, 0.16, SEA.woodDk, a.x, DECK + 0.5, a.z, yawOf(f));
    const mid = a.clone().add(b).multiplyScalar(0.5), len = a.distanceTo(b) + 0.1, yaw = Math.atan2(b.x - a.x, b.z - a.z);
    M.box(0.1, 0.1, len, SEA.wood[0], mid.x, DECK + 0.95, mid.z, yaw);
    M.box(0.08, 0.08, len, SEA.wood[1], mid.x, DECK + 0.55, mid.z, yaw);
  }
  // 잔교 둘: 바다로 22 m · 끝에 사다리 · 말뚝
  for (const j of jetties) {
    const f = frames[j], yaw = Math.atan2(f.out.x, f.out.z);
    const len = 22, w = 3.2;
    for (let s = 0; s < len / 0.5; s++) {
      const c = at(f, 0, W + 0.25 + s * 0.5);
      M.box(w, 0.08, 0.44, SEA.wood[s % 3], c.x, DECK, c.z, yaw);
    }
    for (let s = 0; s <= len; s += 3.5) for (const side of [-1, 1]) {
      const c = at(f, side * (w / 2 - 0.1), W + 0.3 + s, 0);
      M.cyl(0.17, 0.2, 7.4, SEA.woodDk, c.x, DECK - 3.85, c.z, 5);
      M.cyl(0.13, 0.13, 0.5, SEA.woodDk, c.x, DECK + 0.25, c.z, 5);
    }
    // 사다리: 끝에서 물로
    const e = at(f, 0, W + len + 0.15, 0);
    for (const side of [-0.32, 0.32]) {
      const r = e.clone().addScaledVector(f.t, side);
      M.box(0.07, 2.2, 0.07, SEA.woodDk, r.x, DECK - 0.7, r.z, yaw);
    }
    for (let y = DECK - 1.6; y <= DECK + 0.2; y += 0.36) M.box(0.06, 0.05, 0.64, SEA.wood[1], e.x, y, e.z, yaw);
    // 잔교 끝 등불
    const lp = at(f, -w / 2 + 0.15, W + len - 0.5);
    lantern(M, L, lp.x, DECK, lp.z);
  }
  // 소품 · 관중: 부두 바깥 절반에 소품, 안쪽에 관중
  const props: [string, number][] = [['barrels', 3], ['crates', 3], ['bollard', 2], ['bench', 2], ['lantern', 2]];
  const total = props.reduce((a, [, w]) => a + w, 0);
  for (let k = 1; k < frames.length - 1; k++) {
    const f = frames[k], yaw = yawOf(f);
    if (k % 2 === 0) {
      let r = rand() * total, kind = props[0][0];
      for (const [name, w] of props) if ((r -= w) <= 0) { kind = name; break; }
      const c = at(f, (rand() - 0.5) * 1.5, 9 + rand() * 5);
      if (kind === 'barrels') for (let n = 0; n < 1 + Math.floor(rand() * 3); n++) barrel(M, c.x + (n % 2) * 0.8, DECK, c.z + Math.floor(n / 2) * 0.8);
      else if (kind === 'crates') { crate(M, c.x, DECK, c.z, yaw + rand() * 0.4, 0.9); if (rand() < 0.6) crate(M, c.x + 0.1, DECK + 0.9, c.z + 0.05, yaw + rand(), 0.7); }
      else if (kind === 'bollard') { const e = at(f, 0, W - 1.1); bollard(M, e.x, DECK, e.z); }
      else if (kind === 'bench') bench(M, c.x, DECK, c.z, yaw);
      else lantern(M, L, c.x, DECK, c.z);
    }
    // 관중 두세 줄 (트랙 쪽을 봄)
    for (let row = 0; row < 3; row++) {
      if (rand() < 0.35) continue;
      const s = at(f, (rand() - 0.5) * 1.6, 1.6 + row * 1.6 + rand() * 0.3, DECK + 0.02);
      const look = Math.atan2(f.out.x, f.out.z) + (rand() - 0.5) * 0.5; // 관중 모델 앞 = -Z (Track.buildSpectatorBanks 와 같게) → 트랙 쪽
      seats.push(new THREE.Matrix4().compose(s, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), look), new THREE.Vector3(1, 1, 1)));
    }
  }
  // 난간에 거는 작은 나무 간판 (글씨 없이 그림: 물고기 · 조개 · 닻 · 물결)
  for (let k = 3; k < frames.length - 3; k += 6) {
    const f = frames[k], c = at(f, 0, -IN - 0.15, 0.62), yaw = Math.atan2(f.out.x, f.out.z);
    signBoard(M, c.x, c.y, c.z, yaw, Math.floor(k / 6) % 4);
  }

  const geo = mergeGeometries([deckGeo, M.geometry()].map((g) => { g.deleteAttribute('uv'); g.deleteAttribute('lit'); return g; }))!;
  deckGeo.dispose();
  const mat = standard(0xffffff, { vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'SeaPierDeck';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  const disposables: { dispose(): void }[] = [geo, mat];
  if (!L.empty) {
    const lg = L.geometry(), lm = new THREE.MeshBasicMaterial({ vertexColors: true });
    const lights = new THREE.Mesh(lg, lm);
    lights.name = 'SeaPierLanterns';
    group.add(lights);
    disposables.push(lg, lm);
  }
  return { group, disposables, seats };
}

function barrel(M: Merger, x: number, y: number, z: number): void {
  M.cyl(0.34, 0.3, 0.85, '#b5824f', x, y + 0.43, z, 12);
  for (const h of [0.15, 0.7]) M.cyl(0.36, 0.36, 0.06, '#5d4b3f', x, y + h, z, 12);
}
function crate(M: Merger, x: number, y: number, z: number, yaw: number, s: number): void {
  M.box(s, s, s, '#c99668', x, y + s / 2, z, yaw);
  M.box(s + 0.04, 0.1, s + 0.04, '#9a6c45', x, y + s - 0.05, z, yaw);
  M.box(s + 0.04, 0.1, s + 0.04, '#9a6c45', x, y + 0.05, z, yaw);
}
function bollard(M: Merger, x: number, y: number, z: number): void {
  M.cyl(0.22, 0.25, 0.6, '#5d4b3f', x, y + 0.3, z, 10);
  M.cyl(0.28, 0.28, 0.08, '#4a3b30', x, y + 0.62, z, 10);
  M.geom(new THREE.TorusGeometry(0.27, 0.07, 6, 14), '#e8d2a0', x, y + 0.32, z, 0, 1, 1, 1, Math.PI / 2);
  M.geom(new THREE.TorusGeometry(0.27, 0.07, 6, 14), '#e8d2a0', x, y + 0.45, z, 0, 1, 1, 1, Math.PI / 2);
}
function bench(M: Merger, x: number, y: number, z: number, yaw: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const o = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c];
  for (const lz of [-0.12, 0, 0.12]) { const [px, pz] = o(0, lz); M.box(0.11, 0.05, 1.6, '#c08a56', px, y + 0.42, pz, yaw); }
  for (const lz of [-0.7, 0.7]) { const [px, pz] = o(0, lz); M.box(0.36, 0.42, 0.07, '#5d4b3f', px, y + 0.21, pz, yaw); }
}
function lantern(M: Merger, L: Merger, x: number, y: number, z: number): void {
  M.cyl(0.06, 0.08, 2.4, '#5d4b3f', x, y + 1.2, z, 8);
  M.box(0.5, 0.06, 0.06, '#5d4b3f', x + 0.22, y + 2.35, z);
  M.cyl(0.14, 0.17, 0.08, '#2c2a30', x + 0.42, y + 2.06, z, 8);
  M.cyl(0.04, 0.04, 0.12, '#2c2a30', x + 0.42, y + 2.3, z, 6);
  L.cyl(0.13, 0.13, 0.3, SEA.bulb, x + 0.42, y + 1.86, z, 8);
  M.cyl(0.16, 0.13, 0.06, '#2c2a30', x + 0.42, y + 1.69, z, 8);
}
/** 글씨 없는 나무 간판: 판 + 테 + 그림 하나 (0 물고기 · 1 조개 · 2 닻 · 3 물결), 판 앞이 yaw 반대(트랙 쪽). */
function signBoard(M: Merger, x: number, y: number, z: number, yaw: number, pic: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // 판 앞면(트랙 쪽)으로 살짝 나온 그림: 판 법선 = -out
  const f = (lx: number, ly: number, dz = -0.07): [number, number, number] => [x + lx * c + dz * s, y + ly, z - lx * s + dz * c];
  M.box(1.5, 0.75, 0.08, '#c99668', x, y, z, yaw);
  M.box(1.6, 0.08, 0.1, '#8a5e3c', x, y + 0.4, z, yaw);
  M.box(1.6, 0.08, 0.1, '#8a5e3c', x, y - 0.4, z, yaw);
  if (pic === 0) { const p = f(-0.05, 0); M.sphere(0.22, '#ff9a4d', p[0], p[1], p[2], 1.3, 0.75, 0.3); const t = f(0.36, 0); M.geom(new THREE.ConeGeometry(0.14, 0.24, 3), '#ff9a4d', t[0], t[1], t[2], yaw, 1, 1, 0.3, 0, -Math.PI / 2); }
  else if (pic === 1) { for (let k = -2; k <= 2; k++) { const p = f(k * 0.08, 0.02 + Math.abs(k) * -0.03); M.box(0.07, 0.42 - Math.abs(k) * 0.07, 0.04, '#ffb3c7', p[0], p[1], p[2], yaw, 0, k * 0.25); } }
  else if (pic === 2) { const a = f(0, 0.05); M.box(0.07, 0.48, 0.04, '#3d6fa8', a[0], a[1], a[2], yaw); const b = f(0, 0.22); M.box(0.32, 0.06, 0.04, '#3d6fa8', b[0], b[1], b[2], yaw); const d = f(0, -0.2); M.box(0.42, 0.07, 0.04, '#3d6fa8', d[0], d[1], d[2], yaw); }
  else for (let k = 0; k < 3; k++) { const p = f(-0.4 + k * 0.4, 0); M.geom(new THREE.TorusGeometry(0.16, 0.035, 5, 10, Math.PI), '#4fb3d9', p[0], p[1], p[2], yaw); }
}
