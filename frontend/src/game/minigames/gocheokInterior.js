import * as THREE from 'three';

export const FIELDING_HOME_Z = 5;
// First, third, second. From the outfield camera (+Z view), +X is screen-left.
export const FIELDING_BASES = [[5, 0], [-5, 0], [0, -5]];

export function buildGocheokInterior(scene, { outfieldView = false } = {}) {
  const group = new THREE.Group(); group.name = 'gocheok-interior'; scene.add(group);
  const materials = new Map();
  const material = (color) => {
    if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    return materials.get(color);
  };
  const box = (w, h, d, color, x, y, z, yaw = 0) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material(color));
    mesh.position.set(x, y, z); mesh.rotation.y = yaw; mesh.receiveShadow = true; group.add(mesh); return mesh;
  };
  const tube = (points, radius, color) => {
    const mesh = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 48, radius, 5, false), material(color));
    group.add(mesh); return mesh;
  };
  for (let i = 0; i < 20; i++) box(46, 0.04, 2.5, i % 2 ? '#508d58' : '#599760', 0, -0.025, 10 - i * 2.5);
  // One coherent diamond, sharing coordinates with the actual throw targets.
  const dirt = new THREE.Shape(); dirt.moveTo(0, 2); dirt.lineTo(6, 7); dirt.lineTo(0, 13); dirt.lineTo(-6, 7); dirt.closePath();
  const infield = new THREE.Mesh(new THREE.ShapeGeometry(dirt), material('#b77c59'));
  infield.rotation.x = -Math.PI / 2; infield.position.set(0, 0.015, FIELDING_HOME_Z + 2); group.add(infield);
  const baseMeshes = FIELDING_BASES.map(([x, z], i) => {
    const base = box(0.55, 0.07, 0.55, '#fff6df', x, 0.055, z, Math.PI / 4); base.name = `base-${i}`; return base;
  });
  const homeShape = new THREE.Shape(); homeShape.moveTo(-0.24, 0.18); homeShape.lineTo(0.24, 0.18);
  homeShape.lineTo(0.24, -0.04); homeShape.lineTo(0, -0.28); homeShape.lineTo(-0.24, -0.04); homeShape.closePath();
  const home = new THREE.Mesh(new THREE.ShapeGeometry(homeShape), material('#fff6df'));
  home.rotation.x = -Math.PI / 2; home.position.set(0, 0.06, FIELDING_HOME_Z); home.name = 'home-plate'; group.add(home);
  const mound = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.95, 0.1, 32), material('#bd8b62'));
  mound.position.set(0, 0.06, FIELDING_HOME_Z - 5); group.add(mound); box(0.45, 0.025, 0.12, '#fff6df', 0, 0.12, FIELDING_HOME_Z - 5);

  // Continue the home-to-first/third rays to the oval outfield wall.
  const qa = 1 / 15.5 ** 2 + 1 / 19.5 ** 2;
  const homeOffset = FIELDING_HOME_Z + 8;
  const qb = -2 * homeOffset / 19.5 ** 2, qc = homeOffset ** 2 / 19.5 ** 2 - 1;
  const foulDistance = (-qb + Math.sqrt(qb * qb - 4 * qa * qc)) / (2 * qa);
  for (const side of [-1, 1]) {
    const x = side * foulDistance, z = FIELDING_HOME_Z - foulDistance;
    const length = Math.hypot(x, z - FIELDING_HOME_Z);
    const line = box(0.09, 0.012, length, '#fff9e9', x / 2, 0.065, (z + FIELDING_HOME_Z) / 2,
      Math.atan2(x, z - FIELDING_HOME_Z));
    line.name = `foul-line-${side}`;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.085, 7.2, 12), material('#ffd329'));
    pole.position.set(x, 3.6, z); pole.name = `foul-pole-${side}`; group.add(pole);
    // Narrow yellow mesh wings extend onto the fair side of each pole.
    for (const y of [3.7, 4.4, 5.1, 5.8, 6.5, 7.15]) {
      box(0.75, 0.035, 0.035, '#ffd329', x - side * 0.375, y, z);
    }
    for (let i = 1; i <= 4; i++) {
      box(0.025, 3.45, 0.025, '#e7bb2b', x - side * i * 0.1875, 5.425, z);
    }
  }

  // Continuous oval bowl, blue/teal seating, two decks and a dark concourse band.
  for (let i = 0; i < 64; i++) {
    const a = (i + 0.5) * Math.PI / 32;
    const yaw = -Math.atan2(19 * Math.cos(a), -15 * Math.sin(a));
    const x = Math.cos(a), z = Math.sin(a);
    const width = Math.hypot(15 * z, 19 * x) * Math.PI / 32 + 0.06;
    box(width, 0.045, 1.15, '#ac715c', x * 14.9, 0.015, -8 + z * 18.9, yaw);
    box(width, 1.25, 0.25, '#244d59', x * 15.5, 0.625, -8 + z * 19.5, yaw);
    for (let row = 0; row < 10; row++) {
      const upper = row >= 5, gap = upper ? 1 : 0;
      const rx = 16 + row * 0.5 + gap, rz = 20 + row * 0.5 + gap;
      const y = 0.9 + row * 0.48 + (upper ? 0.7 : 0);
      const len = Math.hypot(rx * z, rz * x) * Math.PI / 32 + 0.04;
      box(len, y, 0.54, '#89959d', x * rx, y / 2, -8 + z * rz, yaw);
      const aisle = i % 8 === 0;
      box(len * 0.92, 0.1, 0.4, aisle ? '#c0c7c9' : upper ? '#477b91' : '#397f87', x * rx, y + 0.08, -8 + z * rz, yaw);
      if (!aisle) for (const offset of [-0.3, 0.3]) {
        box(len * 0.35, 0.25, 0.09, upper ? '#56899e' : '#438c94',
          x * rx + Math.cos(yaw) * offset, y + 0.24, -8 + z * rz - Math.sin(yaw) * offset, yaw);
      }
    }
    box(width * 1.35, 0.55, 0.35, '#263b4a', x * 19.1, 3.65, -8 + z * 23.1, yaw);
    box(width * 1.48, 0.2, 0.5, '#d5d9d9', x * 22, 6.9, -8 + z * 26, yaw);
  }
  // Rear half of the white dome is retained; the camera-facing half is cut away.
  // Every truss stays on the ceiling surface, above the playable ball trajectories.
  const roofSide = outfieldView ? -1 : 1;
  const roofPoint = (phi, theta) => new THREE.Vector3(23 * Math.sin(phi) * Math.cos(theta),
    8 + 16 * Math.cos(phi), -8 + roofSide * 28 * Math.sin(phi) * Math.sin(theta));
  const roof = new THREE.SphereGeometry(1, 48, 20, 0, Math.PI, 0, Math.PI / 2);
  const p = roof.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 23, 8 + p.getY(i) * 16, -8 - roofSide * p.getZ(i) * 28);
  roof.computeVertexNormals();
  const shellMaterial = new THREE.MeshStandardMaterial({ color: '#b6c1ca', side: THREE.DoubleSide, roughness: 1 });
  const shell = new THREE.Mesh(roof, shellMaterial); shell.name = 'rear-dome-shell'; group.add(shell);
  for (let i = 0; i <= 12; i++) {
    const theta = Math.PI + i * Math.PI / 12;
    tube(Array.from({ length: 25 }, (_, j) => roofPoint(0.02 + j * 1.55 / 24, theta)), 0.07, '#e0e4e5');
  }
  for (const phi of [0.35, 0.65, 0.95, 1.22, 1.5]) {
    tube(Array.from({ length: 49 }, (_, j) => roofPoint(phi, Math.PI + j * Math.PI / 48)), 0.05, '#d8dfe2');
  }
  for (const x of [-13, -8, 8, 13]) {
    const lamp = box(2.1, 0.18, 0.55, '#ffffff', x, 12.7, -22);
    lamp.material = new THREE.MeshBasicMaterial({ color: '#fff4ce' });
  }
  const boardZ = outfieldView ? 13 : -29, face = outfieldView ? -1 : 1;
  box(8.6, 2.7, 0.3, '#213344', 0, 7.4, boardZ);
  box(7.9, 1.95, 0.08, '#243f59', 0, 7.4, boardZ + face * 0.2);
  return { group, baseMeshes, home, scoreboard: new THREE.Vector3(0, 7.4, boardZ + face * 0.27) };
}
