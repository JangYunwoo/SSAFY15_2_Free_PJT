export const BATTLE_BULLET_POOL_LIMIT = 64;

export function disposeBattleLoot(mesh) {
  const dispose = mesh?.userData?.disposeBattleLoot;
  if (typeof dispose !== 'function') return false;
  delete mesh.userData.disposeBattleLoot;
  dispose();
  return true;
}

export function recycleBattleBullet(mesh, pool, limit = BATTLE_BULLET_POOL_LIMIT) {
  mesh?.removeFromParent();
  if (mesh && pool.length < limit) pool.push(mesh);
}

export function recycleBattleBullets(meshes, pool, limit = BATTLE_BULLET_POOL_LIMIT) {
  for (const mesh of meshes.values()) recycleBattleBullet(mesh, pool, limit);
  meshes.clear();
}
