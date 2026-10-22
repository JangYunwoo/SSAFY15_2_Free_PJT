// ============================================================
//  실루엣 → 두께 있는 3D 몸통 (압출 + 둥근 모서리)
//  - 모델 좌표: 앞 +z (그림 왼쪽), 위 +y, 바닥 y=0, 좌우 가운데 x=0 (car.setBody 규약과 같음)
//  - 옆 두 면(캡)에 그림 텍스처, 두께 면(그림에 없는 면)은 그림 가장자리 색 한 가지로 채운다
//  - 크기: 기본 차 길이에 맞추되 키가 너무 크면(변기·병) 높이 상한으로 줄인다. 폭은 충돌 폭(1.5) 안
//  - 자동 확대(fitBody): 높이 상한에 막혀 짧아진 몸통(공·피카츄·동물)은 앞뒤·두께를 늘린다.
//    높이는 고가 상한 때문에 못 키우므로 남는 축으로만, 늘림 상한 안에서. 이미 긴 몸통(자동차)은 그대로
// ============================================================
import * as THREE from 'three';
import { finishMat } from './finish.js';

export const BODY_LENGTH = 2.6;     // 기본 차 몸통 길이 (car.js makeBody)
// 이보다 크면 비율 그대로 줄임. 둥근 모서리(위아래 ≤0.06씩)와 섀시 띄움(0.12)을 더해도 1.36 이하:
// 고가·철도 아래 통과를 확인한 가장 큰 차(SUV 1.36, vehicle-visual-style-spec)보다 높아지지 않게
export const BODY_MAX_HEIGHT = 1.12;
export const BODY_DEPTH = 0.72;     // 압출 깊이 (둥근 모서리 두께는 따로 더해짐)
export const BEVEL = 0.22;          // 좌우로 볼록하게 더하는 두께 → 전체 폭 ≈ 0.72 + 0.44 = 1.16
const CURVE_SEGMENTS = 1;           // 윤곽은 이미 다각형 · 곡선 분할 필요 없음
export const MIN_LENGTH = 1.9;      // 보이는 길이가 이보다 짧으면 앞뒤로 늘린다 (기본 차 2.6 의 약 3/4)
export const STRETCH = [1, 1.8];    // 앞뒤 늘림 배율 범위: 줄이지 않고, 그림 비율이 너무 무너지지 않게 1.8 까지
const STRETCH_EASE = 0.6;           // 모자란 길이를 다 채우지 않고 (부족비)^0.6 만큼: 짧을수록 더 늘리되 완만하게
export const DEPTH_FOLLOW = 0.6;    // 앞뒤로 늘린 만큼의 60% 를 두께에도
export const MAX_DEPTH = 0.96;      // 두께 상한 → 최대 폭 0.96 + 0.44 = 1.40 < 충돌 폭 1.5
const REF_FILL = 0.75;              // 상자 대비 칠한 비율 기준 (보통 자동차 옆모습). 더 성기면(피카츄 귀·꼬리) 작게 보이므로 더 늘림

/** 실루엣 crop 비율 → 몸통 크기 { length, height } (m) */
export function bodySize(aspect) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 2;   // 가로/세로
  let length = BODY_LENGTH, height = length / a;
  if (height > BODY_MAX_HEIGHT) { height = BODY_MAX_HEIGHT; length = height * a; }
  return { length, height };
}

/** 윤곽 다각형들이 crop 상자(0~1)에서 차지하는 넓이 비율 (좌표가 깨졌으면 NaN) */
export function fillRatio(parts) {
  let a = 0;
  for (const { polygon: p } of parts ?? []) {
    let s = 0;
    for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; s += x0 * y1 - x1 * y0; }
    a += Math.abs(s) / 2;
  }
  return a;
}

/**
 * 윤곽에 맞춘 몸통 크기 { length, height, depth, stretch } (m)
 *  bodySize 로 상자에 맞춘 뒤, 높이 상한 때문에 짧아진 몸통만 앞뒤로 늘린다 (높이는 그대로 · 1.36 상한 유지)
 *  보이는 길이 = 길이 × √(칠한 비율 / 기준), 늘림 = (MIN_LENGTH / 보이는 길이)^0.6 → STRETCH 범위 · 기본 차 길이 이내
 *  crop 이 이미 전경 상자라 그림 여백은 크기에 영향이 없다. 값이 이상하면(NaN·빈 윤곽) 늘리지 않음
 */
