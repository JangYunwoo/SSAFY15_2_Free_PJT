import * as THREE from 'three';

export function buildHomerunStadium(M) {
  const segments = 96, crowd = ['#d96158', '#e2b45e', '#f2eadb', '#5683b4', '#7ca582'];
  // A full oval bowl surrounds the field, including behind the batter's camera.
  for (let i = 0; i < segments; i++) {
    const a = (i + 0.5) * Math.PI * 2 / segments;
    const x = Math.cos(a) * 22.5, z = -8 + Math.sin(a) * 24;
    const tangent = -Math.atan2(24 * Math.cos(a), -22.5 * Math.sin(a));
    const width = Math.hypot(22.5 * Math.sin(a), 24 * Math.cos(a)) * Math.PI * 2 / segments + 0.08;
    M.box(width, 1.5, 0.25, '#285a48', x, 0.75, z, tangent);
    M.box(width, 0.09, 0.3, '#f4ce64', x, 1.53, z, tangent);
    if (i % 3 === 0) M.box(width * 0.78, 0.4, 0.03, ['#d5e2da', '#7198b1', '#bd6d5a'][Math.floor(i / 3) % 3],
      x - Math.cos(a) * 0.15, 0.85, z - Math.sin(a) * 0.15, tangent);
    for (let row = 0; row < 10; row++) {
      const rx = 23.2 + row * 0.78, rz = 24.9 + row * 0.78;
      const x = Math.cos(a) * rx, z = -8 + Math.sin(a) * rz, y = 0.8 + row * 0.57;
      const len = Math.hypot(rx * Math.sin(a), rz * Math.cos(a)) * Math.PI * 2 / segments + 0.05;
      M.box(len, y, 0.85, '#a3aeb4', x, y / 2, z, tangent);
      const aisle = i % 12 === 0;
      const seat = Math.sin(a) < -0.35 ? '#537c69' : ['#467499', '#bd5d59', '#d49b5d'][Math.floor(i / 12) % 3];
      M.box(len * 0.92, 0.1, 0.6, aisle ? '#d9dcd5' : seat, x, y + 0.08, z, tangent);
      if (!aisle && (i + row) % 4 === 0 && row % 2 === 0) {
        M.box(0.32, 0.38, 0.26, crowd[(i + row * 3) % crowd.length], x, y + 0.32, z);
        M.sphere(0.13, '#e6b995', x, y + 0.61, z);
      }
    }
    // Partial pale canopy above the infield seating, keeping the outfield sky open.
    if (Math.sin(a) > 0.1) {
      const rx = 29.1, rz = 30.8;
      M.box(width * 1.35, 0.16, 3.6, '#e5e7df', Math.cos(a) * rx, 7.2, -8 + Math.sin(a) * rz, tangent);
      if (i % 8 === 0) M.cyl(0.09, 0.13, 7.1, '#bec6c9', Math.cos(a) * (rx + 1.1), 3.55, -8 + Math.sin(a) * (rz + 1.1), 8);
    }
  }
  // Tall yellow foul poles remain outside the pitcher's silhouette.
  for (const side of [-1, 1]) M.cyl(0.05, 0.06, 7, '#e8c850', side * 17.2, 3.5, -16.85, 8);
  for (const a of [Math.PI / 6, 5 * Math.PI / 6, 7 * Math.PI / 6, 11 * Math.PI / 6]) {
    const x = Math.cos(a) * 29, z = -8 + Math.sin(a) * 30;
    M.box(0.22, 13, 0.22, '#bac5cc', x, 6.5, z);
    M.box(3.2, 1.35, 0.28, '#455763', x, 13.1, z);
    for (let row = 0; row < 3; row++) for (let j = 0; j < 6; j++) {
      M.box(0.35, 0.3, 0.035, '#fff2c2', x - 1.25 + j * 0.5, 12.68 + row * 0.4, z + 0.17);
    }
  }
  // Dirt warning track and striped grass, behind the actual batting area.
  M.cyl(22, 22, 0.025, '#ba8762', 0, 0.015, -8, 96, 1, 1.065);
  M.cyl(20.9, 20.9, 0.035, '#65994f', 0, 0.035, -8, 96, 1, 1.065);
  for (let i = 0; i < 16; i++) {
    const g = new THREE.CircleGeometry(20.85, 8, i * Math.PI / 8, Math.PI / 8);
    g.rotateX(-Math.PI / 2); g.scale(1, 1, 1.065);
    M.geom(g, i % 2 ? '#6da257' : '#65994f', 0, 0.055, -8); g.dispose();
  }
}
