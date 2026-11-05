import * as THREE from 'three';
import { basic } from './toon.js';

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
