import * as THREE from 'three';
import { CasinoInterior, CASINO_POKER_COLLIDERS, CASINO_BLACKJACK_COLLIDERS, CASINO_SLOT_COLLIDERS, CASINO_ROULETTE_COLLIDER } from '../game/casinoInterior.js';
import { CASINO_DESIGNS, casinoDesign, DECO_LOUNGE_SHIFT_X } from '../game/casinoDesign.js';
import { npcLook } from '../game/character.js';
import { U } from '../game/toon.js';
import { buildRoulettePreview } from './casinoRoulettePreview.js';
import { CASINO_ASSET_STUDIES, buildCasinoAssetStudy } from './casinoAssetStudy.js';
import { createRouletteMotionPreview } from './rouletteMotionPreview.js';
import { buildCasinoFloorLayout } from './casinoFloorLayout.js';

const query = new URLSearchParams(location.search);
const selected = casinoDesign(query.get('design'));
const id = selected?.id ?? 'original';
const assetStudy = id === 'deco' && query.get('shell') === '1' && Object.hasOwn(CASINO_ASSET_STUDIES, query.get('asset')) ? query.get('asset') : null;
const rouletteLayout = id === 'deco' && query.get('shell') === '1' && !assetStudy;
let rouletteMotion = null;
const spinButton = document.querySelector('#roulette-motion');
spinButton.hidden = !(rouletteLayout || assetStudy === 'roulette');
spinButton.addEventListener('click', () => {
  if (!rouletteMotion) return;
  rouletteMotion.start(performance.now()); spinButton.disabled = true;
  document.querySelector('#status').textContent = '3D 회전 시연 · 실제 추첨·베팅·서버 동기화 미연결';
});
const assetPicker = document.querySelector('#asset-study');
assetPicker.value = assetStudy ?? '';
assetPicker.addEventListener('change', () => {
  const url = new URL(location.href); url.searchParams.set('design', 'deco'); url.searchParams.set('shell', '1');
  if (assetPicker.value) url.searchParams.set('asset', assetPicker.value); else url.searchParams.delete('asset');
  location.href = url.href;
});
document.querySelector('[data-view="asset"]').hidden = !assetStudy;
document.querySelector('[data-view="roulette"]').hidden = !rouletteLayout;
document.querySelector('[data-view="station"]').hidden = !rouletteLayout;
document.querySelector('[data-view="floor"]').hidden = !rouletteLayout;
const nav = document.querySelector('#designs');
for (const [index, design] of [{ id: 'original', name: '기존 실내' }, ...CASINO_DESIGNS].entries()) {
  const a = document.createElement('a');
  a.href = `?design=${design.id}${query.get('shell') === '1' ? '&shell=1' : ''}`;
  a.textContent = `${index ? `${String.fromCharCode(64 + index)}. ` : ''}${design.name}`;
  if (id === design.id) a.setAttribute('aria-current', 'page');
  nav.append(a);
}
document.querySelector('#edition').textContent = selected ? `DESIGN ${'ABC'[CASINO_DESIGNS.indexOf(selected)]} / 03` : 'BEFORE / ORIGINAL';
document.querySelector('#title').textContent = selected?.name ?? '기존 크림슨 카지노';
document.querySelector('#description').textContent = selected?.subtitle ?? '같은 에셋과 카메라로 비교하는 현재 실내';
document.querySelector('#game-link').href = selected ? `/?casinoDesign=${id}` : '/';

const canvas = document.querySelector('canvas');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
U.uCurve.value = 0; U.stR.value = 1;
const room = new CasinoInterior({ design: id, look: npcLook({ shirt: '#e5c38a', pants: '#322d3c', hair: '#3b2730' }) });
const initialObjects = new Set(room.scene.children);
const keys = new Set();
const overviewTarget = new THREE.Vector3(0, 0, -1.5);
const overviewDirection = new THREE.Vector3(0, 30, 32.5).normalize();
const overviewUp = new THREE.Vector3(0, overviewDirection.z, -overviewDirection.y);
const overviewPosition = new THREE.Vector3();
let view = 'overview', nearest = null, dragging = false, lastX = 0, lastY = 0;
room.view.start(); room.view.overview = true;

function selectView(next) {
  view = next;
  keys.clear();
  if (next === 'walk') {
    room.player.position.set(-3.7, 0, 11.8);
    room.view.start();
  } else room.view.overview = true;
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === next)));
}
document.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => selectView(b.dataset.view)));
window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLButtonElement || event.target instanceof HTMLAnchorElement) {
    if (['Space', 'Enter'].includes(event.code)) return;
  }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) event.preventDefault();
  keys.add(event.code);
  if (event.repeat) return;
  if (event.code === 'KeyC') selectView(view === 'overview' ? 'walk' : 'overview');
  if (event.code === 'KeyF') { if (view !== 'walk') selectView('walk'); room.view.setFirstPerson(!room.view.fp); }
  if (event.code === 'KeyE' && nearest) {
    document.querySelector('#status').textContent = `접근 확인 · ${nearest.label}. 실제 기능은 게임에서 이용합니다.`;
  }
});
window.addEventListener('keyup', (event) => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());
canvas.addEventListener('pointerdown', (event) => { dragging = true; lastX = event.clientX; lastY = event.clientY; canvas.setPointerCapture(event.pointerId); });
canvas.addEventListener('pointermove', (event) => {
  if (dragging && view === 'walk') room.view.drag(event.clientX - lastX, event.clientY - lastY);
  lastX = event.clientX; lastY = event.clientY;
});
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointercancel', () => { dragging = false; });
canvas.addEventListener('wheel', (event) => { event.preventDefault(); if (view === 'walk') room.view.wheel(event.deltaY); }, { passive: false });
function resize() {
  const { width, height } = canvas.getBoundingClientRect();
  renderer.setSize(width, height, false); room.resize(width / height);
  const tanY = Math.tan(THREE.MathUtils.degToRad(room.camera.fov / 2));
  const tanX = tanY * room.camera.aspect;
  let distance = 0;
  for (const x of [-22.5, 22.5]) for (const y of [0, 7.3]) for (const z of [-16.5, 16.5]) {
    const corner = new THREE.Vector3(x, y, z).sub(overviewTarget);
    const depth = corner.dot(overviewDirection);
    distance = Math.max(distance, Math.abs(x) / (tanX * 0.92) + depth,
      Math.abs(corner.dot(overviewUp)) / (tanY * 0.92) + depth);
  }
  overviewPosition.copy(overviewDirection).multiplyScalar(distance).add(overviewTarget);
  room.camera.far = Math.max(100, distance + 60);
  room.camera.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);
