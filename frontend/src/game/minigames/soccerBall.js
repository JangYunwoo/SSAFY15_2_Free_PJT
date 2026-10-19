import * as THREE from 'three';
import { toonMat } from '../toon.js';

// Truncate an icosahedron into the classic 12 pentagons and 20 hexagons,
// then project the panels onto a sphere so the ball remains round as it spins.
export function createSoccerBall(radius) {
  const ico = new THREE.IcosahedronGeometry(1, 0), original = [], faces = [];
  const positions = ico.attributes.position;
  for (let i = 0; i < positions.count; i += 3) {
    const face = [];
    for (let j = 0; j < 3; j++) {
      const p = new THREE.Vector3().fromBufferAttribute(positions, i + j);
      let index = original.findIndex((v) => v.distanceToSquared(p) < 1e-8);
      if (index < 0) { index = original.length; original.push(p); }
      face.push(index);
    }
    faces.push(face);
  }
  ico.dispose();
  const neighbors = original.map(() => new Set());
  const edge = (a, b) => original[a].clone().multiplyScalar(2).add(original[b]).normalize();
  const panels = faces.map(([a, b, c]) => {
    for (const [u, v] of [[a, b], [b, c], [c, a]]) { neighbors[u].add(v); neighbors[v].add(u); }
    return { points: [edge(a, b), edge(b, a), edge(b, c), edge(c, b), edge(c, a), edge(a, c)], color: '#faf9f3' };
  });
  neighbors.forEach((ids, a) => panels.push({ points: [...ids].map((b) => edge(a, b)), color: '#202630' }));
  const vertices = [], normals = [], colors = [];
  for (const panel of panels) {
    const center = panel.points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).normalize();
    const tangent = panel.points[0].clone().addScaledVector(center, -panel.points[0].dot(center)).normalize();
    const bitangent = new THREE.Vector3().crossVectors(center, tangent);
    panel.points.sort((a, b) => Math.atan2(a.dot(bitangent), a.dot(tangent)) - Math.atan2(b.dot(bitangent), b.dot(tangent)));
    const points = panel.points.map((p) => p.clone().lerp(center, 0.025).normalize());
    const color = new THREE.Color(panel.color);
    const emit = (p) => {
      const n = p.clone().normalize();
      vertices.push(n.x * radius, n.y * radius, n.z * radius);
      normals.push(n.x, n.y, n.z); colors.push(color.r, color.g, color.b);
    };
    for (let side = 0; side < points.length; side++) {
      const a = points[side], b = points[(side + 1) % points.length], divisions = 4;
      const sample = (i, j) => center.clone().multiplyScalar(1 - (i + j) / divisions)
        .addScaledVector(a, i / divisions).addScaledVector(b, j / divisions);
      for (let i = 0; i < divisions; i++) for (let j = 0; j < divisions - i; j++) {
        emit(sample(i, j)); emit(sample(i + 1, j)); emit(sample(i, j + 1));
        if (i + j < divisions - 1) { emit(sample(i + 1, j)); emit(sample(i + 1, j + 1)); emit(sample(i, j + 1)); }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const ball = new THREE.Mesh(geometry, toonMat({ color: '#ffffff', vertexColors: true }));
  const seams = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.985, 32, 24), toonMat({ color: '#737b85' }));
  ball.add(seams); ball.castShadow = true; seams.castShadow = true;
  return ball;
}
