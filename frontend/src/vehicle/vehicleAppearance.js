// ============================================================
//  꾸민 기준 차량(seoul-car v1)의 3D 겉모습 — 2D 합성 결과를 주행 차에 입히는 얇은 어댑터
//  - 모양은 car.js makeBody() 그대로. meshTag 'body' 는 차체색, 'secondary' 는 보조색, 나머지(유리·바퀴·등·좌석)는 손대지 않음
//  - 차체색 재질은 파스텔 보정(soft) 없이: 옆면 decal texture 의 바탕색과 3D 차체색이 같은 값이어야 이음매가 안 보인다
//  - 좌우 decal surface 는 manifest.surface3d 값만 읽어 만든다: 128×64 격자 중 body mask 가 걸린 칸만,
//    법선 반대로 body·secondary mesh 에 raycast 한 점 + 0.003 m. UV (u, 1−v), texture flipY
//  - texture 는 편집기와 같은 compositor.js 결과 버퍼 (DataTexture, sRGB, LinearFilter, mipmap 없음)
// ============================================================
import * as THREE from 'three';
import { makeBody } from '../game/car.js';
import { makeChassisBody } from '../game/vehicleChassis.js';
import { bodyColorOf, realModelKey } from '../game/realCars.js';
import { gradientMap, stylize, toonMat } from '../game/toon.js';
import { applyFinish, withRim } from './drawing3d/finish.js';

// 차체·보조색: 색 보정 없는 3단 toon (toonMat 은 soft() 를 거치므로 직접 만든다)
//  마감(finish)은 그린 탈것과 같은 툰 차이: 명암 단계(gradientMap) · 가장자리 빛만 (PBR 반사 없음)
export function paintMaterial(hex, finish = 'matte') {
  const m = withRim(stylize(new THREE.MeshToonMaterial({ gradientMap: gradientMap(), color: new THREE.Color(hex) })));
  applyFinish(m, finish);
  m.userData.seoulislandOwnedPaint = true; // 이 차 것 (dispose 대상) — 공유 toonMat 캐시와 구분
  return m;
}

