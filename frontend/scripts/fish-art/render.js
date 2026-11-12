// 도감 그림 찍기 (브라우저 쪽) — 게임과 같은 3D 모델(buildCaughtFish)을 투명 배경으로 찍어 webp 로 돌려준다.
//  옆모습: 정확히 옆에서 (직교 카메라, 머리 = 오른쪽) → frontend/public/fish/<code>.webp
//  앞모습: 앞에서 비스듬히 본 입체 (원근 카메라, 몸 옆 모양이 보이게) → frontend/public/fish/front/<code>.webp
//  카메라 · 빛 값은 fishArtCamera.js 에 있다 (테스트가 같은 값을 검사).
import * as THREE from 'three';
import { buildCaughtFish } from '../../src/game/caughtFishMesh.js';
import { prepareFishArt } from '../../src/fishdex/fishArtPresentation.js';
import { FISH_ART_SIZE, fishArtCamera } from '../../src/fishdex/fishArtCamera.js';

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(0x000000, 0);
document.body.appendChild(renderer.domElement);

function scene() {
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight('#fff6e6', '#8a7a6a', 1.6));
  const key = new THREE.DirectionalLight('#ffffff', 2.2);
  key.position.set(1.2, 2.4, 2.2);
  sc.add(key);
  const rim = new THREE.DirectionalLight('#dfeaff', 0.7);
  rim.position.set(-2, 0.5, -1.5);
  sc.add(rim);
  return sc;
}

// 투명 여백을 잘라 내고 긴 변을 맞춘 webp
function crop(canvas, outW, outH, pad) {
  const w = canvas.width, h = canvas.height;
  const tmp = document.createElement('canvas');
  tmp.width = w; tmp.height = h;
  const ctx = tmp.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  const px = ctx.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) throw new Error('빈 그림');
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const out = document.createElement('canvas');
  let k;
  if (outH) { k = Math.min((outW - pad * 2) / bw, (outH - pad * 2) / bh); out.width = outW; out.height = outH; }
  else { k = (outW - pad * 2) / bw; out.width = outW; out.height = Math.round(bh * k + pad * 2); }
  const o = out.getContext('2d');
  o.imageSmoothingQuality = 'high';
  const dw = bw * k, dh = bh * k;
  o.drawImage(tmp, x0, y0, bw, bh, (out.width - dw) / 2, (out.height - dh) / 2, dw, dh);
  return out.toDataURL('image/webp', 0.86);
}

/** species: 카탈로그 한 줄 (code · shape · color …), view: 'side' | 'front' → data:image/webp */
window.renderFish = (species, view = 'side') => {
  const pivot = buildCaughtFish({ ...species, speciesCode: species.code, lengthCm: 40 }, { natural: false });
  const fish = pivot.userData.inner;
  fish.removeFromParent();
  fish.rotation.set(0, 0, 0);
  fish.position.set(0, 0, 0);
  fish.scale.setScalar(1);
  const sp = fish.getObjectByName('sparkle');
  if (sp) sp.removeFromParent();
  if ((species.kind || 'FISH') === 'FISH') prepareFishArt(fish);
  const sc = scene();
  sc.add(fish);
  const box = new THREE.Box3().setFromObject(fish);
  const { camera, width, height } = fishArtCamera(species.shape, view, box);
  renderer.setSize(width, height, false);
  renderer.render(sc, camera);
  const size = FISH_ART_SIZE[view];
  const url = crop(renderer.domElement, size.width, size.height, size.pad);
  fish.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
  return url;
};
window.fishArtReady = true;
