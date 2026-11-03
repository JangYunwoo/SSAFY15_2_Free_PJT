import * as THREE from 'three';
import { basic } from './toon.js';
import { clearSegment, nearestWalkable, routeTo, walkingStep } from './navigation.js';

// 벽 안을 누르면 가까운 보행 위치로 보정하고 기존 충돌 판정으로 우회한다.
export function clickMovementGoal(canWalk, from, to, { cost = () => 1, isPath = null, ...options } = {}) {
  if (![from.x, from.z, to.x, to.z].every(Number.isFinite)) return null;
  const target = nearestWalkable(canWalk, to.x, to.z, { maxRadius: 1.5 });
  if (!target) return null;
  const path = routeTo(canWalk, from, target, {
    radius: 0.45, smooth: true, ...options,
    cost: (x, z) => cost(x, z) * (isPath && !isPath(x, z) ? 1.7 : 1),
  });
  if (!path?.length || !clearSegment(canWalk, path.at(-1), target)) return null;
  return { x: target.x, z: target.z, path, index: 1, t: 0, reroutes: 0 };
}

export function clickMovementStep(goal, position, maxDistance) {
  const step = walkingStep(goal.path, position, goal.index, maxDistance);
  goal.index = step.index;
  return { ...step, done: step.index >= goal.path.length };
}

export function createClickMovementMarker() {
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.6, 32).rotateX(-Math.PI / 2),
    basic({ color: '#ff8fa3', transparent: true, opacity: 0.9, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  marker.visible = false; marker.renderOrder = 2;
  return marker;
}

// 지형 높이를 정점마다 따라가므로 언덕에서도 원 일부가 공중에 뜨지 않는다.
export function placeClickMovementMarker(marker, x, z, heightAt) {
  const y = heightAt(x, z), positions = marker.geometry.attributes.position;
  marker.position.set(x, y + 0.025, z); marker.scale.set(1, 1, 1);
  for (let i = 0; i < positions.count; i++) positions.setY(i, heightAt(x + positions.getX(i), z + positions.getZ(i)) - y);
  positions.needsUpdate = true; marker.geometry.computeBoundingSphere(); marker.visible = true;
}
