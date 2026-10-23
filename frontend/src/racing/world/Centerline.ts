import * as THREE from 'three';
import type { TrackLayout } from './TrackLayout';

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Evenly spaced closed centerline of a layout (centripetal Catmull-Rom through
 * `points`, `sampleSpacing` apart) with horizontal tangents and right vectors.
 * ProceduralTrack builds the road on these; offline tools (seed pool, balance)
 * use them to get the same racing line without building the whole track.
 */
export function sampleCenterline(layout: Pick<TrackLayout, 'points' | 'sampleSpacing' | 'heights'>, elevated = false) {
  const heights = elevated ? layout.heights! : null;
  const ctrl = layout.points.map(([x, z], k) => new THREE.Vector3(x, heights ? heights[k] : 0, z));
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal');
  // Default arc-length table (200) is far too coarse for real circuits with 1000+ points.
  curve.arcLengthDivisions = Math.max(200, ctrl.length * 10);
  const count = Math.max(16, Math.round(curve.getLength() / layout.sampleSpacing));
  const points = curve.getSpacedPoints(count);
  points.pop(); // closed curve: last == first
  const n = points.length;
  const tangents: THREE.Vector3[] = [];
  const rights: THREE.Vector3[] = [];
  let length = 0;
  for (let i = 0; i < n; i++) {
    // Horizontal tangent: the cross-section stays level, right vectors stay horizontal.
    const t = points[(i + 1) % n].clone().sub(points[(i - 1 + n) % n]).setY(0).normalize();
    tangents.push(t);
    rights.push(new THREE.Vector3().crossVectors(t, UP).normalize());
    length += points[i].distanceTo(points[(i + 1) % n]);
  }
  return { points, tangents, rights, length };
}
