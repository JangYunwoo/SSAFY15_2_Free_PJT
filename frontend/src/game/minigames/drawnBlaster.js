import * as THREE from 'three';

export const ART_W = 64, ART_H = 40;
export const SCOPE_W = 192, SCOPE_H = 120;
export function scopeDimensions(scope) { return scope.pixels.length === ART_W * ART_H * 4 ? [ART_W, ART_H] : [SCOPE_W, SCOPE_H]; }
export function validateScope(scope) {
  if (scope == null) return null;
  if (typeof scope.enabled !== 'boolean' || !Array.isArray(scope.pixels) || ![ART_W * ART_H * 4, SCOPE_W * SCOPE_H * 4].includes(scope.pixels.length) || !scope.pixels.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return '스코프 그림 데이터가 올바르지 않아요.';
  if (scope.enabled && !scope.pixels.some((n, i) => i % 4 === 3 && n > 64)) return '스코프를 그리거나 스코프 사용을 꺼주세요.';
  if (scope.integrated != null && typeof scope.integrated !== 'boolean') return '스코프 설정이 올바르지 않아요.';
  if (scope.integrated && scope.enabled && (!scope.anchor || !Number.isFinite(scope.anchor.x) || !Number.isFinite(scope.anchor.y) || scope.anchor.x < 0 || scope.anchor.x >= 1 || scope.anchor.y < 0 || scope.anchor.y >= 1)) return '함께 그린 스코프에 스코프 위치를 찍어주세요.';
  if (scope.bodyPixels != null) {
    if (!Array.isArray(scope.bodyPixels) || scope.bodyPixels.length !== ART_W * ART_H * 4 || !scope.bodyPixels.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return '스코프 외형 데이터가 올바르지 않아요.';
    if (scope.enabled && scope.bodyPixels.filter((n, i) => i % 4 === 3 && n > 64).length < 18) return '스코프 옆모습을 조금 더 크게 그려주세요.';
  }
  return null;
}
export function validateBlaster(art) {
  if (!art || !Array.isArray(art.pixels) || art.pixels.length !== ART_W * ART_H * 4 || !art.pixels.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return '그림 데이터가 올바르지 않아요.';
  let count = 0;
  for (let i = 3; i < art.pixels.length; i += 4) if (art.pixels[i] > 64) count++;
  if (count < 18) return '총 모양을 조금 더 크게 그려주세요.';
  for (const point of [art.grip, art.muzzle]) if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1) return '손잡이와 총구 위치를 찍어주세요.';
  if (art.muzzle.x - art.grip.x < (art.scope?.integrated ? 0.04 : 0.12)) return '총구는 손잡이보다 오른쪽에 찍어주세요.';
  const scopeError = validateScope(art.scope); if (scopeError) return scopeError;
  if (art.scope?.integrated && art.scope.enabled) {
    const p = art.scope.anchor, i = (Math.floor(p.y * ART_H) * ART_W + Math.floor(p.x * ART_W)) * 4;
    if (art.pixels[i + 3] <= 64) return '스코프 위치를 색칠한 스코프 위에 찍어주세요.';
  }
  return null;
}

// 색칠한 셀의 앞·뒤와 노출된 옆면만 생성한다. 원본 색과 빈 공간을 보존한 얇은 입체 모델.
export function buildDrawnBlaster(art) {
  const error = validateBlaster(art); if (error) throw new Error(error);
  const result = buildPixelRelief(art.pixels, art.grip);
  return { ...result, muzzle: new THREE.Vector3(0, (art.grip.y - art.muzzle.y) * ART_H * 1.35 / ART_W, (art.muzzle.x - art.grip.x) * 1.35) };
}

// 총과 스코프 모두 칠한 셀만 입체화해 색·빈 공간·윤곽을 보존한다.
export function buildPixelRelief(pixels, anchor, span = 1.35, thickness = 0.13) {
  const pos = [], colors = [], scale = span / ART_W;
  const occupied = (x, y) => x >= 0 && y >= 0 && x < ART_W && y < ART_H && pixels[(y * ART_W + x) * 4 + 3] > 64;
  const point = (x, y, depth) => [depth, (anchor.y * ART_H - y) * scale, (x - anchor.x * ART_W) * scale];
  const quad = (vertices, color) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...vertices[i]); colors.push(...color); } };
  for (let y = 0; y < ART_H; y++) for (let x = 0; x < ART_W; x++) {
    if (!occupied(x, y)) continue;
    const i = (y * ART_W + x) * 4;
    const color = new THREE.Color().setRGB(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255, THREE.SRGBColorSpace).toArray();
    const p = (dx, dy, side) => point(x + dx, y + dy, side * thickness / 2);
    quad([p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1)], color);
    quad([p(0, 1, -1), p(1, 1, -1), p(1, 0, -1), p(0, 0, -1)], color);
    for (const [dx, dy, ends] of [[0, -1, [[0, 0], [1, 0]]], [1, 0, [[1, 0], [1, 1]]], [0, 1, [[1, 1], [0, 1]]], [-1, 0, [[0, 1], [0, 0]]]]) {
      if (occupied(x + dx, y + dy)) continue;
      const [a, b] = ends; quad([p(...a, 1), p(...b, 1), p(...b, -1), p(...a, -1)], color.map((v) => v * 0.72));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); geometry.computeVertexNormals(); geometry.computeBoundingSphere();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = true;
  return { mesh, dispose() { mesh.removeFromParent(); geometry.dispose(); material.dispose(); } };
}
