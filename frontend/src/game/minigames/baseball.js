import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMat } from '../toon.js';

export function createBaseball(radius = 0.15) {
  const ball = new THREE.Group();
  const leather = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 24), toonMat({ color: '#fffaf0' }));
  leather.castShadow = true; ball.add(leather);
  // A continuous curved seam winds around two leather panels.
  const seamPoint = (t) => new THREE.Vector3(Math.cos(t), Math.sin(t) * Math.cos(0.9 * Math.cos(2 * t)),
    Math.sin(t) * Math.sin(0.9 * Math.cos(2 * t))).multiplyScalar(radius * 1.012);
  const points = Array.from({ length: 129 }, (_, i) => seamPoint(i * Math.PI / 64));
  const seam = new THREE.CatmullRomCurve3(points.slice(0, -1), true);
  ball.add(new THREE.Mesh(new THREE.TubeGeometry(seam, 192, radius * 0.009, 4, true), toonMat({ color: '#cfb7a4' })));
  const stitches = [];
  for (let i = 0; i < 64; i++) {
    const t = i * Math.PI / 32, center = seamPoint(t), normal = center.clone().normalize();
    const tangent = seamPoint(t + 0.005).sub(seamPoint(t - 0.005)).normalize();
    const across = new THREE.Vector3().crossVectors(normal, tangent).normalize();
    for (const side of [-1, 1]) {
      const start = center.clone().addScaledVector(across, side * radius * 0.065).addScaledVector(tangent, -radius * 0.027);
      const end = center.clone().addScaledVector(tangent, radius * 0.018);
      start.normalize().multiplyScalar(radius * 1.018); end.normalize().multiplyScalar(radius * 1.018);
      stitches.push(new THREE.TubeGeometry(new THREE.LineCurve3(start, end), 1, radius * 0.012, 4, false));
    }
  }
  const thread = mergeGeometries(stitches); stitches.forEach((g) => g.dispose());
  ball.add(new THREE.Mesh(thread, toonMat({ color: '#ce3f43' })));
  ball.rotation.set(0.3, 0.6, 0.5);
  return ball;
}
