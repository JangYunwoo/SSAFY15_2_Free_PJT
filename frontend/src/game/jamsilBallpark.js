import * as THREE from 'three';

export function buildJamsilBallpark({ M, col }) {
  // Rotate the entire bowl and its collision footprint so the entrance faces south (+z).
  const facingSouth = {
    box(w, h, d, color, x, y, z, yaw = 0) { M.box(w, h, d, color, -x, y, -z, yaw + Math.PI); },
    cyl(rt, rb, h, color, x, y, z, ...rest) { M.cyl(rt, rb, h, color, -x, y, -z, ...rest); },
    geom(g, color, x = 0, y = 0, z = 0, yaw = 0) { M.geom(g, color, -x, y, -z, yaw + Math.PI); },
  };
  buildBowl({ M: facingSouth, col(x0, x1, z0, z1) { col(-x1, -x0, -z1, -z0); } });
}

function buildBowl({ M, col }) {
  const segments = 72;
  const opening = (x, z) => z < 0 && Math.abs(x) < 0.58;
  // A warning track surrounds the grass; the field stays open to the sky.
  M.cyl(1.84, 1.84, 0.035, '#bd855f', 0, 0.018, 0, 72, 1, 0.96);
  M.cyl(1.7, 1.7, 0.04, '#5b984d', 0, 0.035, 0, 72, 1, 0.96);
  for (let i = 0; i < 16; i++) {
    const grass = new THREE.CircleGeometry(1.69, 6, i * Math.PI / 8, Math.PI / 8);
    grass.rotateX(-Math.PI / 2); grass.scale(1, 1, 0.96);
    M.geom(grass, i % 2 ? '#639d50' : '#5b984d', 0, 0.058, 0); grass.dispose();
  }
  for (let i = 0; i < segments; i++) {
    const a = i * Math.PI * 2 / segments, b = (i + 1) * Math.PI * 2 / segments;
    const mid = (a + b) / 2, x = Math.cos(mid) * 2.13, z = Math.sin(mid) * 2.03;
    if (!opening(x, z)) {
      const length = Math.hypot((Math.cos(b) - Math.cos(a)) * 2.13, (Math.sin(b) - Math.sin(a)) * 2.03) + 0.03;
      M.box(length, 0.9, 0.16, i % 6 ? '#cbd0d2' : '#a6afb5', x, 0.45, z, -mid + Math.PI / 2);
      M.box(length, 0.14, 0.18, '#7c8b94', x, 0.78, z, -mid + Math.PI / 2);
      col(x - 0.13, x + 0.13, z - 0.13, z + 0.13);
    }
    for (let row = 0; row < 5; row++) {
      const radius = 1.8 + row * 0.085;
      const x = Math.cos(mid) * radius, z = Math.sin(mid) * radius * 0.95;
      if (opening(x, z)) continue;
      const aisle = i % 9 === 0, outfield = Math.sin(mid) > 0.35;
      const colors = outfield ? ['#4d906e', '#649e76'] : ['#426f9c', '#cd625c', '#dca366'];
      const color = aisle ? '#daddd8' : colors[Math.floor(i / 9) % colors.length];
      const length = radius * Math.PI * 2 / segments + 0.012;
      const height = 0.12 + row * 0.14;
      M.box(length, height, 0.12, '#a5afb5', x, height / 2, z, -mid + Math.PI / 2);
      M.box(length * 0.86, 0.045, 0.095, color, x, height + 0.025, z, -mid + Math.PI / 2);
    }
    // Low green outfield wall, with a gap for the north-side entrance.
    const fx = Math.cos(mid) * 1.74, fz = Math.sin(mid) * 1.65;
    if (!opening(fx, fz)) M.box(0.17, 0.22, 0.06, '#316c55', fx, 0.14, fz, -mid + Math.PI / 2);
  }
  // A partial canopy over the infield stands, with an open outfield.
  const vertices = [], normals = [];
  const point = (a, outer) => new THREE.Vector3(Math.cos(a) * (outer ? 2.29 : 1.83),
    outer ? 1.82 : 1.96, Math.sin(a) * (outer ? 2.18 : 1.75));
  const triangle = (a, b, c) => {
    const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
    for (const p of [a, b, c]) { vertices.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z); }
  };
  for (let i = 0; i < 40; i++) {
    const a = Math.PI + i * Math.PI / 40, b = Math.PI + (i + 1) * Math.PI / 40;
    triangle(point(a, false), point(b, false), point(a, true));
    triangle(point(b, false), point(b, true), point(a, true));
    if (i % 5 === 0) {
      const p = point(a, true);
      if (!opening(p.x, p.z)) M.cyl(0.025, 0.035, 1.8, '#e1e4e1', p.x, 0.9, p.z, 6);
    }
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  roof.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  M.geom(roof, '#eceee8');
  const reverse = [];
  for (let i = 0; i < vertices.length / 3; i += 3) reverse.push(i, i + 2, i + 1);
  roof.setIndex(reverse); roof.translate(0, -0.035, 0);
  const normal = roof.attributes.normal;
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  M.geom(roof, '#c9d1d5'); roof.dispose();

  // Diamond, base paths, mound and the two foul lines.
  // 홈을 꼭짓점으로 파울라인 사이에 넓은 내야 흙 부채꼴을 만들고,
  // 베이스 안쪽만 잔디로 남긴다. 1·2·3루 바깥에도 흙 여유가 보인다.
  const dirt = new THREE.Shape();
  dirt.moveTo(0, 1.15);
  for (let i = 0; i <= 32; i++) {
    const a = -Math.PI / 4 + i * Math.PI / 64;
    dirt.lineTo(Math.sin(a) * 1.72, 1.15 - Math.cos(a) * 1.72);
  }
  dirt.closePath();
  const dirtGeometry = new THREE.ShapeGeometry(dirt); dirtGeometry.rotateX(-Math.PI / 2);
  M.geom(dirtGeometry, '#c38d62', 0, 0.075, 0); dirtGeometry.dispose();
  M.box(0.64, 0.012, 0.64, '#68a357', 0, 0.085, -0.43, Math.PI / 4);
  const stripe = (x0, z0, x1, z1, color = '#fff8e6', width = 0.018) => {
    const dx = x1 - x0, dz = z1 - z0;
    M.box(Math.hypot(dx, dz), 0.012, width, color, (x0 + x1) / 2, 0.1, (z0 + z1) / 2, -Math.atan2(dz, dx));
  };
  for (const side of [-1, 1]) {
    stripe(0, -1.15, side * 1.53, 0.38);
    stripe(side * 0.72, -0.43, 0, 0.29, '#dfc29b', 0.065);
    M.box(0.13, 0.018, 0.13, '#fff8e6', side * 0.72, 0.1, -0.43, Math.PI / 4);
    M.cyl(0.014, 0.014, 1.15, '#f5cc43', side * 1.58, 0.6, 0.43, 6);
    M.box(0.42, 0.12, 0.14, '#497a9e', side * 1.09, 0.15, -0.83, -side * Math.PI / 4);
  }
  M.box(0.13, 0.018, 0.13, '#fff8e6', 0, 0.1, 0.29, Math.PI / 4);
  M.box(0.11, 0.018, 0.12, '#fff8e6', 0, 0.1, -1.15);
  M.cyl(0.15, 0.17, 0.04, '#cda67b', 0, 0.095, -0.43, 24);
  M.box(0.09, 0.012, 0.028, '#ffffff', 0, 0.123, -0.43);
  // Center-field scoreboard and four floodlight towers.
  for (const x of [-0.45, 0.45]) M.box(0.07, 1.4, 0.07, '#78848c', x, 0.7, 2.13);
  M.box(1.35, 0.68, 0.12, '#34474a', 0, 1.55, 2.13);
  M.box(1.19, 0.49, 0.02, '#152e31', 0, 1.56, 2.055);
  M.box(1.2, 0.07, 0.025, '#d8d6bf', 0, 1.82, 2.05);
  for (let row = 0; row < 2; row++) for (let i = 0; i < 8; i++) {
    M.box(0.035, 0.07, 0.025, row ? '#ebd381' : '#b8dfc2', -0.45 + i * 0.13, 1.43 + row * 0.16, 2.04);
  }
  for (const a of [Math.PI / 6, 5 * Math.PI / 6, 7 * Math.PI / 6, 11 * Math.PI / 6]) {
    const x = Math.cos(a) * 2.26, z = Math.sin(a) * 2.2;
    M.box(0.06, 2.55, 0.06, '#bdc7ca', x, 1.275, z);
    M.box(0.55, 0.31, 0.09, '#52636f', x, 2.67, z);
    for (let row = 0; row < 2; row++) for (let i = 0; i < 4; i++) {
      M.box(0.09, 0.09, 0.025, '#fff2c0', x - 0.19 + i * 0.125, 2.6 + row * 0.13, z - 0.06);
    }
  }
}
