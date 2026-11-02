// ============================================================
//  🏺 농장 빌딩 2층부터 난간 앞 화분: 갈색 항아리 + 주황 라벤더 (동물의숲 화분 정도의 디테일)
//  - 화분 하나 = 항아리(돌림판 모양) · 진한 띠 · 흙 · 잎 덤불 · 줄기 · 꽃송이(아래 진한 주황 → 끝 연한 주황)
//  - 재질마다 모양을 하나로 합치고(mergeGeometries) 화분 수만큼 InstancedMesh → 화분이 많아도 그리기 6번
// ============================================================
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMat } from './toon.js';

export const POT_COLORS = Object.freeze({
  urn: '#8a5432', band: '#5e3820', soil: '#4f3523', leaf: '#5f9e3a', bloom: '#ee7a1e', tip: '#ffb04a',
});
const POT_SCALE = 1.15;
let parts = null;

// 항아리 옆모습 (반지름, 높이): 받침 → 잘록한 목 → 볼록한 몸통 → 어깨 → 둥근 테 → 안쪽으로 내려감
const URN = [[0, 0], [0.2, 0], [0.22, 0.035], [0.16, 0.08], [0.15, 0.12], [0.22, 0.2], [0.28, 0.32], [0.29, 0.42], [0.26, 0.54],
  [0.2, 0.61], [0.21, 0.635], [0.26, 0.66], [0.27, 0.69], [0.25, 0.72], [0.21, 0.715], [0.2, 0.66], [0, 0.64]];

const place = (geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  return geo.applyMatrix4(m);
};
// 모든 조각을 같은 속성(position · normal · uv)만 남겨 합칠 수 있게
const clean = (geo) => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
  return g;
};
const merged = (list) => mergeGeometries(list.map(clean));

/** 화분 하나의 재질별 모양 (원점 = 화분 바닥 가운데). 한 번 만들고 재사용 */
export function lavenderPotParts() {
  if (parts) return parts;
  const urn = new THREE.LatheGeometry(URN.map(([r, y]) => new THREE.Vector2(r, y)), 20);
  const band = merged([
    place(new THREE.TorusGeometry(0.288, 0.022, 6, 24), 0, 0.42, 0, Math.PI / 2),
    place(new THREE.TorusGeometry(0.255, 0.016, 6, 24), 0, 0.52, 0, Math.PI / 2),
    place(new THREE.TorusGeometry(0.205, 0.018, 6, 20), 0, 0.04, 0, Math.PI / 2),
  ]);
  const soil = new THREE.CylinderGeometry(0.205, 0.205, 0.03, 18).translate(0, 0.655, 0);

  // 잎: 흙 위 낮은 덤불(납작한 덩어리 셋) + 바깥으로 휜 길쭉한 잎 열둘 + 꽃줄기
  const leaves = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    leaves.push(place(new THREE.IcosahedronGeometry(0.12, 0), Math.cos(a) * 0.08, 0.7, Math.sin(a) * 0.08, 0, a, 0, 1.2, 0.55, 1.2));
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + (i % 2) * 0.2, lean = 0.75 + (i % 3) * 0.18;
    const blade = new THREE.ConeGeometry(0.035, 0.34, 4).translate(0, 0.17, 0);
    blade.rotateZ(-lean); blade.rotateY(-a);
    leaves.push(place(blade, Math.cos(a) * 0.1, 0.67, Math.sin(a) * 0.1));
  }

  // 라벤더 꽃대 아홉: 가운데가 높고 바깥이 낮게 · 조금씩 바깥으로 기울임 · 꽃송이는 아래가 크고 위로 갈수록 작게
  const blooms = [], tips = [];
  const stems = [[0, 0, 0.62], ...Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * Math.PI * 2 + 0.3, r = i % 2 ? 0.13 : 0.08;
    return [Math.cos(a) * r, Math.sin(a) * r, i % 2 ? 0.46 : 0.55];
  })];
  stems.forEach(([x, z, h], k) => {
    const tilt = Math.hypot(x, z) * 1.6, dir = Math.atan2(z, x);
    const tx = Math.cos(dir) * Math.sin(tilt), tz = Math.sin(dir) * Math.sin(tilt), ty = Math.cos(tilt);
    const at = (t) => [x + tx * t, 0.67 + ty * t, z + tz * t];
    const stem = new THREE.CylinderGeometry(0.01, 0.013, h, 5).translate(0, h / 2, 0);
    stem.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(tx, ty, tz))));
    leaves.push(stem.translate(x, 0.67, z));
    const n = 8, start = h * 0.42;
    for (let i = 0; i < n; i++) {
      const t = start + ((h - start) * i) / (n - 1), size = 0.05 - i * 0.0042, [px, py, pz] = at(t);
      const side = (i + k) % 2 ? 1 : -1; // 송이를 좌우로 살짝 엇갈리게
      const floret = place(new THREE.IcosahedronGeometry(size, 0), px + side * 0.012, py, pz - side * 0.008, 0, i * 0.9, 0, 1, 1.25, 1);
      (i >= n - 3 ? tips : blooms).push(floret);
    }
  });
  parts = { urn, band, soil, leaves: merged(leaves), blooms: merged(blooms), tips: merged(tips) };
  return parts;
}

/** spots: [{ x, z }] — 화분을 줄지어 놓음 (화분마다 조금씩 돌려 똑같아 보이지 않게). 놓은 그룹을 돌려줌 */
export function plantLavenderPots(S, spots, { y = 0, scale = POT_SCALE } = {}) {
  const group = new THREE.Group(); group.name = 'farm-tower-lavender-pots';
  const p = lavenderPotParts(), o = new THREE.Object3D();
  for (const [key, geo] of Object.entries(p)) {
    const im = new THREE.InstancedMesh(geo, toonMat(POT_COLORS[key === 'blooms' ? 'bloom' : key === 'tips' ? 'tip' : key === 'leaves' ? 'leaf' : key]), spots.length);
    spots.forEach(({ x, z }, i) => {
      o.position.set(x, y, z); o.rotation.set(0, (i * 2.399) % (Math.PI * 2), 0); o.scale.setScalar(scale); o.updateMatrix();
      im.setMatrixAt(i, o.matrix);
    });
    im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); im.name = `lavender-pot-${key}`;
    group.add(im);
  }
  S.add(group);
  return group;
}
