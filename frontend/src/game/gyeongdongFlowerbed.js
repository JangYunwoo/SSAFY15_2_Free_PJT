// 농부의마켓 분수 꽃 화단 모양 (자리 · 높이 · 색은 gyeongdongFlowerbedPlan.js)
//  흙 둔덕 · 잔디 테두리 · 경계석 · 잔디 포기는 시장 한 덩어리(Merger)에, 꽃 · 덤불은 구역마다 가까이 / 멀리 LOD (인스턴싱)
//  꽃송이는 꽃 노점 모델(gyeongdongWareModels) 그대로 · 줄기와 밑동 잎은 흙에서 올라옴 · 바람에 아주 살짝 흔들림 (셰이더)
import * as THREE from 'three';
import { leafBushGeometry, vcMat } from './city.js';
import { rng } from './rng.js';
import { toonMat } from './toon.js';
import { part, wareGeometry } from './gyeongdongWareModels.js';
import { GYEONGDONG_MARKET_PLAN as P } from './gyeongdongMarketPlan.js';
import { BED_Y, QUADS, SOIL, bedColliderRects, bedGroundY, bedLamps, bloomCenter, flowerbedLayout } from './gyeongdongFlowerbedPlan.js';

const B = P.flowerbed;
const NEAR = 18, FAR = 75; // 구역 가운데에서 이 거리(섬 단위)부터 멀리 모델 · 안 그림
const SWAY = { value: 0 };

/** 꽃 재질: 섬 툰 + 정점색 × (tint 만큼) 인스턴스 색 + 바람: 땅에서 높을수록 (높이²) 옆으로 살짝 밀림 (줄기 끝 · 송이 · 잎이 같은 자리에서 같이 움직임). */
let BED_MAT = null;
function bedMaterial() {
  if (BED_MAT) return BED_MAT;
  const m = toonMat({ vertexColors: true }), base = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    base(sh, r);
    sh.uniforms.uSway = SWAY;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tint;\nuniform float uSway;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 swP = (instanceMatrix * vec4(transformed, 1.0)).xyz;
          float swH = max(swP.y - ${BED_Y.soil.toFixed(3)}, 0.0), swK = swH * swH * 0.085;
          vec3 swD = vec3(sin(uSway * 1.7 + swP.x * 2.3 + swP.z * 1.1) + 0.35 * sin(uSway * 3.1 + swP.z * 4.0), 0.0, 0.6 * sin(uSway * 1.3 + swP.z * 2.0 - swP.x * 0.8)) * swK;
          transformed += inverse(mat3(instanceMatrix)) * swD;
        #endif`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        #if defined( USE_INSTANCING_COLOR )
          vColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, tint);
        #endif`);
  };
  m.customProgramCacheKey = () => 'seoulisland-flowerbed';
  BED_MAT = m;
  return m;
}

// 줄기: 원점 = 아래 끝 · 길이 1 (인스턴스가 y 로 늘림) · 잎: 원점 = 줄기에 붙은 밑동, +x 쪽 위로 비스듬히 뻗은 길쭉한 잎
const GEO = {};
function stemGeo(lo) {
  return (GEO[`stem${lo}`] ||= part(new THREE.CylinderGeometry(0.0075, 0.0095, 1, lo ? 3 : 5, 1, true).translate(0, 0.5, 0), '#ffffff', 1));
}
function leafGeo() {
  if (GEO.leaf) return GEO.leaf;
  const len = 0.085, tilt = 0.8, m = new THREE.Matrix4().makeRotationZ(-tilt).setPosition(Math.sin(tilt) * len, Math.cos(tilt) * len, 0);
  // 끝이 살짝 처지게 위쪽 반을 굽힘 · 밑동 쪽은 짙고 끝은 밝은 초록 (색은 옮긴 뒤 자리로 칠함 → 밑동에서 거리)
  const g = new THREE.SphereGeometry(1, 8, 4).scale(0.005, len, 0.022);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i) / len; p.setX(i, p.getX(i) - 0.012 * Math.max(0, y) ** 2); }
  const dark = new THREE.Color('#4a8f3c'), light = new THREE.Color('#86c25c');
  return (GEO.leaf = part(g, (x, y) => `#${dark.clone().lerp(light, Math.min(1, Math.hypot(x, y) / (2 * len))).getHexString()}`, 1, m));
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
function instanced(geo, mat, list, name) {
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  list.forEach(([m, c], i) => { mesh.setMatrixAt(i, m); if (c) mesh.setColorAt(i, c); });
  mesh.computeBoundingSphere(); mesh.name = name;
  mesh.receiveShadow = true; mesh.castShadow = false; mesh.userData.shadowSet = true;
  return mesh;
}

