import * as THREE from 'three';
import { rbox, stylize, toonMat } from './toon.js';

export function createFarmScarecrow() {
  const root = new THREE.Group(); root.name = 'farm-scarecrow';
  const add = (name, size, color, position) => {
    const geometry = rbox(...size).clone(); geometry.userData.shared = false;
    const mesh = new THREE.Mesh(geometry, stylize(toonMat(color).clone()));
    mesh.name = name; mesh.position.set(...position); mesh.castShadow = mesh.receiveShadow = true; root.add(mesh);
  };
  add('post', [.12,2.2,.12], '#8a5a32', [0,1.1,0]);
  add('arms', [1.6,.12,.12], '#8a5a32', [0,1.7,0]);
  add('body', [.7,.8,.4], '#d9534f', [0,1.5,0]);
  add('head', [.5,.5,.5], '#f2d48a', [0,2.25,0]);
  add('hat', [.9,.12,.9], '#e0b84f', [0,2.55,0]);
  return root;
}
