import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { decorateRoulettePreview } from './casinoRouletteArt.js';

export const CASINO_ASSET_STUDIES = Object.freeze({
  roulette: { name: '룰렛', file: 'crimson_roulette', scale: 2.1 },
  slots: { name: '슬롯머신', file: 'triple_slot_machine', scale: 1.7 },
  holdem: { name: '홀덤', file: 'crimson_holdem_table', scale: 1.2 },
  blackjack: { name: '블랙잭', file: 'crimson_blackjack_table', scale: 1.3 },
});

export function applyCasinoAssetArt(model, art) {
  let count = 0;
  model.traverse((part) => {
    if (!part.isMesh || Array.isArray(part.material)) return;
    const name = part.name.replaceAll('_', ' ');
    const materialName = part.material.name ?? '';
    let map;
    if (/center felt|playing felt/i.test(materialName)) map = art.felt;
    else if (/chair cushion|chair leather|chair seat cushion|bucket chair leather/i.test(materialName)) map = art.velvet;
    else if (/wooden table apron/i.test(materialName)) map = art.crest;
    else if (/Cabinet FrontFace|Cabinet LowerPanel|Rear HatchPanel/.test(name)) map = art.fascia;
    if (!map) return;
    if (map === art.felt) {
      // Extruded tops use world-sized UVs; project the cloth without changing the mesh shape.
      part.geometry = part.geometry.clone();
      part.geometry.computeBoundingBox();
      const bounds = part.geometry.boundingBox, points = part.geometry.attributes.position;
      const depth = Math.max(bounds.max.z - bounds.min.z, .001);
      const uv = new Float32Array(points.count * 2);
      for (let i = 0; i < points.count; i++) {
        uv[i * 2] = (points.getX(i) - bounds.min.x) / depth;
        uv[i * 2 + 1] = (points.getZ(i) - bounds.min.z) / depth;
      }
      part.geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      map.wrapS = map.wrapT = THREE.RepeatWrapping;
    }
    part.material = part.material.clone();
    part.material.map = map;
    if (map === art.felt) { part.material.bumpMap = map; part.material.bumpScale = .008; }
    if (map !== art.felt) part.material.color.set('#ffffff');
    part.material.roughness = map === art.felt || map === art.velvet ? .86 : .46;
    part.material.metalness = map === art.felt || map === art.velvet ? 0 : .15;
    part.material.needsUpdate = true;
    part.userData.generatedCasinoArt = true;
    count++;
  });
  return count;
}

export async function buildCasinoAssetStudy(id) {
  const spec = CASINO_ASSET_STUDIES[id];
  if (!spec) throw new Error(`Unknown casino asset: ${id}`);
  const { scene: model } = await new GLTFLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}models/${spec.file}.glb`);
  if (id === 'roulette') await decorateRoulettePreview(model);
  else {
    const entries = [['felt', 'casino-jacquard-v1.webp'], ['velvet', 'chair-velvet-v1.webp'], ['crest', 'chair-crest-v1.webp'], ['fascia', 'terminal-filigree-v1.webp']];
    const art = Object.fromEntries(await Promise.all(entries.map(async ([key, file]) => {
      const texture = await new THREE.TextureLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}textures/casino/runtime/${file}`);
      texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 4;
      return [key, texture];
    })));
    applyCasinoAssetArt(model, art);
  }
  model.scale.setScalar(spec.scale);
  model.name = `casino-asset-study-${id}`;
  model.userData.visualOnly = true;
  model.traverse((part) => { if (part.isMesh) { part.castShadow = true; part.receiveShadow = true; } });
  const bounds = new THREE.Box3().setFromObject(model);
  return { model, collider: { x0: bounds.min.x, x1: bounds.max.x, z0: bounds.min.z, z1: bounds.max.z } };
}
