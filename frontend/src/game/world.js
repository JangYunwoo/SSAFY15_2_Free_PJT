import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { spotRng } from './rng.js';
import { rng, canvasTexture, waterTexture, plankTexture, signTexture, GROUND, groundDetail, DETAIL_SPAN } from './textures.js';
import { toonMat, rbox, soft, basic, blobShadow, stylize, U } from './toon.js';
import { Avatar, npcLook } from './character.js';
import { SeoulMap, LANDMARKS, T, WK, ZN, EX, NX, NZ, HX, HZ, GU, PERSON, W as wide, WXZ, WORLD_SCALE, nearLandmark, onGangwonIsland } from './seoulMap.js';
import { warpZ } from './mapConst.js';
import { duckDockZ } from './duckDock.js';
import { buildTrees, buildBridges, vcMat, vcMatFor, treeGeometry } from './city.js';
import { flowerGeometries, lampGeometries, lampBannerMaterial } from './nature.js';
import { FLOWER_DETAIL_DISTANCE, TREE_DETAIL_DISTANCE, WorldTransitionBudget, selectWorldCellVisibility, selectWorldDetailGeometry } from './worldDetail.js';
import { duckBoatGeometry } from './animalModels.js';
import { buildLandmarks } from './landmarks.js';
import { buildGangwonCasino } from './gangwonCasino.js';
import { buildFarmIsland } from './farmIslandScene.js';
import { buildRealtyOffice } from './realtyOffice.js';
import { buildHanParks } from './hanParkScene.js';
import { buildDowntown } from './gangnamCityScene.js';
import { buildMulticampus } from './multicampusScene.js';
import { buildIndustrial } from './gasanIndustrialScene.js';
import { buildLicenseYard } from './licenseYardScene.js';
import { onCourse } from './licenseYard.js';
import { buildPlateau } from './licenseHillScene.js';
import { buildBotanicPark } from './botanicParkScene.js';
import { HAN_PARKS, hanParkAt, bareHanPark } from './hanParks.js';
import { onFarmIsland } from './farmIsland.js';
import { buildVillagers } from './npcs.js';
import { buildProps, PROP_ROAD_EDGE } from './props.js';
import { field, softField, sample, groundMasks, visibleTerrain, wangsimniStreamWater } from './terrainSurface.js';
import { passableAt, clearOfColliders } from './collision.js';
import { bridgePlaces } from './bridgePlaces.js';
import { fountainJets, strayGlows, lampMapTexture } from './glowSpots.js';
import { BanpoFountain } from './banpoFountain.js';
import { clearOfResidences, RESIDENCE_LAMPS } from '../data/residences.js';
import { clearOfLots } from '../data/propertyLots.js';
import { trackNear, TRACK_PROP_CLEAR } from './tramPlan.js';
import { bakeTrackDistance, STRIP_HW, STRIP_OUTER } from './railStrip.js';
import { inYeouidoOutline } from './yeouidoFloor.js';
import { buildYeouidoRestSpots } from './yeouidoRestSpot.js';
import { buildRoadSurface } from './roadSurface.js';
import { smoothRoads, bakeRoads, junctions, trimTEnds, bridgeTapers } from './roadNetwork.js';
import { roadBridges } from './roadBridges.js';
import { terrain, minimapShade } from './terrainHeight.js';
import { terrainPlane, placePlane } from './terrainMesh.js';
import ROADS from '../data/roads.json';
import { SHADOW_SNAP_TEXELS, snapShadowCenter } from './shadowSnap.js';
import { configureWorldShadow } from './worldShadow.js';
import { insideArenaFlowerClearance } from './coopSiteLayout.js';
import { WORLD_DECOR_CELL, WorldCellActivationIndex, worldCellBounds, worldCellEdgeDistance, worldCellKey } from './worldCells.js';

// ============================================================
//  동글서울 월드: 실제 서울 모양(25개 구)의 섬 + 한강 + 다리 + 명소 + 미니게임 입구
//  땅은 둥글둥글한 잔디·모래·흙길, 빈 땅은 동글 나무와 꽃 (쓸모없는 건물은 없음)
// ============================================================

// ---------- 공용 소품 (미니게임·랜드마크가 같이 씀) ----------
export function mat(color) { return toonMat(color); }
export function box(w, h, d, color, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(rbox(w, h, d), typeof color === 'string' || typeof color === 'number' ? mat(color) : color);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  parent?.add(m);
  return m;
}
const GS = {};
const sphG = () => (GS.s ||= new THREE.SphereGeometry(1, 14, 10));
const sph = (r, color, x, y, z, parent, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Mesh(sphG(), mat(color)); m.position.set(x, y, z); m.scale.set(r * sx, r * sy, r * sz);
  m.castShadow = true; parent?.add(m); return m;
};

// 미니게임 무대용 나무: 월드와 같은 잎 나무 모양 (city.js treeGeometry). 흔들림은 userData.crown
//  난수는 예전과 같은 순서·개수로 뽑음 (무대 배치가 안 바뀌게)
export function makeTree(r, kind = 'round', fruitColor = '#ff6b6b') {
  const g = new THREE.Group();
  const s = 0.75 + r() * 0.3;
  let shape = kind === 'pine' ? 'pine' : 'round';
  if (kind !== 'pine' && kind !== 'fruit') {
    const pink = r() < 0.35;
    shape = kind === 'ginkgo' ? 'ginkgo' : kind === 'maple' || pink ? 'maple' : 'round';
  }
  // 줄기 위(1.4)를 축으로 흔들리게 나무 전체를 crown 안에 내려 둠
  const crown = new THREE.Group(); crown.position.y = 1.4; g.add(crown);
  const tree = new THREE.Mesh(treeGeometry(shape), vcMat()); tree.position.y = -1.4; tree.castShadow = true; crown.add(tree);
  if (kind === 'fruit') for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2;
    sph(0.19, fruitColor, Math.cos(a) * 1.5, 0.45 + r() * 0.8, Math.sin(a) * 1.5, crown); // 잎 바깥으로 보이게
  }
  blobShadow(g, 1.35);
  g.scale.setScalar(s);
  g.userData.crown = crown;
  g.userData.phase = r() * 10;
  return g;
}

export function makeChicken() {
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  sph(0.24, '#fffaf0', 0, 0.36, 0, body, 1, 0.85, 1.15);
  sph(0.16, '#fffaf0', 0, 0.62, 0.2, body);
  sph(0.06, '#ff6b6b', 0, 0.8, 0.2, body, 0.8, 1, 1.6);
  const beak = new THREE.Mesh(GS.cone ||= new THREE.ConeGeometry(1, 1, 12), mat('#ffb347')); beak.scale.set(0.05, 0.1, 0.05); beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.6, 0.38); body.add(beak);
  for (const sx of [-1, 1]) sph(0.025, '#2b1d14', sx * 0.08, 0.66, 0.33, body);
  sph(0.1, '#f1e6d0', 0, 0.48, -0.28, body, 0.8, 1.2, 1);
  for (const sx of [-1, 1]) box(0.05, 0.2, 0.05, '#ffb347', sx * 0.1, 0.1, 0, g);
  blobShadow(g, 0.3);
  g.userData.body = body;
  return g;
}

export function makePigeon() {
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  sph(0.16, '#b9c1d0', 0, 0.22, 0, body, 0.85, 0.75, 1.25);
  sph(0.11, '#a3acbf', 0, 0.38, 0.16, body);
  sph(0.09, '#8fcfb5', 0, 0.3, 0.12, body, 1, 0.5, 0.9);
  for (const sx of [-1, 1]) sph(0.02, '#2b1d14', sx * 0.06, 0.41, 0.25, body);
  for (const sx of [-1, 1]) box(0.03, 0.12, 0.03, '#ff9a9a', sx * 0.06, 0.06, 0, g);
  blobShadow(g, 0.22);
  g.userData.body = body;
  return g;
}

// 원래 동글서울 표지판: 나무 기둥 두 개 + 크림색 판
export function makeSign(text) {
  const g = new THREE.Group();
  for (const sx of [-0.6, 0.6]) { const p = new THREE.Mesh(GS.post ||= new THREE.CylinderGeometry(0.06, 0.06, 1.1, 8), mat('#c99468')); p.position.set(sx, 0.55, 0); g.add(p); }
  const tex = signTexture(text, { w: 128, h: 64, size: 18 });
  const wood = mat('#e9b98f');
  const board = new THREE.Mesh(rbox(1.6, 0.8, 0.12), [wood, wood, wood, wood, toonMat({ map: tex }), wood]);
  board.position.set(0, 1.2, 0.04);
  g.add(board);
  blobShadow(g, 0.9);
  return g;
}

// 미니게임 입구 표시: 통통 튀는 노란 별
let starGeo = null;
function starGeometry() {
  if (starGeo) return starGeo;
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 0.17 : 0.38; const x = Math.cos(a) * r, y = -Math.sin(a) * r; i ? s.lineTo(x, y) : s.moveTo(x, y); }
  s.closePath();
  starGeo = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3 });
  starGeo.center();
  return starGeo;
}

const SIGN_CLEAR = 3.5;
const LAMP_SIGN_CLEAR = 2.5;
const SPAWN_CLEAR = 10;
// 흩뿌린 나무 손질 (scatter 자리는 spotRng 고정이라 늘 같은 자리 · 섬 좌표 소수 셋째 자리까지): remove 지우기 · dx/dz 옮기기 (화면 기본 시점 왼쪽 = −x)
export const TREE_FIX = [
  { x: 9.697, z: 10.552, remove: true }, // 2026-11-02: 시청역 출구 앞 은행나무
  { x: 4.219, z: 14.301, dx: -1.5 }, // 2026-11-02: 그 왼쪽 초록나무를 조금 더 왼쪽으로
];
const SHADOW_R = 30;     // 해 그림자를 그리는 반경 (내 주변)
const TREE_SHADOW_R = SHADOW_R * 1.5;
const TREE_LOD_R = TREE_DETAIL_DISTANCE; // 이보다 먼 나무 구역은 잎을 줄인 나무로 (city.js treeGeometry lod)
const LAMP_CELL = WORLD_DECOR_CELL;
const CHUNK = 32;        // 섬 전체에 걸친 큰 합본 메시(강둑 · 다리)를 쪼개는 구역 크기 (splitBigMeshes)
const CHUNK_MIN_TRIS = 50000;
const _ident = new THREE.Matrix4(), _bend = new THREE.Vector3(), _sunAt = new THREE.Vector3(), _animalDir = new THREE.Vector3();
const FLOWER_CELL = WORLD_DECOR_CELL;
const FLOWER_FAR = 70;   // 이보다 먼 구역의 꽃은 안 그림 (멀면 점보다 작음)
const FLOWER_LOD_R = FLOWER_DETAIL_DISTANCE; // 이보다 먼 구역의 꽃은 성긴 꽃으로 (nature.js flowerGeometries lod)
const SHADOW_SCAN = 8;
const LAMP_DIM = new THREE.Color('#ffe7a8'), LAMP_LIT = new THREE.Color('#fff4d0');   // 그림자 표시를 확인할 씬 자식 수 (프레임마다)

