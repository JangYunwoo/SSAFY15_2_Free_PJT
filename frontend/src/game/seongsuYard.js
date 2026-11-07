// 🌸 성수동 카페거리 앞마당 (landmarks.js seongsu): 분홍 꽃 핀 진초록 동백 덤불 · 풀과 보도블럭 경계 풀숲 · 도로로 이어지는 돌 징검다리
//  좌표는 랜드마크 가운데 기준 (그룹이 배율만큼 키움) · 잎 덩어리는 장미정원 잎 공 모양을 인스턴싱 (gardenShapes)
import * as THREE from 'three';
import { vcMat } from './city.js';
import { gardenShapes } from './roseGarden.js';

const hash = (a, b, s = 0) => { const v = Math.sin(a * 127.1 + b * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
const PETAL = new THREE.SphereGeometry(1, 12, 6).toNonIndexed();
const Y = new THREE.Vector3(0, 1, 0), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4(), _base = new THREE.Matrix4();

// 동백꽃 한 송이: 가운데 (x, y, z) 에서 바깥 n 쪽을 보고 핌 · r = 꽃 반지름
//  바깥 꽃잎 두 겹(연분홍 → 분홍 · 살짝 오므림) + 안쪽 겹(짙은 분홍 · 많이 오므림) + 노란 꽃술
// 꽃잎 색 [바깥 · 가운데 · 안쪽] — 기본은 분홍 동백 · 논현 홈데코는 푸른 보라 (nonhyeonYard.js)
export const CAMELLIA_PINK = Object.freeze(['#f9b6cd', '#f48fb3', '#e86f9c']);
export const CAMELLIA_VIOLET = Object.freeze(['#c3b8f5', '#9d8ce8', '#7563cf']);
function camellia(M, x, y, z, n, r, turn, petals = CAMELLIA_PINK) {
  _base.compose(_v.set(x, y, z), _q.setFromUnitVectors(Y, n), _s.set(1, 1, 1));
  const petal = (color, a, d, h, tilt, sx, sy, sz) => {
    _e.set(0, -a, tilt, 'YZX'); // 꽃잎 긴 쪽(x)이 바깥(a)을 보고, 끝이 tilt 만큼 들림
    _m.compose(_v.set(Math.cos(a) * d, h, Math.sin(a) * d), _q.setFromEuler(_e), _s.set(sx, sy, sz)).premultiply(_base);
    M.add(PETAL, color, _m);
  };
  for (let i = 0; i < 5; i++) petal(petals[0], turn + (i / 5) * Math.PI * 2, 0.55 * r, 0, 0.22, 0.52 * r, 0.14 * r, 0.46 * r);
  for (let i = 0; i < 5; i++) petal(petals[1], turn + ((i + 0.5) / 5) * Math.PI * 2, 0.42 * r, 0.08 * r, 0.5, 0.44 * r, 0.14 * r, 0.38 * r);
  for (let i = 0; i < 4; i++) petal(petals[2], turn + (i / 4) * Math.PI * 2 + 0.4, 0.2 * r, 0.16 * r, 1.0, 0.26 * r, 0.12 * r, 0.22 * r);
  _m.compose(_v.set(0, 0.24 * r, 0), _q.identity(), _s.set(0.15 * r, 0.1 * r, 0.15 * r)).premultiply(_base); M.add(PETAL, '#ffc94a', _m);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; _m.compose(_v.set(Math.cos(a) * 0.13 * r, 0.3 * r, Math.sin(a) * 0.13 * r), _q.identity(), _s.setScalar(0.045 * r)).premultiply(_base); M.add(PETAL, '#ffb12e', _m); }
}

// 꽃 핀 진초록 덤불 (지름 약 2k · 옆으로 조금 넓은 둥근 더미) · 꽃은 위·앞(카메라 쪽)에 몰아서
const BLOOM_DIRS = [[-0.55, 0.55, 0.62], [0.5, 0.62, 0.6], [0.02, 0.9, 0.42], [0.85, 0.3, 0.42], [-0.82, 0.38, 0.3], [-0.1, 0.62, -0.75]];
export function camelliaBush(M, colC, out, x, z, k, seed, petals = CAMELLIA_PINK) {
  const sx = 1.1 * k, sy = 0.9 * k, sz = k;
  out.push([x, z, sx, sy, sz, seed * 1.7]);
  for (const s of [-1, 1]) out.push([x + s * 0.62 * k, z + 0.15 * k * s, 0.62 * k, 0.6 * k, 0.62 * k, seed + s]); // 양옆 작은 덩이
  const cy = 0.85 * sy, n = new THREE.Vector3();
  BLOOM_DIRS.forEach(([nx, ny, nz], i) => {
    if (hash(seed, i, 3) < 0.15) return; // 덤불마다 한두 송이 빠짐
    n.set(nx + (hash(seed, i, 1) - 0.5) * 0.25, ny, nz + (hash(seed, i, 2) - 0.5) * 0.25).normalize();
    camellia(M, x + n.x * sx * 0.96, cy + n.y * sy * 0.96, z + n.z * sz * 0.96, n, 0.4 * k * (0.9 + hash(seed, i, 4) * 0.25), seed + i, petals);
  });
  colC(x, z, 1.05 * k);
}

// 경계 풀숲: x0 ~ x1 을 따라 낮은 둥근 잎 덩이 두 줄 (z 앞뒤로 엇갈림)
export function borderShrubs(col, out, x0, x1, z, k) {
  const n = Math.max(2, Math.round((x1 - x0) / (1.1 * k)));
  for (let i = 0; i < n; i++) for (const lane of [-1, 1]) {
    const t = (i + 0.5 + (lane > 0 ? 0.5 : 0)) / n, j = hash(x0 + i, lane, 9) - 0.5;
    if (t > 1) continue;
    const s = k * (0.62 + j * 0.16) * (lane > 0 ? 0.88 : 1);
    out.push([x0 + (x1 - x0) * t, z + lane * 0.2 * k, s * 1.1, s * (0.85 + j * 0.2), s, i * 1.7 + j]);
  }
  col(x0, x1, z - 0.55 * k, z + 0.55 * k);
}

// 돌 징검다리: 아이보리 납작 돌 (조금씩 다른 크기 · 둘레 짙은 테)
//  colors: [테, 윗면] — 기본은 아이보리 · 논현 홈데코는 회색 돌
export function steppingStones(M, stones, [rim, top] = ['#d8c9a4', '#f2e8cc']) {
  stones.forEach(([x, z, r], i) => {
    const ax = r * (1.05 + hash(i, x, 5) * 0.15), az = r * (0.88 + hash(i, z, 6) * 0.12);
    M.cyl(1, 1, 0.05, rim, x, 0.025, z, 18, ax * 1.06, az * 1.06);
    M.cyl(1, 0.98, 0.05, top, x, 0.05, z, 18, ax, az);
  });
}

// 잎 덩어리 인스턴싱: [x, z, sx, sy, sz, ry] · shape: gardenShapes 의 bush(짙은 초록) · hedge(밝은 초록) · tint: 밝기
export function leafMesh(add, list, shape, tint = 1) {
  if (!list.length) return;
  const geo = gardenShapes()[shape], im = new THREE.InstancedMesh(geo, vcMat(), list.length), o = new THREE.Object3D(), c = new THREE.Color();
  list.forEach(([x, z, sx, sy, sz, ry], i) => {
    o.position.set(x, 0, z); o.rotation.set(0, ry, 0); o.scale.set(sx, sy, sz); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
    im.setColorAt(i, c.setScalar(tint * (0.92 + hash(x, z, 7) * 0.14)));
  });
  im.castShadow = true; im.receiveShadow = true; add(im);
}
