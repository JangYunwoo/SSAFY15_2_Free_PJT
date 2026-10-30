import * as THREE from 'three';
import { toonMat } from './toon.js';

export const GRASS_BLOCK = Object.freeze({ x: -100.85, z: 28.25, size: 1.15, top: 0.3, bottom: -0.85 });
const PREVIOUS_BLOCK = Object.freeze({ x: -101.75, z: 28.25, size: 1.15 });

export function replacesGrassIsland(x, z) {
  return x > -102.6 && x < -101.0 && z > 27.4 && z < 29.1;
}

export function onGrassBlock(x, z) {
  const b = GRASS_BLOCK, half = b.size / 2;
  return Math.abs(x - b.x) <= half && Math.abs(z - b.z) <= half;
}

export function grassBlockResume(world, x, z) {
  let destination;
  if (onGrassBlock(x, z)) destination = { x, z };
  else if (Math.abs(x - PREVIOUS_BLOCK.x) <= PREVIOUS_BLOCK.size / 2 && Math.abs(z - PREVIOUS_BLOCK.z) <= PREVIOUS_BLOCK.size / 2) {
    destination = { x: GRASS_BLOCK.x, z: GRASS_BLOCK.z };
  } else return null;
  return world.clearOfColliders(destination.x, destination.z, 0.4) ? destination : null;
}

export function grassBlockStep(world, x, z, y, airborne, jumpSafe) {
  const b = GRASS_BLOCK;
  if (onGrassBlock(x, z)) return y >= b.top - 0.03 && world.clearOfColliders(x, z);
  if (!airborne || !jumpSafe || Math.hypot(jumpSafe.x - b.x, jumpSafe.z - b.z) > 2.1
    || Math.hypot(x - b.x, z - b.z) > 2.1 || y <= 0.03) return false;
  return world.clearOfColliders(x, z);
}

export function grassBlockLanding(world, x, z, safe) {
  if (onGrassBlock(x, z)) return { x, z, y: GRASS_BLOCK.top };
  if (!world.canWalk(x, z) && safe) return grassBlockLanding(world, safe.x, safe.z, null);
  return { x, z, y: world.walkY(x, z, 0) };
}

function pixelTexture(side) {
  const pixels = new Uint8Array(16 * 16 * 4);
  const grass = ['#395c2c', '#456c32', '#507b38', '#5a843e', '#35562a'];
  const dirt = ['#563a29', '#6e4a32', '#80573a', '#926647', '#4a3427'];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const n = (x * 37 + y * 71 + x * y * 13 + (x ^ y) * 17) >>> 0;
    const green = !side || y < 3 || (y < 6 && (n % 4 === 0));
    const hex = (green ? grass : dirt)[n % 5];
    const i = (y * 16 + x) * 4;
    pixels[i] = parseInt(hex.slice(1, 3), 16); pixels[i + 1] = parseInt(hex.slice(3, 5), 16);
    pixels[i + 2] = parseInt(hex.slice(5, 7), 16); pixels[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(pixels, 16, 16, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.flipY = true;
  texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

export function buildGrassBlock(scene) {
  const b = GRASS_BLOCK, height = b.top - b.bottom;
  const side = toonMat({ map: pixelTexture(true) });
  const top = toonMat({ map: pixelTexture(false) });
  const block = new THREE.Mesh(new THREE.BoxGeometry(b.size, height, b.size), [side, side, top, side, side, side]);
  block.position.set(b.x, (b.top + b.bottom) / 2, b.z);
  block.castShadow = true; block.receiveShadow = true; block.frustumCulled = false;
  scene.add(block);
  return block;
}
