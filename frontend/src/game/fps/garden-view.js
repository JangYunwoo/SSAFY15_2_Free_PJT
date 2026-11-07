import * as THREE from 'three';
import { Merger, treeGeometry, vcMat } from '../city.js';
import { flowerGeometries, lampGeometries } from '../nature.js';
import { toonMat } from '../toon.js';
import { buildCityHall, CITY_HALL } from '../cityHall.js';
import { buildInfoBooth } from '../plazaInfoBooth.js';
import { brickFloor } from '../gwanghwamunPlaza.js';
import { T } from '../seoulMap.js';

function material(color) {
  return toonMat(color);
}
function box(parent, w, h, d, x, y, z, color) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material(color));
  mesh.position.set(x, y, z); mesh.castShadow = h > .3; mesh.receiveShadow = true;
  parent.add(mesh); return mesh;
}
function cylinder(parent, r1, r2, h, x, y, z, color, sides = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, sides), material(color));
  mesh.position.set(x, y, z); mesh.receiveShadow = true; parent.add(mesh); return mesh;
}
function path(group, points, width, color) {
  for (let i = 1; i < points.length; i++) {
    const [x1, z1] = points[i - 1], [x2, z2] = points[i];
    const p = box(group, width, .025, Math.hypot(x2 - x1, z2 - z1) + width * .2, (x1 + x2) / 2, .035, (z1 + z2) / 2, color);
    p.rotation.y = Math.atan2(x2 - x1, z2 - z1);
  }
}
function building(group, s, detail) {
  const { x, z, y, width: w, height: h, depth: d } = s;
  const roof = detail.roofColor || '#d78d9d', front = z + d / 2;
  box(group, w + .6, .55, d + .6, x, y + h / 2 + .25, z, roof);
  if (detail.facade === 'east') {
    const face = x + w / 2, count = Math.max(2, Math.floor(d / 4));
    for (let i = 0; i < count; i++) {
      const wz = z - d / 2 + d * (i + .5) / count;
      box(group, .12, 2.1, Math.min(2.5, d / count - .5), face + .08, 2.2, wz, '#f8f0dc');
      box(group, .13, 1.75, Math.min(2.15, d / count - .75), face + .16, 2.2, wz, '#92ced6');
      box(group, .15, 1.75, .07, face + .25, 2.2, wz, '#fff8e7');
    }
    box(group, .18, 2.8, 2.1, face + .22, 1.4, z, '#9c755b');
    for (let i = 0; i < count * 2; i++) box(group, 1.15, .12, d / (count * 2), face + .65, 3.3, z - d / 2 + (i + .5) * d / (count * 2), i % 2 ? '#fff4e0' : roof);
    box(group, .16, .8, Math.min(d - 1, 5), face + .18, 4.15, z, '#fff4dc');
    return;
  }
  const count = Math.max(2, Math.floor(w / 5));
  for (let i = 0; i < count; i++) {
    if (w > 30 && Math.abs(i - (count - 1) / 2) < 1.5) continue;
    const wx = x - w / 2 + w * (i + .5) / count;
    box(group, Math.min(2.5, w / count - .5), 2.1, .12, wx, 2.2, front + .08, '#f8f0dc');
    box(group, Math.min(2.15, w / count - .75), 1.75, .13, wx, 2.2, front + .16, '#92ced6');
    box(group, .07, 1.75, .15, wx, 2.2, front + .25, '#fff8e7');
  }
  if (w > 30) return;
  box(group, 2.1, 2.8, .18, x, 1.4, front + .22, '#9c755b');
  box(group, 1.65, 1.25, .2, x, 1.85, front + .34, '#a8d5dd');
  for (let i = 0; i < count * 2; i++) box(group, w / (count * 2), .12, 1.15, x - w / 2 + (i + .5) * w / (count * 2), 3.3, front + .65, i % 2 ? '#fff4e0' : roof);
  box(group, Math.min(w - 1, 5), .8, .16, x, 4.15, front + .18, '#fff4dc');
}
function openWorldHall(group, solid, vertexMaterial) {
  const parts = [], noop = () => {};
  const flagTexture = new THREE.TextureLoader().load('/korean-flag.png');
  flagTexture.colorSpace = THREE.SRGBColorSpace;
  buildCityHall({ M: new Merger(), col: noop, colC: noop, sign: noop, add: part => parts.push(part), tree: noop,
    world: { interactables: [] }, map: { transport: { railSamples: [] }, tileAt: () => T.ROAD }, l: { x: 0, z: 0, hw: 5.5, hd: 8.5 }, flagTexture });
  const hall = parts.find(part => part.isGroup && part.rotation.y === CITY_HALL.turn);
  for (const part of parts) {
    if (part === hall) continue;
    part.traverse(object => { object.geometry?.dispose(); for (const mat of [].concat(object.material || [])) { mat.map?.dispose(); mat.dispose(); } });
  }
  if (!hall) return;
  hall.traverse(object => { if (object.material === vcMat()) object.material = vertexMaterial; });
  const scale = 1.5;
  hall.rotation.y = 0; hall.scale.setScalar(scale);
  hall.position.set(solid.x, 0, solid.z + solid.depth / 2 - .1 - CITY_HALL.body.z1 * scale);
  group.add(hall);
}
function openWorldBooth(group, solid, vertexMaterial) {
  const M = new Merger(), noop = () => {}, world = { interactables: [{}] };
  buildInfoBooth({ M, col: noop, colC: noop, marker: noop, mini: noop, world, l: { x: solid.x, z: solid.z }, s: 1 });
  const mesh = M.build(vertexMaterial);
  mesh.position.set(solid.x, 0, solid.z + solid.depth / 2 - .1); mesh.scale.setScalar(1.5); group.add(mesh);
}
function vegetation(group, trees, flowers, vertexMaterial) {
  const kinds = ['round', 'maple', 'ginkgo', 'pine'];
  for (const [index, kind] of kinds.entries()) {
    const list = trees.filter((t, i) => t.kind ? t.kind === kind : i % 4 === index);
    if (!list.length) continue;
    const geo = treeGeometry(kind), bounds = new THREE.Box3().setFromBufferAttribute(geo.attributes.position);
    const sourceHeight = bounds.max.y - bounds.min.y, dummy = new THREE.Object3D();
    const mesh = new THREE.InstancedMesh(geo.clone(), vertexMaterial, list.length);
    list.forEach((t, i) => { const scale = (t.height || 6) / sourceHeight; dummy.position.set(t.x, -bounds.min.y * scale, t.z); dummy.scale.setScalar(scale); dummy.rotation.y = i * 1.7; dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); });
    mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
  }
  const positions = [];
  for (const bed of flowers) {
    const n = Math.min(160, Math.max(8, Math.floor((bed.width || 3) * (bed.depth || 2) * 3)));
    for (let i = 0; i < n; i++) positions.push([bed.x + (((i * .61803398875) % 1) - .5) * (bed.width || 3), bed.z + (((i * .754877666) % 1) - .5) * (bed.depth || 2), bed.color || ['#ff82a7', '#ffe36d', '#ffffff', '#f3a4d7'][i % 4], bed.y || 0]);
  }
  if (!positions.length) return;
  const geo = flowerGeometries(), dummy = new THREE.Object3D();
  const stems = new THREE.InstancedMesh(geo.stem.clone(), vertexMaterial, positions.length), blossoms = new THREE.InstancedMesh(geo.tulip.clone(), vertexMaterial, positions.length);
  positions.forEach(([x, z, color, y], i) => { dummy.position.set(x, y + .04, z); dummy.scale.setScalar(1.6 + (i % 3) * .2); dummy.rotation.y = i; dummy.updateMatrix(); stems.setMatrixAt(i, dummy.matrix); blossoms.setMatrixAt(i, dummy.matrix); blossoms.setColorAt(i, new THREE.Color(color)); });
  group.add(stems, blossoms);
}

