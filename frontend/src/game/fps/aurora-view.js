import * as THREE from 'three';
import { treeGeometry, vcMat } from '../city.js';

const COLORS = { ivory: '#e9e5d8', mint: '#a9c9bd', teal: '#245b59', purple: '#a14dcc', glass: '#9dcfc6', green: '#679c54', paving: '#b9c4be' };

export function createAuroraView(scene, arena) {
  const group = new THREE.Group();
  group.name = 'fps-aurora';
  scene.add(group);
  const meshesBySolid = new Map();
  const materials = new Map();
  const geometries = new Map();
  function mat(color, options = {}) {
    const key = `${color}:${options.transparent || false}`;
    if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({ color, roughness: .88, metalness: .04, ...options }));
    return materials.get(key);
  }
  function geometry(key, create) {
    if (!geometries.has(key)) geometries.set(key, create());
    return geometries.get(key);
  }
  function box(w, h, d, x, y, z, color, parent = group) {
    const mesh = new THREE.Mesh(geometry('box', () => new THREE.BoxGeometry(1, 1, 1)), mat(color));
    mesh.scale.set(w, h, d); mesh.position.set(x, y, z);
    mesh.receiveShadow = true; mesh.castShadow = h > .3; parent.add(mesh); return mesh;
  }
  function decoration(w, h, d, x, y, z, color) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    mesh.position.set(x, y, z); group.add(mesh); return mesh;
  }
  function cylinder(radius, height, x, y, z, color, parent = group) {
    const mesh = new THREE.Mesh(geometry('cylinder', () => new THREE.CylinderGeometry(1, 1, 1, 48)), mat(color));
    mesh.scale.set(radius, height, radius); mesh.position.set(x, y, z);
    mesh.receiveShadow = true; mesh.castShadow = true; parent.add(mesh); return mesh;
  }
  function solidMesh(solid) {
    let mesh;
    const surface = solid.kind === 'greenhouse-shell'
      ? mat(COLORS.glass, { transparent: true, opacity: .32, side: THREE.DoubleSide, depthWrite: false })
      : mat(solid.color || COLORS.ivory);
    if (solid.geometry) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(solid.geometry.vertices.flat(), 3));
      geo.setIndex(solid.geometry.indices.flat()); geo.computeVertexNormals();
      mesh = new THREE.Mesh(geo, surface); group.add(mesh);
    } else {
      mesh = box(solid.width, solid.height, solid.depth, solid.x, solid.y, solid.z, solid.color || COLORS.ivory);
    }
    mesh.name = solid.id; mesh.receiveShadow = true;
    mesh.castShadow = solid.kind !== 'ground' && solid.kind !== 'greenhouse-shell';
    return mesh;
  }
  const floorTiles = [];
  for (const floor of arena.solids.filter(solid => solid.kind === 'ground' && !solid.id.endsWith('-bed'))) {
    for (let x = Math.ceil((floor.x - floor.width / 2) / 10) * 10; x < floor.x + floor.width / 2; x += 10) floorTiles.push([x, floor.z, .045, floor.depth]);
    for (let z = Math.ceil((floor.z - floor.depth / 2) / 10) * 10; z < floor.z + floor.depth / 2; z += 10) floorTiles.push([floor.x, z, floor.width, .045]);
  }
  if (floorTiles.length) {
    const paving = new THREE.InstancedMesh(geometry('paving-line', () => new THREE.BoxGeometry(1, 1, 1)), mat('#a6b4ad'), floorTiles.length);
    const gridLine = new THREE.Object3D();
    floorTiles.forEach(([x, z, width, depth], i) => { gridLine.position.set(x, .012, z); gridLine.scale.set(width, .012, depth); gridLine.updateMatrix(); paving.setMatrixAt(i, gridLine.matrix); });
    group.add(paving);
  }
  const shrubs = [];
  for (const solid of arena.solids) {
    const mesh = solidMesh(solid), pieces = [mesh];
    if (solid.kind === 'tree') mesh.visible = false;
    if (solid.destructible) {
      const vertical = solid.depth > solid.width;
      for (const side of [-1, 1]) {
        const trim = vertical
          ? decoration(.08, solid.height * .85, .13, solid.x + side * (solid.width / 2 + .045), solid.y, solid.z, COLORS.mint)
          : decoration(.13, solid.height * .85, .08, solid.x, solid.y, solid.z + side * (solid.depth / 2 + .045), COLORS.mint);
        pieces.push(trim);
      }
    }
    if (solid.kind === 'planter') {
      box(solid.width * .88, .09, solid.depth * .88, solid.x, solid.y + solid.height / 2 + .05, solid.z, COLORS.green);
      const count = Math.max(1, Math.floor(Math.max(solid.width, solid.depth) / 2));
      for (let i = 0; i < count; i++) {
        const t = (i + .5) / count - .5;
        shrubs.push([solid.x + t * solid.width * .75, solid.y + solid.height / 2 + .35, solid.z + t * solid.depth * .75]);
      }
    }
    meshesBySolid.set(solid.id, pieces);
  }
  if (shrubs.length) {
    const foliage = new THREE.InstancedMesh(geometry('shrub', () => new THREE.IcosahedronGeometry(1, 1)), mat('#75a75e'), shrubs.length);
    const dummy = new THREE.Object3D();
    shrubs.forEach(([x, y, z], i) => { dummy.position.set(x, y, z); dummy.scale.set(.55 + i % 3 * .08, .48, .55); dummy.updateMatrix(); foliage.setMatrixAt(i, dummy.matrix); });
    foliage.castShadow = true; group.add(foliage);
  }
  const scenery = arena.scenery || {}, core = scenery.core;
  if (core) {
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(core.radius + .06, core.radius + .06, .55, 40, 1, true, -.35, .7), mat(COLORS.purple, { emissive: '#612270', emissiveIntensity: .6 }));
    stripe.position.set(core.x, 1.65, core.z); group.add(stripe);
    const cap = cylinder(core.radius + .05, .18, core.x, core.height + .08, core.z, COLORS.ivory);
    cap.castShadow = false;
    for (let i = 0; i < 24; i++) {
      const angle = i * Math.PI / 12;
      cylinder(.055, core.height - .15, core.x + Math.cos(angle) * core.radius, core.height / 2, core.z + Math.sin(angle) * core.radius, '#c7c7bb');
    }
  }
  if (scenery.ring) {
    for (const radius of [scenery.ring.innerRadius + .1, scenery.ring.outerRadius - .1]) {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, .09, 6, 96), mat(COLORS.teal));
      rim.rotation.x = Math.PI / 2; rim.position.set(scenery.ring.centerX, scenery.ring.elevation + .03, scenery.ring.centerZ); group.add(rim);
    }
  }
  for (const ramp of scenery.ramps || []) {
    const sections = ramp.sections;
    for (let i = 1; i < sections.length; i++) {
      const [za, ya] = sections[i - 1], [zb, yb] = sections[i];
      if (ya === yb) continue;
      const count = Math.floor(Math.abs(zb - za) / 1.5);
      for (let step = 1; step < count; step++) {
        const t = step / count, z = ramp.centerZ + za + (zb - za) * t, y = ya + (yb - ya) * t;
        box(ramp.width - .25, .025, .06, ramp.centerX, y + .02, z, COLORS.mint);
      }
    }
  }
  for (const house of scenery.greenhouses || []) {
    const { x, z, width, depth, wallHeight, archHeight } = house;
    for (let dz = -depth / 2; dz <= depth / 2; dz += 4) {
      const rib = geometry(`arch-${width}`, () => {
        const points = Array.from({ length: 25 }, (_, i) => new THREE.Vector3(Math.cos(i * Math.PI / 24) * width / 2, wallHeight + Math.sin(i * Math.PI / 24) * archHeight, 0));
        return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 24, .12, 6, false);
      });
      const arch = new THREE.Mesh(rib, mat(COLORS.ivory));
      arch.position.set(x, 0, z + dz); group.add(arch);
      for (const side of [-1, 1]) box(.2, wallHeight, .2, x + side * width / 2, wallHeight / 2, z + dz, COLORS.ivory);
    }
    for (const angle of [Math.PI / 4, Math.PI / 2, Math.PI * 3 / 4]) {
      box(.12, .12, depth, x + Math.cos(angle) * width / 2, wallHeight + Math.sin(angle) * archHeight, z, COLORS.mint);
    }
  }
  for (const path of scenery.paths || []) {
    for (let i = 1; i < path.points.length; i++) {
      const [x1, z1] = path.points[i - 1], [x2, z2] = path.points[i];
      const strip = box(path.width, .015, Math.hypot(x2 - x1, z2 - z1), (x1 + x2) / 2, .026, (z1 + z2) / 2, path.color);
      strip.rotation.y = Math.atan2(x2 - x1, z2 - z1);
    }
  }
  if (scenery.lab) {
    const lab = scenery.lab;
    box(lab.width - 1, .012, lab.depth - 1, lab.x, .034, lab.z, '#cbd7d0');
    for (const side of [-1, 1]) box(.12, .018, lab.depth - 2, lab.x + side * (lab.width / 2 - 1), .045, lab.z, COLORS.mint);
    for (const side of [-1, 1]) box(lab.width - 2, .018, .12, lab.x, .045, lab.z + side * (lab.depth / 2 - 1), COLORS.mint);
    box(.25, .02, 3, lab.x - 1, .05, lab.z, COLORS.teal);
    box(1.8, .02, .25, lab.x - .1, .05, lab.z - 1.4, COLORS.teal);
    box(1.8, .02, .25, lab.x - .1, .05, lab.z + 1.4, COLORS.teal);
    box(.25, .02, 2.8, lab.x + .8, .05, lab.z, COLORS.teal);
  }
  for (const pool of scenery.pools || []) box(pool.width, .06, pool.depth, pool.x, pool.y, pool.z, '#6dbdc2');
  for (const cargo of scenery.cargo || []) {
    for (const offset of [-8.5, 8.5]) {
      const points = Array.from({ length: 33 }, (_, i) => new THREE.Vector3(0, Math.cos(i * Math.PI / 16) * 4.05, Math.sin(i * Math.PI / 16) * (cargo.radius + .05)));
      const band = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 32, .14, 6, true), mat('#d99136'));
      band.position.set(cargo.x + offset, cargo.y, cargo.z); group.add(band);
    }
  }
  for (const cargo of scenery.cargo || []) {
    for (const side of [-1, 1]) {
      const end = new THREE.Mesh(new THREE.CircleGeometry(1, 24), mat(COLORS.teal));
      end.scale.set(.75, .75, .75); end.rotation.y = side * Math.PI / 2;
      end.position.set(cargo.x + side * (cargo.length / 2 + .02), cargo.y, cargo.z); group.add(end);
    }
  }
  for (const bridge of scenery.bridges || []) {
    for (const side of [-1, 1]) {
      const points = bridge.sections.map(([offset, y]) => new THREE.Vector3(bridge.centerX + side * (bridge.width / 2 - .12), y + .12, bridge.centerZ + offset));
      const rail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 20, .12, 6, false), mat(COLORS.teal));
      group.add(rail);
    }
  }
  for (const wall of arena.solids.filter(solid => solid.kind === 'lab-wall' && !solid.id.includes('lintel'))) {
    const vertical = wall.depth > wall.width;
    for (const side of [-1, 1]) {
      for (const face of [-1, 1]) {
        if (vertical) box(.06, wall.height, .28, wall.x + face * (wall.width / 2 + .04), wall.y, wall.z + side * (wall.depth / 2 - .16), COLORS.teal);
        else box(.28, wall.height, .06, wall.x + side * (wall.width / 2 - .16), wall.y, wall.z + face * (wall.depth / 2 + .04), COLORS.teal);
      }
    }
  }
  const sourceMaterial = vcMat(), vertexMaterial = sourceMaterial.clone();
  vertexMaterial.onBeforeCompile = sourceMaterial.onBeforeCompile;
  vertexMaterial.customProgramCacheKey = sourceMaterial.customProgramCacheKey;
  const trees = arena.scenery?.trees || [];
  if (trees.length) {
    const source = treeGeometry('round'), bounds = new THREE.Box3().setFromBufferAttribute(source.attributes.position);
    const mesh = new THREE.InstancedMesh(source.clone(), vertexMaterial, trees.length), dummy = new THREE.Object3D();
    trees.forEach((tree, i) => {
      const scale = (tree.height || 6) / (bounds.max.y - bounds.min.y);
      dummy.position.set(tree.x, -bounds.min.y * scale, tree.z); dummy.scale.setScalar(scale);
      dummy.rotation.y = i * 1.7; dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
  } else vertexMaterial.dispose();
  const breakableParts = new Set(arena.solids.filter(solid => solid.destructible).flatMap(solid => meshesBySolid.get(solid.id)));
  const batches = new Map();
  for (const mesh of group.children) {
    if (!mesh.isMesh || mesh.isInstancedMesh || !mesh.visible || mesh.material.transparent || breakableParts.has(mesh)) continue;
    const tile = [Math.floor(mesh.position.x / 64), Math.floor(mesh.position.z / 64)];
    const key = [mesh.geometry.id, mesh.material.id, mesh.castShadow, mesh.receiveShadow, ...tile].join(':');
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(mesh);
  }
  for (const parts of batches.values()) {
    if (parts.length < 3) continue;
    const first = parts[0];
    const batch = new THREE.InstancedMesh(first.geometry, first.material, parts.length);
    batch.castShadow = first.castShadow;
    batch.receiveShadow = first.receiveShadow;
    parts.forEach((part, index) => {
      part.updateMatrix();
      batch.setMatrixAt(index, part.matrix);
      part.removeFromParent();
    });
    batch.computeBoundingSphere();
    group.add(batch);
  }
  return { group, meshesBySolid };
}
