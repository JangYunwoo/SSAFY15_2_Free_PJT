import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Merger, vcMat } from '../../game/city.js';
import { cart, gumball, planterBox, wateringCan } from '../../game/shopFront.js';
import { duckBoatGeometry } from '../../game/animalModels.js';
import type { DecorKind, IslandTheme } from './islandTheme';

/**
 * 동글스울 그림체 레이스의 길가 소품 (테마별, world/islandTheme): 섬 상점 소품(game/shopFront) · 섬 오리배(game/animalModels)를
 * 그대로 써서 레이싱 크기(섬보다 약 1.7배)로 키워 벽 뒤 빈 땅에 놓는다.
 * 같은 칸(150 m)의 소품은 한 덩어리로 합쳐 칸마다 멀면 안 그림 (Track 의 거리 컬링).
 * 재질은 섬 정점색 툰(vcMat)을 복제해 톤 매핑만 끔 (섬 화면과 같은 색).
 */
const SCALE = 1.7;
const CELL = 80;

type Spot = { x: number; y: number; z: number; yaw: number };

const cache = new Map<string, THREE.BufferGeometry>();

/** 소품 하나 (원점 · 섬 크기) → 위치 · 색 · 법선만 남긴 geometry. */
function propGeometry(kind: DecorKind, variant: number): THREE.BufferGeometry {
  const key = `${kind}:${variant}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const M = new Merger();
  const P = ['#ff8fa3', '#ffd166', '#7fd0ee', '#c3a6ff', '#9be08a'];
  const c = P[variant % P.length];
  switch (kind) {
    case 'lamp': // 섬 가로등: 갈색 기둥 · 따뜻한 등
      M.cyl(0.05, 0.08, 2.0, '#8a5a3a', 0, 1.0, 0, 8); M.box(0.3, 0.06, 0.3, '#8a5a3a', 0, 2.02, 0); M.sphere(0.15, '#fff3cf', 0, 2.18, 0); M.cyl(0.18, 0.22, 0.12, '#8a5a3a', 0, 0.06, 0, 10);
      break;
    case 'bench': // 섬 벤치: 나무 판 · 갈색 다리 · 등받이
      for (const z of [-0.12, 0, 0.12]) M.box(1.5, 0.05, 0.11, '#c08a56', 0, 0.38, z);
      for (const y of [0.55, 0.68]) M.box(1.5, 0.09, 0.05, '#c08a56', 0, y, -0.2);
      for (const x of [-0.65, 0.65]) { M.box(0.06, 0.38, 0.32, '#5d4b3f', x, 0.19, 0); M.box(0.06, 0.6, 0.05, '#5d4b3f', x, 0.4, -0.2); }
      break;
    case 'planter':
      planterBox(M, { x: 0, z: 0, w: 1.1 });
      break;
    case 'stall': // 길가 노점: 크림 진열대 · 줄무늬 지붕(두 색 번갈아) · 과일 상자
      M.box(1.6, 0.8, 0.7, '#fff3dc', 0, 0.4, 0); M.box(1.7, 0.06, 0.8, '#c98a50', 0, 0.82, 0);
      for (const x of [-0.75, 0.75]) M.cyl(0.04, 0.04, 1.3, '#8a5a3a', x, 1.45, 0.3, 6);
      for (let i = 0; i < 6; i++) M.box(0.3, 0.06, 0.95, i % 2 ? '#ffffff' : c, -0.75 + i * 0.3, 2.12, 0.05, 0, 0.18);
      for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) M.sphere(0.08, P[(i + k + variant) % P.length], -0.4 + i * 0.4 + (k - 1) * 0.1, 0.92, (k - 1) * 0.12);
      break;
    case 'cart':
      cart(M, { x: 0, z: 0, ry: 0 });
      break;
    case 'gumball':
      gumball(M, { x: 0, z: 0, col: c });
      break;
    case 'can':
      wateringCan(M, { x: 0, z: 0 });
      break;
    case 'flowers': // 둥근 꽃밭: 흙 테 · 잎 · 알록달록 꽃
      M.cyl(0.9, 0.95, 0.16, '#a8743f', 0, 0.08, 0, 18); M.cyl(0.82, 0.82, 0.08, '#6fb04f', 0, 0.16, 0, 18);
      for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 + variant, r = 0.25 + (i % 3) * 0.2; M.sphere(0.11, P[(i + variant) % P.length], Math.cos(a) * r, 0.28, Math.sin(a) * r); }
      break;
    case 'lantern': // 벚꽃길 등불 줄: 기둥 둘 · 둥근 종이 등 셋
      for (const x of [-1.2, 1.2]) M.cyl(0.05, 0.06, 2.2, '#8a5a3a', x, 1.1, 0, 6);
      M.box(2.4, 0.03, 0.03, '#8a5a3a', 0, 2.1, 0);
      for (const x of [-0.7, 0, 0.7]) M.sphere(0.2, x === 0 ? '#ffd166' : '#ff8fa3', x, 1.8, 0, 1, 1.2, 1);
      break;
    case 'petals': // 떨어진 벚꽃잎 무더기 (납작한 분홍 점)
      for (let i = 0; i < 9; i++) { const a = i * 2.39 + variant, r = 0.3 + (i % 3) * 0.35; M.sphere(0.22, i % 3 ? '#ffc2d4' : '#ff9eb5', Math.cos(a) * r, 0.03, Math.sin(a) * r, 1, 0.12, 1); }
      break;
    case 'leaves': // 단풍잎 무더기 (주황 · 노랑 · 빨강)
      for (let i = 0; i < 9; i++) { const a = i * 2.39 + variant, r = 0.25 + (i % 3) * 0.3; M.sphere(0.26, ['#ff9a4a', '#ffc94a', '#e8603c'][i % 3], Math.cos(a) * r, 0.05, Math.sin(a) * r, 1, 0.22, 1); }
      break;
    case 'bush': // 둥근 덤불 세 덩이
      for (const [x, z, s] of [[0, 0, 0.55], [0.5, 0.2, 0.42], [-0.45, 0.15, 0.4]]) M.sphere(s, x ? '#5aa853' : '#4f9a48', x, s * 0.75, z, 1.1, 0.85, 1.1);
      break;
    case 'crops': // 텃밭 한 줄: 흙 두둑 · 잎 · 열매(빨강 · 노랑 · 주황)
      M.box(2.6, 0.18, 0.7, '#9a6a42', 0, 0.09, 0);
      for (let i = 0; i < 6; i++) { const x = -1.05 + i * 0.42; M.sphere(0.17, '#6fb04f', x, 0.3, 0, 1, 0.8, 1); M.sphere(0.08, ['#e8413a', '#ffd23f', '#ff8a3d'][variant % 3], x + 0.06, 0.42, 0.08); }
      break;
    case 'hay': // 건초 더미: 둥근 원기둥 (눕힘)
      M.geom(new THREE.CylinderGeometry(0.5, 0.5, 1.0, 16).rotateZ(Math.PI / 2), '#f2cf73', 0, 0.5, 0);
      M.geom(new THREE.CylinderGeometry(0.42, 0.42, 1.02, 16).rotateZ(Math.PI / 2), '#e6b95a', 0, 0.5, 0);
      break;
    case 'fence': // 크림 나무 울타리 한 칸
      for (const x of [-1.2, -0.6, 0, 0.6, 1.2]) M.box(0.12, 0.8, 0.08, '#fff3dc', x, 0.4, 0);
      for (const y of [0.3, 0.6]) M.box(2.5, 0.08, 0.06, '#fff3dc', 0, y, 0);
      break;
    case 'pond': // 작은 연못: 모래 테 · 물 (오리배는 따로)
      M.cyl(2.6, 2.7, 0.08, '#ead7a4', 0, 0.04, 0, 28); M.cyl(2.3, 2.3, 0.1, '#7fd0ee', 0, 0.06, 0, 28);
      for (let i = 0; i < 5; i++) { const a = i * 1.3 + variant; M.cyl(0.03, 0.03, 0.7, '#6fb04f', Math.cos(a) * 2.45, 0.35, Math.sin(a) * 2.45, 4); }
      break;
  }
  const g = M.geometry();
  g.deleteAttribute('lit'); // 밤 창문 불빛 표시 (레이싱에는 없음) · 합칠 때 속성을 맞춤
  if (g.attributes.uv) g.deleteAttribute('uv');
  cache.set(key, g);
  return g;
}

/** 섬 오리배 (game/animalModels · 노랑) — 소품과 합칠 수 있게 속성을 맞춘 복사본. */
let DUCK: THREE.BufferGeometry | null = null;
function duckGeometry(): THREE.BufferGeometry {
  if (DUCK) return DUCK;
  const g = (duckBoatGeometry('#ffd23f', '#e0a91e') as THREE.BufferGeometry).clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
  return (DUCK = g.index ? g.toNonIndexed() : g);
}

function pick(list: [DecorKind, number][], r: number): DecorKind {
  const total = list.reduce((a, [, w]) => a + w, 0);
  let x = r * total;
  for (const [k, w] of list) if ((x -= w) <= 0) return k;
  return list[list.length - 1][0];
}

/**
 * spots: 벽 뒤 빈 땅 자리 (Track.islandDecorSpots) · 테마 비율대로 소품을 고르고 칸마다 합침.
 * 연못 자리에는 오리배 한두 척 (섬 오리배 모델 · 인스턴스).
 */
export function buildIslandDecor(theme: IslandTheme, spots: Spot[], rand: () => number): { group: THREE.Group; disposables: { dispose(): void }[] } {
  const group = new THREE.Group();
  group.name = 'IslandDecor';
  const disposables: { dispose(): void }[] = [];
  if (!spots.length) return { group, disposables };
  const src = vcMat() as THREE.Material;
  const mat = src.clone();
  mat.onBeforeCompile = src.onBeforeCompile;
  mat.customProgramCacheKey = src.customProgramCacheKey;
  mat.toneMapped = false;
  disposables.push(mat);
  const cells = new Map<string, THREE.BufferGeometry[]>();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), s = new THREE.Vector3(SCALE, SCALE, SCALE);
  for (const p of spots) {
    const kind = pick(theme.decor, rand());
    const variant = Math.floor(rand() * 5);
    q.setFromAxisAngle(up, p.yaw + (kind === 'bench' || kind === 'fence' || kind === 'stall' || kind === 'lantern' ? 0 : rand() * Math.PI * 2));
    m.compose(new THREE.Vector3(p.x, p.y, p.z), q, s);
    const g = propGeometry(kind, variant).clone().applyMatrix4(m);
    const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(g);
    if (kind === 'pond') {
      const n = 1 + Math.floor(rand() * 2);
      for (let k = 0; k < n; k++) {
        const a = rand() * Math.PI * 2, r = 1.6;
        const dm = new THREE.Matrix4().compose(new THREE.Vector3(p.x + Math.cos(a) * r * (k ? -1 : 1), p.y + 0.05, p.z + Math.sin(a) * r), new THREE.Quaternion().setFromAxisAngle(up, rand() * 6.3), s);
        (cells.get(key) ?? cells.set(key, []).get(key)!).push(duckGeometry().clone().applyMatrix4(dm)); // 오리배도 그 칸에 합침 (멀면 같이 안 그림)
      }
    }
  }
  for (const list of cells.values()) {
    const merged = mergeGeometries(list)!;
    list.forEach((g) => g.dispose());
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, mat);
    mesh.userData.cullDistance = 170; // 멀면 안 그림 (Track 거리 컬링)
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    disposables.push(merged);
  }
  return { group, disposables };
}
