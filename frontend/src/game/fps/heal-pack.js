import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// A self-contained model. Its caller owns and disposes each mesh geometry and material.
export function createHealPack() {
  const root = new THREE.Group(); root.name = 'heal-pack';
  const ivory = new THREE.MeshStandardMaterial({ color: '#f4e9d9', roughness: .72 });
  const mint = new THREE.MeshStandardMaterial({ color: '#8dd9b4', roughness: .65 });
  const teal = new THREE.MeshStandardMaterial({ color: '#176963', roughness: .68 });
  const cross = new THREE.MeshStandardMaterial({ color: '#73f4b4', emissive: '#218d70', emissiveIntensity: .22, roughness: .65 });
  const piece = (name, size, pos, mat, radius = .025) => {
    const mesh = new THREE.Mesh(new RoundedBoxGeometry(...size, 3, radius), mat);
    mesh.name = name; mesh.position.set(...pos); mesh.castShadow = true; mesh.receiveShadow = true; root.add(mesh);
  };
  piece('case', [.54,.34,.25], [0,.19,0], ivory, .07);
  piece('base', [.55,.09,.26], [0,.055,0], teal, .035);
  for (const x of [-.23,.23]) piece('corner', [.10,.18,.255], [x,.27,0], mint, .045);
  piece('badge', [.22,.21,.018], [0,.205,.13], teal, .04);
  piece('cross-horizontal', [.15,.052,.02], [0,.205,.145], cross, .012);
  piece('cross-vertical', [.052,.15,.02], [0,.205,.146], cross, .012);
  for (const x of [-.18,.18]) {
    piece('latch', [.06,.09,.022], [x,.205,.137], teal, .014);
    piece('latch-tab', [.039,.044,.024], [x,.185,.15], mint, .009);
    piece('handle-post', [.055,.105,.055], [x*.75,.405,0], mint, .023);
  }
  piece('handle', [.32,.055,.055], [0,.455,0], mint, .025);
  return root;
}