/** 구역 하나의 꽃 · 덤불 LOD (가까이: 노점 꽃 모델 + 잎 · 멀리: 단순한 송이 · 줄기). */
function quadLod(q, flowers, bushes) {
  const mat = bedMaterial(), stems = [], leaves = [], blooms = new Map();
  for (const f of flowers) {
    const u = _v.set(...f.u), qa = new THREE.Quaternion().setFromUnitVectors(_up, u);
    stems.push([new THREE.Matrix4().compose(new THREE.Vector3(...f.a), qa, _s.set(1, f.len, 1)), new THREE.Color().setHSL(0.27 + ((f.ry * 7) % 1) * 0.03, 0.42, 0.42, THREE.SRGBColorSpace)]);
    for (const lf of f.leaves) {
      const at = new THREE.Vector3(...f.a).addScaledVector(u, f.len * lf.t + 0.03 * (1 - lf.t)); // 흙 바로 위 줄기에 붙음
      leaves.push([new THREE.Matrix4().compose(at, _q2.setFromAxisAngle(_up, lf.yaw), _s.setScalar(lf.s)), _c.setScalar(0.92 + ((lf.yaw * 5) % 1) * 0.14).clone()]);
    }
    // 송이: 줄기 방향으로 세운 뒤 줄기 축으로 돌림 (노점 꽃과 같은 원점 = 송이 가운데)
    const rot = qa.clone().multiply(_q2.setFromAxisAngle(_up, f.ry));
    let list = blooms.get(f.kind); if (!list) blooms.set(f.kind, (list = []));
    list.push([new THREE.Matrix4().compose(new THREE.Vector3(...bloomCenter(f)), rot, _s.setScalar(f.k)), new THREE.Color().setRGB(...f.color, THREE.SRGBColorSpace)]);
  }
  const hi = new THREE.Group(), lo = new THREE.Group();
  hi.add(instanced(stemGeo(false), mat, stems, 'bed:stem'), instanced(leafGeo(), mat, leaves, 'bed:leaf'));
  lo.add(instanced(stemGeo(true), mat, stems, 'bed:stem:lo'));
  for (const [kind, list] of blooms) { hi.add(instanced(wareGeometry(kind), mat, list, `bed:${kind}`)); lo.add(instanced(wareGeometry(kind, true), mat, list, `bed:${kind}:lo`)); }
  // 덤불: 섬 나무와 같은 비늘 잎 덩어리 · 지름은 자리 반지름, 키는 꽃보다 조금 높게
  for (const b of bushes) for (const [group, far] of [[hi, false], [lo, true]]) {
    const g = leafBushGeometry(b.seed, far); g.computeBoundingBox();
    const bb = g.boundingBox, w = Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) / 2, k = b.r / w;
    const mesh = new THREE.Mesh(g, vcMat()); mesh.name = far ? 'bed:bush:lo' : 'bed:bush';
    mesh.position.set(b.x, b.y, b.z); mesh.rotation.y = b.ry; mesh.scale.set(k, (0.6 / (bb.max.y - bb.min.y)) * (b.r / 0.33), k);
    mesh.castShadow = !far; mesh.receiveShadow = true; mesh.userData.shadowSet = true;
    group.add(mesh);
  }
  // 구역 가운데에 LOD (거리는 구역마다) · 안의 모양은 부지 좌표 그대로 (구역 가운데만큼 되돌림)
  const lod = new THREE.LOD(), c = new THREE.Vector3(q[0], 0, q[1]).multiplyScalar(((SOIL.rIn + SOIL.rOut) / 2) / Math.SQRT2);
  lod.name = 'gyeongdongFlowerbed'; lod.position.copy(c);
  for (const g of [hi, lo]) g.position.copy(c).negate();
  lod.addLevel(hi, 0); lod.addLevel(lo, NEAR); lod.addLevel(new THREE.Group(), FAR);
  return lod;
}