resize();
let previous = performance.now();
function render(time) {
  if (rouletteMotion) spinButton.disabled = rouletteMotion.update(time);
  const dt = Math.min((time - previous) / 1000, 0.05); previous = time;
  nearest = room.update(dt, time / 1000, keys, view !== 'walk');
  if (view === 'overview') {
    room.camera.position.copy(overviewPosition);
    room.camera.lookAt(overviewTarget);
  } else if (view === 'entrance') {
    room.camera.position.set(-3.7, 2.2, 14.1); room.camera.lookAt(0, 2.8, -13.5);
  } else if (view === 'cashier') {
    room.camera.position.set(0, 3.4, -4.9); room.camera.lookAt(0, 2.6, -14.8);
  } else if (view === 'lounge') {
    const shift = id === 'deco' ? DECO_LOUNGE_SHIFT_X : 0;
    room.camera.position.set(-9.5 + shift, 6.5, 13.3); room.camera.lookAt(-16.1 + shift, 0.7, 7.8);
  } else if (view === 'roulette') {
    room.camera.position.set(-1.2, 12.8, 12.6); room.camera.lookAt(-10, 1, -4.1);
  } else if (view === 'station') {
    room.camera.position.set(-3.6, 3.3, 4.3); room.camera.lookAt(-6, 1.15, 1.5);
  } else if (view === 'asset') {
    room.camera.position.set(8, 8, 12); room.camera.lookAt(0, 1.6, 0);
  } else if (view === 'floor') {
    room.camera.position.set(19, 14, 16); room.camera.lookAt(11, 0, -2);
  }
  if (['entrance', 'cashier', 'lounge', 'roulette', 'station', 'asset', 'floor'].includes(view)) room.view.see(dt, room.camera.position, room.player.position, false, true);
  if (view !== 'walk') {
    U.stOn.value = 0;
    room.avatar.root.visible = view === 'overview';
  } else room.avatar.root.visible = true;
  const prompt = document.querySelector('#prompt');
  prompt.hidden = !nearest;
  if (nearest) prompt.textContent = `E · ${nearest.label}`;
  renderer.render(room.scene, room.camera);
  requestAnimationFrame(render);
}
requestAnimationFrame(render);
const state = { room, renderer, selectView, get view() { return view; }, ready: false };
window.__casinoPreview = state;
await room.ready;
if (query.get('shell') === '1') {
  for (const object of room.scene.children) if (!initialObjects.has(object)) object.visible = false;
  for (const dealer of room.staff.slice(2)) dealer.root.visible = false;
  const gameColliders = new Set([...CASINO_POKER_COLLIDERS, ...CASINO_BLACKJACK_COLLIDERS, ...CASINO_SLOT_COLLIDERS, CASINO_ROULETTE_COLLIDER]);
  room.colliders = room.colliders.filter((collider) => !gameColliders.has(collider));
  room.spots = room.spots.filter((spot) => ['exit', 'casino-cashier'].includes(spot.kind));
}
if (rouletteLayout) {
  try {
    const installation = await buildRoulettePreview(room.scene);
    room.colliders.push(...installation.colliders);
    rouletteMotion = createRouletteMotionPreview(installation.root);
    const floor = await buildCasinoFloorLayout(room.scene);
    room.colliders.push(...floor.colliders);
  } catch (error) {
    room.assetErrors.push({ asset: 'roulette-preview', error });
  }
}
if (assetStudy) {
  try {
    const study = await buildCasinoAssetStudy(assetStudy);
    room.scene.add(study.model); room.colliders.push(study.collider);
    if (assetStudy === 'roulette') rouletteMotion = createRouletteMotionPreview(study.model);
    document.querySelector('#title').textContent = `${CASINO_ASSET_STUDIES[assetStudy].name} · 에셋 검토`;
    document.querySelector('#description').textContent = '생성 이미지 적용 · 임시 전시 위치 · 기능 미연결';
    selectView('asset');
  } catch (error) { room.assetErrors.push({ asset: assetStudy, error }); }
}
await document.fonts.ready;
const failures = room.assetErrors ?? [];
if (failures.length) {
  document.querySelector('#loading').textContent = `에셋 로딩 실패 · ${failures.map((f) => f.asset ?? f).join(', ')}`;
} else {
  state.ready = true;
  document.querySelector('#loading').hidden = true;
  document.querySelector('#status').textContent = rouletteLayout ? '카지노 전체 배치 · 슬롯·홀덤·블랙잭·수평 룰렛 · 기능 미연결' : query.get('shell') === '1' ? '실내 설계 검토 · 원본 게임 에셋 보존 · 에셋 배치 보류' : '슬롯머신 · 룰렛 · 홀덤 · 블랙잭 원본 모델 유지';
}
