import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { decorateRoulettePreview } from './casinoRouletteArt.js';

export const ROULETTE_PREVIEW = Object.freeze({ x: -10, z: -11.3, scale: 2.1 });
export const BETTING_STATIONS = Object.freeze(Array.from({ length: 9 }, (_, i) => Object.freeze({
  id: i + 1, x: -14 + (i % 3) * 4, z: -6.6 + Math.floor(i / 3) * 3.8,
})));
export const STATION_ART = Object.freeze(['terminal-filigree-v1.webp', 'chair-velvet-v1.webp', 'chair-crest-v1.webp']);

// Shared furniture geometry for the live casino and its design preview.
export async function buildRoulettePreview(scene) {
  const [fascia, fabric, crest] = await Promise.all(STATION_ART.map(async (file) => {
    const texture = await new THREE.TextureLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}textures/casino/runtime/${file}`);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  }));
  const root = new THREE.Group();
  root.name = 'casino-roulette-preview';
  root.userData.visualOnly = true;
  const gold = new THREE.MeshStandardMaterial({ color: '#d2ab59', metalness: .7, roughness: .29 });
  const dark = new THREE.MeshStandardMaterial({ color: '#231e25', metalness: .35, roughness: .3 });
  const wine = new THREE.MeshStandardMaterial({ color: '#611c32', roughness: .55 });
  const velvet = new THREE.MeshStandardMaterial({ color: '#781f35', roughness: .85 });
  const ivory = new THREE.MeshStandardMaterial({ color: '#e8d9b0', roughness: .5 });
  const glass = new THREE.MeshStandardMaterial({ color: '#091d20', emissive: '#173c36', emissiveIntensity: .35, roughness: .2 });
  const engraved = new THREE.MeshStandardMaterial({ map: fascia, roughness: .49, metalness: .18 });
  const upholstered = new THREE.MeshStandardMaterial({ map: fabric, roughness: .92 });
  const carved = new THREE.MeshStandardMaterial({ map: crest, roughness: .5, metalness: .15 });
  const colliders = [];
  function mesh(parent, geometry, material, x, y, z) {
    const part = new THREE.Mesh(geometry, material);
    part.position.set(x, y, z); part.castShadow = true; part.receiveShadow = true;
    parent.add(part); return part;
  }
  function box(parent, w, h, d, material, x, y, z, radius = .04) {
    return mesh(parent, new RoundedBoxGeometry(w, h, d, 3, radius), material, x, y, z);
  }
  function cylinder(parent, top, bottom, height, material, x, y, z) {
    return mesh(parent, new THREE.CylinderGeometry(top, bottom, height, 24), material, x, y, z);
  }
  function panel(parent, w, h, material, x, y, z, turn = 0) {
    const part = mesh(parent, new THREE.PlaneGeometry(w, h), material, x, y, z);
    part.rotation.y = turn;
    part.name = 'casino-generated-station-panel';
    return part;
  }
  for (const station of BETTING_STATIONS) {
    const group = new THREE.Group(); group.position.set(station.x, 0, station.z);
    group.name = 'casino-betting-terminal'; group.userData.stationId = station.id;
    root.add(group);
    cylinder(group, .45, .56, .12, dark, 0, .06, 0);
    cylinder(group, .44, .5, .04, gold, 0, .13, 0);
    box(group, .34, .85, .31, gold, 0, .56, 0);
    box(group, .22, .76, .325, wine, 0, .57, 0);
    box(group, 1.16, 1.52, .59, gold, 0, 1.64, 0, .17);
    box(group, 1.06, 1.42, .6, wine, 0, 1.64, .015, .15);
    box(group, .88, 1.17, .035, dark, 0, 1.64, .326, .08);
    panel(group, .98, 1.28, engraved, 0, 1.64, .347);
    panel(group, .94, 1.23, engraved, 0, 1.64, -.303, Math.PI);
    for (const side of [-1, 1]) {
      panel(group, .4, 1.1, engraved, side * .581, 1.64, .015, side * Math.PI / 2);
      for (const z of [-.13, .14]) cylinder(group, .018, .018, .66, gold, side * .165, .56, z);
    }
    box(group, .81, .61, .038, gold, 0, 1.87, .35);
    box(group, .75, .55, .04, glass, 0, 1.87, .374);
    // Nine small lamps identify the station without suggesting an active wager.
    for (let lamp = 0; lamp < station.id; lamp++) {
      mesh(group, new THREE.SphereGeometry(.022, 8, 6), gold, -.28 + lamp * .07, 2.08, .404);
    }
    for (let chip = 0; chip < 3; chip++) {
      const face = mesh(group, new THREE.TorusGeometry(.072, .012, 6, 24), gold, -.22 + chip * .22, 1.87, .408);
      face.rotation.z = Math.PI / 4;
      box(group, .1, .014, .008, ivory, -.22 + chip * .22, 1.73, .408, .003);
    }
    box(group, .46, .1, .042, gold, -.12, 1.41, .36);
    box(group, .37, .033, .045, dark, -.12, 1.41, .39, .006);
    cylinder(group, .07, .07, .025, gold, .3, 1.4, .39).rotation.x = Math.PI / 2;
    box(group, .62, .15, .08, gold, 0, 1.17, .37);
    box(group, .53, .09, .085, dark, 0, 1.18, .4);
    box(group, .98, .07, .48, gold, 0, 1.02, .46);
    box(group, .88, .04, .4, dark, 0, 1.065, .46);

    const chair = new THREE.Group(); chair.position.set(station.x, 0, station.z + 1.45);
    chair.name = 'casino-betting-chair'; chair.userData.stationId = station.id; root.add(chair);
    cylinder(chair, .44, .51, .09, dark, 0, .045, 0);
    cylinder(chair, .42, .46, .035, gold, 0, .105, 0);
    cylinder(chair, .11, .15, .47, gold, 0, .35, 0);
    box(chair, 1.04, .14, 1.02, gold, 0, .61, 0, .11);
    box(chair, 1, .2, .96, velvet, 0, .76, 0, .13);
    box(chair, 1.07, .9, .2, gold, 0, 1.12, .45, .12);
    box(chair, .96, .78, .23, velvet, 0, 1.13, .43, .12);
    panel(chair, .84, .66, upholstered, 0, 1.13, .309, Math.PI);
    panel(chair, .88, .7, carved, 0, 1.12, .557);
    const seat = panel(chair, .84, .8, upholstered, 0, .864, -.01);
    seat.rotation.x = -Math.PI / 2;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        mesh(chair, new THREE.SphereGeometry(.016, 8, 6), gold, side * .453, 1.12, .571 - i * .1);
      }
    }
    for (const side of [-1, 1]) {
      box(chair, .07, .36, .07, gold, side * .49, .95, -.2);
      box(chair, .15, .12, .75, velvet, side * .49, 1.12, .03, .05);
    }
    for (const x of [-.24, 0, .24]) for (const y of [1.02, 1.25]) {
      mesh(chair, new THREE.SphereGeometry(.025, 8, 6), gold, x, y, .307);
    }
    colliders.push({ x0: station.x - .62, x1: station.x + .62, z0: station.z - .34, z1: station.z + .73 });
    colliders.push({ x0: station.x - .58, x1: station.x + .58, z0: station.z + .9, z1: station.z + 2.02 });
  }
  const { scene: wheel } = await new GLTFLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}models/crimson_roulette.glb`);
  await decorateRoulettePreview(wheel);
  wheel.name = 'casino-preview-original-roulette';
  wheel.position.set(ROULETTE_PREVIEW.x, 0, ROULETTE_PREVIEW.z);
  wheel.scale.setScalar(ROULETTE_PREVIEW.scale);
  wheel.traverse((part) => { if (part.isMesh) { part.castShadow = true; part.receiveShadow = true; } });
  root.add(wheel);
  colliders.push({ x0: -12.1, x1: -7.9, z0: -12.2, z1: -10.4 });
  scene.add(root);
  return { root, colliders };
}
