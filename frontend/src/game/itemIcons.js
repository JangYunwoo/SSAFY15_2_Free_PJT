import * as THREE from 'three';
import { Avatar, defaultLook, teePrintMat, garmentPngReady } from './character.js';
import { CUSTOM_ITEMS, iconBase, wearPatch } from '../data/customization.js';
import { ITEMS } from '../data/catalog.js';
import { makeFurniture } from './furniture.js';

// 꾸미기 상점 · 옷장 아이템 아이콘: 실제 3D 모델에서 그 아이템 부위 메시만 찍은 그림 (data URL)
//  기본 주민(사람 · 짧은 머리)에게 입혀 Avatar 가 그 부위로 표시한 메시(userData.part)만 남기고 정면에서 살짝 돌려 찍음
//  가구는 가구 모형(makeFurniture)을 비스듬히 위에서 찍음
//  WebGL 하나를 모든 아이콘이 같이 쓰고, 한 번 찍은 그림은 다시 쓰고, 못 찍으면 null (부르는 쪽이 이모지로)
const SIZE = 160;
const FLAT_HATS = new Set(['boater', 'straw']);
const SHOULDER_BAGS = new Set(['shoulderbag', 'dotshoulder']);
const cache = new Map();
let stage = null;

function setup() {
  if (stage !== null) return stage;
  try {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1); renderer.setSize(SIZE, SIZE, false); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    // 게임 낮 조명과 같은 색 (world.js buildLights)
    scene.add(new THREE.HemisphereLight('#ffffff', '#6aa84a', 1.8), new THREE.AmbientLight('#ffffff', 0.1));
    const sun = new THREE.DirectionalLight('#fff1d6', 2.2); sun.position.set(3, 6, 5); scene.add(sun);
    stage = { renderer, scene, camera: new THREE.PerspectiveCamera(24, 1, 0.01, 50) };
  } catch {
    stage = false; // WebGL 이 없는 환경 (테스트 · 오래된 기기)
  }
  return stage;
}

// 아이템 부위 → 그 부위 메시만 보이는 Avatar (멜빵 · 원피스처럼 한벌옷은 다리 옷까지)
function wearing(item) {
  const look = { ...defaultLook(), shirt: '#ffffff', ...iconBase(item), ...wearPatch(item.slot, item.id) };
  const av = new Avatar(look, { height: 1.7 });
  av.animate(0.016, 0, {});
  let shown = 0;
  // 헤어는 머리째로 (머리카락만 찍으면 속이 빈 껍질이라) · 그 밖에는 그 부위 메시만
  const head = item.slot === 'hairItem' || item.slot === 'faceDeco' ? av.joints.head : null, onHead = (m) => { for (let o = m.parent; o; o = o.parent) if (o === head) return true; return false; };
  for (const m of av.meshes) { m.layers.set(0); m.visible = head ? onHead(m) : m.userData.part === item.slot; shown += m.visible; }
  av.root.traverse((o) => { if (o.isMesh && !av.meshes.includes(o)) o.visible = false; }); // 발밑 그림자
  return shown ? av : null;
}

// 가구: 집에 놓은 모습처럼 앞쪽 비스듬히 위에서 (러그 · 방석처럼 납작한 것도 보이게)
function furnitureShot(s, item) {
  const { renderer, scene, camera } = s;
  const model = makeFurniture(item);
  model.rotation.y = 0.5;
  scene.add(model); model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const r = Math.max(size.x, size.y, size.z) * 0.6, dist = r / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  camera.position.set(c.x, c.y + dist * Math.sin(0.5), c.z + dist * Math.cos(0.5)); camera.lookAt(c);
  camera.near = dist / 20; camera.far = dist * 4; camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  scene.remove(model);
  return renderer.domElement.toDataURL('image/png');
}

export function itemIcon(id) {
  if (cache.has(id)) return cache.get(id);
  const item = CUSTOM_ITEMS[id];
  let url = null;
  const s = item && setup();
  if (s && item.slot === 'furniture') url = ITEMS[id] ? furnitureShot(s, ITEMS[id]) : null;
  else if (s) {
    const av = wearing(item);
    if (av) {
      const { renderer, scene, camera } = s;
      // 귀걸이는 옆에서 (양쪽이 겹쳐 크게) · 숄더백은 멘 쪽(입은 사람 왼쪽) 옆에서 (가방 앞면 · 어깨끈이 보이게) · 백팩은 뒤에서 비스듬히
      av.root.rotation.y = item.style === 'hoops' ? 1.25 : SHOULDER_BAGS.has(item.style) ? -1.25 : item.style === 'backpack' && item.slot === 'bag' ? Math.PI - 0.45 : item.slot === 'faceAcc' ? 0.5 : item.slot === 'hairItem' ? 0.45 : item.slot === 'faceDeco' ? 0.2 : 0.35;
      scene.add(av.root); av.root.updateMatrixWorld(true);
      const box = new THREE.Box3();
      for (const m of av.meshes) if (m.visible) box.expandByObject(m);
      const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
      const r = Math.max(size.x, size.y) * 0.62, dist = r / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      if (FLAT_HATS.has(item.style)) camera.position.set(c.x, c.y + dist * Math.sin(0.6), c.z + dist * Math.cos(0.6)); // 챙 넓고 납작한 모자는 비스듬히 위에서 (옆에서 보면 선처럼 얇음)
      else camera.position.set(c.x, c.y + r * 0.25, c.z + dist); camera.lookAt(c); camera.near = dist / 20; camera.far = dist * 4; camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      url = renderer.domElement.toDataURL('image/png');
      scene.remove(av.root);
    }
  }
  cache.set(id, url);
  return url;
}

// 아이콘을 찍기 전에 기다릴 것: 글자 티셔츠는 글자 그림(teePrintMat) · 그림 PNG 옷은 그 PNG 가 준비된 뒤에 찍어야 그림까지 나옴
export function itemIconReady(id) {
  const it = CUSTOM_ITEMS[id];
  if (typeof document === 'undefined') return Promise.resolve();
  if (it?.style === 'texttee') return teePrintMat(it.print).then(() => {});
  return it?.png ? garmentPngReady(it.png).then(() => {}) : Promise.resolve(); // 그림 PNG 입힌 옷은 그림까지
}
