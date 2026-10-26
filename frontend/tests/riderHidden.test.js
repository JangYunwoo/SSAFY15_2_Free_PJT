import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { registerHooks } from 'node:module';

// others.js 의 수상택시 배(watertaxi.js)는 섬 전체(world.js · Vite 전용 import)를 끌고 와서 node 에서 못 읽는다 → 빈 배로 바꿈
const BOAT = `data:text/javascript,import { Group } from '${import.meta.resolve('three')}'; export const makeTaxiBoat = () => new Group();`;
registerHooks({ resolve: (spec, ctx, next) => (spec === './watertaxi.js' && ctx.parentURL?.endsWith('/others.js') ? { url: BOAT, shortCircuit: true } : next(spec, ctx)) });

// 이름표 DOM · 캐릭터 얼굴 캔버스 흉내 — 이름표가 계속 보이는지 확인하려고 style.display 를 남긴다
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
const node = () => ({ className: '', textContent: '', style: {}, isConnected: true, width: 0, height: 0, getContext: () => ctx2d, classList: { toggle() {}, add() {}, remove() {} }, append() {}, appendChild() {}, remove() {} });
globalThis.document ??= { createElement: node };
globalThis.innerWidth ??= 800; globalThis.innerHeight ??= 600;
const { Avatar } = await import('../src/game/character.js');
const { Others } = await import('../src/game/others.js');

const bodyShown = (av) => av.root.children.some((c) => c.visible);
const allShown = (av) => av.root.children.every((c) => c.visible);

test('local: riding hides the whole character body but keeps the root (tags, minimap) visible', () => {
  const av = new Avatar(undefined);
  assert.ok(av.root.children.length > 1 && allShown(av));
  av.setRiderHidden(true);
  assert.equal(bodyShown(av), false, 'body, head, clothes, accessories all hidden');
  assert.equal(av.root.visible, true, 'root (name tag / counts) untouched');
  av.setRiderHidden(false);
  assert.ok(allShown(av), 'shown again right after getting off');
});

test('local: repeated get-on / get-off and duplicate calls never get stuck', () => {
  const av = new Avatar(undefined);
  for (let i = 0; i < 20; i++) {
    av.setRiderHidden(true); av.setRiderHidden(true);
    assert.equal(bodyShown(av), false);
    av.setRiderHidden(false); av.setRiderHidden(false);
    assert.ok(allShown(av));
  }
});

test('local: a part that was already hidden stays hidden after getting off (original look restored)', () => {
  const av = new Avatar(undefined);
  const extra = new THREE.Group(); extra.visible = false; av.root.add(extra);
  av.setRiderHidden(true); av.setRiderHidden(false);
  assert.equal(extra.visible, false);
  assert.ok(av.root.children.filter((c) => c !== extra).every((c) => c.visible));
});

test('local: the per-frame rule follows car.driving through every way of getting off', () => {
  // engine.frame: avatar.setRiderHidden(mode === 'world' && car.driving)
  const av = new Avatar(undefined), sync = (mode, driving) => av.setRiderHidden(mode === 'world' && driving);
  sync('world', true); assert.equal(bodyShown(av), false);
  sync('world', false); assert.ok(allShown(av), 'normal exit / forced exit / vehicle removed');
  sync('world', true); sync('mini', true); assert.ok(allShown(av), 'minigame or other mode');
  sync('world', true); sync('title', false); assert.ok(allShown(av), 'logout');
  // 차를 탄 채로 캐릭터를 다시 만들어도(옷 바꾸기 등) 다음 프레임에 다시 숨김
  const fresh = new Avatar(undefined); fresh.setRiderHidden(true); assert.equal(bodyShown(fresh), false);
});