/** 합성 RGBA → three texture (manifest surface3d.material 설정 그대로) */
export function decalTexture(rgba, { width = 1024, height = 512 } = {}) {
  const data = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  const tex = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.flipY = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter; tex.generateMipmaps = false;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export function decalMaterial(texture, manifest) {
  const m = manifest.surface3d.material;
  return toonMat({
    map: texture, transparent: m.transparent, alphaTest: m.alphaTest, depthWrite: m.depthWrite, depthTest: m.depthTest,
    polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits,
    side: m.side === 'FrontSide' ? THREE.FrontSide : THREE.DoubleSide,
  });
}

const CONFORM_TAGS = new Set(['body', 'secondary']);
export const conformTargets = (root) => {
  const out = [];
  root.traverse((o) => { if (o.isMesh && CONFORM_TAGS.has(o.userData.meshTag)) out.push(o); });
  return out;
};

// ---------- decal surface geometry ----------
//  차 모양은 꾸미기와 상관없이 같아서 템플릿·면마다 한 번만 만든다
const surfaceCache = new Map();

/**
 * 한 면의 decal surface geometry.
 * bodyMask: 1024×512 RGBA (template.masks.body) · reference: raycast 할 차체 (기본 makeBody)
 */
export function decalSurfaceGeometry(manifest, bodyMask, side, reference = null, realModel = null) {
  // 차종 템플릿(manifest.bodyClass)은 그 차종 차체에 붙이고 템플릿 코드별로 캐시한다 (차체 모양은 차종마다 하나)
  //  실제 차 모델 차체(차종 기본 · 슈퍼카)는 모델마다 모양이 달라 열쇠에 모델을 붙인다. OPEN 도 실제 차 모델이 있으면 그 차체에
  const cls = manifest.bodyClass ?? 'OPEN', real = realModelKey(cls, realModel);
  const chassis = cls !== 'OPEN' || real ? cls : null;
  const key = `${manifest.templateCode}@${manifest.templateVersion}:${side}:${real ?? 'box'}`;
  if (!reference && surfaceCache.has(key)) return surfaceCache.get(key);
  const S = manifest.surface3d, { width: W, height: H } = manifest.logicalSize;
  const { cellsU, cellsV } = S.grid, cw = W / cellsU, ch = H / cellsV;
  const n = new THREE.Vector3(...S.sides[side].normal);
  const uAxis = new THREE.Vector3(...S.uAxis), vAxis = new THREE.Vector3(...S.vAxis);
  const P = manifest.projection, origin = new THREE.Vector3(0, P.yFromV.origin, P.zFromU.origin);
  const ref = reference ?? (chassis ? makeChassisBody(chassis, '#ffffff', { realModel }) : makeBody('#ffffff'));
  ref.updateMatrixWorld(true);
  const targets = conformTargets(ref);

  // 1) 남길 칸: 칸 안에 body mask 픽셀이 하나라도 있으면
  const keep = new Uint8Array(cellsU * cellsV);
  for (let j = 0; j < cellsV; j++) for (let i = 0; i < cellsU; i++) {
    let hit = 0;
    for (let py = Math.floor(j * ch); py < Math.floor((j + 1) * ch) && !hit; py++) {
      for (let px = Math.floor(i * cw); px < Math.floor((i + 1) * cw); px++) if (bodyMask.data[(py * W + px) * 4 + 3]) { hit = 1; break; }
    }
    keep[j * cellsU + i] = hit;
  }
  // 2) 남은 칸의 격자 점마다 raycast
  const index = new Int32Array((cellsU + 1) * (cellsV + 1)).fill(-1);
  const pos = [], uv = [];
  const ray = new THREE.Raycaster(), from = new THREE.Vector3(), dir = n.clone().negate(), far = 4;
  const point = (i, j) => {
    const k = j * (cellsU + 1) + i;
    if (index[k] !== -1) return index[k];
    const u = i / cellsU, v = j / cellsV;
    from.copy(origin).addScaledVector(uAxis, u * S.sizeM.u).addScaledVector(vAxis, v * S.sizeM.v).addScaledVector(n, far);
    ray.set(from, dir); ray.far = far * 2;
    const hit = ray.intersectObjects(targets, false)[0];
    if (!hit) { index[k] = -2; return -2; }
    const p = hit.point.addScaledVector(n, S.geometryOffsetM);
    index[k] = pos.length / 3;
    pos.push(p.x, p.y, p.z); uv.push(u, 1 - v);
    return index[k];
  };
  // 바깥(법선 쪽)에서 볼 때 앞면이 되도록 감는 방향을 정함
  const outward = new THREE.Vector3().crossVectors(uAxis, vAxis).dot(n) > 0;
  const tris = [];
  for (let j = 0; j < cellsV; j++) for (let i = 0; i < cellsU; i++) {
    if (!keep[j * cellsU + i]) continue;
    const a = point(i, j), b = point(i + 1, j), c = point(i, j + 1), d = point(i + 1, j + 1);
    if (a < 0 || b < 0 || c < 0 || d < 0) continue; // 차체를 못 맞춘 칸은 버림 (떠 보이는 판을 만들지 않음)
    if (outward) tris.push(a, b, c, b, d, c); else tris.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(tris);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  geo.userData.shared = true;
  if (!reference) surfaceCache.set(key, geo);
  return geo;
}

// 차체색·보조색 mesh 만 색 보정 없는 재질로 (유리·바퀴·등·좌석은 그대로)
function paintTagged(g, bodyMat, secMat) {
  g.traverse((o) => {
    if (!o.isMesh) return;
    if (o.userData.meshTag === 'body') o.material = bodyMat;
    else if (o.userData.meshTag === 'secondary') o.material = secMat;
  });
}

/**
 * 차종 차에 꾸미기 색만 (스티커 없이): 차체 모양은 vehicleChassis, 차체색·보조색 재질은 이 차 것 (dispose 대상).
 * 유리 · 바퀴 · 등 · 좌석 · 트림은 공유 재질 그대로 (보호 영역). OPEN 이면 기존 makeBody 모양.
 * doc: { bodyColor, secondaryColor, finish } — Customization v1 이나 섬 카드 look 어느 쪽이든
 */
export function buildChassisColoredBody(bodyClass, grade, doc, realModel = null) {
  doc = { ...doc, bodyColor: bodyColorOf(realModel, doc.bodyColor) };
  const g = makeChassisBody(bodyClass, doc.bodyColor, { secondary: doc.secondaryColor, grade, realModel });
  paintTagged(g, paintMaterial(doc.bodyColor, doc.finish), paintMaterial(doc.secondaryColor, doc.finish));
  g.userData.customization = { templateCode: doc.templateCode, templateVersion: doc.templateVersion, bodyColor: doc.bodyColor,
    secondaryColor: doc.secondaryColor, finish: doc.finish ?? 'matte', bodyClass };
  return g;
}

/**
 * 꾸민 차체 한 벌.
 * template: loadTemplate() 결과 · doc: Customization v1 · sides: { left, right } 합성 RGBA (compositeBoth)
 */
export function buildCustomizedBody(template, doc, sides, { grade = 'COMMON', realModel = null } = {}) {
  doc = { ...doc, bodyColor: bodyColorOf(realModel, doc.bodyColor) };
  const { manifest } = template;
  // 차종 템플릿이면 그 차종 차체 (스티커 면은 그 차체에 raycast 해 둔 캐시) · 아니면 seoul-car 기준 차 makeBody
  //  OPEN(seoul-car)은 모든 차종 옆면 캔버스의 기준이라 makeBody 그대로 둔다. 섬의 기본 카트는 스티커 없이 색만 (lookBody)
  const cls = manifest.bodyClass ?? 'OPEN';
  const g = cls === 'OPEN' ? makeBody(doc.bodyColor) : makeChassisBody(cls, doc.bodyColor, { secondary: doc.secondaryColor, grade, realModel });
  paintTagged(g, paintMaterial(doc.bodyColor, doc.finish), paintMaterial(doc.secondaryColor, doc.finish));
  for (const side of manifest.supportedSides) {
    if (!sides[side]) throw new Error(`${side} 면 합성 결과가 없어요`);
    const S = manifest.surface3d.sides[side];
    const mesh = new THREE.Mesh(decalSurfaceGeometry(manifest, template.masks.body, side, null, realModel), decalMaterial(decalTexture(sides[side], manifest.logicalSize), manifest));
    mesh.userData.meshTag = S.meshTag;
    mesh.renderOrder = manifest.surface3d.renderOrder;
    mesh.castShadow = false;
    g.add(mesh);
  }
  g.userData.customization = { templateCode: doc.templateCode, templateVersion: doc.templateVersion, bodyColor: doc.bodyColor,
    secondaryColor: doc.secondaryColor, finish: doc.finish ?? 'matte', bodyClass: manifest.bodyClass ?? 'OPEN', decals: doc.decals.length };
  return g;
}

/** texture·재질 정리 (geometry 는 공유라 두고 감) */
export function disposeCustomizedBody(g) {
  const owned = new Set(); // 차체 mesh 여럿이 칠 재질 하나를 같이 쓰므로 재질마다 한 번만
  g.traverse((o) => {
    if (!o.isMesh) return;
    if (/^decal-surface-/.test(o.userData.meshTag)) { o.material.map?.dispose(); owned.add(o.material); }
    else if (o.userData.meshTag === 'body' || o.userData.meshTag === 'secondary') owned.add(o.material);
  });
  for (const m of owned) m.dispose();
}
