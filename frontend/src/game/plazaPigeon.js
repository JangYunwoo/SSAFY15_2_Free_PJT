import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonMat, blobShadow } from './toon.js';

const sphere = new THREE.SphereGeometry(1, 12, 8);
const rigidParts = new Map();
const featherMaterial = toonMat({ color: '#ffffff', vertexColors: true });
function mergeRigid(group, key) {
  const meshes = group.children.filter((child) => child.isMesh);
  let geometry = rigidParts.get(key);
  if (!geometry) {
    const parts = meshes.map((mesh) => {
      mesh.updateMatrix();
      const part = mesh.geometry.clone().applyMatrix4(mesh.matrix);
      const colors = new Float32Array(part.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) mesh.material.color.toArray(colors, i);
      part.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      return part;
    });
    geometry = mergeGeometries(parts); parts.forEach((part) => part.dispose());
    rigidParts.set(key, geometry);
  }
  meshes.forEach((mesh) => group.remove(mesh));
  const mesh = new THREE.Mesh(geometry, featherMaterial); mesh.castShadow = true; group.add(mesh);
}
function ellipsoid(parent, color, x, y, z, sx, sy, sz) {
  const mesh = new THREE.Mesh(sphere, toonMat(color));
  mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz);
  mesh.castShadow = true; parent.add(mesh); return mesh;
}

export function makePigeon() {
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  ellipsoid(body, '#abb5c5', 0, .23, 0, .145, .145, .23);
  ellipsoid(body, '#c6cddb', 0, .25, .12, .12, .15, .14);
  ellipsoid(body, '#79ae9e', 0, .34, .13, .085, .10, .08);
  const head = new THREE.Group(); head.position.set(0, .39, .15); body.add(head);
  ellipsoid(head, '#909db3', 0, 0, .025, .10, .105, .105);
  ellipsoid(head, '#675c78', 0, -.05, -.04, .073, .04, .06);
  ellipsoid(head, '#535763', 0, -.02, .135, .034, .025, .065);
  ellipsoid(head, '#e5dcd1', 0, -.005, .105, .035, .02, .023);
  for (const side of [-1, 1]) {
    ellipsoid(head, '#ebad6c', side * .078, .023, .077, .026, .026, .015);
    ellipsoid(head, '#252830', side * .082, .025, .087, .014, .017, .009);
  }
  const wings = [], feet = [];
  for (const side of [-1, 1]) {
    const wing = new THREE.Group(); wing.position.set(side * .10, .29, .015); body.add(wing);
    const feathers = new THREE.Group(); feathers.scale.x = side; wing.add(feathers);
    ellipsoid(feathers, '#8793a6', .12, 0, -.035, .19, .027, .125);
    for (let i = 0; i < 5; i++) {
      const feather = ellipsoid(feathers, i % 2 ? '#738198' : '#65738a', .20 + i * .025, -.005, -.075 - i * .027, .11 - i * .006, .018, .035);
      feather.rotation.y = -.18 - i * .08;
    }
    for (let i = 0; i < 2; i++) ellipsoid(feathers, '#505a6e', .07 + i * .07, .025, -.025, .018, .009, .09);
    wings.push({ joint: wing, side });
    const foot = new THREE.Group(); foot.position.set(side * .06, .115, 0); root.add(foot);
    ellipsoid(foot, '#ca8b8f', 0, -.055, 0, .012, .06, .012);
    for (const toe of [-1, 0, 1]) {
      const digit = ellipsoid(foot, '#c48086', toe * .015, -.105, .035, .009, .009, .046);
      digit.rotation.y = toe * .25;
    }
    feet.push(foot);
  }
  const tail = new THREE.Group(); tail.position.set(0, .20, -.20); body.add(tail);
  for (let i = -2; i <= 2; i++) ellipsoid(tail, i % 2 ? '#65738a' : '#7b879a', i * .027, 0, -.075, .022, .018, .105);
  mergeRigid(body, 'body'); mergeRigid(head, 'head'); mergeRigid(tail, 'tail');
  wings.forEach(({ joint }) => mergeRigid(joint.children[0], 'wing'));
  feet.forEach((foot) => mergeRigid(foot, 'foot'));
  const shadow = blobShadow(root, .22);
  root.userData = { body, head, wings, feet, tail, shadow };
  posePigeon(root, 0);
  return root;
}

