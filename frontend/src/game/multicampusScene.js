import * as THREE from 'three';
import { box } from './world.js';
import { toonMat } from './toon.js';
import { signTexture } from './textures.js';
import { MULTICAMPUS_SITE as P } from './multicampusSite.js';

export function buildMulticampus(world) {
  const g = new THREE.Group();
  g.position.set(P.x, 0, P.z);
  world.scene.add(g);

  box(P.width, 7.4, P.depth, '#f3eadb', 0, 3.7, 0, g);
  box(0.22, 7.1, P.depth + 0.12, '#e7a978', P.width / 2 + 0.08, 3.55, 0, g);
  box(P.width + 0.12, 0.25, P.depth + 0.12, '#7c91a3', 0, 7.48, 0, g);
  box(P.width * 0.45, 0.42, P.depth * 0.4, '#b8c3cb', -0.7, 7.72, -0.5, g);

  for (const z of [-1.75, -0.55, 0.65, 1.85]) for (const y of [1.65, 3.1, 4.55, 6.0]) {
    box(0.08, 0.72, 0.78, '#91bed6', P.width / 2 + 0.14, y, z, g);
    box(0.1, 0.08, 0.88, '#ffffff', P.width / 2 + 0.19, y, z, g);
  }

  box(0.22, 2.35, 2.25, '#dceff5', P.width / 2 + 0.16, 1.18, 0, g);
  box(0.08, 2.05, 0.82, '#52788c', P.width / 2 + 0.3, 1.03, -0.48, g);
  box(0.08, 2.05, 0.82, '#52788c', P.width / 2 + 0.3, 1.03, 0.48, g);
  box(0.55, 0.18, 2.6, '#efc88b', P.width / 2 + 0.32, 2.4, 0, g);

  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(2.35, 0.62),
    toonMat({ map: signTexture('멀티캠퍼스', { w: 256, h: 72, size: 27 }) }),
  );
  sign.rotation.y = Math.PI / 2;
  sign.position.set(P.width / 2 + 0.34, 3.25, 0);
  g.add(sign);

  world.addCollider({ type: 'r', x0: P.x - P.width / 2, x1: P.x + P.width / 2,
    z0: P.z - P.depth / 2, z1: P.z + P.depth / 2 });
  world.interactables.push({ x: P.entranceX, z: P.entranceZ, r: 1.45,
    label: '멀티캠퍼스 들어가기', kind: 'shop', shop: 'multicampus',
    ret: [P.entranceX + 0.65, P.entranceZ], retYaw: -Math.PI / 2, at: P.id });
  world.landmarkPins?.push({ id: P.id, name: P.name, x: P.entranceX, z: P.entranceZ,
    a: { x: P.x, z: P.z, y: 8.2, hw: P.width / 2, hd: P.depth / 2 } });
}