export function fitBody(parts, aspect) {
  const { length, height } = bodySize(aspect);
  const fill = fillRatio(parts);
  const seen = length * Math.sqrt(Number.isFinite(fill) && fill > 0 ? Math.min(1, fill / REF_FILL) : 1);
  const want = (MIN_LENGTH / seen) ** STRETCH_EASE;
  const stretch = Number.isFinite(want) ? Math.min(STRETCH[1], BODY_LENGTH / length, Math.max(STRETCH[0], want)) : 1;
  return { length: length * stretch, height, depth: Math.min(MAX_DEPTH, BODY_DEPTH * (1 + (stretch - 1) * DEPTH_FOLLOW)), stretch };
}

/** parts([{ polygon:[[u,v]] }], u·v 0~1) → THREE.Shape[] (모양 좌표: x = u·L, y = (1−v)·H) */
export function toShapes(parts, length, height) {
  return parts.map(({ polygon }) => new THREE.Shape(polygon.map(([u, v]) => new THREE.Vector2(u * length, (1 - v) * height))));
}

// 캡·두께 면 모두 모양 좌표(x, y)로 UV: 같은 텍스처를 옆면에, 두께 면은 윤곽 색을 늘려 씀
function uvGenerator(length, height) {
  const uv = (v, i) => new THREE.Vector2(v[i * 3] / length, 1 - v[i * 3 + 1] / height);
  return {
    generateTopUV: (g, v, a, b, c) => [uv(v, a), uv(v, b), uv(v, c)],
    generateSideWallUV: (g, v, a, b, c, d) => [uv(v, a), uv(v, b), uv(v, c), uv(v, d)],
  };
}

/**
 * 몸통 지오메트리. 반환 { geometry, length, height, width }
 * aspect = crop 가로/세로 (그림 비율 · 짧은 몸통은 fitBody 가 앞뒤로 늘림)
 */
export function extrudeBody(parts, aspect) {
  const { length, height, depth } = fitBody(parts, aspect);
  const shapes = toShapes(parts, length, height);
  const bevelSize = Math.min(0.06, 0.04 * Math.min(length, height));
  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth, curveSegments: CURVE_SEGMENTS,
    bevelEnabled: true, bevelThickness: BEVEL, bevelSize, bevelSegments: 3,
    UVGenerator: uvGenerator(length, height),
  });
  // 모양 좌표 → 모델 좌표: 가운데로 옮기고 Y축으로 90° (모양 x → 모델 −z 이므로 그림 왼쪽 = 앞 +z)
  geometry.translate(-length / 2, 0, -depth / 2);
  geometry.rotateY(Math.PI / 2);
  geometry.computeBoundingBox();
  const bb = geometry.boundingBox;
  geometry.translate(0, -bb.min.y, 0); // 둥근 모서리가 바닥 아래로 내려간 만큼 올림 → 바닥 y=0
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  const s = geometry.boundingBox.getSize(new THREE.Vector3());
  return { geometry, length: s.z, height: s.y, width: s.x };
}

/**
 * 몸통 Mesh (툰 재질). 재질 두 개: [0] 옆 두 면 = 그림 텍스처, [1] 두께 면 = 한 색 (edgeColor)
 *  두께 면까지 텍스처로 칠하면 둥근 모서리 층마다 윤곽선·몸통 색을 번갈아 찍어 줄무늬가 생긴다
 */
export function bodyMesh(parts, aspect, texture, edgeColor = '#ffffff') {
  const built = extrudeBody(parts, aspect);
  const mats = [finishMat({ map: texture, side: THREE.FrontSide }), finishMat({ color: edgeColor, side: THREE.FrontSide })];
  const mesh = new THREE.Mesh(built.geometry, mats);
  mesh.castShadow = true;
  mesh.userData.meshTag = 'body';
  mesh.userData.silhouette = { length: built.length, height: built.height, width: built.width };
  return { mesh, ...built };
}

// ---------- 기본 3D 실루엣 (실패 폴백) ----------
//  그림에서 윤곽을 못 찾았을 때 쓰는 동글동글한 차 옆모습 (DrawCanvas 가이드 실루엣을 0~1 로)
//  u 0 = 앞(왼쪽). 바닥은 평평하게, 지붕은 둥글게
export const FALLBACK_PARTS = [{
  polygon: [
    [0, 1], [0, 0.62], [0.03, 0.5], [0.12, 0.44], [0.3, 0.38], [0.38, 0.12], [0.46, 0.02],
    [0.7, 0.02], [0.78, 0.1], [0.86, 0.36], [0.96, 0.42], [1, 0.55], [1, 1],
  ],
}];
export const FALLBACK_ASPECT = 2.2;
