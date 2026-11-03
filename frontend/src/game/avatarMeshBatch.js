import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BATCH_SOURCE_LAYER = 31;

function geometrySignature(geometry) {
  const attributes = Object.entries(geometry.attributes)
    .map(([name, attribute]) => `${name}:${attribute.array.constructor.name}:${attribute.itemSize}:${attribute.normalized ? 1 : 0}`)
    .sort()
    .join(',');
  return `${geometry.index ? 'indexed' : 'plain'}|${attributes}`;
}

function isStaticPlainMesh(mesh, protectedMeshes) {
  if (!mesh?.isMesh || protectedMeshes.has(mesh) || mesh.children.length || !mesh.visible) return false;
  if (Array.isArray(mesh.material) || !mesh.material || mesh.material.map || mesh.material.alphaMap) return false;
  if (mesh.material.transparent || mesh.morphTargetInfluences || mesh.isSkinnedMesh) return false;
  if (mesh.geometry.morphAttributes && Object.keys(mesh.geometry.morphAttributes).length) return false;
  if (mesh.geometry.drawRange.start !== 0 || mesh.geometry.drawRange.count !== Infinity) return false;
  if (Object.keys(mesh.userData).some((key) => key !== 'part')) return false;
  return true;
}

function protectedAvatarMeshes(avatar) {
  const protectedMeshes = new Set();
  for (const [key, value] of Object.entries(avatar)) {
    if (key === 'meshes') continue;
    if (value?.isMesh) protectedMeshes.add(value);
    else if (Array.isArray(value)) for (const item of value) if (item?.isMesh) protectedMeshes.add(item);
  }
  return protectedMeshes;
}

/**
 * Batches only static sibling meshes. Keeping the immediate parent preserves every
 * joint pivot, while baking each local matrix preserves the close-up silhouette.
 */
export function batchStaticAvatarMeshes(avatar) {
  const protectedMeshes = protectedAvatarMeshes(avatar);
  const materialIds = new WeakMap();
  let nextMaterialId = 0;
  const buckets = new Map();
  const before = avatar.meshes.length;

  for (const mesh of avatar.meshes) {
    if (!isStaticPlainMesh(mesh, protectedMeshes)) continue;
    if (!materialIds.has(mesh.material)) materialIds.set(mesh.material, ++nextMaterialId);
    const key = [
      mesh.parent.uuid,
      mesh.userData.part || '',
      materialIds.get(mesh.material),
      geometrySignature(mesh.geometry),
      mesh.castShadow ? 1 : 0,
      mesh.receiveShadow ? 1 : 0,
      mesh.frustumCulled ? 1 : 0,
      mesh.renderOrder,
    ].join('|');
    const bucket = buckets.get(key) || [];
    bucket.push(mesh);
    buckets.set(key, bucket);
  }

  let mergedSources = 0;
  let batches = 0;
  for (const meshes of buckets.values()) {
    if (meshes.length < 2) continue;
    const geometries = meshes.map((mesh) => {
      mesh.updateMatrix();
      const geometry = mesh.geometry.clone();
      geometry.clearGroups();
      return geometry.applyMatrix4(mesh.matrix);
    });
    const geometry = mergeGeometries(geometries, false);
    geometries.forEach((item) => item.dispose());
    if (!geometry) continue;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const first = meshes[0];
    const merged = new THREE.Mesh(geometry, first.material);
    merged.userData.avatarBatch = true;
    merged.userData.avatarBatchPart = first.userData.part;
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    merged.frustumCulled = first.frustumCulled;
    merged.renderOrder = first.renderOrder;
    first.parent.add(merged);
    for (const mesh of meshes) {
      // Keep logical appearance pieces for icons/customization without submitting
      // them through the default game camera layer.
      mesh.layers.disable(0);
      mesh.layers.enable(BATCH_SOURCE_LAYER);
      mergedSources++;
    }
    batches++;
  }
  const merged = mergedSources - batches;
  return { before, after: before - merged, batches, merged };
}