/** 구역 땅 판: 링(r0 ~ r1) 중 통로 쪽 side 밖 · 구역 좌표(x', z' ≥ side)를 격자로 나눠 y(x, z) 높이 → 위를 보는 면. */
function sectorGeo(q, r0, r1, side, y, nu = 10, nv = 34) {
  const pos = [], [qx, qz] = q;
  const at = (iu, iv) => {
    const r = r0 + ((r1 - r0) * iu) / nu, a0 = Math.asin(Math.min(1, side / r)), a1 = Math.acos(Math.min(1, side / r)), a = a0 + ((a1 - a0) * iv) / nv;
    const x = qx * Math.cos(a) * r, z = qz * Math.sin(a) * r;
    return [x, y(x, z), z];
  };
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
    const A = at(i, j), Bv = at(i + 1, j), C = at(i + 1, j + 1), D = at(i, j + 1);
    for (const t of [[A, Bv, C], [A, C, D]]) {
      // 위를 보게 감김 순서를 맞춤 (거울로 뒤집힌 구역)
      const ny = (t[1][2] - t[0][2]) * (t[2][0] - t[0][0]) - (t[1][0] - t[0][0]) * (t[2][2] - t[0][2]);
      for (const p of ny >= 0 ? t : [t[0], t[2], t[1]]) pos.push(...p);
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}

/** 경계석 · 잔디 테두리 · 흙 둔덕 · 잔디 포기 (구역 하나 · 시장 한 덩어리 M 에). */
function addBedGround(M, q, r) {
  const [qx, qz] = q, side = B.path + B.curb;
  M.geom(sectorGeo(q, B.rIn, B.rOut - B.curb, side, () => BED_Y.grass, 6, 30), '#79ad55');
  M.geom(sectorGeo(q, SOIL.rIn, SOIL.rOut, SOIL.side, (x, z) => bedGroundY(x, z) + 0.002), '#5a4131');
  // 낮은 돌 경계석: 바깥 둘레 + 통로 쪽 두 변 (분수 쪽은 받침돌에 붙음)
  const STONE = ['#bdb5a7', '#c9c1b2', '#ada597'], h = () => 0.075 + r() * 0.025;
  const stone = (len, x, z, ry) => { const hh = h(); M.box(len, hh, B.curb * (0.9 + r() * 0.1), STONE[(r() * 3) | 0], x, BED_Y.paving + hh / 2, z, ry); };
  const rc = B.rOut - B.curb / 2, a0 = Math.asin(B.path / rc), a1 = Math.acos(B.path / rc), n = Math.ceil(((a1 - a0) * rc) / 0.17);
  for (let i = 0; i < n; i++) {
    const a = a0 + ((a1 - a0) * (i + 0.5)) / n, x = qx * Math.cos(a) * rc, z = qz * Math.sin(a) * rc;
    stone(((a1 - a0) * rc) / n - 0.012, x, z, -Math.atan2(z, x) - Math.PI / 2);
  }
  const s = B.path + B.curb / 2, e0 = Math.sqrt((B.rIn + 0.03) ** 2 - s * s), e1 = Math.sqrt((B.rOut - B.curb) ** 2 - s * s), m = Math.ceil((e1 - e0) / 0.17), sl = (e1 - e0) / m - 0.012;
  for (let i = 0; i < m; i++) {
    const t = e0 + ((e1 - e0) * (i + 0.5)) / m;
    const hz = h(), hx = h(), cz = STONE[(r() * 3) | 0], cx = STONE[(r() * 3) | 0];
    M.box(B.curb * 0.95, hz, sl, cz, qx * s, BED_Y.paving + hz / 2, qz * t);  // 남북 통로 쪽 변 (z 를 따라)
    M.box(sl, hx, B.curb * 0.95, cx, qx * t, BED_Y.paving + hx / 2, qz * s);  // 동서 통로 쪽 변 (x 를 따라)
  }
  // 잔디 포기: 잔디 테두리를 따라 짧은 잎 서너 장씩 (경계석 안쪽 · 분수 쪽)
  const blade = new THREE.ConeGeometry(0.011, 1, 3).translate(0, 0.5, 0), GR = ['#6ea84c', '#82b95a', '#5f9a44'];
  const tuft = (x, z) => {
    for (let k = 0; k < 3; k++) {
      const a = r() * Math.PI * 2, hh = 0.045 + r() * 0.04;
      M.geom(blade, GR[(r() * 3) | 0], x + Math.cos(a) * 0.012, BED_Y.grass - 0.005, z + Math.sin(a) * 0.012, a, 1, hh, 1, 0, 0.25 + r() * 0.3);
    }
  };
  const rg = B.rOut - B.curb - B.grass / 2, g0 = Math.asin(SOIL.side / rg), g1 = Math.acos(SOIL.side / rg);
  for (let a = g0; a < g1; a += 0.055 / rg) tuft(qx * Math.cos(a) * rg, qz * Math.sin(a) * rg);
  const ri = B.rIn + 0.04, i0 = Math.asin(SOIL.side / ri), i1 = Math.acos(SOIL.side / ri);
  for (let a = i0; a < i1; a += 0.07 / ri) tuft(qx * Math.cos(a) * ri, qz * Math.sin(a) * ri);
  const gs = B.path + B.curb + B.grass / 2, f0 = Math.sqrt((B.rIn + 0.08) ** 2 - gs * gs), f1 = Math.sqrt(rg * rg - gs * gs);
  for (let t = f0; t < f1; t += 0.055) { tuft(qx * gs, qz * t); tuft(qx * t, qz * gs); }
}

/** 분수 둘레 꽃 화단: 네 구역 (흙 · 잔디 · 경계석 · 덤불 · 꽃) + 구역마다 바깥 가로등 · 화단은 막힘 (통로는 열림). */
export function buildFountainFlowerbed(ctx) {
  const { M, add, col, world, l, s } = ctx, r = rng(29);
  const { bushes, flowers } = flowerbedLayout();
  for (const q of QUADS) {
    addBedGround(M, q, r);
    add(quadLod(q, flowers.filter((f) => f.q === q), bushes.filter((b) => b.q === q)));
  }
  for (const [x0, x1, z0, z1] of bedColliderRects()) col(x0, x1, z0, z1);
  // 서울섬 가로등 (등 하나짜리 구리색): world.buildLamps 가 그리고 밤에 켬 · 불빛 고임이 둘레 꽃을 은은하게 비춤
  world.gardenLamps ||= [];
  for (const [x, z] of bedLamps()) world.gardenLamps.push({ x: l.x + x * s, z: l.z + z * s, ry: Math.atan2(x, z), kind: 'basic' });
  // 바람: 시장 가까이에서만
  (world.landmarkTicks ||= []).push((dt, t, player) => { if (!player || Math.hypot(player.x - l.x, player.z - l.z) < 60) SWAY.value = t; });
}