// ---------- 다른 주민 ----------
function setup() {
  const world = { scene: new THREE.Scene(), groundY: () => 0 };
  const others = new Others(world, null, { where: () => '' });
  others.welcome({ you: 'me', players: [] }, '나');
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  camera.position.set(0, 5, 10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const me = { x: 0, y: 0, z: 0, place: 'world' };
  const pose = (car, a = 'idle', pl = 'world') => ({ id: 'p2', x: 1, y: 0, z: 1, yaw: 0, a, pl, car });
  const step = (p, opts = {}) => {
    others.state([p]);
    // 보간 지연(DELAY) 뒤의 값을 보도록 시간을 넘김
    const now = performance.now; performance.now = () => now.call(performance) + 1000;
    try { others.update(0.016, 0, camera, { show: true, me, ...opts }); } finally { performance.now = now; }
  };
  others.add({ id: 'p2', name: '친구', look: undefined, x: 1, y: 0, z: 1, yaw: 0 });
  return { others, step, pose, r: () => others.list.get('p2') };
}

test('remote: a resident driving a car shows only the car; getting off shows them again', () => {
  const { step, pose, r } = setup();
  step(pose(null));
  assert.ok(allShown(r().av) && r().av.root.visible);
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit'));
  assert.equal(bodyShown(r().av), false, 'rider hidden');
  assert.equal(r().av.root.visible, true, 'root (tag, count, minimap) still visible');
  assert.equal(r().car.root.visible, true, 'car shown');
  assert.notEqual(r().tag.el.style.display, 'none', 'name tag kept');
  step(pose({ x: 1, z: 1, h: 0, d: false }));   // 내려서 차는 세워 둠
  assert.ok(allShown(r().av));
  assert.equal(r().car.root.visible, true, 'parked car still shown');
});

test('remote: repeated rides, vehicle change, car removal and forced exit never leave the rider hidden', () => {
  const { others, step, pose, r } = setup();
  for (let i = 0; i < 10; i++) {
    step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit')); assert.equal(bodyShown(r().av), false);
    step(pose({ x: 1, z: 1, h: 0, d: false })); assert.ok(allShown(r().av));
  }
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit'));
  others.vehicle('p2', null);                                   // 탈것 변경: 계속 타고 있으면 계속 숨김
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit')); assert.equal(bodyShown(r().av), false);
  step(pose(null)); assert.ok(allShown(r().av), 'car deleted / forced off (car=null)');
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit'));
  others.look('p2', undefined);                                 // 모습이 바뀌어 새 캐릭터를 만들어도
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit')); assert.equal(bodyShown(r().av), false);
  step(pose({ x: 1, z: 1, h: 0, d: false })); assert.ok(allShown(r().av));
});

test('remote: water taxi / train riders are not affected (no car.d)', () => {
  const { step, pose, r } = setup();
  step(pose(null, 'sit', 'boat'));
  assert.ok(allShown(r().av), 'boat rider still visible');
  step(pose(null, 'idle', 'train'));
  assert.ok(allShown(r().av));
});

test('remote: inside the casino, residents in the same casino are drawn in the room scene; island and other shops are not', () => {
  const { step, pose, r } = setup();
  const scene = new THREE.Scene(), inCasino = { room: 'shop:casino', scene };
  step(pose(null, 'walk', 'shop:casino'), inCasino);
  assert.equal(r().av.root.parent, scene, 'drawn in the casino scene');
  assert.equal(r().av.root.visible, true, 'same casino → visible');
  assert.equal(r().av.root.scale.x, 1, 'room size body (like my casino avatar)');
  step(pose(null, 'idle', 'world'), inCasino);
  assert.equal(r().av.root.visible, false, 'island resident not in the casino');
  step(pose(null, 'idle', 'shop:bank'), inCasino);
  assert.equal(r().av.root.visible, false, 'another shop');
  step(pose(null, 'idle', 'shop:casino'));
  assert.equal(r().av.root.visible, false, 'on the island I do not see people inside the casino');
});

test('remote: in a building with floors (farm tower), only residents on the same floor are drawn', () => {
  const { step, pose, r } = setup();
  const floor2 = { room: 'shop:farmtower:2', scene: new THREE.Scene() };
  step(pose(null, 'walk', 'shop:farmtower:2'), floor2);
  assert.equal(r().av.root.visible, true, 'same floor');
  step(pose(null, 'walk', 'shop:farmtower:3'), floor2);
  assert.equal(r().av.root.visible, false, 'another floor');
});

test('remote: disconnecting removes the avatar from the scene (no hidden leftovers)', () => {
  const { others, step, pose, r } = setup();
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit'));
  const av = r().av;
  others.remove('p2');
  assert.equal(av.root.parent, null);
  assert.equal(others.list.has('p2'), false);
});
