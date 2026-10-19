import * as THREE from 'three';

export function buildGocheokDome({ M, col }) {
  M.cyl(3.03, 3.08, 0.16, '#b9c2c8', 0, 0.08, -0.15, 72, 1, 0.86);
  M.cyl(2.9, 2.96, 1.26, '#aebcc4', 0, 0.77, -0.15, 72, 1, 0.84);
  // Alternating glass and metal bays follow the oval facade.
  for (let i = 0; i < 64; i++) {
    const a = (i + 0.5) * Math.PI / 32;
    const x = Math.cos(a) * 2.94, z = -0.15 + Math.sin(a) * 2.48;
    const yaw = -Math.atan2(2.48 * Math.cos(a), -2.94 * Math.sin(a));
    const width = Math.hypot(2.94 * Math.sin(a), 2.48 * Math.cos(a)) * Math.PI / 32 + 0.02;
    if (z > 1.9 && Math.abs(x) < 1.6) continue;
    M.box(width * 0.86, 0.5, 0.035, i % 4 ? '#668b9e' : '#8ca8b5', x, 0.88, z, yaw);
    M.box(width, 0.08, 0.07, '#e5e8e8', x, 1.18, z, yaw);
    if (i % 4 === 0) M.box(0.065, 1.23, 0.08, '#e2e5e5', x, 0.78, z, yaw);
  }
  // The roof rises toward one shoulder; the silver facade follows its tilted rim.
  const rise = (a) => 0.32 * Math.cos(a) + 0.12 * Math.sin(a);
  const wallLift = (a, y) => rise(a) * (y - 1.2) / 1.46;
  const wallPoint = (radius, a, y) => {
    const t = THREE.MathUtils.clamp((y - 1.2) / 1.46, 0, 1);
    const bulge = 0.18 * Math.sin(Math.PI * t) * Math.cos(a) ** 3;
    return new THREE.Vector3(radius * Math.cos(a) + bulge,
      y + wallLift(a, y), radius * Math.sin(a) * 0.86 - 0.15);
  };
  const drum = (top, bottom, height, y, color) => {
    const g = new THREE.CylinderGeometry(top, bottom, height, 96, 16);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), worldY = p.getY(i) + y;
      const v = wallPoint(Math.hypot(x, z), Math.atan2(z, x), worldY);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    M.geom(g, color); g.dispose();
  };
  drum(3, 2.96, 1.46, 1.93, '#cbd2d6');
  drum(3.015, 3.005, 0.52, 1.96, '#b9c3ca');
  for (let i = 0; i < 96; i++) {
    const a = i * Math.PI / 48;
    const points = Array.from({ length: 17 }, (_, j) => {
      const y = 1.255 + j * 1.39 / 16;
      const radius = 2.96 + (y - 1.2) / 1.46 * 0.04 + 0.012;
      return wallPoint(radius, a, y);
    });
    const panel = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, 0.006, 4, false);
    M.geom(panel, '#b9c3ca'); panel.dispose();
  }
  const roof = new THREE.SphereGeometry(1, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2);
  const surface = (phi, theta) => {
    const r = Math.sin(phi), crown = Math.cos(phi);
    return new THREE.Vector3(3 * r * Math.cos(theta) + 0.48 * crown * crown,
      2.66 + 0.64 * crown + rise(theta) * r,
      -0.15 + 2.58 * r * Math.sin(theta) - 0.16 * crown * crown);
  };
  const rp = roof.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const v = surface(Math.acos(THREE.MathUtils.clamp(rp.getY(i), 0, 1)), Math.atan2(rp.getZ(i), rp.getX(i)));
    rp.setXYZ(i, v.x, v.y, v.z);
  }
  roof.computeVertexNormals();
  M.geom(roof, '#dce1e3'); roof.dispose();
  const seam = (points, color, thickness) => {
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), points.length * 2, thickness, 4, false);
    M.geom(g, color); g.dispose();
  };
  for (let i = 0; i < 24; i++) {
    seam(Array.from({ length: 25 }, (_, j) => surface(0.06 + j * (Math.PI / 2 - 0.06) / 24, i * Math.PI / 12)), '#c3cdd3', 0.006);
  }
  for (const phi of [0.4, 0.7, 1.0, 1.3, Math.PI / 2]) {
    seam(Array.from({ length: 97 }, (_, i) => surface(phi, i * Math.PI / 48)),
      phi === Math.PI / 2 ? '#a8b5be' : '#c9d2d6', phi === Math.PI / 2 ? 0.018 : 0.005);
  }
  for (const y of [1.23, 2.23]) seam(Array.from({ length: 97 }, (_, i) => {
    const a = i * Math.PI / 48;
    return wallPoint(3.025, a, y);
  }), '#aab8c1', 0.012);
  // Glazed entrance, projecting canopy, banners and low approach steps.
  M.box(2.55, 0.92, 0.12, '#3d6076', 0, 0.62, 2.32);
  for (let i = 0; i <= 8; i++) M.box(0.035, 0.88, 0.15, '#dce4e6', -1.2 + i * 0.3, 0.62, 2.35);
  M.box(2.6, 0.045, 0.16, '#dce4e6', 0, 0.76, 2.35);
  M.box(0.7, 0.68, 0.035, '#233e50', 0, 0.5, 2.405);
  M.box(0.025, 0.68, 0.04, '#cbd9df', 0, 0.5, 2.43);
  M.box(3.7, 0.13, 0.6, '#e3e6e5', 0, 1.18, 2.42);
  M.box(3.7, 0.045, 0.62, '#889aa6', 0, 1.095, 2.42);
  for (const x of [-1.6, -0.9, 0.9, 1.6]) {
    M.cyl(0.07, 0.085, 1.05, '#eeeFE9', x, 0.61, 2.6, 12);
  }
  for (const side of [-1, 1]) {
    M.box(0.9, 0.65, 0.04, '#3a5363', side * 2.04, 0.73, 1.86, side * 0.55);
    M.box(0.12, 1.0, 0.14, '#e7e9e5', side * 2.33, 0.65, 1.65);
  }
  M.box(0.65, 0.34, 0.65, '#aebbc2', -2.35, 0.17, 2.5);
  M.box(0.72, 0.09, 0.72, '#dbe0df', -2.35, 0.385, 2.5);
  col(-2.72, -1.98, 2.13, 2.87);
  for (let i = 0; i < 5; i++) {
    M.box(3.8, 0.045 + i * 0.035, 0.2, i % 2 ? '#c8cfd0' : '#d4d9d8',
      0, (0.045 + i * 0.035) / 2, 3.04 - i * 0.14);
  }
  // Curved footprint leaves the empty corners and catchball forecourt walkable.
  col(-1.4, 1.4, -2.65, 2.5);
  for (const side of [-1, 1]) {
    col(side * 1.4, side * 2.4, -2, 1.75);
    col(side * 2.4, side * 2.95, -1.3, 1);
  }
}