export function createGardenView(scene, arena) {
  const group = new THREE.Group(); group.name = 'fps-garden'; scene.add(group);
  const sourceMaterial = vcMat(), vertexMaterial = sourceMaterial.clone();
  vertexMaterial.onBeforeCompile = sourceMaterial.onBeforeCompile; vertexMaterial.customProgramCacheKey = sourceMaterial.customProgramCacheKey;
  const meshesBySolid = new Map(), scenery = arena.scenery || {};
  for (const solid of arena.solids) {
    let mesh;
    if (solid.geometry) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(solid.geometry.vertices.flat(), 3)); geo.setIndex(solid.geometry.indices.flat()); geo.computeVertexNormals();
      mesh = new THREE.Mesh(geo, material(solid.color || '#83bc60')); group.add(mesh);
    } else mesh = box(group, solid.width, solid.height, solid.depth, solid.x, solid.y, solid.z, solid.color || '#e8d5b4');
    mesh.name = solid.id; mesh.receiveShadow = true;
    if (solid.kind === 'tree' || solid.kind === 'fountain') mesh.visible = false;
    const pieces = [mesh];
    if (solid.destructible && solid.kind === 'wall') {
      for (let i = -2; i <= 2; i++) pieces.push(box(group, .12, solid.height - .2, .04, solid.x + i * solid.width / 5, solid.y, solid.z + solid.depth / 2 + .025, '#d47879'));
    }
    meshesBySolid.set(solid.id, pieces);
  }
  for (const p of scenery.paths || []) path(group, p.points, p.width, p.color || '#e9c9a4');
  brickFloor(part => { part.material.map.repeat.multiplyScalar(.65); group.add(part); }, -35, 35, -32, 65);
  for (const water of scenery.water || []) box(group, water.width, .06, water.depth, water.x, water.y || .04, water.z, '#68cce4');
  for (const detail of scenery.buildings || []) {
    const solid = arena.solids.find(s => s.id === detail.id); if (!solid) continue;
    building(group, solid, detail);
    if (solid.width > 30) openWorldHall(group, solid, vertexMaterial);
    if (solid.id.includes('booth') || solid.id.includes('info')) openWorldBooth(group, solid, vertexMaterial);
  }
  const plazaBeds = [
    { x: -22, z: 15, width: 13, depth: 5 },
    { x: 27, z: 15, width: 13, depth: 5 },
    { x: -21, z: 38, width: 14, depth: 5 },
    { x: 27, z: 34, width: 12, depth: 5 },
  ];
  const flowerBeds = [...(scenery.flowers || []), ...plazaBeds];
  for (const bed of flowerBeds) {
    box(group, (bed.width || 3) + .5, .11, (bed.depth || 2) + .5, bed.x, .09, bed.z, '#dfc59e');
    box(group, bed.width || 3, .13, bed.depth || 2, bed.x, .13, bed.z, '#69a94c');
  }
  const planterFlowers = arena.solids.filter(s => s.kind === 'planter').map(s => ({ x: s.x, z: s.z, y: s.y + s.height / 2, width: s.width * .9, depth: s.depth * .8 }));
  vegetation(group, scenery.trees || [], [...flowerBeds.map(bed => ({ ...bed, y: .2 })), ...planterFlowers], vertexMaterial);
  const sourceLamps = lampGeometries().basic, lamps = { body: sourceLamps.body.clone(), glass: sourceLamps.glass.clone() };
  for (const [x, z] of [[-25,-20],[25,-20],[-25,22],[25,22],[-25,58],[25,58],[-75,-45],[-75,10],[75,10],[75,60]]) {
    const lamp = new THREE.Mesh(lamps.body, vertexMaterial); lamp.position.set(x, .05, z); lamp.scale.setScalar(1.35); group.add(lamp);
    const glass = new THREE.Mesh(lamps.glass, material('#fff2c3')); glass.position.copy(lamp.position); glass.scale.copy(lamp.scale); group.add(glass);
  }
  const fountain = arena.solids.find(s => s.id === 'garden-fountain');
  if (fountain) {
    const { x, z } = fountain;
    cylinder(group, 3.75, 3.75, .76, x, .38, z, '#f8e6ce', 32);
    cylinder(group, 3.35, 3.35, .16, x, .84, z, '#39bddd', 32);
    cylinder(group, .55, .8, 1.35, x, 1.45, z, '#f8e6ce');
    cylinder(group, 1.7, 1.2, .28, x, 2.18, z, '#f8e6ce');
    cylinder(group, 1.48, 1.48, .06, x, 2.35, z, '#49c9e5', 32);
  }
  for (const bridge of scenery.bridges || []) for (let z = bridge.z - 6; z <= bridge.z + 6; z += 1.2) box(group, bridge.width, .05, 1.12, bridge.x, .23, z, Math.floor(z) % 2 ? '#c9975f' : '#d7ab74');
  return { group, meshesBySolid };
}