// 땅 그림의 알파에 바닥 종류를 담아 둠 (0.5 넘으면 다 보임 · 셰이더가 종류별 디테일을 고름)
//  광장 200 · 길 220 · 모래·흙 240 · 잔디·숲 255 · 선로 녹지 띠·연석 240 (셰이더 디테일 없이 매끈하게)
//  시멘트 차도 245: 셰이더 디테일(보도블록·자갈·잔디) 없이 줄눈 무늬 그대로
//  밝은 회색 벽돌 236: 길(0.84~0.92) · 무늬 없음(240) 사이 띠 → 셰이더가 벽돌 무늬 (groundDetail.brick · 반포한강공원)
const KIND_ALPHA = { city: 200, plaza: 200, plazaDark: 200, path: 220, brickGray: 236, sand: 240, soil: 240, forest: 255, grass: 255, strip: 240 };
const STRIP_GREEN = [0x68, 0xb9, 0x47], STRIP_CURB_RGB = [0xe3, 0xde, 0xd3]; // 녹지 띠 (잔디 바탕색) · 연석 (차도 연석과 같은 크림색)
function groundDetailMat(m) {
  const D = groundDetail(), base = m.onBeforeCompile;
  m.onBeforeCompile = (sh) => {
    base(sh);
    sh.uniforms.gPave = { value: D.pave }; sh.uniforms.gCobble = { value: D.cobble }; sh.uniforms.gGrass = { value: D.grass }; sh.uniforms.gBrick = { value: D.brick };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D gPave; uniform sampler2D gCobble; uniform sampler2D gGrass; uniform sampler2D gBrick;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float gk = diffuseColor.a;
          float wPlaza = 1.0 - smoothstep(0.80, 0.84, gk);
          float wPath = smoothstep(0.80, 0.84, gk) * (1.0 - smoothstep(0.88, 0.92, gk));
          float wGrass = smoothstep(0.96, 0.99, gk);
          float wBrick = smoothstep(0.912, 0.918, gk) * (1.0 - smoothstep(0.932, 0.938, gk));
          vec2 wp = vStW.xz;
          float pv = texture2D(gPave, wp / ${DETAIL_SPAN.pave.toFixed(1)}).r * 2.0;
          float cb = texture2D(gCobble, wp / ${DETAIL_SPAN.cobble.toFixed(1)}).r * 2.0;
          float bk = texture2D(gBrick, wp / ${DETAIL_SPAN.brick.toFixed(1)}).r * 2.0;
          diffuseColor.rgb *= mix(1.0, pv, wPlaza) * mix(1.0, cb, wPath) * mix(1.0, bk, wBrick);
          vec4 gd = texture2D(gGrass, wp / ${DETAIL_SPAN.grass.toFixed(1)});
          diffuseColor.rgb = mix(diffuseColor.rgb, gd.rgb, gd.a * wGrass);
          diffuseColor.a = gk > 0.5 ? 1.0 : 0.0;
        }`);
  };
  m.customProgramCacheKey = () => 'seoulisland-ground';
  return m;
}

// 가로등이 차도 칸 가장자리에서 떨어질 거리 (차 반폭 0.375 + 판정 0.12 + 여유)
const LAMP_ROAD_CLEAR = 0.75;
// 나무 줄기가 차도 칸에서 떨어질 거리
const TREE_ROAD_CLEAR = 0.5;
// 그린 차도 경계에서 가로등·나무 줄기까지 (roadEdge 기준 · 길가 소품 공통 PROP_ROAD_EDGE)
const LAMP_EDGE_CLEAR = PROP_ROAD_EDGE, TREE_EDGE_CLEAR = PROP_ROAD_EDGE;
// (x, z) 에서 r 안에 시멘트 차도 칸(roadClass)의 사각형이 있는지
function nearRoadTile(m, x, z, r) {
  if (!m.roadClass) return false;
  const [cx, cz] = m.t(x, z), R = Math.ceil(r) + 1;
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const tx = cx + dx, tz = cz + dz;
    if (!m.inb(tx, tz) || !m.roadClass[m.i(tx, tz)]) continue;
    const x0 = tx - HX, z0 = tz - HZ;
    if (Math.hypot(Math.max(x0 - x, x - x0 - 1, 0), Math.max(z0 - z, z - z0 - 1, 0)) < r) return true;
  }
  return false;
}

export class World {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#bfe6f7');
    this.scene.fog = new THREE.Fog('#e2f4fb', 75, 165);
    this.r = rng(2026);
    this.placing = true; // 섬을 짓는 동안: 장식·강변도로도 자리를 막음 (finishTrees 끝에서 풂)
    this.colliders = [];
    this.cgrid = new Map();
    this.walkRects = [];
    this.interactables = [];
    this.trees = [];
    this.treeList = [];
    this.animals = [];
    this.pigeons = [];
    this.butterflies = [];
    this.markers = [];
    this.signSpots = [];
    this.villagers = [];
    this.glowSpots = []; // [x, y, z, 크기, 색, 실물 자리 [x, z]] 노을에 켜지는 불빛 (glowSpots.js)
    this.map = new SeoulMap();
    this.terrain = terrain(this.map, LANDMARKS); // 언덕 높이 (terrainHeight.js) — 땅·차도 판 · 걷는 높이(groundY) · 나무·가로등 자리가 같이 씀
    this.occ = new Uint8Array(NX * NZ); // 건물 칸 (동글서울엔 없음)
    this.spawn = new THREE.Vector3(...((p) => [p[0], 0, p[1]])(nearLandmark('gwanghwamun', 0.5, 1))); // 광화문광장 (섬 좌표 (1, −5.5) · 남쪽 벽돌 광장 · 랜드마크 기준이라 광장을 옮기면 같이 옮겨짐)

    this.buildLights();
    this.buildGround();
    this.buildWater();
    buildBridges(this, this.map);
    buildPlateau(this); // 창포원 · 시험장 뒤 고지대 (licenseHill.js · 랜드마크 · 나무보다 먼저 걷는 높이를 감쌈)
    buildLandmarks(this, this.map);
    buildMulticampus(this);
    buildGangwonCasino(this);
    buildFarmIsland(this);
    buildRealtyOffice(this); // 🏘️ 동글서울 부동산 건물 (realtyOffice.js)
    buildDowntown(this); // 강남 도심 빌딩 (gangnamCity.js · 나무·소품보다 먼저 자리를 잡음)
    buildIndustrial(this); // 가산디지털단지 산업단지 건물 (gasanIndustrial.js · 같은 까닭으로 먼저)
    buildLicenseYard(this); // 운전면허시험장 연습 코스 마당 (licenseYard.js)
    buildBotanicPark(this); // 서울식물원 정원 (botanicPark.js · 나무·소품보다 먼저)
    buildHanParks(this); // 한강공원 6곳 모양 (hanParkScene.js) · 나무·소품보다 먼저 (장식 충돌체로 자리를 잡음)
    buildYeouidoRestSpots(this); // 여의도 광장 쉼터 (yeouidoRestSpot.js · 화단 나무 · 벤치 · 가로등 · 나무 말뚝) · 나무·가로등보다 먼저
    this.buildRiverSpots();
    this.scatter();
    this.buildLife();
    buildVillagers(this);
    this.buildMinimap();
    this.splitBigMeshes();
    this.cullTreeCells();
  }

  // 나무 · 꽃 · 덤불 · 가로등 구역(treeMeshes)도 카메라 밖이면 건너뜀
  //  휘는 지평선 때문에 컬링을 꺼 뒀던 것 → bendChunks 가 경계 구를 휜 자리까지 늘려 주므로 켬 (거리로 끄는 건 update 그대로)
  //  finishTrees 끝에서 한 번 더 부름: 나무 · 덤불 · 꽃 · 가로등은 거기서 생기므로 (이미 켠 구역은 건너뜀)
  cullTreeCells() {
    for (const im of this.treeMeshes || []) {
      if (!im.isInstancedMesh || im.userData.sphere) continue;
      if (!im.boundingSphere) im.computeBoundingSphere();
      im.userData.sphere = im.boundingSphere.clone();
      im.userData.sphere.radius += 0.5; // lod 모양(잎이 조금 큼)으로 바꿔 끼워도 덮게
      im.frustumCulled = true;
      this.chunks.push(im);
    }
    this.treeCellActivation ||= new WorldCellActivationIndex();
    this.treeCellActivation.rebuild(this.treeMeshes || []);
  }

  // 섬 전체에 걸친 큰 합본 메시(강둑 · 다리)를 CHUNK 구역으로 쪼갬
  //  한 덩어리면 경계 구가 섬만 해서 늘 전부 그림(해 그림자 패스도) → 구역마다 따로면 카메라 · 그림자 상자 밖 구역은 three 가 건너뜀
  //  휘는 지평선 때문에 경계 구는 bendChunks 가 그리기 직전마다 휜 자리까지 늘림 (engine.js renderIsland)
  splitBigMeshes() {
    this.chunks = [];
    for (const o of [...this.scene.children]) {
      if (!o.isMesh || o.isInstancedMesh || Array.isArray(o.material) || !o.material.vertexColors) continue;
      const g = o.geometry, n = g.attributes.position.count;
      if (g.index || g.groups.length || n / 3 < CHUNK_MIN_TRIS || Object.values(g.attributes).some((a) => a.isInterleavedBufferAttribute)) continue;
      o.updateMatrix();
      if (!o.matrix.equals(_ident)) continue;
      g.computeBoundingBox();
      const b = g.boundingBox;
      if (Math.max(b.max.x - b.min.x, b.max.z - b.min.z) < CHUNK * 2) continue;
      const P = g.attributes.position, cells = new Map();
      for (let t = 0; t < n; t += 3) {
        const key = `${Math.floor((P.getX(t) + P.getX(t + 1) + P.getX(t + 2)) / 3 / CHUNK)},${Math.floor((P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2)) / 3 / CHUNK)}`;
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push(t);
      }
      const group = new THREE.Group();
      for (const tris of cells.values()) {
        const cg = new THREE.BufferGeometry();
        for (const [name, a] of Object.entries(g.attributes)) {
          const s = a.itemSize, arr = new a.array.constructor(tris.length * 3 * s);
          tris.forEach((t, i) => arr.set(a.array.subarray(t * s, (t + 3) * s), i * 3 * s));
          cg.setAttribute(name, new THREE.BufferAttribute(arr, s, a.normalized));
        }
        cg.computeBoundingSphere();
        const m = new THREE.Mesh(cg, o.material);
        m.castShadow = o.castShadow; m.receiveShadow = o.receiveShadow; m.renderOrder = o.renderOrder;
        Object.assign(m.userData, o.userData, { sphere: cg.boundingSphere.clone() });
        group.add(m); this.chunks.push(m);
      }
      this.scene.remove(o); this.scene.add(group); g.dispose();
      if (this.banks === o) this.banks = group;
    }
  }
  // 셰이더는 뷰 공간에서 y -= z² · uCurve 로 가라앉힘 (toon.js). 경계 구가 휘기 전 자리와 가장 많이 가라앉은 자리를 다 덮게
  //  (휘기 전 자리도 덮어야 해 그림자 패스에서도 맞음)
  bendChunks(camera) {
    const c = U.uCurve.value;
    for (const m of this.chunks || []) {
      const s = m.userData.sphere, bs = m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere;
      _bend.copy(s.center).applyMatrix4(camera.matrixWorldInverse);
      const z = Math.abs(_bend.z) + s.radius, drop = z * z * c;
      _bend.y -= drop / 2;
      bs.center.copy(_bend.applyMatrix4(camera.matrixWorld));
      bs.radius = s.radius + drop / 2;
    }
  }

  tileAt(x, z) { return this.map.tileAt(x, z); }
  placeName(x, z) {
    if (onGangwonIsland(x, z)) return '강원 아일랜드';
    if (onFarmIsland(x, z)) return '농장섬';
    const m = this.map, [tx, tz] = m.t(x, z);
    if (!m.inb(tx, tz)) return '바다';
    const k = m.i(tx, tz);
    if (m.hanParkOf?.[k] >= 0) return HAN_PARKS[m.hanParkOf[k]].name;
    if (m.wk[k] === WK.HAN) return '한강';
    if (m.wk[k] === WK.OUT) return '바다';
    const gi = m.gu[k];
    return gi >= 0 ? GU[gi].name : '동글서울';
  }
  // 강북 / 강남 / 한강 (HUD 작은 딱지)
  areaName(x, z) {
    if (onGangwonIsland(x, z)) return '강원 아일랜드';
    if (onFarmIsland(x, z)) return '농장섬';
    const m = this.map, [tx, tz] = m.t(x, z);
    if (!m.inb(tx, tz)) return '바다';
    const k = m.i(tx, tz);
    if (m.wk[k] === WK.HAN || m.tile[k] === T.BRIDGE) return '한강';
    const gi = m.gu[k];
    return gi >= 0 ? (GU[gi].north ? '강북' : '강남') : '동글서울';
  }

  // 충돌체 빼기 (미니 놀이 주인이 걸어 다니는 주민이 되면 제자리 충돌체를 치움, llmNpc.js adoptHostResident)
  removeCollider(c) {
    const i = this.colliders.indexOf(c);
    if (i >= 0) this.colliders.splice(i, 1);
    for (const cell of this.cgrid.values()) { const j = cell.indexOf(c); if (j >= 0) cell.splice(j, 1); }
  }

  addCollider(c) {
    this.colliders.push(c);
    const [x0, x1, z0, z1] = c.type === 'c' ? [c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r] : [c.x0, c.x1, c.z0, c.z1];
    for (let gz = Math.floor(z0 / 4); gz <= Math.floor(z1 / 4); gz++) for (let gx = Math.floor(x0 / 4); gx <= Math.floor(x1 / 4); gx++) {
      const key = gx * 1000 + gz;
      if (!this.cgrid.has(key)) this.cgrid.set(key, []);
      this.cgrid.get(key).push(c);
    }
  }

  // ---------- 빛 · 그림자 ----------
  //  해 그림자는 내 주변(SHADOW_R)만 그림 · 주민·동물 발밑 동그란 그림자는 그대로
  buildLights() {
    this.hemi = new THREE.HemisphereLight('#ffffff', '#6aa84a', 1.8);
    this.scene.add(this.hemi);
    const sun = new THREE.DirectionalLight('#fff1d6', 2.2);
    sun.position.set(30, 50, 25);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -SHADOW_R; sc.right = sc.top = SHADOW_R; sc.near = 1; sc.far = 120; sc.updateProjectionMatrix();
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04; sun.shadow.radius = 3;
    this.scene.add(sun, sun.target);
    this.sun = sun;
    this.sunOffset = sun.position.clone();
    this.amb = new THREE.AmbientLight('#ffffff', 0.1);
    this.scene.add(this.amb);
    this._shadowN = -1; this._shadowI = 0;
  }
  followSun(p) {
    // 그림자 지도 한 칸 단위로 맞춰 따라감 (해에서 본 좌표 · shadowSnap.js) → 걷거나 타고 갈 때 그림자 모서리가 깜빡이지 않게
    const sc = this.sun.shadow.camera;
    const texel = (sc.right - sc.left) / this.sun.shadow.mapSize.x;
    const c = snapShadowCenter(_sunAt.set(p.x, 0, p.z), this.sunOffset, texel * SHADOW_SNAP_TEXELS, _sunAt);
    this.sun.position.copy(c).add(this.sunOffset);
    this.sun.target.position.copy(c);
    // 가게·집·차처럼 나중에 붙는 것도 그림자를 드리우게
    //  씬 전체를 한 번에 훑으면 그 프레임이 끊기므로: 새로 붙은 것만 바로, 나머지는 프레임마다 몇 개씩 돌아가며
    const kids = this.scene.children, n = kids.length;
    if (this._shadowN < 0) this.markShadows(this.scene);
    else if (n > this._shadowN) for (let i = this._shadowN; i < n; i++) this.markShadows(kids[i]);
    this._shadowN = n;
    for (let k = 0; k < SHADOW_SCAN && n; k++) { this._shadowI = (this._shadowI + 1) % n; this.markShadows(kids[this._shadowI]); }
  }
  markShadows(root = this.scene) {
    root.traverse((o) => {
      if (o.isInstancedMesh) o.material = vcMatFor(o); // 공유 정점색 재질 → 인스턴싱용 복사본 (city.js vcMatFor)
      if (!o.isMesh || o.userData.shadowSet) return;
      o.userData.shadowSet = true;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m || m.transparent || m.isMeshBasicMaterial) return;
      const bb = o.geometry.boundingBox || (o.geometry.computeBoundingBox(), o.geometry.boundingBox);
      const flat = Math.min(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) < 0.02; // 땅·물·길 같은 판
      // Builders explicitly select important casters. Auto-casting every decorative mesh
      // duplicates hundreds of draw calls and millions of triangles in the shadow pass.
      configureWorldShadow(o, flat);
    });
  }

  // ---------- 땅: 타일맵을 둥글게 다듬어 한 장의 그림으로 ----------
  // 타일마다 0/1 값을 이웃과 평균 낸 뒤 픽셀마다 이어 붙여 0.5에서 자르면 모서리가 둥근 모양이 됨
  field(pred, rad = 1) {
    return field(pred, rad);
  }
  softField(pred) {
    return softField(pred);
  }
  // 픽셀 (px, pz) 자리의 값 (타일 중심 사이를 이어 붙임)
  static sample(f, fx, fz) {
    return sample(f, fx, fz);
  }

  buildGround() {
    const m = this.map, P = 8, W = NX * P, H = NZ * P;
    const land = (k) => m.tile[k] !== T.WATER && m.tile[k] !== T.BRIDGE;
    // 지천(중랑천·안양천·청계천…)·석촌호수: 1~2칸이라 둥글게 다듬으면 땅에 묻혀 버려서, 다듬지 않은 값으로 따로 파냄
    // 가운데에 무게를 둔 이웃 평균(1:2:1)으로 계단 모양만 다듬음 → 물이 실제 물 칸과 딱 맞게
    const masks = groundMasks(m), STREAM = masks.stream;
    this.streamField = STREAM;
    const F = {
      land: masks.land,
      forest: this.field((k) => land(k) && m.zone[k] === ZN.FOREST && m.tile[k] === T.GRASS, 2),
      sand: this.field((k) => m.tile[k] === T.SAND),
      // 황토 보행로(T.PATH)와 시멘트 차도(T.ROAD, 강변도로 제외)는 따로 그림
      path: this.field((k) => m.tile[k] === T.PATH),
      plaza: this.field((k) => m.tile[k] === T.PLAZA || !!m.plazaFloor?.[k]), // 여의도: 칸은 잔디 · 그림만 보도블록 (yeouidoFloor.js)
      city: this.field((k) => !!(m.downtown?.[k] || m.downtownFloor?.[k])), // 강남 도심 블록 바닥 (gangnamCity.js · 회색 보도블록 · 블록 안 랜드마크 앞마당도)
      soil: this.field((k) => m.tile[k] === T.SOIL),
    };
    this.landField = F.land;
    // 무늬 (64px 반복)
    const r = rng(42);
    const pattern = (base, draw) => {
      const c = document.createElement('canvas'); c.width = c.height = 64;
      const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, 64, 64); draw?.(g);
      return g.getImageData(0, 0, 64, 64).data;
    };
    const blobs = (col, a, n, rw, rh) => (g) => { g.globalAlpha = a; g.fillStyle = col; for (let i = 0; i < n; i++) for (const [ox, oy] of [[0, 0], [64, 0], [0, 64], [64, 64], [-64, 0], [0, -64]]) { const x = r() * 64 + ox, y = r() * 64 + oy; g.beginPath(); g.ellipse(x % 128 - (x > 64 ? 64 : 0), y, rw * (0.6 + r() * 0.6), rh * (0.6 + r() * 0.6), r() * 3, 0, 7); g.fill(); } g.globalAlpha = 1; };
    // 잔디: 밝은 얼룩 + 작은 삼각 풀잎 (진한 V 줄 대신 옅게)
    const grassTri = (col, a, n) => (g) => { g.globalAlpha = a; g.fillStyle = col; for (let i = 0; i < n; i++) { const x = 4 + r() * 56, y = 4 + r() * 56, s = 1.8 + r() * 1.4; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x - s * 0.6, y + s * 0.5); g.lineTo(x + s * 0.6, y + s * 0.5); g.closePath(); g.fill(); } g.globalAlpha = 1; };
    const grassStroke = (g) => { blobs(GROUND.grassLt, 0.5, 5, 9, 5)(g); grassTri(GROUND.grassDk, 0.45, 10)(g); grassTri('#b6e57e', 0.5, 8)(g); };
    const PT = {
      grass: pattern(GROUND.grass, grassStroke),
      forest: pattern(GROUND.forest, (g) => { blobs('#72c24c', 0.5, 5, 9, 5)(g); grassTri('#4a9a30', 0.45, 10)(g); grassTri('#a8dc72', 0.45, 6)(g); }),
      sand: pattern(GROUND.sand, blobs(GROUND.sandDk, 0.5, 6, 5, 3)),
      path: pattern(GROUND.path, blobs(GROUND.pathDk, 0.6, 5, 6, 4)),
      // 보도블록: 돌 무늬는 셰이더의 바닥 디테일(groundDetail)이 그림
      plaza: pattern(GROUND.plaza),
      plazaDark: pattern(GROUND.plazaDark), // 같은 보도블록 · 조금 진하게 (운전면허시험장 앞마당 차로)
      brickGray: pattern(GROUND.brickGray), // 밝은 회색 벽돌 (반포한강공원 · 벽돌 무늬는 셰이더)
      city: pattern('#a9aba7'),
      soil: pattern(GROUND.soil, (g) => { g.strokeStyle = GROUND.soilDk; g.lineWidth = 3; g.lineCap = 'round'; for (let y = 8; y < 64; y += 16) { g.beginPath(); g.moveTo(2, y); g.lineTo(62, y); g.stroke(); } }),
    };
    const order = [['soil', 0.5], ['city', 0.5], ['plaza', 0.5], ['path', 0.42], ['sand', 0.5], ['forest', 0.55]];
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d'), img = ctx.createImageData(W, H), d = img.data;
    // 시멘트 차도: 땅 그림에는 칠하지 않고 (밑은 그 아래 바닥 종류), roads.json 중심선으로 구운 거리장으로 위에 따로 그림
    //  판정 길은 아니지만 차도로 칠해진 칸(랜드마크 앞마당)은 칸 네모 그대로 · 물·다리 상판·강변도로 칸은 막음
    const t0 = performance.now();
    const apron = [];
    for (let k = 0; k < NX * NZ; k++) if (m.tile[k] === T.ROAD && m.express[k] === EX.NONE && !m.roadClass[k]) apron.push(k);
    // 2호선 선로 녹지 띠 (railStrip.js): 포장 바닥(도심·광장) 위에서만 선로 중심선 거리로 잔디 띠 + 연석 · 반 픽셀 폭으로 경계를 부드럽게
    const track = bakeTrackDistance(m.transport?.railSamples || [], W, H, P), AA = 0.5 / P;
    const cover = (dist, edge) => Math.max(0, Math.min(1, (edge - dist) / (2 * AA) + 0.5)); // edge 안쪽 비율
    this.railStrip = new Uint8Array(NX * NZ); // 녹지 띠가 깔린 칸 (덤불 자리 · props.js)
    // 차도 텍스처는 1칸 RQ px (거리값은 선형이라 땅 그림보다 낮은 해상도로도 경계·차선이 정확)
    const RQ = 4, RW = NX * RQ, RH = NZ * RQ, curves = trimTEnds(smoothRoads(ROADS.roads)); // T 자 끝 넓은 길은 덜 그림 (roadNetwork.trimTEnds)
    const baked = bakeRoads([...curves, ...bridgeTapers(curves)], RW, RH, RQ, { extraTiles: apron }); // 다리 끝 깔때기는 그리기만
    this.roadCurves = curves; // 미니맵이 차도를 곡선 그대로 선으로 그림
    this.roadBridges = roadBridges(m, curves, F.land, STREAM); // 지천을 건너는 차도 다리 (차도 곡선을 따라 · city.js 가 상판·난간을 그림)
    this.roadBakeMs = performance.now() - t0;
    // 그린 차도 경계까지 거리 (칸 · 차도 안쪽은 음수 · 0.6 넘게 떨어지면 0.6): 소품·가로등·나무가 곡선 차도를 침범하지 않게
    //  판정 칸(roadClass)은 칸 네모라 곡선 차도가 칸 밖으로 최대 0.5칸 나옴 → 길가 자리는 이 값으로 거름
    this.roadEdge = (x, z) => {
      const px = Math.floor((x + HX) * RQ), py = Math.floor((z + HZ) * RQ);
      return px < 0 || py < 0 || px >= RW || py >= RH ? 0.6 : baked.e[py * RW + px];
    };
    // 막는 픽셀: 땅이 안 보이는 곳(물·다리 상판) — 땅 그림과 같은 판정이라 경계가 맞물림
    //  예전 강변도로 띠(m.express)는 칸 데이터로만 남고 땅에는 그리지 않음 (아래 바닥 그대로)
    const block = new Uint8Array(W * H);
    // 바닥 종류 덮어 칠하기 (곧은 테두리로 까는 앞마당 · map.groundOverride / groundOverrides: 섬 좌표 범위 + kind(x, z, 원래 종류))
    //  groundOverrides: 여러 곳 (한강공원 pave 강변 띠처럼 1칸 폭이라 부드럽게 섞으면 묻히는 바닥)
    const ovs = [m.groundOverride, ...(m.groundOverrides || [])].filter(Boolean).map((o) => ({ kind: o.kind, x0: (o.x0 + HX) * P, x1: (o.x1 + HX) * P, z0: (o.z0 + HZ) * P, z1: (o.z1 + HZ) * P }));
    // 차도용 작은 다리 상판 위 (roadBridges · 차도 곡선을 따라 칸 밖 물 위까지) → 차도 겉면이 끊기지 않고 이어짐
    const roadDeck = (fx, fz) => this.roadBridges.deckAt(fx - HX, fz - HZ);
    for (let py = 0; py < H; py++) {
      const fz = (py + 0.5) / P;
      for (let px = 0; px < W; px++) {
        const fx = (px + 0.5) / P, o = (py * W + px) * 4;
        const i = py * W + px;
        // 땅이 안 보이는 곳(물·다리 상판)은 차도 겉면도 막음 — 차도용 작은 다리(지천을 건너는 차도 칸)는 차도가 그대로 이어지게 안 막음 (상판은 city.js)
        if (!visibleTerrain(m, F.land, STREAM, fx - HX, fz - HZ)) { d[o + 3] = 0; if (!roadDeck(fx, fz)) block[i] = 1; continue; }
        if (m.viaduct?.[Math.floor(fz) * NX + Math.floor(fx)]) block[i] = 1; // 한강공원 고가 밑: 다리 도로를 땅에 그리지 않음 (상판은 city.js · 밑은 공원)
        let pt = PT.grass, kind = 'grass';
        for (const [name, thr] of order) {
          const v = World.sample(F[name], fx, fz);
          if (v <= thr) continue;
          kind = name; pt = PT[kind];
          break;
        }
        for (const ov of ovs) if (px >= ov.x0 && px < ov.x1 && py >= ov.z0 && py < ov.z1) { kind = ov.kind(fx - HX, fz - HZ, kind); pt = PT[kind]; }
        // 여의도 섬 보도블록 (yeouidoFloor.js · 국회의사당 · 63빌딩 앞마당 포함): 반포한강공원과 같은 밝은 회색 벽돌 · 선로 밑 녹지 띠 없이 끝까지
        if (kind === 'plaza' && m.plazaFloor && inYeouidoOutline(fx - HX, fz - HZ)) { kind = 'brickGray'; pt = PT.brickGray; }
        const q = ((py & 63) * 64 + (px & 63)) * 4;
        d[o] = pt[q]; d[o + 1] = pt[q + 1]; d[o + 2] = pt[q + 2]; d[o + 3] = KIND_ALPHA[kind];
        if ((kind === 'city' || kind === 'plaza') && track.d[i] < 255) {
          const dist = track.at(i), g = cover(dist, STRIP_HW), c = cover(dist, STRIP_OUTER) - g, p = 1 - g - c;
          if (g + c <= 0) continue;
          const shade = 0.94 + 0.06 * Math.max(0, Math.min(1, (dist - STRIP_HW) / (STRIP_OUTER - STRIP_HW))); // 연석: 띠 쪽이 살짝 그늘 (차도 연석과 같게)
          for (let ch = 0; ch < 3; ch++) d[o + ch] = Math.round(STRIP_GREEN[ch] * g + STRIP_CURB_RGB[ch] * shade * c + d[o + ch] * p);
          if (dist < STRIP_OUTER + 1.5 / P) d[o + 3] = KIND_ALPHA.strip; // 연석 바깥 1.5픽셀까지 무늬 없이 → 보도블록 무늬가 연석에 번지지 않음
          if (g >= 0.5) this.railStrip[Math.floor(fz) * NX + Math.floor(fx)] = 1;
        }
      }
    }
    // 시멘트 차도 겉면 (roadSurface.js): 매끈한 경계·연석·아스팔트·차선 · 막는 정도는 차도 텍스처 해상도로 줄여 평균
    const step = P / RQ, blockQ = new Float32Array(RW * RH);
    for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) {
      let sum = 0;
      for (let dy = 0; dy < step; dy++) for (let dx = 0; dx < step; dx++) sum += block[(y * step + dy) * W + x * step + dx];
      blockQ[y * RW + x] = sum / (step * step);
    }
    this.roadSurface = buildRoadSurface(this.scene, { baked, block: blockQ, junctions: junctions(curves), W: RW, H: RH, Q: RQ, terrain: this.terrain });
    ctx.putImageData(img, 0, 0);
    const tex = canvasTexture(c);
    tex.anisotropy = 8;
    // 1칸 격자 · 언덕(남산·북악산) 높이만큼 꼭짓점을 올림 (terrainMesh.js · 차도 겉면 판과 같은 높이)
    const ground = placePlane(new THREE.Mesh(terrainPlane(this.terrain), groundDetailMat(toonMat({ map: tex, alphaTest: 0.5 })))); // 지도 원점(HX, HZ)이 가운데가 아님 (한강을 넓혀 아래로 길어짐)
    this.scene.add(ground);
    this.groundMesh = ground;

    // 물가: 잔디 끝이 살짝 말린 흙 절벽이 물까지 내려감 (땅 그림 픽셀의 땅/물 값을 그대로 따라가서 경계가 딱 맞음)
    this.buildBanks(d, W, H, P);
  }

  // 물가 흙 절벽: 땅 그림 픽셀(칸당 Q개, 알파 0 = 물)의 경계를 마칭 스퀘어로 따라가며 세로 벽을 세움
  //  격자점 = 픽셀 중심 → 땅 그림의 알파 경계(픽셀 사이 가운데)와 같은 선을 지남
  //  맨 위 얇은 띠는 잔디색으로 물 쪽으로 살짝 튀어나와 잔디 끝이 둥글게 말린 느낌,
  //  그 아래는 위가 밝고 아래가 짙은 황토 흙이 물 아래까지 내려감 (물 높이 -0.55)
  //  벽 위에는 땅 쪽으로 얇은 잔디색 덮개를 깔아 땅 그림 가장자리와의 실금을 메움 (땅보다 살짝 아래라 평소엔 안 보임)
  buildBanks(px, GW, GH, Q) {
    const stride = GW, vals = new Uint8Array(GW * GH);
    for (let i = 0; i < vals.length; i++) vals[i] = px[i * 4 + 3] > 0 ? 1 : 0;
    const wx0 = (gx) => (gx + 0.5) / Q - HX, wz0 = (gz) => (gz + 0.5) / Q - HZ;
    const landAt = (wx, wz) => { const gx = Math.round((wx + HX) * Q - 0.5), gz = Math.round((wz + HZ) * Q - 0.5); return gx >= 0 && gz >= 0 && gx < GW && gz < GH && vals[gz * stride + gx] === 1; };
    // 칸 모서리 4개(왼위 1, 오위 2, 오아래 4, 왼아래 8) → 경계가 지나는 변 쌍 (T 위 · R 오른쪽 · B 아래 · L 왼쪽)
    const CASES = [[], ['LT'], ['TR'], ['LR'], ['RB'], ['LT', 'RB'], ['TB'], ['LB'], ['BL'], ['BT'], ['TR', 'BL'], ['BR'], ['RL'], ['RT'], ['TL'], []];
    const MID = { T: [0.5, 0], R: [1, 0.5], B: [0.5, 1], L: [0, 0.5] };
    const C = { grass: soft('#5aa83c'), grassDk: soft('#468f30'), dirt: soft('#dfa96e'), dirtDk: soft('#b27646'), sand: soft('#f3cf7f'), sandDk: soft('#dcb366') };
    // 띠: [높이, 물 쪽으로 튀어나온 정도, 색]
    const BANDS = [[[-0.004, -0.2, C.grass], [-0.004, 0.05, C.grass]], [[0.0, 0.05, C.grass], [-0.08, 0.035, C.grassDk]], [[-0.07, 0.0, C.dirt], [-0.66, -0.01, C.dirtDk]]];
    // 1) 경계 조각 모으기: [ax, az, bx, bz] (a→b 순서는 앞면이 물 쪽을 보게 맞춤) + 끝점마다 물 쪽 방향을 더해 둠
    const segs = [], dirs = new Map(), key = (x, z) => `${Math.round(x * Q * 2)},${Math.round(z * Q * 2)}`;
    const addDir = (x, z, nx, nz) => { const k = key(x, z), d = dirs.get(k); if (d) { d[0] += nx; d[1] += nz; } else dirs.set(k, [nx, nz]); };
    for (let gz = 0; gz < GH - 1; gz++) for (let gx = 0; gx < GW - 1; gx++) {
      const i = gz * stride + gx;
      const cs = vals[i] | (vals[i + 1] << 1) | (vals[i + stride + 1] << 2) | (vals[i + stride] << 3);
      for (const pair of CASES[cs]) {
        const ax = wx0(gx + MID[pair[0]][0]), az = wz0(gz + MID[pair[0]][1]);
        const bx = wx0(gx + MID[pair[1]][0]), bz = wz0(gz + MID[pair[1]][1]);
        const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
        let nx = dz / len, nz = -dx / len;
        if (landAt((ax + bx) / 2 + nx * 0.6 / Q, (az + bz) / 2 + nz * 0.6 / Q)) { nx = -nx; nz = -nz; } // 물 쪽을 보게
        const seg = nx * dz - nz * dx < 0 ? [bx, bz, ax, az] : [ax, az, bx, bz];
        segs.push(seg); addDir(ax, az, nx, nz); addDir(bx, bz, nx, nz);
      }
    }
    // 2) 끝점에서는 이웃 조각과 같은 (평균) 방향으로 내밀어서 모서리에 틈이 안 생기고 음영도 매끈하게 이어짐
    const dirAt = (x, z) => { const d = dirs.get(key(x, z)), l = Math.hypot(d[0], d[1]) || 1; return [d[0] / l, d[1] / l]; };
    const pos = [], nor = [], col = [], c = new THREE.Color();
    const shadeAt = (x, z) => 0.93 + 0.07 * Math.sin(x * 1.7 + z * 0.9) + 0.04 * Math.sin(x * 5.3 - z * 4.1); // 흙 결 (자리마다 조금씩 다른 밝기)
    for (const [ax, az, bx, bz] of segs) {
      const [anx, anz] = dirAt(ax, az), [bnx, bnz] = dirAt(bx, bz), ka = shadeAt(ax, az), kb = shadeAt(bx, bz);
      const beach = onGangwonIsland(ax - anx * 0.8, az - anz * 0.8); // 강원 아일랜드 모래섬: 물가 덮개도 잔디 대신 모래 (경계 점은 물 쪽에 걸치므로 땅 쪽으로 한 걸음)
      for (const [[y0, o0, c0], [y1, o1, c1]] of BANDS) {
        const up = y0 === y1;
        // 위 a, 위 b, 아래 a, 아래 b → (위 a, 위 b, 아래 a) · (위 b, 아래 b, 아래 a): 앞면이 물 쪽
        const v = [[ax + anx * o0, y0, az + anz * o0, c0, anx, anz, ka], [bx + bnx * o0, y0, bz + bnz * o0, c0, bnx, bnz, kb],
          [ax + anx * o1, y1, az + anz * o1, c1, anx, anz, ka], [bx + bnx * o1, y1, bz + bnz * o1, c1, bnx, bnz, kb]];
        for (const i of [0, 1, 2, 1, 3, 2]) {
          const [x, y, z, cc, nx, nz, k] = v[i];
          pos.push(x, y, z);
          if (up) nor.push(0, 1, 0); else nor.push(nx, 0, nz); // 덮개는 위를 봄
          c.copy(beach ? (cc === C.grass ? C.sand : cc === C.grassDk ? C.sandDk : cc) : cc).multiplyScalar(k); col.push(c.r, c.g, c.b);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const banks = new THREE.Mesh(g, vcMat());
    banks.receiveShadow = true; banks.userData.shadowSet = true; // 물가 비탈은 땅 높이 아래라 해 그림자를 드리울 데가 없음 (받기만)
    this.scene.add(banks);
    this.banks = banks;
  }

  buildWater() {
    const tex = waterTexture();
    tex.repeat.set(160, 160);
    this.waterTex = tex;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(900, 900, 90, 90), toonMat({ map: tex }));
    water.rotation.x = -Math.PI / 2; water.position.y = -0.55;
    this.scene.add(water);
    this.water = water;
  }

  // 나무 마무리: 표지판·미니게임 입구·시작 지점 주변을 비우고 인스턴싱
  finishTrees() {
    const clear = [
      ...this.signSpots.map((p) => ({ x: p.x, z: p.z, r: p.r ?? SIGN_CLEAR })),
      ...this.markers.map((mk) => ({ x: mk.position.x, z: mk.position.z, r: SIGN_CLEAR })),
      ...this.villagers.map((v) => ({ x: v.x, z: v.z, r: 2.4 })),
      ...(this.trackClear || []),
      ...(this.viewClear || []), // 트인 시야 (난지 물놀이장 → 강 · hanParkScene)
      { x: this.spawn.x, z: this.spawn.z, r: SPAWN_CLEAR },
    ];
    const gone = new Set(), m = this.map;
    // 한강 다리 상판 바로 옆 땅 (잎이 난간·상판을 덮음 · 성수대교 북단과 중랑천 하구 사이)
    const byHanDeck = (x, z) => [-1, 0, 1].some((dz) => [-1, 0, 1].some((dx) => { const [tx, tz] = m.t(x + dx, z + dz); return m.inb(tx, tz) && m.tile[m.i(tx, tz)] === T.BRIDGE && m.bkind[m.i(tx, tz)] === 1; }));
    // 흩뿌린 나무를 한 그루씩 손으로 고침 (TREE_FIX): 지우기 · 옮기기 (옮긴 나무도 아래 길 · 표지판 비움 검사를 그대로 받음)
    const moved = [];
    this.treeList = this.treeList.filter((t) => {
      const fix = TREE_FIX.find((f) => Math.abs(f.x - t.x) < 0.02 && Math.abs(f.z - t.z) < 0.02);
      if (!fix) return true;
      gone.add(`${t.x},${t.z}`); // 원래 자리 충돌 원도 치움
      if (fix.remove) return false;
      t.x += fix.dx || 0; t.z += fix.dz || 0; moved.push(t);
      return true;
    });
    this.treeList = this.treeList.filter((t) => {
      if (byHanDeck(t.x, t.z)) { gone.add(`${t.x},${t.z}`); return false; }
      if (onGangwonIsland(t.x, t.z)) { if (t.kind === 'palm') return true; gone.add(`${t.x},${t.z}`); return false; } // 강원 아일랜드 모래섬은 야자수만
      // 차도 위 나무도 치움 (랜드마크가 부지 안에 직접 심는 나무가 다리 진입로·차도에 걸릴 때: 서울숲)
      //  garden: 정원에 자리를 정해 심은 나무 (뚝섬 생울타리 안) — 판정 칸이 아니라 그린 차도 경계로만 봄 (곡선 차도 판정 칸이 울타리 뒤까지 들어옴) · 표지판 둘레 비움도 건너뜀 (뚝섬 선착장 표지판이 옆 정원 칸에 걸림)
      if ((t.garden || !clear.some((c) => Math.hypot(t.x - c.x, t.z - c.z) < c.r)) && (t.garden || !nearRoadTile(this.map, t.x, t.z, TREE_ROAD_CLEAR)) && this.roadEdge(t.x, t.z) >= TREE_EDGE_CLEAR && !onCourse(t.x, t.z, TREE_ROAD_CLEAR)) return true;
      gone.add(`${t.x},${t.z}`); return false;
    });
    const keep = (c) => !(c.type === 'c' && gone.has(`${c.x},${c.z}`));
    this.colliders = this.colliders.filter(keep);
    for (const [k, list] of this.cgrid) this.cgrid.set(k, list.filter(keep));
    for (const t of moved) if (this.treeList.includes(t)) this.addCollider({ type: 'c', x: t.x, z: t.z, r: 0.42 * t.s, decor: true }); // 옮긴 자리 충돌 원 (scatter plant 와 같은 크기)
    // 가까운 곳만 그리도록 장식 구역으로 나눠서 인스턴싱
    const cells = new Map();
    for (const t of this.treeList) {
      const key = worldCellKey(t.x, t.z);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(t);
    }
    for (const list of cells.values()) buildTrees(this, this.map, list);
    buildProps(this); // 벤치·덤불·꽃 화분 (꽃보다 먼저 자리를 잡음)
    this.buildFlowers();
    this.buildGlows();
    this.buildLampMap();
    this.cullTreeCells(); // 방금 만든 나무 · 덤불 · 꽃 · 가로등 구역도 카메라 · 그림자 상자 밖이면 건너뜀
    this.placing = false; // 이제부터 걷기·운전은 장식·강변도로를 지나감
  }

  addMarker(x, y, z) {
    const m = new THREE.Mesh(starGeometry(), toonMat({ color: '#ffd166', emissive: '#7a5a00' }));
    y += this.groundY?.(x, z) || 0; // 언덕 위 별 표시는 땅 높이만큼 위로
    m.position.set(x, y, z); m.userData.y = y;
    this.scene.add(m); this.markers.push(m);
  }

  // 한강 위 놀거리: 오리배 선착장, 다리 이름표
  buildRiverSpots() {
    const m = this.map, s = this.scene;
    const plank = () => { const p = toonMat({ map: plankTexture() }); return p; };
    // 국회의사당 뒤 강변 데크: 의사당 부지가 한강 물가에 바로 붙어 있어 여의도 북쪽 강변길이 끊김 (서쪽 잔디 ↔ 마포대교 남단)
    //  부지 북쪽 물가를 따라 나무 데크를 깔아 걸어서 지나가게 (walkRects · 땅 칸은 그대로)
    const asm = LANDMARKS.find((l) => l.id === 'assembly');
    if (asm) {
      const x0 = asm.x + 0.25, x1 = asm.x + 5.9, z0 = asm.z - 4.9, z1 = asm.z - 3.15, cx = (x0 + x1) / 2, len = x1 - x0;
      const dp = plank(); dp.map.repeat.set(4, 1);
      box(len, 0.16, z1 - z0, dp, cx, 0.02, (z0 + z1) / 2, s);
      for (let x = x0 + 0.4; x < x1; x += 1.6) {
        const p = new THREE.Mesh(GS.pile ||= new THREE.CylinderGeometry(0.12, 0.12, 1.2, 8), mat('#c99468')); p.position.set(x, -0.4, z0 + 0.15); s.add(p);
        box(0.1, 0.55, 0.1, '#a87448', x, 0.33, z0 + 0.1, s); // 난간 기둥 (물 쪽)
      }
      box(len, 0.07, 0.08, '#a87448', cx, 0.58, z0 + 0.1, s); // 난간 손잡이
      this.walkRects.push({ x0, x1, z0, z1 });
    }
    // 오리배 선착장 (성동구 한강공원): 강둑 모래가 잔디로 바뀐 뒤로는 모래 칸이 없어 선착장이 안 생겼음 → 물 바로 앞 땅 칸에
    const ox = wide(31.5);
    let oz = null;
    oz = duckDockZ((x, z) => m.tile[m.i(...m.t(x, z))], ox, warpZ(ox, wide(12)), warpZ(ox, wide(22)));
    if (oz !== null) {
      const dock = new THREE.Group(); dock.position.set(ox, 0, oz);
      const dp = plank(); dp.map.repeat.set(3, 1);
      box(4.2, 0.16, 1.2, dp, 0, 0.0, 1.1, dock);
      this.duckBoats = [];
      ['#ffd166', '#fff8ec', '#ffb7c8', '#9fd8f5'].forEach((c, i) => {
        // 오리배 (animalModels.js): 머리가 강 쪽(-z)을 봄
        const b = new THREE.Group(); b.position.set(-2.1 + i * 1.4, -0.12, 2.8); b.scale.setScalar(0.8);
        b.add(new THREE.Mesh(duckBoatGeometry(c, new THREE.Color(c).offsetHSL(0, 0, -0.14).getStyle()), vcMat()));
        dock.add(b); this.duckBoats.push(b);
      });
      const banner = new THREE.Mesh(rbox(2.6, 0.5, 0.08), toonMat({ map: signTexture('오리배 레이스', { w: 112, h: 22, size: 13, bg: '#ffd166' }) }));
      for (const gx of [-1.4, 1.4]) box(0.18, 2.2, 0.18, '#fff8ec', gx, 1.1, 0.4, dock);
      banner.position.set(0, 2.0, 0.4); dock.add(banner);
      this.duckSign = { banner, x: ox, z: oz, text: '오리배 레이스', maps: new Map() }; // 같이 하기 대기 인원을 띄움 (setDuckboatWaiting)
      s.add(dock);
      this.walkRects.push({ x0: ox - 2.1, x1: ox + 2.1, z0: oz + 0.4, z1: oz + 1.7 });
      this.addCollider({ type: 'c', x: ox - 1.4, z: oz + 0.4, r: 0.25 }); this.addCollider({ type: 'c', x: ox + 1.4, z: oz + 0.4, r: 0.25 });
      this.addMarker(ox, 3.0, oz + 0.9);
      this.interactables.push({ x: ox, z: oz + 1.0, r: 1.9, label: '오리배 레이스', kind: 'minigame', game: 'duckboat', ret: [ox, oz] });
    }
    this.buildFountain();
    this.landmarkPins?.push(...bridgePlaces(m, this.groundY));
  }
  // 오리배 선착장 현수막: 같이 하기 방에 기다리는 사람이 있으면 'N/6', 없으면 원래 이름 (engine 이 10초마다 알려 줌)
  setDuckboatWaiting(n) {
    const sign = this.duckSign; if (!sign) return;
    const text = n > 0 ? `같이 하기 대기 ${n}/6` : '오리배 레이스';
    if (text === sign.text) return;
    sign.text = text;
    if (!sign.maps.has(text)) sign.maps.set(text, signTexture(text, { w: 112, h: 22, size: 13, bg: n > 0 ? '#7fd14f' : '#ffd166' }));
    sign.banner.material.map = sign.maps.get(text); sign.banner.material.needsUpdate = true;
  }

  // ---------- 반포한강공원 달빛무지개분수 (원래 동글서울 반포 무지개다리) ----------
  // 다리 양옆에서 강으로 떨어지는 물줄기: 낮엔 하얀 물, 노을이 지면 무지개색으로 빛남
  buildFountain() {
    const b = this.map.bridgeInfo.find((x) => x.name === '반포대교');
    if (!b) return;
    // 물줄기: 흐르는 물결·물방울·물보라 (banpoFountain.js) · 빛은 강 위일 때만 (glowSpots.js fountainJets)
    const jets = fountainJets(this.map, b);
    this.fountain = new BanpoFountain(this.scene, jets);
    for (const j of jets) if (j.glow) this.glowSpots.push(j.glow);
    // 안내판 (남쪽 강변)
    const sx = b.x1 + 1.6, sz = b.z1 + 1.6;
    if (this.canWalk(sx, sz, 0.6)) {
      const name = '반포한강공원 달빛무지개분수 (서초구)';
      this.interactables.push({ x: sx, z: sz - 0.7, r: 1.5, label: '달빛무지개분수 살펴보기', kind: 'dialog', name, tag: '#9B7FD9', lines: ['반포대교 양옆으로 물줄기가 쏟아지는 달빛무지개분수예요.\n세계에서 가장 긴 교량 분수로 기네스북에도 올랐어요.', '낮엔 하얀 물줄기지만, 노을이 지면 무지개색으로 반짝여요.\n해 질 녘에 꼭 다시 와 보세요!'] });
      this.landmarkPins?.push({ x: sx, z: sz, name: '달빛무지개분수' });
    }
  }

  // ---------- 가로등: 길가에 띄엄띄엄, 밤에 불이 켜짐 · 차도 칸에서 LAMP_ROAD_CLEAR 넘게 떨어진 자리만 ----------
  buildLamps(wideAt) {
    const m = this.map, spots = [], nearTrack = trackNear(m.transport.railSamples);
    const taken = new Set();
    for (let tz = 1; tz < NZ - 1; tz++) for (let tx = 1; tx < NX - 1; tx++) {
      const k = m.i(tx, tz), t = m.tile[k];
      if ((t !== T.GRASS && t !== T.PLAZA) || m.zone[k] === ZN.LANDMARK || m.zone[k] === ZN.FOREST || bareHanPark(m, k)) continue; // 빈 한강공원(뚝섬)엔 없음
      let dir = null;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (wideAt(tx + dx, tz + dz)) { dir = [dx, dz]; break; }
      if (!dir) continue;
      const ck = `${Math.floor(tx / 7)},${Math.floor(tz / 7)}`;
      if (taken.has(ck) || (tx * 7 + tz * 13) % 5) continue;
      const x = tx + 0.5 - HX - dir[0] * 0.3, z = tz + 0.5 - HZ - dir[1] * 0.3;
      if (nearRoadTile(m, x, z, LAMP_ROAD_CLEAR) || this.roadEdge(x, z) < LAMP_EDGE_CLEAR) continue;
      if (!clearOfResidences(x, z, 0.3) || !clearOfLots(x, z, 0.3)) continue; // 주거 건물·부동산 필지 바닥·출입구 앞 (residences.js · propertyLots.js)
      if (nearTrack(x, z, TRACK_PROP_CLEAR)) continue; // 2호선 선로(고가 포함) 바로 옆·밑
      // 안내판 바로 앞에 서서 글씨를 가리지 않게
      if (this.signSpots.some((p) => Math.hypot(x - p.x, z - p.z) < (p.r ?? LAMP_SIGN_CLEAR))) continue;
      taken.add(ck);
      // 랜드마크가 비운 앞마당(lampClear): 이 구역 가로등은 그냥 뺌 (다른 칸으로 옮겨 가 덤불 자리를 뺏지 않게 · 성수 옷가게)
      if (this.lampClear?.some((p) => Math.hypot(x - p.x, z - p.z) < p.r)) continue;
      spots.push({ x, z, ry: dir[0] ? Math.PI / 2 : 0 });
      this.addCollider({ type: 'c', x, z, r: 0.14, decor: true });
    }
    // 주거 단지 길 가로등 (src/data/residences.js · 앞마당 밖에 직접 놓은 자리)
    for (const p of RESIDENCE_LAMPS) { spots.push({ x: p.x, z: p.z, ry: 0 }); this.addCollider({ type: 'c', x: p.x, z: p.z, r: 0.14, decor: true }); }
    // 중랑 장미공원 돌길 교차점 가로등 (roseGarden.js 가 정한 자리·모양 · 부지 안이라 위 길가 규칙엔 안 걸림)
    for (const p of this.gardenLamps || []) { spots.push(p); this.addCollider({ type: 'c', x: p.x, z: p.z, r: 0.14, decor: true }); }
    // 가로등 3종 (nature.js lampGeometries): 기본은 등 하나짜리 고풍스러운 가로등,
    //  중랑 장미공원 근처는 등 셋 + 빨간 장미 넝쿨 화분, 시청 근처는 등 셋 + 깃발
    //  유리 등(glass)만 따로 그려서 밤에 불빛 색이 바뀜. 노을이 지면 주황빛이 번짐
    const near = (p, cx, cz, rad) => Math.hypot(p.x - cx, p.z - cz) < rad;
    const rose = LANDMARKS.find((l) => l.id === 'rosepark');
    const kindOf = (p) => p.kind || (near(p, rose.x, rose.z, rose.hw + wide(6)) ? 'rose' : near(p, wide(-17), wide(-1), wide(16)) ? 'hall' : 'basic');
    const L = lampGeometries();
    this.lampBulb = basic({ color: '#ffe7a8' });
    const dummy = new THREE.Object3D();
    this.lampMeshes = [];
    this.treeMeshes ||= [];
    for (const kind of ['basic', 'rose', 'hall', 'garden', 'hallBig', 'black']) {
      const list = spots.filter((p) => kindOf(p) === kind);
      if (!list.length) continue;
      // LAMP_CELL 구역별로 묶음: 먼 구역은 안 그리고 해 그림자는 주변만 (나무와 같은 update 의 treeMeshes)
      const cells = new Map();
      for (const p of list) { const key = worldCellKey(p.x, p.z, LAMP_CELL); if (!cells.has(key)) cells.set(key, []); cells.get(key).push(p); }
      for (const cell of cells.values()) {
        const bounds = worldCellBounds(cell);
        // 큰 깃발 가로등(hallBig)은 깃발 천을 따로 (lampBannerMaterial · 무늬 텍스처를 나중에 갈아 끼움)
        for (const [g, mt] of [[L[kind].body, vcMat()], [L[kind].glass, this.lampBulb], ...(L[kind].banner ? [[L[kind].banner, lampBannerMaterial()]] : [])]) {
          const im = new THREE.InstancedMesh(g, mt, cell.length);
          // 등이 길 쪽을 보게 (팔이 길과 나란히)
          cell.forEach((p, i) => { dummy.position.set(p.x, this.groundY(p.x, p.z), p.z); dummy.rotation.set(0, p.ry || 0, 0); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); }); // 언덕 위면 땅 높이에
          im.frustumCulled = false; im.userData.c = bounds.center; im.userData.radius = bounds.radius;
          this.scene.add(im); this.lampMeshes.push(im); this.treeMeshes.push(im);
        }
      }
      for (const p of list) for (const [lx, ly] of L[kind].lights) {
        const c = Math.cos(p.ry || 0), sn = Math.sin(p.ry || 0);
        this.glowSpots.push([p.x + lx * c, ly + this.groundY(p.x, p.z), p.z - lx * sn, kind === 'basic' ? 3.0 : kind === 'garden' ? 2.4 : 2.6, '#ffb867', [p.x, p.z]]);
      }
    }
  }
  // 불빛 번짐 (원래 동글서울 glow 스프라이트를 한꺼번에 그리는 점들로)
  buildGlows() {
    // 실물 없이 빛만 남은 자리는 그리지 않음 (빛 번짐·빛 고임 둘 다 · tests/glowSpots.test.js)
    const stray = strayGlows(this.glowSpots);
    if (stray.length) { console.warn(`실물 없는 불빛 ${stray.length}개를 뺌`, stray.slice(0, 5)); this.glowSpots = this.glowSpots.filter((s) => !stray.includes(s)); }
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), rg = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.3, 'rgba(255,255,255,0.5)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
    this.glowTex = canvasTexture(c);
    // 크기별로 나눠서 (PointsMaterial은 크기가 하나)
    const bySize = new Map();
    for (const sp of this.glowSpots) { const k = sp[3]; if (!bySize.has(k)) bySize.set(k, []); bySize.get(k).push(sp); }
    this.glowMats = [];
    for (const [size, list] of bySize) {
      const pos = new Float32Array(list.length * 3), col = new Float32Array(list.length * 3), cc = new THREE.Color();
      list.forEach((sp, i) => { pos.set([sp[0], sp[1], sp[2]], i * 3); cc.set(sp[4]); col.set([cc.r, cc.g, cc.b], i * 3); });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      const m = stylize(new THREE.PointsMaterial({ size, map: this.glowTex, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      m.defines = { NO_GRADE: '' }; // 불빛 색은 노을 보정에서 빼기
      const pts = new THREE.Points(geo, m); pts.frustumCulled = false; pts.renderOrder = 3;
      this.scene.add(pts); this.glowMats.push(m);
    }
  }
  // 가로등 아래 빛 고임: 불빛 자리마다 둥글게 번지는 빛을 땅 크기 그림 한 장에 미리 그려 둠
  //  (가로등 수백 개를 진짜 빛으로 켜면 무거워서) → toon.js가 땅·벽 아래쪽에 더해 줌
  buildLampMap() {
    const Q = 4, w = NX * Q, h = NZ * Q;
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    const col = new THREE.Color();
    for (const [x, y, z, size, hex] of this.glowSpots) {
      const R = (1.2 + size * 0.9) * Q, px = (x + HX) * Q, pz = (z + HZ) * Q;
      col.set(hex);
      const rgb = `${(col.r * 255) | 0},${(col.g * 255) | 0},${(col.b * 255) | 0}`, a = Math.min(0.75, 0.35 + y * 0.12);
      const rg = g.createRadialGradient(px, pz, 0, px, pz, R);
      rg.addColorStop(0, `rgba(${rgb},${a})`); rg.addColorStop(0.45, `rgba(${rgb},${a * 0.45})`); rg.addColorStop(1, `rgba(${rgb},0)`);
      g.fillStyle = rg; g.fillRect(px - R, pz - R, R * 2, R * 2);
    }
    U.uLampMap.value = lampMapTexture(c); // 캔버스 위쪽이 북쪽 그대로 (뒤집으면 빛이 남북으로 뒤바뀐 풀밭에 깔림)
    U.uLampBox.value.set(-HX, -HZ, NX, NZ);
    // 섬을 그릴 때만 빛 고임을 켜고, 미니게임·가게 안·주민 만들기 화면에선 끔
    this.scene.onBeforeRender = () => { U.uLampOn.value = this.lampLevel || 0; };
    this.scene.onAfterRender = () => { U.uLampOn.value = 0; };
  }
  // 노을·밤 정도(0~1)에 맞춰 불빛 켜기
  setLamps(on) {
    // 매 프레임 불림: 바뀔 때만 일하고 색 객체는 만들어 둔 것을 씀
    const night = on > 0.45;
    if (night !== this._lampNight) { this._lampNight = night; this.railway?.setNight(night); }
    if (!this.lampBulb) return;
    const k = THREE.MathUtils.smoothstep(on, 0.25, 0.6);
    if (k === this._lampK) return;
    this._lampK = k;
    this.lampLevel = k * 0.9;
    this.lampBulb.color.copy(LAMP_DIM).lerp(LAMP_LIT, k);
    for (const m of this.marketBulbMats || []) m.color.copy(LAMP_DIM).lerp(LAMP_LIT, k);
    for (const m of this.glowMats || []) { m.opacity = k * 0.95; m.visible = k > 0.01; }
    for (const f of this.nightHooks || []) f(k); // 밤에 빛나는 간판 (멀티캠퍼스 SSAFY 로고)
  }

  // ---------- 나무 흩뿌리기 (숲은 빽빽하게, 공원·길가는 적당히, 빈 풀밭은 드문드문) ----------
  scatter() {
    const m = this.map;
    let r; // 칸마다 새로 (spotRng): 다른 칸이 바뀌어도 이 칸의 나무는 그대로
    const blocked = (x, z, rad) => {
      const cell = this.cgrid.get(Math.floor(x / 4) * 1000 + Math.floor(z / 4)) || [];
      return cell.some((c) => (c.type === 'c' ? Math.hypot(x - c.x, z - c.z) < c.r + rad : x > c.x0 - rad && x < c.x1 + rad && z > c.z0 - rad && z < c.z1 + rad));
    };
    const plant = (x, z, kind, sc) => {
      if (blocked(x, z, 0.6) || !clearOfResidences(x, z, 0.5) || !clearOfLots(x, z, 1.2)) return; // 주거 건물·부동산 필지 바닥·출입구 앞도 비움 (필지는 잎이 벽에 안 걸치게 조금 더)
      this.treeList.push({ x, z, kind, s: sc, ry: r() * 3 });
      this.addCollider({ type: 'c', x, z, r: 0.42 * sc, decor: true });
    };
    const isWay = (t) => t === T.ROAD || t === T.PATH;
    const wideAt = (x, z) => {
      if (!m.inb(x, z) || !isWay(m.tile[m.i(x, z)])) return false;
      let c = 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (m.inb(x + dx, z + dz) && isWay(m.tile[m.i(x + dx, z + dz)])) c++;
      return c >= 5;
    };
    const nearWide = (tx, tz) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => wideAt(tx + dx, tz + dz));
    this.buildLamps(wideAt);
    // 구마다 나무 성격 (벚꽃 많은 곳 / 은행나무 많은 곳)
    const BLOSSOM = new Set(['영등포구', '송파구', '중랑구', '서대문구', '광진구']);
    const GINKGO = new Set(['종로구', '중구', '성북구', '강남구', '서초구']);
    for (let tz = 0; tz < NZ; tz++) for (let tx = 0; tx < NX; tx++) {
      const k = m.i(tx, tz);
      if (m.tile[k] !== T.GRASS || m.viaduct[k] || bareHanPark(m, k)) continue; // 한강공원 고가 밑엔 나무 없음 (상판을 뚫음) · 빈 한강공원(뚝섬)도
      const zone = m.zone[k];
      if (zone === ZN.LANDMARK) continue;
      r = spotRng(2026, tx, tz);
      const x = tx + 0.5 - HX + (r() - 0.5) * 0.6, z = tz + 0.5 - HZ + (r() - 0.5) * 0.6;
      const gname = m.gu[k] >= 0 ? GU[m.gu[k]].name : '';
      const pick = () => { const v = r(); if (BLOSSOM.has(gname) && v < 0.4) return 'maple'; if (GINKGO.has(gname) && v < 0.3) return 'ginkgo'; return v < 0.86 ? 'round' : v < 0.94 ? 'maple' : 'ginkgo'; };
      if (zone === ZN.FOREST) {
        if (r() < 0.11) plant(x, z, r() < 0.45 ? 'pine' : 'round', 0.9 + r() * 0.35);
        continue;
      }
      const noBlossom = !!hanParkAt(x, z)?.park.noBlossom, pickTree = () => { const kd = pick(); return noBlossom && kd === 'maple' ? 'round' : kd; }; // 벚나무 없는 한강공원 둘레 (잠실)
      if (zone === ZN.PARK) { if (r() < 0.05 && !HAN_PARKS[m.hanParkOf?.[k]]?.open) plant(x, z, pickTree(), 0.85 + r() * 0.3); continue; }
      if (nearWide(tx, tz)) { if ((tx + tz) % 7 === 0 && r() < 0.45) plant(x, z, pickTree(), 0.8 + r() * 0.15); continue; }
      if (r() < 0.006) plant(x, z, pickTree(), 0.85 + r() * 0.35);
    }
  }

  // 꽃 (세 송이씩 모여 핌): 튤립과 코스모스 (nature.js)
  buildFlowers() {
    const m = this.map;
    const fpos = [], fpick = [];
    for (let i = 0; i < 40000 * WORLD_SCALE ** 2 && fpos.length < 6000 * WORLD_SCALE ** 2; i++) { // 넓힌 만큼 꽃도 같은 밀도로
      const r = spotRng(4242, i); // 시도마다 따로: 앞 시도가 막혀도 뒤 꽃 자리가 안 밀림
      const x = (r() - 0.5) * (HX * 2), z = (r() - 0.5) * NZ;
      const [tx, tz] = m.t(x, z);
      if (!m.inb(tx, tz)) continue;
      const k = m.i(tx, tz);
      if (m.tile[k] !== T.GRASS || m.zone[k] === ZN.LANDMARK || m.viaduct[k] || bareHanPark(m, k) || m.plazaFloor?.[k]) continue; // 여의도 보도블록 위엔 꽃 없음
      if (this.flowerClear?.some((c) => Math.hypot(x - c.x, z - c.z) < c.r)) continue; // 랜드마크가 비워 두는 자리 (농부의마켓 문 앞 포장 띠)
      if (!this.canWalk(x, z, 0.3) || this.trackCells?.has(k) || !clearOfResidences(x, z, 0.4) || !clearOfLots(x, z, 0.4)) continue; // 세 송이가 ±0.35 퍼짐
      // 송이마다 그린 차도 경계(연석 포함)에서 PROP_ROAD_EDGE 넘게 떨어진 자리만 (판정 칸 옆 풀밭이라도 곡선 차도가 칸 안까지 들어옴)
      for (let j = 0; j < 3; j++) { const fx = x + (r() - 0.5) * 0.7, fz = z + (r() - 0.5) * 0.7; if (this.roadEdge(fx, fz) >= PROP_ROAD_EDGE) { fpos.push([fx, fz]); fpick.push(r()); } }
    }
    // 꽃마다 난수 하나로 종류·색을 고름 (fpick: 그 꽃의 시도 난수에서 뽑음)
    //  30%: 하얀·연분홍 코스모스 · 70%: 빨강·노랑·분홍·크림 튤립
    const TULIP = ['#ff5b4c', '#ffcf3a', '#ff9db6', '#fff1cf'].map((c) => soft(c));
    const COSMOS = ['#ffffff', '#ffe0ea'].map((c) => soft(c));
    this.flowerSpots = fpos.filter(([x,z])=>!insideArenaFlowerClearance(x,z));
    const geo = flowerGeometries(), lo = flowerGeometries(true), pick = fpick;
    // 섬 전체 꽃(수만 송이 · 수백만 삼각형)을 매 프레임 다 그리지 않게 FLOWER_CELL 구역으로 나눠 가까운 구역만 그림
    //  (나무처럼 휘는 지평선 때문에 자동 컬링 대신 거리로 · update 의 treeMeshes 에서 켜고 끔)
    const cells = new Map();
    fpos.forEach((p, i) => {
      // 이미 뽑은 난수와 원래 인덱스는 유지해 현장 밖 꽃·다른 소품의 배치를 바꾸지 않는다.
      if(insideArenaFlowerClearance(p[0],p[1]))return;
      const key = worldCellKey(p[0], p[1], FLOWER_CELL);
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(i);
    });
    const dummy = new THREE.Object3D();
    this.treeMeshes ||= [];
    for (const list of cells.values()) {
      const nCos = list.filter((i) => pick[i] < 0.3).length;
      const tm = new THREE.InstancedMesh(geo.tulip, vcMat(), list.length - nCos);
      const cm = new THREE.InstancedMesh(geo.cosmos, vcMat(), nCos);
      const sm = new THREE.InstancedMesh(geo.stem, vcMat(), list.length);
      let ti = 0, ci = 0, cx = 0, cz = 0;
      list.forEach((i, n) => {
        const p = fpos[i];
        const h = Math.sin(i * 12.9898) * 43758.5453, f = h - Math.floor(h); // 자리마다 고정된 값 (방향·크기·기울기)
        dummy.position.set(p[0], this.groundY(p[0], p[1]), p[1]); dummy.rotation.set((f - 0.5) * 0.3, f * Math.PI * 2, 0); dummy.scale.setScalar(0.9 + f * 0.3); dummy.updateMatrix();
        sm.setMatrixAt(n, dummy.matrix);
        const v = pick[i];
        if (v < 0.3) { cm.setMatrixAt(ci, dummy.matrix); cm.setColorAt(ci++, COSMOS[f < 0.75 ? 0 : 1]); }
        else { tm.setMatrixAt(ti, dummy.matrix); tm.setColorAt(ti++, TULIP[Math.min(3, ((v - 0.3) / 0.7 * 4) | 0)]); }
        cx += p[0]; cz += p[1];
      });
      cx /= list.length; cz /= list.length;
      const radius = list.reduce((max, i) => Math.max(max, Math.hypot(fpos[i][0] - cx, fpos[i][1] - cz)), 0);
      for (const [fm, k] of [[sm, 'stem'], [tm, 'tulip'], [cm, 'cosmos']]) {
        if (!fm.count) continue;
        fm.frustumCulled = false;
        // 꽃 그림자는 작아서 안 보임: 그림자 그리기에서 빼고 받기만
        fm.castShadow = false; fm.receiveShadow = true; fm.userData.shadowSet = true;
        fm.userData.c = [cx, cz]; fm.userData.radius = radius; fm.userData.far = FLOWER_FAR;
        fm.userData.lod = [geo[k], lo[k]]; fm.userData.lodR = FLOWER_LOD_R;
        this.scene.add(fm); this.treeMeshes.push(fm);
      }
    }
  }

  // ---------- 동물 · 고양이 시장 · 나비 ----------
  buildLife() {
    const r = this.r;
    const coop = this.coop || { x: 0, z: 0 };
    for (let i = 0; i < 5; i++) {
      const c = makeChicken(); c.scale.setScalar(PERSON); // 주민과 같은 비율
      c.position.set(coop.x - 2 + r() * 4, 0, coop.z + 0.5 + r() * 1.5); c.position.y = this.groundY(c.position.x, c.position.z);
      c.userData.target = c.position.clone(); c.userData.home = c.position.clone(); c.userData.wait = r() * 2;
      this.scene.add(c); this.animals.push(c);
    }
    for (const [hx, hz, n] of [[...nearLandmark('gwanghwamun', 2.5, -9.5), 6], [...nearLandmark('gwanghwamun', -1, 0), 4], [...nearLandmark('gangnamstn', 32.4, 51.4), 4], [...nearLandmark('assembly', -33.6, 25.8), 4]]) {
      for (let i = 0; i < n; i++) {
        const p = makePigeon(); p.scale.setScalar(PERSON);
        p.position.set(hx + (r() - 0.5) * 2, 0, hz + (r() - 0.5) * 2); p.position.y = this.groundY(p.position.x, p.position.z);
        if (!this.canWalk(p.position.x, p.position.z, 0.2)) continue;
        p.userData = { ...p.userData, target: p.position.clone(), home: new THREE.Vector3(hx, 0, hz), wait: r() * 2, fly: 0 };
        this.scene.add(p); this.pigeons.push(p);
      }
    }
    // 냥시장 (고양이 시장님, 광화문광장)
    const catAv = new Avatar(npcLook({ type: 'cat', fur: '#f0a040', accent: '#fff4e0', shirt: '#7bc8f6', pants: '#4a6fa5' }), { height: 1.7 }); // 내 캐릭터와 같은 키
    const cat = catAv.root;
    cat.scale.setScalar(PERSON); // 주민들과 같은 비율
    cat.userData.avatar = catAv;
    cat.position.set(...((p) => [p[0], 0, p[1]])(nearLandmark('gwanghwamun', -2.1, -9.5))); // 분수 북서쪽 통로
    cat.userData.home = cat.position.clone(); cat.userData.target = cat.position.clone(); cat.userData.wait = 1;
    this.scene.add(cat);
    this.cat = cat;
    this.catInteract = {
      x: cat.position.x, z: cat.position.z, r: 1.8, label: '냥시장에게 말 걸기', kind: 'dialog', name: '냥시장', tag: '#E08E1F',
      lines: [
        '어서 오라냥! 나는 동글서울의 시장, 냥시장이다냥.\n여기는 동글서울 한가운데, 광화문광장이다냥.',
        '동글서울은 한강을 사이에 두고 강북과 강남으로 나뉜다냥.\n다리를 건너거나 지하철·수상택시를 타 보라냥.',
        '노란 별이 떠 있는 곳엔 주민들이 놀이를 준비해 뒀다냥!\n말을 걸면 같이 놀 수 있다냥. 이기면 냥을 준다냥~',
        'M을 누르면 지도를 크게 볼 수 있고, T를 누르면 택시를 부른다냥.',
      ],
    };
    this.interactables.push(this.catInteract);
    // 나비
    const wingMat = ['#fff3a6', '#ffb7c8', '#ffffff'].map((c) => toonMat(c, { side: THREE.DoubleSide }));
    const wingG = new THREE.CircleGeometry(0.1, 10);
    const spots = [[2, -12], [8, 12], [36, 11], [63.5, 8.5], [88, 31], [42, -93], [0, 0], [-20, -60], [75, 42], [-10.5, 33.5], [-84, -5], [23, 63]].map(WXZ);
    for (let i = 0; i < 30; i++) {
      const b = new THREE.Group();
      const mt = wingMat[i % 3];
      const l = new THREE.Mesh(wingG, mt); l.position.x = -0.09;
      const rr = new THREE.Mesh(wingG, mt); rr.position.x = 0.09;
      const lw = new THREE.Group(); lw.add(l); const rw = new THREE.Group(); rw.add(rr);
      b.add(lw, rw);
      const [sx, sz] = spots[i % spots.length];
      b.userData = { lw, rw, phase: r() * 10, cx: sx + (r() - 0.5) * 6, cz: sz + (r() - 0.5) * 6, rad: 1.5 + r() * 2.5 };
      this.scene.add(b); this.butterflies.push(b);
    }
  }

  // 미니맵용 그림 (1px = 1타일, 동글서울 지도 색)
  buildMinimap() {
    const m = this.map, c = document.createElement('canvas');
    c.width = NX; c.height = NZ;
    const ctx = c.getContext('2d'), img = ctx.createImageData(NX, NZ);
    const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const col = { [T.GRASS]: hex('#6cc63f'), [T.SAND]: hex('#f8d585'), [T.PATH]: hex('#eec27a'), [T.SOIL]: hex('#e0b58c'), [T.PLAZA]: hex('#fff6e6'), [T.BRIDGE]: hex('#fff8ec'), [T.ROAD]: hex('#7d818a') }; // 차도 진회색(아스팔트) · 보행로 황토 · 선로 초록(엔진이 위에 그림)
    const sea = hex('#36b2e0'), river = hex('#4fc0e6'), forest = hex('#4cae38'), lm = hex('#ffd1dc');
    for (let k = 0; k < NX * NZ; k++) {
      const t = m.tile[k];
      const x = (k % NX) + 0.5 - HX, z = ((k / NX) | 0) + 0.5 - HZ;
      const dry = t === T.BRIDGE || visibleTerrain(m, this.landField, this.streamField, x, z);
      // 시멘트 차도 칸(판정)은 풀색으로 두고 차도는 곡선 중심선을 선으로 위에 그림 (엔진 drawMinimap · mapRoads) — 칸 네모로 각지지 않게
      //  판정 밖 차도 칸(랜드마크 앞마당)은 칸 그대로 아스팔트
      let cc = dry ? (t === T.ROAD && m.roadClass[k] ? col[T.GRASS] : col[t] || col[T.GRASS]) : (m.wk[k] === WK.OUT ? sea : river);
      if (dry && t === T.GRASS && m.zone[k] === ZN.FOREST) cc = forest;
      if (dry && m.plazaFloor?.[k] && t !== T.ROAD) cc = col[T.PLAZA]; // 여의도 보도블록 (yeouidoFloor.js · 칸은 잔디 그대로)
      if (dry && m.zone[k] === ZN.LANDMARK && t !== T.BRIDGE) cc = lm;
      if (dry && m.express[k] && t === T.ROAD && !m.roadClass[k]) cc = col[T.GRASS]; // 예전 강변도로 띠는 그리지 않음
      const sh = dry ? minimapShade(this.terrain, x, z) : 1; // 언덕·산: 음영 + 등고선
      img.data.set([Math.min(255, cc[0] * sh), Math.min(255, cc[1] * sh), Math.min(255, cc[2] * sh), 255], k * 4);
    }
    // ?transportDebug: 선로 예약대(연두) · 간선/지선 차도(진회색/회색) · 입체교차 개구부(자홍)를 한 장에
    if (typeof location !== 'undefined' && /transportDebug/.test(location.search)) {
      const P = m.transport;
      for (let k = 0; k < NX * NZ; k++) {
        const c = P.portalMask[k] ? '#ff2bd6' : P.roadClass[k] === 2 ? '#5e5b55' : P.roadClass[k] === 1 ? '#9a968d' : P.railReserve[k] ? '#b6f2a0' : null;
        if (c) img.data.set([...hex(c), 255], k * 4);
      }
    }
    ctx.putImageData(img, 0, 0);
    // 지도용 차도 선: 세계 좌표 Path2D (반폭 × 2 를 선 두께로) · 4차선은 진하게, 2차선은 옅게
    this.mapRoads = (this.roadCurves || []).map((r) => {
      const path = new Path2D();
      r.curve.forEach(([x, z], i) => (i ? path.lineTo(x, z) : path.moveTo(x, z)));
      return { path, width: r.halfWidth * 2, color: r.kind === 'bridge' ? '#9a9ea8' : r.lanes >= 4 ? '#6f737c' : '#8b8f99', cap: r.caps === 'flat' ? 'butt' : 'round' };
    });
    this.minimap = c; this.minimapVersion = (this.minimapVersion || 0) + 1; // 바뀌면 엔진이 선명한 미니맵을 다시 만듦
  }

  // 사람·차 모두 강변도로(자동차 전용)와 장식물(나무·덤불·꽃 화분·벤치)을 지나감
  canWalk(x, z, rad = 0.3) { return this.passable(x, z, rad, false); }
  // 길찾기·주민 걸음도 실제 보행과 같은 판정: 철도 상판 높이로 아래 통행을 제한하지 않는다.
  canWalkUnder(x, z, rad = 0.3) { return this.canWalk(x, z, rad); }
  canDrive(x, z, rad = 0.12) { return this.passable(x, z, rad, true); }
  passable(x, z, rad, vehicle) { return passableAt(this, x, z, rad, vehicle); }

  // 건물 같은 충돌체만 본다 (땅/물 판정은 canWalk) · 가로등 등 장식은 섬을 짓는 동안만 막음
  clearOfColliders(x, z, rad = 0.3) { return clearOfColliders(this.cgrid, x, z, rad, this.placing); }

  // viewPos: 나무 구역 컬링 · 그림자 기준점. 타이틀 · 투어는 주인공 대신 카메라가 보는 곳을 넘김
  update(dt, t, playerPos, camera, viewPos = playerPos) {
    this.waterTex.offset.x = (t * 0.018) % 1;
    // 섬에서는 주인공을 가리는 나무 · 건물을 뚫어 보이게 하지 않음 (2026-11-02: 둘레에 생기는 체크무늬 구멍이 거슬림 ·
    //  머리 위 이름표로 위치가 보이고 시점을 돌릴 수 있음). 건물 안 가림 뚫기는 interiorCamera.js 가 따로 켬
    U.stOn.value = 0;
    // 멀리 있는 나무 구역은 안 그림 (휘는 지평선 때문에 자동 컬링 대신 거리로)
    //  해 그림자도 그림자 상자(SHADOW_R) 근처 구역만: 나무는 컬링을 꺼 둬서 그대로 두면 125 안 나무가 전부 그림자 그리기에 들어감
    if (viewPos) {
      const selection = this.treeCellActivation?.select(viewPos.x, viewPos.z, this.viewRange || 1);
      for (const im of selection?.inactive || []) im.visible = false;
      this.worldTransitionBudget ||= new WorldTransitionBudget();
      this.worldTransitionBudget.beginFrame();
      for (const im of selection?.active || this.treeMeshes || []) {
        const c = im.userData.c;
        if (!c) { im.visible = true; continue; }
        const centerDistance = Math.hypot(c[0] - viewPos.x, c[1] - viewPos.z);
        const d = worldCellEdgeDistance(centerDistance, im.userData.radius);
        const far = (im.userData.far || 125) * (this.viewRange || 1);
        const visible = selectWorldCellVisibility(im.visible, d, far);
        if (!visible) { im.visible = false; continue; }
        if (im.userData.lod) {
          const geometry = selectWorldDetailGeometry(im.userData.lod, d, im.userData.lodR || TREE_LOD_R, im.geometry);
          const geometryReady = this.worldTransitionBudget.apply(im, 'geometry', geometry, d);
          if (!geometryReady && !im.visible) continue;
        }
        this.worldTransitionBudget.apply(im, 'visible', true, d); // 전망대에서 보는 동안은 더 멀리 (tour.js VIEW)
        if (im.userData.castable) im.castShadow = d < TREE_SHADOW_R;
      }
    }
    this.railway?.update(dt);
    for (const tex of this.spinners || []) tex.offset.y = (tex.offset.y - dt * 0.6) % 1; // 미용실 기둥
    for (const tick of this.landmarkTicks || []) tick(dt, t, playerPos); // 랜드마크 움직임 (장미공원 분수)
    for (const mk of this.markers) { mk.position.y = mk.userData.y + Math.sin(t * 3) * 0.15; mk.rotation.y = t * 2; }
    this.fountain?.update(t, THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9)); // 노을이 지면 무지개색
    // 세빛섬 밤 불빛 (landmarks.js): 분수와 같이 노을이 지면 켜지고 무지개색이 천천히 돌아감
    if (this.sebitLights) {
      const k = THREE.MathUtils.smoothstep(U.uDusk.value, 0.3, 0.9);
      for (const s of this.sebitLights) { s.mesh.visible = k > 0.01; if (!s.mesh.visible) continue; s.m.color.setHSL((t * 0.06 + s.ph) % 1, 0.85, 0.66); s.m.opacity = k * (0.5 + 0.15 * Math.sin(t * 2.4 + s.ph * 9)); }
    }
    for (const b of this.duckBoats || []) { b.position.y = -0.12 + Math.sin(t * 1.6 + b.position.x) * 0.05; b.rotation.z = Math.sin(t * 1.2 + b.position.x) * 0.05; }
    // 닭
    for (const a of this.animals) {
      const ud = a.userData;
      const d = a.position.distanceTo(ud.target);
      if (d < 0.1) {
        ud.wait -= dt;
        ud.body.rotation.x = Math.max(0, Math.sin(t * 6 + a.id)) * 0.4;
        if (ud.wait < 0) {
          ud.wait = 1 + Math.random() * 3;
          const nx = a.position.x + (Math.random() - 0.5) * 5, nz = a.position.z + (Math.random() - 0.5) * 5;
          if (this.canWalk(nx, nz, 0.3) && Math.hypot(nx - ud.home.x, nz - ud.home.z) < 5) ud.target.set(nx, 0, nz);
        }
      } else {
        ud.body.rotation.x = 0;
        const dir = _animalDir.copy(ud.target).sub(a.position).normalize();
        a.position.addScaledVector(dir, Math.min(d, dt * 1.6));
        a.rotation.y = Math.atan2(dir.x, dir.z);
        a.position.y = Math.abs(Math.sin(t * 16)) * 0.06;
      }
      if (playerPos && a.position.distanceTo(playerPos) < 1.4) {
        const away = _animalDir.copy(a.position).sub(playerPos).setY(0).normalize().multiplyScalar(2.5).add(a.position);
        if (this.canWalk(away.x, away.z, 0.3)) ud.target.copy(away);
      }
    }
    // 비둘기
    for (const p of this.pigeons) {
      const ud = p.userData;
      if (ud.fly > 0) {
        ud.fly -= dt;
        const dir = _animalDir.copy(ud.target).sub(p.position).setY(0);
        const d = dir.length();
        if (d > 0.05) { p.position.addScaledVector(dir.normalize(), Math.min(d, dt * 4)); p.rotation.y = Math.atan2(dir.x, dir.z); }
        p.position.y = Math.max(0, Math.sin(Math.min(1, 1 - ud.fly / 1.4) * Math.PI) * 1.6);
        ud.body.rotation.z = Math.sin(t * 40) * 0.3;
        if (ud.fly <= 0) { p.position.y = this.groundY(p.position.x, p.position.z); ud.body.rotation.z = 0; }
        continue;
      }
      ud.wait -= dt;
      ud.body.rotation.x = Math.max(0, Math.sin(t * 7 + p.id)) * 0.5;
      if (ud.wait < 0) {
        ud.wait = 0.6 + Math.random() * 2;
        const nx = p.position.x + (Math.random() - 0.5) * 1.2, nz = p.position.z + (Math.random() - 0.5) * 1.2;
        if (this.canWalk(nx, nz, 0.2) && Math.hypot(nx - ud.home.x, nz - ud.home.z) < 2.5) { p.position.set(nx, this.groundY(nx, nz), nz); p.rotation.y = Math.random() * 6; }
      }
      if (playerPos && p.position.distanceTo(playerPos) < 1.6) {
        for (let k = 0; k < 6; k++) {
          const nx = ud.home.x + (Math.random() - 0.5) * 4, nz = ud.home.z + (Math.random() - 0.5) * 4;
          if (this.canWalk(nx, nz, 0.2) && Math.hypot(nx - playerPos.x, nz - playerPos.z) > 2.5) { ud.target.set(nx, 0, nz); ud.fly = 1.4; break; }
        }
      }
    }
    // 냥시장: 광장을 느긋하게 산책, 플레이어가 오면 멈춰서 손 흔듦
    const cat = this.cat, cu = cat.userData;
    const near = playerPos && cat.position.distanceTo(playerPos) < 2.6;
    const cd = cat.position.distanceTo(cu.target);
    let catMoving = false, yaw;
    if (near) yaw = Math.atan2(playerPos.x - cat.position.x, playerPos.z - cat.position.z);
    else if (cd < 0.1) {
      cu.wait -= dt;
      if (cu.wait < 0) {
        cu.wait = 2 + Math.random() * 3;
        const nx = cu.home.x + (Math.random() - 0.5) * 1.4, nz = cu.home.z + (Math.random() - 0.5) * 4;
        if (this.canWalk(nx, nz, 0.4)) cu.target.set(nx, 0, nz);
      }
    } else {
      const dir = _animalDir.copy(cu.target).sub(cat.position).normalize();
      cat.position.addScaledVector(dir, Math.min(cd, dt * 1.2));
      catMoving = true; yaw = Math.atan2(dir.x, dir.z);
    }
    cu.avatar.animate(dt, t, { moving: catMoving, yaw, wave: near && Math.sin(t * 0.8) > 0.4 });
    this.catInteract.x = cat.position.x; this.catInteract.z = cat.position.z + 0.4;
    // 주민들
    for (const v of this.villagers) v.update(dt, t, playerPos, viewPos);
    // 나비
    for (const b of this.butterflies) {
      const u = b.userData, ph = t * 0.5 + u.phase;
      b.position.set(u.cx + Math.cos(ph) * u.rad, 1.2 + Math.sin(ph * 3) * 0.4, u.cz + Math.sin(ph * 1.3) * u.rad);
      b.rotation.y = -ph;
      const f = Math.sin(t * 22 + u.phase) * 1.1;
      u.lw.rotation.y = f; u.rw.rotation.y = -f;
    }
    // 동글서울 하늘을 도는 비행기
    if (this.flyPlane) {
      const a = t * 0.045, R = wide(70);
      this.flyPlane.position.set(Math.cos(a) * R * 1.3, 24 + Math.sin(t * 0.3) * 1.5, Math.sin(a) * R);
      const ax = -Math.sin(a) * R * 1.3, az = Math.cos(a) * R;
      this.flyPlane.rotation.set(0, Math.atan2(ax, az), 0);
      this.flyPlane.rotateZ(-0.25);
    }
    // 강남역 전광판
    const sc = this.screen;
    if (sc && (sc.t += dt) > 0.25) {
      sc.t = 0;
      const ctx = sc.ctx, ph = Math.floor(t * 4), W = sc.c.width, H = sc.c.height;
      const pals = [['#ff8fb8', '#ffe07a', '#8fe0ff'], ['#a6f0a0', '#8fb0ff', '#ffffff'], ['#ffe07a', '#ffab8f', '#c3a6ff']];
      const p = pals[Math.floor(t / 3) % 3];
      ctx.fillStyle = '#3a3150'; ctx.fillRect(0, 0, W, H);
      for (let i = 0; i < 6; i++) { ctx.fillStyle = p[(i + ph) % 3]; ctx.beginPath(); ctx.arc(((i * 7 + ph * 3) % 36) * W / 32, (4 + (i % 3) * 5) * H / 20, H * 0.12, 0, 7); ctx.fill(); }
      sc.tex.needsUpdate = true;
    }
    void mergeGeometries;
  }
}
