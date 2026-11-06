import * as THREE from 'three';
import { loadWeaponPreview, releaseWeaponPreview } from '../minigames/battleWeaponPreview.js';
import { createCoverKit } from './battle-field-view.js';

const previews = new Map();
let renderer;
let releaseTimer;

function renderPreview(model) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(360, 240, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  clearTimeout(releaseTimer);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8b7357, 2));
  const light = new THREE.DirectionalLight(0xffffff, 2);
  light.position.set(4, 5, 3);
  scene.add(light, model);
  model.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  model.traverseVisible(part => {
    if (!part.isMesh) return;
    part.geometry.computeBoundingBox();
    bounds.union(part.geometry.boundingBox.clone().applyMatrix4(part.matrixWorld));
  });
  const center = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, .1);
  const height = radius * 2.4;
  const camera = new THREE.OrthographicCamera(-height * .75, height * .75, height / 2, -height / 2, .01, radius * 20);
  camera.position.copy(center).add(new THREE.Vector3(1.25, .55, 1.55).normalize().multiplyScalar(radius * 4));
  camera.lookAt(center);
  renderer.render(scene, camera);
  const canvas = document.createElement('canvas');
  canvas.width = 360; canvas.height = 240;
  const context = canvas.getContext('2d');
  context.drawImage(renderer.domElement, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
  let left = canvas.width, top = canvas.height, right = -1, bottom = -1;
  for (let y = 0; y < canvas.height; y++) for (let x = 0; x < canvas.width; x++) {
    if (pixels[(y * canvas.width + x) * 4 + 3] <= 8) continue;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  if (right >= left) {
    const width = right - left + 1, height = bottom - top + 1;
    const scale = Math.min(canvas.width * .85 / width, canvas.height * .85 / height);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(renderer.domElement, left, top, width, height,
      (canvas.width - width * scale) / 2, (canvas.height - height * scale) / 2, width * scale, height * scale);
  }
  const result = canvas.toDataURL('image/png');
  releaseTimer = setTimeout(() => {
    renderer?.dispose();
    renderer?.forceContextLoss();
    renderer = undefined;
  }, 2000);
  return result;
}

export function battleHudPreview(id) {
  if (!previews.has(id)) {
    const promise = (id === 'cover-kit' ? Promise.resolve(createCoverKit()) : loadWeaponPreview(id))
      .then(model => {
        try { return renderPreview(model); }
        finally { releaseWeaponPreview(model); }
      }).catch(() => null);
    previews.set(id, promise);
  }
  return previews.get(id);
}