export function posePigeon(pigeon, t, { walking = false, flight = 0, phase = 0 } = {}) {
  const { body, head, wings, feet, tail } = pigeon.userData;
  const step = t * 11 + phase;
  body.position.y = walking ? Math.abs(Math.sin(step)) * .012 : 0;
  body.rotation.set(flight * .12, 0, walking ? Math.sin(step) * .025 : 0);
  const peck = !walking && flight === 0 ? Math.pow(Math.max(0, Math.sin(t * 1.8 + phase)), 8) : 0;
  head.rotation.x = peck * .8;
  head.position.z = .15 + (walking ? Math.sin(step) * .018 : peck * .025);
  for (const { joint, side } of wings) {
    joint.rotation.y = side * 1.05 * (1 - flight);
    joint.rotation.z = side * (flight * Math.sin(t * 24 + phase) * .9 - .12 * (1 - flight));
  }
  feet.forEach((foot, i) => { foot.rotation.x = flight * .9 + (walking ? Math.sin(step + i * Math.PI) * .45 : 0); });
  tail.rotation.x = flight * -.15; tail.rotation.y = walking ? Math.sin(step) * .04 : 0;
}

/** Continuous walking and a terrain-relative takeoff/landing arc; no per-frame objects. */
export function updatePigeon(p, dt, t, { playerPos, groundY, canWalk, random = Math.random }) {
  const ud = p.userData, step = Math.max(0, Math.min(dt, .1));
  const phase = ud.phase ?? (ud.phase = p.id * 1.37);
  if (ud.fly > 0) {
    ud.fly = Math.max(0, ud.fly - step);
    const u = 1 - ud.fly / ud.flightDuration, ease = u * u * (3 - 2 * u);
    p.position.lerpVectors(ud.flightStart, ud.target, ease);
    const ground = groundY(p.position.x, p.position.z);
    p.position.y = ground + Math.sin(Math.PI * u) ** 2 * 1.1;
    const dx = ud.target.x - ud.flightStart.x, dz = ud.target.z - ud.flightStart.z;
    if (Math.hypot(dx, dz) > .001) p.rotation.y = Math.atan2(dx, dz);
    posePigeon(p, t, { flight: Math.sin(Math.PI * u) ** .4, phase });
    if (ud.fly === 0) { ud.wait = 1 + random() * 2; p.position.y = ground; }
  } else {
    const dx = ud.target.x - p.position.x, dz = ud.target.z - p.position.z, distance = Math.hypot(dx, dz);
    let walking = false;
    if (distance > .025) {
      const move = Math.min(distance, step * .42), nx = p.position.x + dx / distance * move, nz = p.position.z + dz / distance * move;
      if (canWalk(nx, nz, .2)) { p.position.set(nx, groundY(nx, nz), nz); p.rotation.y = Math.atan2(dx, dz); walking = true; }
      else ud.target.copy(p.position);
    } else {
      ud.wait -= step;
      if (ud.wait <= 0) {
        ud.wait = .8 + random() * 2;
        const nx = p.position.x + (random() - .5) * 1.2, nz = p.position.z + (random() - .5) * 1.2;
        if (canWalk(nx, nz, .2) && Math.hypot(nx - ud.home.x, nz - ud.home.z) < 2.5) ud.target.set(nx, groundY(nx, nz), nz);
      }
    }
    posePigeon(p, t, { walking, phase });
    if (playerPos && Math.hypot(p.position.x - playerPos.x, p.position.z - playerPos.z) < 1.6) {
      for (let k = 0; k < 6; k++) {
        const nx = ud.home.x + (random() - .5) * 4, nz = ud.home.z + (random() - .5) * 4;
        if (canWalk(nx, nz, .2) && Math.hypot(nx - playerPos.x, nz - playerPos.z) > 2.5) {
          ud.flightStart ||= new THREE.Vector3(); ud.flightStart.copy(p.position);
          ud.target.set(nx, groundY(nx, nz), nz);
          ud.fly = ud.flightDuration = 1.4 + Math.hypot(nx - p.position.x, nz - p.position.z) * .12;
          break;
        }
      }
    }
  }
  ud.shadow.position.y = (groundY(p.position.x, p.position.z) - p.position.y) / (p.scale.y || 1) + .03;
}
