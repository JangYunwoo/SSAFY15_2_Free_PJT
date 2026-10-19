import * as THREE from 'three';

// Rounded rectangular bowl, white tensile canopy and exposed roof masts.
export function buildWorldcupStadium({ M, col }) {
  const count = 96;
  const outline = (a, rx, rz) => ({
    x: rx * Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** 0.65,
    z: rz * Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.65,
  });
  const entrance = (p) => p.z > 0 && Math.abs(p.x) < 0.8;
  const beam = (a, b, radius, color) => {
    const start = new THREE.Vector3(a.x, a.y, a.z), end = new THREE.Vector3(b.x, b.y, b.z);
    const direction = end.clone().sub(start);
    const geometry = new THREE.CylinderGeometry(radius, radius, direction.length(), 6);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
    const center = start.add(end).multiplyScalar(0.5);
    M.geom(geometry, color, center.x, center.y, center.z); geometry.dispose();
  };
  // Open front entrance through the exterior wall and the seating bowl.
  for (let i = 0; i < count; i++) {
    const a = i * Math.PI * 2 / count, b = (i + 1) * Math.PI * 2 / count;
    const p = outline(a, 4, 3.15), q = outline(b, 4, 3.15);
    const x = (p.x + q.x) / 2, z = (p.z + q.z) / 2;
    const length = Math.hypot(q.x - p.x, q.z - p.z) + 0.035;
    const yaw = -Math.atan2(q.z - p.z, q.x - p.x);
    if (!entrance({ x, z })) {
      M.box(length, 1.25, 0.25, i % 4 ? '#d9dce0' : '#bdc4cc', x, 0.625, z, yaw);
      M.box(length, 0.24, 0.27, '#7797aa', x, 0.95, z, yaw);
      col(x - 0.2, x + 0.2, z - 0.2, z + 0.2);
    }
    for (let row = 0; row < 6; row++) {
      const t = row / 5;
      const p = outline(a, 2.9 + t * 0.95, 1.95 + t * 1.05);
      const q = outline(b, 2.9 + t * 0.95, 1.95 + t * 1.05);
      const x = (p.x + q.x) / 2, z = (p.z + q.z) / 2;
      if (entrance({ x, z })) continue;
      const length = Math.hypot(q.x - p.x, q.z - p.z) + 0.025;
      const yaw = -Math.atan2(q.z - p.z, q.x - p.x);
      M.box(length, 0.14 + row * 0.14, 0.22, '#aab2bb', x, (0.14 + row * 0.14) / 2, z, yaw);
      const aisle = i % 12 === 0;
      M.box(length * (aisle ? 1 : 0.91), 0.065, 0.17,
        aisle ? '#e4e5e1' : (Math.floor(i / 12) % 2 ? '#bd4544' : '#e9a29a'), x, 0.19 + row * 0.14, z, yaw);
    }
  }
  // Continuous canopy with an open center and gently scalloped fabric bays.
  const roof = [], normals = [];
  const roofPoint = (a, t) => {
    const p = outline(a, 3.12 + t * 1.3, 2.15 + t * 1.38);
    return new THREE.Vector3(p.x, 2.05 + 0.2 * (1 - t) + Math.sin(t * Math.PI) * 0.18
      + 0.1 * Math.cos(a * 12) * Math.sin(t * Math.PI), p.z);
  };
  const triangle = (a, b, c) => {
    const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
    for (const p of [a, b, c]) { roof.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z); }
  };
  for (let i = 0; i < count; i++) for (let row = 0; row < 4; row++) {
    const a = i * Math.PI * 2 / count, b = (i + 1) * Math.PI * 2 / count;
    const p = roofPoint(a, row / 4), q = roofPoint(b, row / 4);
    const r = roofPoint(a, (row + 1) / 4), s = roofPoint(b, (row + 1) / 4);
    triangle(p, q, r); triangle(q, s, r);
  }
  const canopy = new THREE.BufferGeometry();
  canopy.setAttribute('position', new THREE.Float32BufferAttribute(roof, 3));
  canopy.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  M.geom(canopy, '#f5f3e9');
  // Reverse faces also render the underside when walking through the entrance.
  const underside = [];
  for (let i = 0; i < roof.length / 3; i += 3) underside.push(i, i + 2, i + 1);
  canopy.setIndex(underside);
  const normal = canopy.attributes.normal;
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  canopy.translate(0, -0.035, 0);
  M.geom(canopy, '#dce1e5'); canopy.dispose();
  for (let i = 0; i < 12; i++) {
    const a = (i + 0.5) * Math.PI / 6;
    const mast = outline(a, 4.38, 3.52), inner = roofPoint(a, 0), outer = roofPoint(a, 1);
    M.cyl(0.045, 0.065, 2.9, '#f0f0e9', mast.x, 1.45, mast.z, 6);
    beam({ ...mast, y: 2.9 }, { x: inner.x, y: inner.y + 0.02, z: inner.z }, 0.016, '#aab7c3');
    beam({ x: outer.x, y: outer.y + 0.025, z: outer.z }, { x: inner.x, y: inner.y + 0.025, z: inner.z }, 0.018, '#bcc5cb');
  }
  // Pitch markings remain below the interactive marker.
  for (let i = 0; i < 10; i++) M.box(0.54, 0.025, 3.4, i % 2 ? '#5d9f46' : '#6eae53', -2.43 + i * 0.54, 0.02, 0);
  const line = (w, d, x, z) => M.box(w, 0.014, d, '#f6f4e8', x, 0.043, z);
  for (const z of [-1.7, 1.7]) line(5.4, 0.035, 0, z);
  for (const x of [-2.7, 0, 2.7]) line(0.035, 3.4, x, 0);
  const circle = new THREE.TorusGeometry(0.48, 0.016, 4, 40);
  M.geom(circle, '#f6f4e8', 0, 0.05, 0, 0, 1, 1, 1, Math.PI / 2); circle.dispose();
  for (const side of [-1, 1]) {
    const x = side * 2.7;
    line(0.035, 1.5, side * 1.92, 0);
    for (const z of [-0.75, 0.75]) line(0.78, 0.035, side * 2.31, z);
    for (const z of [-0.48, 0.48]) M.box(0.045, 0.48, 0.045, '#ffffff', x, 0.27, z);
    M.box(0.045, 0.045, 1.0, '#ffffff', x, 0.51, 0);
    for (let i = 0; i <= 6; i++) M.box(0.025, 0.42, 0.012, '#cdd9d9', x + side * 0.24, 0.26, -0.48 + i * 0.16);
    for (let i = 0; i < 3; i++) M.box(0.025, 0.012, 0.96, '#cdd9d9', x + side * 0.24, 0.12 + i * 0.16, 0);
  }
  M.box(1.45, 0.2, 0.25, '#e9e9e3', 0, 1.48, 3.18);
  M.box(1.2, 0.24, 0.035, '#315270', 0, 1.46, 3.33);
}
