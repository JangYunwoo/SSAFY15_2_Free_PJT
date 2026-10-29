import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

// Design reference: assets/casino/blackjack_table_six_views.png.
// +Y is up, +Z is the curved player side, and -Z is the straight dealer side.
const output = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/models/crimson_blackjack_table.glb');
const root = new THREE.Group();
root.name = 'CrimsonBlackjackTable';

const mat = (name, color, metalness = 0, roughness = 0.55) =>
  new THREE.MeshStandardMaterial({ name, color, metalness, roughness, side: THREE.DoubleSide });
const M = {
  blue: mat('Royal blue playing felt', '#174b9d', 0, 0.91),
  rail: mat('Black padded leather rail', '#1a1d27', 0.04, 0.5),
  navy: mat('Navy bucket chair leather', '#14233d', 0, 0.47),
  navyLight: mat('Navy chair seat cushion', '#203557', 0, 0.54),
  apron: mat('Dark wooden table apron', '#282022', 0.06, 0.52),
  black: mat('Black lacquered supports', '#12151d', 0.16, 0.36),
  gold: mat('Brushed warm gold trim', '#d2a65d', 0.65, 0.32),
  goldLight: mat('Light gold inlays', '#e8c87e', 0.59, 0.3),
  white: mat('Ivory betting markers', '#f4f0dd', 0, 0.76),
  red: mat('Crimson backed cards', '#b5283e', 0, 0.64),
  green: mat('Green chips', '#248660', 0, 0.58),
  purple: mat('Purple chips', '#743d91', 0, 0.58),
};

function mesh(parent, name, geometry, material, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, material);
  object.name = name;
  object.position.set(x, y, z);
  object.castShadow = true;
  object.receiveShadow = true;
  parent.add(object);
  return object;
}
const box = (parent, name, size, at, material) =>
  mesh(parent, name, new THREE.BoxGeometry(...size), material, ...at);
const cylinder = (parent, name, top, bottom, height, at, material, sides = 24) =>
  mesh(parent, name, new THREE.CylinderGeometry(top, bottom, height, sides), material, ...at);
function ring(parent, name, radius, tube, at, material, segments = 24) {
  const part = mesh(parent, name, new THREE.TorusGeometry(radius, tube, 5, segments), material, ...at);
  part.rotation.x = -Math.PI / 2;
  return part;
}
function pipe(parent, name, points, radius, material, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), closed);
  return mesh(parent, name, new THREE.TubeGeometry(curve, points.length * 4, radius, 5, closed), material);
}
function dShape(radius, rear) {
  const shape = new THREE.Shape();
  shape.moveTo(-radius, -rear);
  shape.lineTo(radius, -rear);
  for (let i = 1; i <= 32; i++) {
    const angle = i * Math.PI / 32;
    shape.lineTo(radius * Math.cos(angle), -(rear + radius * Math.sin(angle)));
  }
  shape.closePath();
  return shape;
}
function slab(name, radius, rear, y, depth, material) {
  const geometry = new THREE.ExtrudeGeometry(dShape(radius, rear), {
    depth, steps: 1, bevelEnabled: false, curveSegments: 24,
  });
  geometry.rotateX(-Math.PI / 2);
  return mesh(root, name, geometry, material, 0, y, 0);
}
function perimeter(radius, rear, y, name, material, tube = 0.013) {
  const points = [[-radius, y, rear], [radius, y, rear]];
  for (let i = 1; i <= 32; i++) {
    const angle = i * Math.PI / 32;
    points.push([radius * Math.cos(angle), y, rear + radius * Math.sin(angle)]);
  }
  pipe(root, name, points, tube, material, true);
}

// A real D-shaped blackjack top: flat dealer edge, curved player edge.
slab('D shaped black underside', 2.73, -0.86, 0.78, 0.15, M.black);
slab('D shaped wooden apron', 2.79, -0.89, 0.85, 0.15, M.apron);
slab('Gold lower table edge', 2.83, -0.91, 0.99, 0.035, M.gold);
slab('Padded D shaped black rail', 2.81, -0.89, 1.01, 0.14, M.rail);
slab('Royal blue D shaped playing felt', 2.40, -0.66, 1.148, 0.014, M.blue);
perimeter(2.79, -0.89, 1.16, 'Outer gold rail piping', M.gold);
perimeter(2.40, -0.66, 1.166, 'Inner gold felt piping', M.goldLight, 0.01);

// Seven marked positions are visible from the casino camera; six chairs follow the arc.
for (let i = 0; i < 7; i++) {
  const angle = (18 + i * 24) * Math.PI / 180;
  const x = 1.91 * Math.cos(angle);
  const z = -0.66 + 1.91 * Math.sin(angle);
  ring(root, `Player betting circle ${i + 1}`, 0.17, 0.012, [x, 1.175, z], M.white, 28);
}
const insurancePoints = [];
for (let i = 0; i <= 24; i++) {
  const angle = i * Math.PI / 24;
  insurancePoints.push([1.37 * Math.cos(angle), 1.174, -0.66 + 1.37 * Math.sin(angle)]);
}
pipe(root, 'Curved gold insurance line', insurancePoints, 0.009, M.goldLight);

