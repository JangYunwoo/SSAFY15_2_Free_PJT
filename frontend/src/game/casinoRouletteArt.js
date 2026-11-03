import * as THREE from 'three';

export const ROULETTE_ART = Object.freeze(['roulette-cabinet-v1.webp', 'chair-crest-v1.webp', 'chip-face-v1.webp']);

export async function decorateRoulettePreview(model) {
  const maps = await Promise.all(ROULETTE_ART.map(async (file) => {
    const texture = await new THREE.TextureLoader().loadAsync(`${import.meta.env?.BASE_URL ?? '/'}textures/casino/runtime/${file}`);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  }));
  const materials = maps.map((map) => new THREE.MeshStandardMaterial({ map, metalness: .15, roughness: .48 }));
  const decor = new THREE.Group(); decor.name = 'casino-generated-roulette-art';
  function panel(w, h, material, x, y, z, turn = 0) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    mesh.position.set(x, y, z); mesh.rotation.y = turn;
    decor.add(mesh);
  }
  panel(1.4, .61, materials[0], 0, .61, .344);
  panel(1.4, .61, materials[0], 0, .61, -.327, Math.PI);
  for (const side of [-1, 1]) panel(.54, .58, materials[1], side * .879, .61, 0, side * Math.PI / 2);
  const medallion = new THREE.Mesh(new THREE.CircleGeometry(.12, 64), materials[2]);
  medallion.position.set(0, 1.94, .251);
  decor.add(medallion);
  model.traverse((part) => {
    // GLTFLoader sanitizes spaces in node names. Only the old duplicate title is hidden.
    if (part.name.replaceAll('_', ' ') === 'Cabinet title') part.visible = false;
  });
  model.add(decor);
  return decor;
}
