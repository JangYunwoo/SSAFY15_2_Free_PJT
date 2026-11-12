import * as THREE from 'three';
import { Avatar, normalizeLook, charTexturesSettled } from './character.js';
import { renderOffWorld } from './toon.js';

// 프로필 얼굴: 실제 3D 캐릭터를 정면에서 찍은 동그란 얼굴 그림 (data URL) · 이름 옆 · 이어하기 카드 · 주민 목록
//  머리(머리카락 · 모자 · 소품까지)를 가운데 두고 어깨가 살짝 보이게 · 같은 생김새는 한 번만 찍음
//  그림 PNG(얼굴 꾸밈 · 그린 머리)는 늦게 오니 받은 뒤 한 번 더 찍음 · WebGL 이 없으면 null (부르는 쪽이 2D 그림으로)
const SIZE = 192, MAX = 48;
const cache = new Map();
let stage = null;

function setup() {
  if (stage !== null) return stage;
  try {
    const canvas = document.createElement('canvas');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1); renderer.setSize(SIZE, SIZE, false); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    // 게임 낮 조명과 같은 색 (itemIcons.js 와 같음) · 얼굴이 어둡지 않게 앞에서 비춤
    scene.add(new THREE.HemisphereLight('#ffffff', '#6aa84a', 1.8), new THREE.AmbientLight('#ffffff', 0.1));
    const sun = new THREE.DirectionalLight('#fff1d6', 2.2); sun.position.set(2, 5, 6); scene.add(sun);
    stage = { renderer, scene, camera: new THREE.PerspectiveCamera(22, 1, 0.01, 50) };
  } catch {
    stage = false; // WebGL 이 없는 환경 (테스트 · 오래된 기기)
  }
  return stage;
}

function shoot(look) {
  const s = setup();
  if (!s) return null;
  const { renderer, scene, camera } = s;
  const av = new Avatar(look, { height: 1.7 });
  av.animate(0.016, 0, {});
  for (const mesh of av.meshes) mesh.layers.set(0);
  av.root.traverse((o) => { if (o.isMesh && !av.meshes.includes(o)) o.visible = false; }); // 발밑 그림자
  scene.add(av.root); av.root.updateMatrixWorld(true);
  // 머리통(사람은 얼굴 그림을 입힌 구 · 동물은 머리 구)에 맞춤 · 늘어진 머리카락 · 높은 모자는 조금 잘려도 얼굴이 크게
  const head = av.joints.head, skull = av.face || av.meshes.find((m) => m.parent === head);
  const box = new THREE.Box3().setFromObject(skull);
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  // 머리 둘레 + 여유 (위로 조금 올려 머리카락 · 모자가 들어오고 어깨가 동그라미 아래쪽에 걸리게)
  const r = Math.max(size.x, size.y) * 0.8, dist = r / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  c.y += r * 0.06;
  camera.position.set(c.x, c.y + r * 0.1, c.z + dist); camera.lookAt(c);
  camera.near = dist / 20; camera.far = dist * 4; camera.updateProjectionMatrix();
  // 섬 · 건물 안 효과(거리 숨김 · 가림 뚫기 체크무늬 · 휘는 지평선)는 끄고 찍음 · 원점에 놓인 아바타가 잘려 찍히던 문제
  renderOffWorld(renderer, scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(av.root);
  return url;
}

/** 생김새 → { url: 지금 찍은 그림 (WebGL 없으면 null), ready: 늦게 오는 그림까지 입혀 다시 찍은 그림 } */
export function avatarFace(lookIn) {
  const look = normalizeLook(lookIn);
  const key = JSON.stringify(look);
  let hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; } // 최근에 쓴 것을 뒤로 (오래 안 쓴 것부터 버림)
  const url = shoot(look);
  hit = { url, ready: url ? charTexturesSettled().then(() => (hit.url = shoot(look) || url)) : Promise.resolve(null) };
  cache.set(key, hit);
  if (cache.size > MAX) cache.delete(cache.keys().next().value);
  return hit;
}

// 🎬 피날레 주인공 (1101 #22): 온몸을 정면에서 만세 자세로 찍은 그림 (data URL) · 같은 생김새는 한 번만
const BODY_W = 192, BODY_H = 288;
const bodyCache = new Map();

function shootBody(look) {
  const s = setup();
  if (!s) return null;
  const { renderer, scene, camera } = s;
  const av = new Avatar(look, { height: 1.7 });
  for (let i = 0; i < 8; i += 1) av.animate(0.2, 0, { armsUp: true }); // 만세 자세까지 (animate 는 조금씩 다가감)
  for (const mesh of av.meshes) mesh.layers.set(0);
  av.root.traverse((o) => { if (o.isMesh && !av.meshes.includes(o)) o.visible = false; }); // 발밑 그림자
  scene.add(av.root); av.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const m of av.meshes) if (m.visible) box.expandByObject(m);
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const aspect = BODY_W / BODY_H;
  const half = Math.max(size.y / 2, size.x / 2 / aspect) * 1.08;
  const dist = half / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  renderer.setSize(BODY_W, BODY_H, false);
  camera.aspect = aspect; camera.position.set(c.x, c.y, c.z + dist); camera.lookAt(c);
  camera.near = dist / 20; camera.far = dist * 4; camera.updateProjectionMatrix();
  // 섬 · 건물 안 효과(거리 숨김 · 가림 뚫기 체크무늬 · 휘는 지평선)는 끄고 찍음 · 원점에 놓인 아바타가 잘려 찍히던 문제
  renderOffWorld(renderer, scene, camera);
  const url = renderer.domElement.toDataURL('image/png');
  scene.remove(av.root);
  // 얼굴 찍기가 쓰는 정사각 무대로 되돌림
  renderer.setSize(SIZE, SIZE, false); camera.aspect = 1; camera.updateProjectionMatrix();
  return url;
}

/** 생김새 → { url: 지금 찍은 온몸 그림 (WebGL 없으면 null), ready: 늦게 오는 그림까지 입혀 다시 찍은 그림 } */
export function avatarBodyShot(lookIn) {
  const look = normalizeLook(lookIn);
  const key = JSON.stringify(look);
  let hit = bodyCache.get(key);
  if (hit) return hit;
  const url = shootBody(look);
  hit = { url, ready: url ? charTexturesSettled().then(() => (hit.url = shootBody(look) || url)) : Promise.resolve(null) };
  bodyCache.set(key, hit);
  if (bodyCache.size > 4) bodyCache.delete(bodyCache.keys().next().value);
  return hit;
}
