import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

// The six-view design sheet is assets/casino/holdem_table_six_views.png.
// +Y is up; +Z is the casino entrance/player side.
const output = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/models/crimson_holdem_table.glb');
const root = new THREE.Group();
root.name = 'CrimsonHoldemTable';
const STRAIGHT = 1.64;

const material = (name, color, metalness = 0, roughness = 0.52) =>
  new THREE.MeshStandardMaterial({ name, color, metalness, roughness, side: THREE.DoubleSide });
const M = {
  rail: material('Black padded rail', '#202027', 0.08, 0.42),
  track: material('Black betting track', '#17171d', 0.02, 0.67),
  redTrack: material('Crimson outer track', '#b92735', 0, 0.86),
  felt: material('Crimson center felt', '#ba2637', 0, 0.94),
  leather: material('Red chair leather', '#a92736', 0, 0.43),
  leatherLight: material('Red chair cushion', '#c73b46', 0, 0.48),
  gold: material('Brushed gold piping', '#d3a65b', 0.64, 0.35),
  goldLight: material('Gold studs', '#efd28b', 0.65, 0.27),
  black: material('Black lacquer support', '#1b1a20', 0.2, 0.38),
  blackLow: material('Black plinth shadow', '#111118', 0.03, 0.65),
  chrome: material('Chrome stool base', '#8b9198', 0.71, 0.27),
  ivory: material('Ivory chips and tray dividers', '#ece3cb', 0.03, 0.65),
};

function mesh(parent, name, geometry, mat, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, mat);
  object.name = name;
  object.position.set(x, y, z);
  object.castShadow = true;
  object.receiveShadow = true;
  parent.add(object);
  return object;
}
function box(parent, name, size, at, mat) {
  return mesh(parent, name, new THREE.BoxGeometry(...size), mat, ...at);
}
function cylinder(parent, name, top, bottom, height, at, mat, sides = 24) {
  return mesh(parent, name, new THREE.CylinderGeometry(top, bottom, height, sides), mat, ...at);
}
function horizontalRing(parent, name, radius, tube, at, mat, segments = 32) {
  const ring = mesh(parent, name, new THREE.TorusGeometry(radius, tube, 6, segments), mat, ...at);
  ring.rotation.x = -Math.PI / 2;
  return ring;
}

function stadium(radius, ShapeClass = THREE.Shape) {
  const shape = new ShapeClass();
  shape.moveTo(-STRAIGHT, -radius);
  shape.lineTo(STRAIGHT, -radius);
  shape.absarc(STRAIGHT, 0, radius, -Math.PI / 2, Math.PI / 2, false);
  shape.lineTo(-STRAIGHT, radius);
  shape.absarc(-STRAIGHT, 0, radius, Math.PI / 2, 3 * Math.PI / 2, false);
  shape.closePath();
  return shape;
}
function extruded(name, shape, y, depth, mat, bevel = 0) {
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth, steps: 1, curveSegments: 18,
    bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2,
  });
  geometry.rotateX(-Math.PI / 2);
  return mesh(root, name, geometry, mat, 0, y, 0);
}
function slab(name, radius, y, depth, mat) {
  return extruded(name, stadium(radius), y, depth, mat);
}
function strip(name, outerRadius, innerRadius, y, depth, mat, bevel = 0) {
  const shape = stadium(outerRadius);
  shape.holes.push(stadium(innerRadius, THREE.Path));
  return extruded(name, shape, y, depth, mat, bevel);
}

// Rounded racetrack silhouette from the reference, with real layered geometry.
slab('Oval black underside', 1.13, 0.72, 0.13, M.blackLow);
slab('Oval structural apron', 1.18, 0.82, 0.15, M.black);
strip('Lower gold edge', 1.2, 1.17, 0.86, 0.027, M.gold);
strip('Padded black oval rail', 1.2, 1.01, 0.94, 0.115, M.rail, 0.022);
strip('Outer rail gold piping', 1.214, 1.201, 1.067, 0.009, M.gold);
strip('Inner rail gold piping', 1.018, 1.006, 1.064, 0.009, M.gold);
strip('Red oval accent track', 1.005, 0.838, 0.979, 0.054, M.redTrack);
strip('Black segmented betting lane', 0.838, 0.589, 1.026, 0.027, M.track);
strip('Betting lane outer gold boundary', 0.842, 0.833, 1.055, 0.005, M.gold);
slab('Oval red playing felt', 0.587, 1.032, 0.026, M.felt);
strip('Center felt gold boundary', 0.599, 0.586, 1.057, 0.006, M.gold);

// Dividers and small betting tokens: readable from the overhead casino camera.
for (const side of [-1, 1]) {
  for (const x of [-1.25, -0.75, -0.25, 0.25, 0.75, 1.25]) {
    box(root, 'Gold betting lane divider', [0.013, 0.006, 0.228], [x, 1.057, side * 0.715], M.gold);
  }
  for (const step of [-0.5, 0, 0.5]) {
    const angle = side < 0 ? Math.PI + step : step;
    const x = (side < 0 ? -STRAIGHT : STRAIGHT) + Math.cos(angle) * 0.714;
    const z = Math.sin(angle) * 0.714;
    const bar = box(root, 'Curved lane divider', [0.19, 0.006, 0.013], [x, 1.057, z], M.gold);
    bar.rotation.y = -angle;
  }
}
for (const [x, z] of [[-1.25, 0.715], [0, 0.715], [1.25, 0.715], [-2.35, 0], [2.35, 0]]) {
  cylinder(root, 'Ivory betting chip', 0.075, 0.075, 0.014, [x, 1.068, z], M.ivory, 20);
  cylinder(root, 'Red chip center', 0.034, 0.034, 0.005, [x, 1.079, z], M.redTrack, 16);
}

