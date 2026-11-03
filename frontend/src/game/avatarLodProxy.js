import * as THREE from 'three';
import { normalizeLook } from './character.js';
import { basic } from './toon.js';

const BASE = new THREE.CapsuleGeometry(0.28, 1.05, 2, 6).translate(0, 0.8, 0);
const MATERIAL = basic({ vertexColors: true });
const GEOMETRIES = new Map();

const color = (value, fallback) => new THREE.Color(typeof value === 'string' ? value : fallback);

function geometryFor(lookIn) {
  const look = normalizeLook(lookIn);
  const skin = look.type === 'human' ? look.skin : look.fur;
  const colors = [look.hair || skin, skin, look.topColors?.[0] || look.shirt, look.bottomColors?.[0] || look.pants || look.fur]
    .map((value, i) => color(value, ['#6b4226', '#ffdcbf', '#ffffff', '#4a6fa5'][i]));
  const key = colors.map((item) => item.getHexString()).join('|');
  if (GEOMETRIES.has(key)) return GEOMETRIES.get(key);

  const geometry = BASE.clone();
  const position = geometry.attributes.position;
  const vertexColors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    const item = y > 1.46 ? colors[0] : y > 1.16 ? colors[1] : y > 0.55 ? colors[2] : colors[3];
    vertexColors.set([item.r, item.g, item.b], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(vertexColors, 3));
  GEOMETRIES.set(key, geometry);
  return geometry;
}

export function createAvatarLodProxy(look) {
  const proxy = new THREE.Mesh(geometryFor(look), MATERIAL);
  proxy.castShadow = false;
  proxy.receiveShadow = false;
  proxy.userData.shadowSet = true;
  proxy.visible = false;
  return proxy;
}
