import * as THREE from 'three';

// 싱글의 처치 수와 협동의 누적 경험치를 현재 레벨 안의 진행도로 바꾼다.
export function survivalExperience(model) {
  const level = Math.max(1, model.level || 1);
  const start = 12 * (level - 1) * (level + 4);
  const end = model.needXp ?? (model.nextLevelKills ?? level * (level + 5)) * 12;
  const required = Math.max(1, end - start);
  const earned = model.xp ?? (model.kills || 0) * 12;
  const current = Math.max(0, Math.min(required, earned - start));
  return { level, current, required, ratio: current / required };
}

export function createEnemyHealthResources() {
  const material = (color) => new THREE.MeshBasicMaterial({ color, depthWrite: false });
  return {
    geometry: new THREE.PlaneGeometry(1, 1),
    materials: { back: material('#172a40'), healthy: material('#66e69b'), wounded: material('#ffd166'), critical: material('#ff667b') },
    dispose() { this.geometry.dispose(); Object.values(this.materials).forEach((m) => m.dispose()); },
  };
}

export function createEnemyHealthBar(resources) {
  const bar = new THREE.Group(); bar.position.y = 1.38;
  const back = new THREE.Mesh(resources.geometry, resources.materials.back); back.scale.set(.94, .14, 1);
  const fill = new THREE.Mesh(resources.geometry, resources.materials.healthy); fill.position.z = .006; fill.scale.set(.86, .075, 1);
  bar.add(back, fill); bar.userData.fill = fill; bar.userData.resources = resources;
  return bar;
}

export function updateEnemyHealthBar(bar, hp, maxHp) {
  const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
  const fill = bar.userData.fill, materials = bar.userData.resources.materials;
  bar.visible = ratio > 0; fill.scale.x = .86 * ratio; fill.position.x = -.43 * (1 - ratio);
  fill.material = ratio > .5 ? materials.healthy : ratio > .25 ? materials.wounded : materials.critical;
}