// At the dealer edge, a raised black tray has separate pale vertical slots.
box(root, 'Dealer tray gold frame', [1.08, 0.055, 0.34], [0, 1.082, -1.065], M.gold);
box(root, 'Dealer chip tray', [1.02, 0.065, 0.29], [0, 1.117, -1.065], M.blackLow);
for (let i = 0; i < 9; i++) {
  box(root, 'Dealer tray slot ' + (i + 1), [0.035, 0.008, 0.22], [(i - 4) * 0.102, 1.155, -1.065], M.ivory);
}

// Subtle brass studs follow both straight sections and the two semicircles.
for (const z of [-1.155, 1.155]) {
  for (const x of [-1.4, -0.9, -0.3, 0.3, 0.9, 1.4]) {
    mesh(root, 'Rail brass stud', new THREE.SphereGeometry(0.026, 8, 6), M.goldLight, x, 1.081, z);
  }
}
for (const side of [-1, 1]) for (let i = -3; i <= 3; i++) {
  const angle = i * Math.PI / 8;
  const x = side * (STRAIGHT + 1.154 * Math.cos(angle));
  const z = 1.154 * Math.sin(angle);
  mesh(root, 'Curved rail brass stud', new THREE.SphereGeometry(0.026, 8, 6), M.goldLight, x, 1.081, z);
}

// The reference has two solid black round pedestals, not the previous angular legs.
box(root, 'Under-table connecting beam', [2.62, 0.14, 0.46], [0, 0.73, 0], M.black);
for (const side of [-1, 1]) {
  const x = side * 1.05;
  const label = side < 0 ? 'Left' : 'Right';
  cylinder(root, label + ' black pedestal', 0.49, 0.54, 0.58, [x, 0.42, 0], M.black, 32);
  cylinder(root, label + ' pedestal upper gold collar', 0.52, 0.52, 0.026, [x, 0.722, 0], M.gold, 32);
  cylinder(root, label + ' pedestal lower gold collar', 0.57, 0.57, 0.035, [x, 0.145, 0], M.gold, 32);
  cylinder(root, label + ' pedestal floor foot', 0.64, 0.64, 0.08, [x, 0.052, 0], M.blackLow, 32);
  horizontalRing(root, label + ' pedestal foot ring', 0.61, 0.018, [x, 0.105, 0], M.gold);
}

// Exactly five red bucket chairs in the image: one at each end, three in front.
const chairs = [
  [-3.34, 0, -Math.PI / 2],
  [3.34, 0, Math.PI / 2],
  [-1.38, 1.94, 0],
  [0, 2.03, 0],
  [1.38, 1.94, 0],
];
for (let i = 0; i < chairs.length; i++) {
  const [x, z, turn] = chairs[i];
  const chair = new THREE.Group();
  chair.name = 'Red swivel chair ' + (i + 1);
  chair.position.set(x, 0, z);
  chair.rotation.y = turn;
  root.add(chair);
  cylinder(chair, 'Round black chair foot', 0.33, 0.35, 0.07, [0, 0.046, 0], M.blackLow, 28);
  horizontalRing(chair, 'Chrome chair foot ring', 0.33, 0.018, [0, 0.089, 0], M.chrome);
  cylinder(chair, 'Gold swivel stem', 0.075, 0.09, 0.42, [0, 0.285, 0], M.gold, 16);
  cylinder(chair, 'Black seat underside', 0.39, 0.39, 0.075, [0, 0.51, 0], M.black, 24);
  cylinder(chair, 'Round red leather seat', 0.37, 0.37, 0.11, [0, 0.60, 0], M.leatherLight, 24);
  horizontalRing(chair, 'Seat leather seam', 0.34, 0.009, [0, 0.656, 0], M.leather);
  const shell = mesh(chair, 'Curved red bucket back', new THREE.CylinderGeometry(0.42, 0.4, 0.48, 28, 1, true, -Math.PI / 2, Math.PI), M.leather, 0, 0.91, 0.04);
  shell.material.side = THREE.DoubleSide;
  mesh(chair, 'Curved inner leather', new THREE.CylinderGeometry(0.39, 0.37, 0.41, 28, 1, true, -Math.PI / 2, Math.PI), M.leatherLight, 0, 0.91, 0.04);
  for (const sx of [-1, 1]) {
    cylinder(chair, 'Short red armrest', 0.095, 0.095, 0.27, [sx * 0.34, 0.76, -0.005], M.leather, 12).rotation.x = Math.PI / 2;
  }
  box(chair, 'Gold rear chair bracket', [0.10, 0.46, 0.055], [0, 0.87, 0.48], M.gold);
}

// GLTFExporter uses FileReader to wrap the binary buffers in Node.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buffer) => { this.result = buffer; this.onloadend?.(); });
  }
};
const glb = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
fs.writeFileSync(output, Buffer.from(glb));
console.log(JSON.stringify({ output, bytes: fs.statSync(output).size, chairs: chairs.length, shape: 'oval racetrack', pedestals: 2 }, null, 2));
