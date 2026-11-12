import * as THREE from 'three';

// 원본 모델의 색·비늘·지느러미를 유지하며 도감과 포획 연출에 연속적인 명암을 사용한다.
export function prepareFishArt(model, style = (material) => material) {
  const replaced = new Map();
  model.traverse((object) => {
    if (!object.isMesh) return;
    const convert = (source) => {
      if (!source.isMeshToonMaterial) return source;
      if (!replaced.has(source)) replaced.set(source, style(new THREE.MeshStandardMaterial({
        color: source.color, vertexColors: source.vertexColors, side: source.side,
        transparent: source.transparent, opacity: source.opacity,
        roughness: 0.64, metalness: 0.04,
      })));
      return replaced.get(source);
    };
    object.material = Array.isArray(object.material) ? object.material.map(convert) : convert(object.material);
  });
  for (const source of replaced.keys()) source.dispose();
  return model;
}