box(root, 'Dealer chip tray gold frame', [1.65, 0.052, 0.37], [0, 1.198, -0.47], M.gold);
box(root, 'Dealer chip tray black inset', [1.56, 0.061, 0.31], [0, 1.231, -0.47], M.black);
const chipColors = [M.white, M.red, M.blue, M.green, M.purple];
for (let i = 0; i < 5; i++) {
  const x = (i - 2) * 0.29;
  box(root, `Chip tray partition ${i + 1}`, [0.018, 0.023, 0.28], [x - 0.14, 1.268, -0.47], M.gold);
  for (let j = 0; j < 4; j++) {
    cylinder(root, `Dealer chip ${i + 1} ${j + 1}`, 0.098, 0.098, 0.017,
      [x, 1.269 + j * 0.018, -0.47], chipColors[i], 18);
  }
}
const shoe = new THREE.Group();
shoe.name = 'Black dealer card shoe';
shoe.position.set(1.38, 1.19, -0.46);
shoe.rotation.y = -0.28;
root.add(shoe);
box(shoe, 'Card shoe black body', [0.49, 0.24, 0.34], [0, 0.1, 0], M.black);
box(shoe, 'Card shoe sloped cover', [0.47, 0.035, 0.34], [0, 0.22, -0.035], M.black).rotation.x = -0.27;
box(shoe, 'Visible red-backed card', [0.22, 0.007, 0.29], [0, 0.252, -0.07], M.red).rotation.x = -0.27;

// Two round column legs and one low beam match all six views of the concept sheet.
box(root, 'Under table pedestal beam', [2.8, 0.14, 0.36], [0, 0.18, 0.2], M.black);
for (const side of [-1, 1]) {
  const x = side * 1.04;
  const label = side < 0 ? 'Left' : 'Right';
  cylinder(root, `${label} black table pedestal`, 0.46, 0.49, 0.57, [x, 0.44, 0.16], M.black, 30);
  cylinder(root, `${label} gold upper collar`, 0.48, 0.48, 0.035, [x, 0.74, 0.16], M.gold, 30);
  cylinder(root, `${label} round floor base`, 0.62, 0.62, 0.11, [x, 0.065, 0.16], M.black, 30);
  ring(root, `${label} floor base gold rim`, 0.6, 0.016, [x, 0.123, 0.16], M.gold);
  for (const offset of [-0.2, 0.2]) box(root, `${label} vertical gold inlay`,
    [0.026, 0.48, 0.012], [x + offset, 0.44, 0.624], M.gold);
}

const chairAngles = [12, 42, 72, 108, 138, 168];
for (let i = 0; i < chairAngles.length; i++) {
  const angle = chairAngles[i] * Math.PI / 180;
  const x = 3.39 * Math.cos(angle);
  const z = -0.89 + 3.39 * Math.sin(angle);
  const chair = new THREE.Group();
  chair.name = `Navy swivel chair ${i + 1}`;
  chair.position.set(x, 0, z);
  chair.rotation.y = Math.atan2(x, z + 0.89);
  root.add(chair);
  cylinder(chair, 'Chair circular black floor base', 0.36, 0.36, 0.075, [0, 0.043, 0], M.black, 26);
  ring(chair, 'Chair floor base gold rim', 0.34, 0.013, [0, 0.085, 0], M.gold);
  cylinder(chair, 'Chair gold swivel stem', 0.075, 0.09, 0.42, [0, 0.29, 0], M.gold, 16);
  cylinder(chair, 'Chair black seat support', 0.44, 0.40, 0.09, [0, 0.52, 0], M.black, 22);
  cylinder(chair, 'Chair navy seat cushion', 0.42, 0.42, 0.12, [0, 0.61, -0.01], M.navyLight, 22);
  ring(chair, 'Chair cushion seam', 0.39, 0.009, [0, 0.676, -0.01], M.gold);
  mesh(chair, 'Curved navy bucket back',
    new THREE.CylinderGeometry(0.46, 0.43, 0.58, 24, 1, true, -Math.PI / 2, Math.PI),
    M.navy, 0, 0.99, 0.13);
  const backEdge = [];
  for (let step = 0; step <= 16; step++) {
    const t = -Math.PI / 2 + step * Math.PI / 16;
    backEdge.push([0.46 * Math.sin(t), 1.29, 0.13 + 0.46 * Math.cos(t)]);
  }
  pipe(chair, 'Curved chair back gold piping', backEdge, 0.016, M.gold);
  for (const side of [-1, 1]) {
    const arm = box(chair, 'Padded navy chair armrest', [0.15, 0.14, 0.49],
      [side * 0.37, 0.83, -0.07], M.navy);
    arm.rotation.y = side * 0.13;
    box(chair, 'Chair armrest gold trim', [0.14, 0.018, 0.46],
      [side * 0.37, 0.91, -0.07], M.gold);
  }
}

globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then((buffer) => { this.result = buffer; this.onloadend?.(); });
  }
};
const glb = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: true });
fs.writeFileSync(output, Buffer.from(glb));
console.log(JSON.stringify({ output, bytes: fs.statSync(output).size,
  shape: 'D-shaped blackjack', chairs: chairAngles.length, bettingPositions: 7, pedestals: 2 }, null, 2));
