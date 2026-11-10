import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { registerHooks } from 'node:module';

// others.js 의 수상택시 배(watertaxi.js)는 섬 전체(world.js · Vite 전용 import)를 끌고 와서 node 에서 못 읽는다 → 빈 배로 바꿈
const BOAT = `data:text/javascript,import { Group } from '${import.meta.resolve('three')}'; export const makeTaxiBoat = () => new Group();`;
registerHooks({ resolve: (spec, ctx, next) => (spec === './watertaxi.js' && ctx.parentURL?.endsWith('/others.js') ? { url: BOAT, shortCircuit: true } : next(spec, ctx)) });

// 이름표 DOM · 캐릭터 얼굴 캔버스 흉내 — 이름표가 계속 보이는지 확인하려고 style.display 를 남긴다
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
const node = () => { const style = { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } }; const classes = new Set(); return { className: '', textContent: '', style, dataset: {}, hidden: false, isConnected: true, width: 0, height: 0, getContext: () => ctx2d, classList: { toggle(k, on) { if (on) classes.add(k); else classes.delete(k); }, add(...xs) { xs.forEach((x) => classes.add(x)); }, remove(...xs) { xs.forEach((x) => classes.delete(x)); }, contains(k) { return classes.has(k); } }, append() {}, appendChild() {}, replaceChildren(...xs) { this.textContent = xs.map((x) => x.textContent).join(''); }, remove() {} }; };
globalThis.document ??= { createElement: node };
globalThis.innerWidth ??= 800; globalThis.innerHeight ??= 600;
const { Avatar } = await import('../src/game/character.js');
const { Others } = await import('../src/game/others.js');
const { ui } = await import('../src/game/ui.js');
const { passengerSeat } = await import('../src/game/rideAlong.js');
const { invalidateRacingTitles, racingTitleOf } = await import('../src/game/racingTitles.js');

test('own custom title is shown above the local character with its admin-selected color and effect', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify([{ nickname: '나', title: '동글서울 개척자', color: '#8B5CF6', colorTarget: 'NAME', effect: 'SHINE', custom: true }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  invalidateRacingTitles(); racingTitleOf('나');
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    const { others, step, pose } = setup();
    step(pose(null));
    assert.equal(others.me.tag.label.hidden, false);
    assert.equal(others.me.tag.label.textContent, '동글서울 개척자 · 나');
    assert.equal(others.me.tag.label.style['--title-color'], '#8B5CF6');
    assert.equal(others.me.tag.label.dataset.colorTarget, 'NAME');
    assert.equal(others.me.tag.label.dataset.effect, 'SHINE');
    assert.equal(others.me.tag.label.classList.contains('title-effect-shine'), true);
  } finally { globalThis.fetch = originalFetch; }
});

test('name-only decoration colors the local name without showing a title separator', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify([{ nickname: '나', title: '', color: '#2563EB', colorTarget: 'NAME', custom: true }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
  invalidateRacingTitles(); racingTitleOf('나');
  await new Promise((resolve) => setTimeout(resolve, 0));
  try {
    const { others, step, pose } = setup();
    step(pose(null));
    assert.equal(others.me.tag.label.hidden, false);
    assert.equal(others.me.tag.label.textContent, '나');
    assert.equal(others.me.tag.label.style['--title-color'], '#2563EB');
    assert.equal(others.me.tag.label.dataset.colorTarget, 'NAME');
  } finally { globalThis.fetch = originalFetch; }
});

const bodyShown = (av) => av.root.children.some((c) => c.visible);
const allShown = (av) => av.root.children.every((c) => c.visible);
const visibleMeshCount = (root) => {
  let count = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.visible || !o.layers.isEnabled(0)) return;
    for (let p = o.parent; p && p !== root; p = p.parent) if (!p.visible) return;
    count++;
  });
  return count;
};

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

// ---------- 다른 주민 ----------
function setup({ interactables = [], remote = {} } = {}) {
  const world = { scene: new THREE.Scene(), groundY: () => 0, interactables };
  const others = new Others(world, null, { where: () => '' });
  others.welcome({ you: 'me', players: [] }, '나');
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  camera.position.set(0, 5, 10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const me = { x: 0, y: 0, z: 0, place: 'world' };
  const pose = (car, a = 'idle', pl = 'world') => ({ id: 'p2', x: 1, y: 0, z: 1, yaw: 0, a, pl, car });
  const step = (p, opts = {}) => {
    const { advanceMs = 1000, ...view } = opts;
    others.state(Array.isArray(p) ? p : [p]);
    // 보간 지연(DELAY) 뒤의 값을 보도록 시간을 넘김
    const now = performance.now; performance.now = () => now.call(performance) + advanceMs;
    try { others.update(0.016, 0, camera, { show: true, me, ...view }); } finally { performance.now = now; }
  };
  others.add({ id: 'p2', name: '친구', look: undefined, x: 1, y: 0, z: 1, yaw: 0, ...remote });
  return { others, step, pose, r: () => others.list.get('p2') };
}

const PERSON = 0.8;
const seatedInCar = (av) => allShown(av) && av.root.scale.x <= PERSON; // 운전 중: 몸이 보이고 차에 맞게 앉음 (차가 크면 줄지 않음)

test('remote: fishing phases move the rod and bobber, then remove them when fishing ends', () => {
  const { others, step, pose, r } = setup();
  others.fishing('p2', 'charge');
  step(pose(null, 'fish'));
  assert.ok(r().fish.rod.parent, 'rod is held in the hand');
  assert.ok(r().av.joints.armR.rotation.x < -1.5, 'charge lifts the arm');
  assert.equal(r().fish.bobber.visible, true);

  others.fishing('p2', 'fly');
  step(pose(null, 'fish'));
  assert.ok(r().fish.bobber.position.z > r().av.root.position.z + 5, 'cast moves the bobber away');
  others.fishing('p2', 'reel');
  step(pose(null, 'fish'));
  assert.equal(r().av.joints.armR.rotation.x, -1.2, 'reel has its own arm pose');

  step(pose(null, 'idle'));
  assert.equal(r().fish.rod.parent, null);
  assert.equal(r().fish.bobber.visible, false);
});

test('remote: a caught fish is held up with both hands while the angler holds it, then removed', () => {
  const { others, step, pose, r } = setup();
  const look = { speciesCode: 'MACKEREL', shape: 'tuna', color: '#3366aa', grade: 'A', lengthCm: 31 };
  others.fishing('p2', 'caught', look);
  step(pose(null, 'fish'));
  const mesh = r().catchMesh, J = r().av.joints;
  assert.ok(mesh && mesh.parent === others.world.scene, 'fish mesh is in the world scene');
  assert.equal(mesh.visible, true);
  assert.equal(r().fish.rod.parent, null, 'rod put down while holding');
  assert.equal(r().fish.bobber.visible, false, 'no bobber while holding');
  assert.ok(J.armL.rotation.x < -1 && J.armR.rotation.x < -1, 'both arms raised forward');
  const hl = J.handL.getWorldPosition(new THREE.Vector3()), hr = J.handR.getWorldPosition(new THREE.Vector3());
  assert.ok(Math.abs(mesh.position.x - (hl.x + hr.x) / 2) < 0.01 && mesh.position.z > (hl.z + hr.z) / 2, `fish sits between the hands, slightly ahead (yaw 0 → +z): ${mesh.position.toArray()}`);
  assert.ok(Math.abs(mesh.position.y - (hl.y + hr.y) / 2) < 0.1, 'at hand height');
  assert.equal(mesh.userData.inner.rotation.z, 0, 'lying sideways so the whole body shows');

  others.fishing('p2', 'caught', look); // 2초마다 같은 신호 → 그대로
  step(pose(null, 'fish'));
  assert.equal(r().catchMesh, mesh);

  others.fishing('p2', 'ready'); // 내려놓음 → 낚싯대 다시 손에
  step(pose(null, 'fish'));
  assert.equal(r().catchMesh, null);
  assert.equal(mesh.parent, null, 'removed from the scene');
  assert.ok(r().fish.rod.parent, 'rod back in the hand');
  assert.equal(r().fish.bobber.visible, true);
});

test('remote: a resident driving a car sits visibly in the driver seat, shrunk to the car; getting off restores them', () => {
  const { step, pose, r } = setup();
  step(pose(null));
  assert.ok(allShown(r().av) && r().av.root.visible);
  assert.equal(r().av.root.scale.x, PERSON);
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit'));
  assert.ok(seatedInCar(r().av), `driver shown and shrunk (scale ${r().av.root.scale.x})`);
  assert.equal(r().av.root.visible, true, 'root (tag, count, minimap) still visible');
  assert.equal(r().car.root.visible, true, 'car shown');
  assert.notEqual(r().tag.el.style.display, 'none', 'name tag kept');
  step(pose(null));   // 내리면 차는 맵에서 사라짐 (car=null)
  assert.ok(allShown(r().av));
  assert.equal(r().av.root.scale.x, PERSON, 'normal size again');
  assert.equal(r().car.root.visible, false, 'car removed from the map');
});

test('remote: hidden driver keeps the car and vehicle-anchored name/chat, then reappears on foot', () => {
  const { others, step, pose, r } = setup({ remote: { rh: true } });
  const car = { x: 1, z: 1, h: 0, d: true };
  let tagAnchor;
  const placeTag = others.placeTag.bind(others);
  others.placeTag = (tag, pos, ...rest) => {
    if (tag === r().tag) tagAnchor = { pos, height: rest[rest.length - 1] };
    return placeTag(tag, pos, ...rest);
  };
  step(pose(car, 'sit'));
  assert.equal(bodyShown(r().av), false);
  assert.equal(r().av.lodProxy.visible, false);
  assert.equal(r().av.root.visible, true);
  assert.equal(r().car.root.visible, true);
  assert.equal(tagAnchor.pos, r().car.root.position);
  assert.ok(tagAnchor.height >= 1.5);
  assert.notEqual(r().tag.el.style.display, 'none');
  others.chat('p2', '안녕');
  step(pose(car, 'sit'));
  assert.equal(r().tag.bubble.textContent, '안녕');
  assert.notEqual(r().tag.bubble.style.display, 'none');

  step(pose(null, 'idle'));
  assert.equal(bodyShown(r().av), true, 'walking is visible even when the preference stays hidden');
  assert.equal(r().car.root.visible, false);
});

test('remote: changing visibility while driving updates immediately and passenger chat appears on the driver car', () => {
  const { others, step, pose, r } = setup();
  const car = { x: 1, z: 1, h: 0, d: true };
  step(pose(car, 'sit'));
  assert.equal(bodyShown(r().av), true);
  others.riderVisibility('p2', true);
  step(pose(car, 'sit'));
  assert.equal(bodyShown(r().av), false);
  others.riderVisibility('p2', false);
  step(pose(car, 'sit'));
  assert.equal(bodyShown(r().av), true);

  others.add({ id: 'p3', name: '동승자', x: 1, y: 0, z: 1, yaw: 0 });
  step([{ ...pose(car, 'sit') }, { id: 'p3', x: 1, y: 0, z: 1, yaw: 0, a: 'sit', pl: 'world', car: null, on: 'p2' }]);
  others.chat('p3', '차 안에서 안녕');
  step([{ ...pose(car, 'sit') }, { id: 'p3', x: 1, y: 0, z: 1, yaw: 0, a: 'sit', pl: 'world', car: null, on: 'p2' }]);
  assert.match(r().tag.label.textContent, /동승자/);
  assert.equal(r().tag.bubble.textContent, '차 안에서 안녕');
  assert.notEqual(r().tag.bubble.style.display, 'none');
});

test('local: hiding the driver places their name and chat above their own car', () => {
  const { others, step, pose } = setup();
  const localCar = { x: 2, y: 0, z: 2, body: others.list.get('p2').car.body };
  others.chat('me', '내 차에서 안녕');
  step(pose(null), { meVisible: false, localCar, localRiderHidden: true });
  assert.equal(others.me.tag.label.hidden, false);
  assert.notEqual(others.me.tag.el.style.display, 'none');
  assert.notEqual(others.me.tag.bubble.style.display, 'none');
  step(pose(null), { meVisible: false, localCar: null, localRiderHidden: false });
  assert.equal(others.me.tag.el.style.display, 'none');
});

test('remote: my passenger follows my current local car pose but stays hidden', () => {
  const { step, pose, r } = setup();
  const localCar = { x: 30, z: 12, h: Math.PI / 2, y: 1.25, body: r().car.body, tpl: r().car.tpl };
  step({ ...pose(null, 'sit'), x: -20, z: -10, on: 'me' }, { localCar });
  const [x, z] = passengerSeat(localCar);
  assert.ok(Math.abs(r().av.root.position.x - x) < 1e-9);
  assert.ok(Math.abs(r().av.root.position.z - z) < 1e-9);
  assert.equal(r().av.root.position.y, localCar.y);
  assert.equal(bodyShown(r().av), false, 'passenger body hidden');
  assert.equal(r().tag.el.style.display, 'none', 'passenger name tag hidden');
});

test('remote: hidden passenger rendered before its remote driver uses the driver car pose from the same frame', () => {
  const { others, step, pose, r } = setup();
  others.add({ id: 'p3', name: '운전자', x: 0, y: 0, z: 0, yaw: 0 });
  const driverCar = { x: 22, z: -7, h: Math.PI, d: true };
  step([
    { ...pose(null, 'sit'), x: -10, y: -2, z: -10, on: 'p3' },
    { id: 'p3', x: 22, y: 0.75, z: -7, yaw: Math.PI, a: 'sit', pl: 'world', car: driverCar },
  ]);
  const [x, z] = passengerSeat(driverCar);
  assert.ok(Math.abs(r().av.root.position.x - x) < 1e-9);
  assert.ok(Math.abs(r().av.root.position.z - z) < 1e-9);
  assert.equal(r().av.root.position.y, 0.75);
  assert.equal(bodyShown(r().av), false, 'passenger body hidden while driver stays visible');
  assert.ok(seatedInCar(others.list.get('p3').av), 'driver remains visible in the car');
});

test('remote: passenger fast car updates keep the original driver seated in that same car', () => {
  const { others, step, pose, r } = setup();
  const oldCar = { x: 1, z: 1, h: 0, d: true };
  step(pose(oldCar, 'sit'));

  others.rideCar({ id: 'p2', x: 18, z: -4, h: Math.PI / 2 });
  step(pose(oldCar, 'sit'), { advanceMs: 100 });

  assert.ok(Math.abs(r().car.root.position.x - 18) < 1e-9, 'fast path moves the owner car');
  assert.ok(Math.abs(r().av.root.position.x - 18) < 1e-9, 'owner stays in the driver seat instead of trailing behind');
  assert.ok(Math.abs(r().av.root.position.z + 4) < 1e-9);
});

test('remote: passenger frame cache reuses its Map and samples each resident only once per frame', () => {
  const { others, step, pose } = setup();
  others.add({ id: 'p3', name: '운전자', x: 0, y: 0, z: 0, yaw: 0 });
  const riderNames = others.riderNames;
  let samples = 0;
  const sample = others.sample.bind(others);
  others.sample = (...args) => { samples++; return sample(...args); };
  step([
    { ...pose(null, 'sit'), on: 'p3' },
    { id: 'p3', x: 2, y: 0, z: 2, yaw: 0, a: 'sit', pl: 'world', car: { x: 2, z: 2, h: 0, d: true } },
  ]);
  assert.equal(others.riderNames, riderNames, 'same Map is cleared and reused');
  assert.equal(samples, others.list.size, 'one pose sample per resident, not one per pass');
});

test('remote: repeated rides, vehicle change, car removal and forced exit restore driver visibility', () => {
  const { others, step, pose, r } = setup();
  for (let i = 0; i < 10; i++) {
    step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit')); assert.ok(seatedInCar(r().av));
    step(pose(null)); assert.ok(allShown(r().av)); assert.equal(r().av.root.scale.x, PERSON);
  }
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit'));
  others.vehicle('p2', null);                                   // 탈것 변경: 계속 타고 있으면 계속 앉아 보임
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit')); assert.ok(seatedInCar(r().av));
  step(pose(null)); assert.ok(allShown(r().av), 'car deleted / forced off (car=null)');
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit'));
  others.look('p2', undefined);                                 // 모습이 바뀌어 새 캐릭터를 만들어도
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit')); assert.ok(seatedInCar(r().av));
  step(pose(null)); assert.ok(allShown(r().av)); assert.equal(r().av.root.scale.x, PERSON);
});

test('remote: repeated passenger rides hide the rider and restore the body after getting off', () => {
  const { others, step, pose, r } = setup();
  others.add({ id: 'p3', name: '운전자', x: 2, y: 0, z: 2, yaw: 0 });
  const states = (on) => [
    { ...pose(null, on ? 'sit' : 'idle'), on: on ? 'p3' : null },
    { id: 'p3', x: 2, y: 0, z: 2, yaw: 0, a: 'sit', pl: 'world', car: { x: 2, z: 2, h: 0, d: true } },
  ];
  for (let i = 0; i < 10; i++) {
    step(states(true)); assert.equal(bodyShown(r().av), false);
    step(states(false)); assert.ok(allShown(r().av)); assert.equal(r().av.root.scale.x, PERSON);
  }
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

test('resident list identifies my shared interior instead of interpreting room coordinates as outdoor coordinates', () => {
  const { others, step, pose } = setup();
  others.where = (place, x, z) => place === 'shop:multicampus' ? '멀티캠퍼스 안' : `실외 ${x},${z}`;
  step(pose(null, 'idle', 'shop:multicampus'), { room: 'shop:multicampus', scene: new THREE.Scene(), me: { x: 0, y: 0, z: 0 } });
  assert.equal(ui.get().residents.find((r) => r.me).where, '멀티캠퍼스 안');
  others.listT = 0;
  step(pose(null), { me: { x: 2, y: 0, z: 3, place: 'world' } });
  assert.equal(ui.get().residents.find((r) => r.me).where, '실외 2,3');
});

test('remote: in a building with floors (farm tower), only residents on the same floor are drawn', () => {
  const { step, pose, r } = setup();
  const floor2 = { room: 'shop:farmtower:2', scene: new THREE.Scene() };
  step(pose(null, 'walk', 'shop:farmtower:2'), floor2);
  assert.equal(r().av.root.visible, true, 'same floor');
  step(pose(null, 'walk', 'shop:farmtower:3'), floor2);
  assert.equal(r().av.root.visible, false, 'another floor');
});

test('remote: a resident on a bench sits at the same height as on their own screen, not the coarse y from the server', () => {
  const bench = { kind: 'bench', x: 1.4, z: 1.4, seatH: 0.36, seats: [[1, 1], [1.84, 1]] };
  const { step, pose, r } = setup({ interactables: [bench] });
  for (let i = 0; i < 60; i++) step({ ...pose(null, 'bench'), y: -0.25 }); // 서버 state 는 y 를 0.25 단위로 보냄
  const av = r().av, own = bench.seatH + 0.03 - av.hipHeight(); // engine 벤치 앉기와 같은 식 (hipHeight 는 배율 포함)
  assert.ok(Math.abs(av.root.position.y - own) < 0.01, `y ${av.root.position.y.toFixed(3)} vs owner ${own.toFixed(3)}`);
  step(pose(null, 'idle'));
  assert.equal(av.root.position.y, 0, 'stood up: back to the received y');
});

test('remote: disconnecting removes the avatar from the scene (no hidden leftovers)', () => {
  const { others, step, pose, r } = setup();
  step(pose({ x: 1, z: 1, h: 0, d: true }, 'sit'));
  const av = r().av;
  others.remove('p2');
  assert.equal(av.root.parent, null);
  assert.equal(others.list.has('p2'), false);
});

test('remote: distant residents use one low-poly proxy and restore their full avatar nearby', () => {
  const { others, step, pose, r } = setup();
  step({ ...pose(null), x: 10, z: 0 });
  const nearMeshes = visibleMeshCount(r().av.root);
  assert.ok(nearMeshes > 10, `near avatar should keep its full mesh set (${nearMeshes})`);

  step({ ...pose(null), x: 70, z: 0 });
  assert.equal(r().av.lodProxy.visible, true);
  assert.equal(r().av.lodProxy.rotation.y, 0, 'faceted proxy stays fixed while the resident turns');
  assert.ok(r().av.lodProxy.geometry.attributes.color, 'proxy keeps hair, skin, shirt and pants colors in one draw');
  assert.ok(r().av.lodParts.every((part) => !part.visible));
  assert.equal(visibleMeshCount(r().av.root) + visibleMeshCount(r().av.lodProxy), 1);

  step({ ...pose(null), x: 10, z: 0 });
  assert.equal(r().av.lodProxy.visible, false);
  assert.ok(r().av.lodParts.some((part) => part.visible));

  const proxy = r().av.lodProxy;
  others.remove('p2');
  assert.equal(proxy.parent, null, 'proxy is removed with its resident');
});

test('remote: a 15-resident crowd keeps nearby appearances while limiting near-tier work', () => {
  const { others, step, pose } = setup();
  const poses = [{ ...pose(null), x: 4, z: 0 }];
  others.list.get('p2').av.root.position.set(4, 0, 0);
  for (let i = 3; i <= 16; i++) {
    const x = i + 2;
    others.add({ id: `p${i}`, name: `resident ${i}`, look: { type: 'human', shirt: '#ff0000', pants: '#0000ff', skin: '#ffdcbf', hair: '#222222' }, x, y: 0, z: 0, yaw: 0 });
    others.list.get(`p${i}`).av.root.position.set(x, 0, 0);
    poses.push({ id: `p${i}`, x, y: 0, z: 0, yaw: 0, a: 'idle', pl: 'world', car: null });
  }
  step(poses, { fps: 60 });
  const residents = [...others.list.values()];
  assert.equal(residents.length, 15);
  assert.equal(residents.filter((resident) => resident.av.lodProxy.visible).length, 0, 'nearby players never become capsules');
  assert.equal(residents.filter((resident) => resident.lodShadow).length, 6, 'only the nearest detail budget keeps expensive shadows');
  assert.ok(residents.every((resident) => visibleMeshCount(resident.av.root) > 10));
});

test('remote: low FPS keeps a mid-distance resident recognizable', () => {
  const { step, pose, r } = setup();
  step({ ...pose(null), x: 35, z: 0 }, { fps: 60 });
  assert.equal(r().av.lodProxy.visible, false);
  step({ ...pose(null), x: 35, z: 0 }, { fps: 30 });
  assert.equal(r().av.lodProxy.visible, false);

  const distant = setup();
  distant.step({ ...distant.pose(null), x: 56, z: 0 }, { fps: 30 });
  assert.equal(distant.r().av.lodProxy.visible, true);
});

test('remote: near LOD keeps a positive animation delta on every frame', () => {
  const { step, pose, r } = setup();
  const deltas = [];
  r().av.animate = (dt) => deltas.push(dt);
  step({ ...pose(null), x: 5, z: 0 });
  step({ ...pose(null), x: 5, z: 0 });
  assert.equal(deltas.length, 2);
  assert.ok(deltas.every((dt) => dt > 0));
});

test('remote: mid-distance render transforms are throttled while every network pose is retained', () => {
  const { others, step, pose, r } = setup();
  const sample = others.sample.bind(others);
  let samples = 0;
  others.sample = (...args) => { samples++; return sample(...args); };
  const at = (x, advanceMs, anim = 'idle') => step({ ...pose(null, anim), x, z: 0 }, { advanceMs });

  at(40, 1000); // Move from the near bootstrap position.
  at(41, 1010); // Establish the mid-distance deadline.
  const baseline = samples;
  at(42, 1020);
  assert.equal(samples, baseline, 'a mid-distance transform is not sampled again before 50 ms');
  assert.equal(r().buf.at(-1).x, 42, 'the newest server pose is still buffered');

  at(43, 1080);
  assert.equal(samples, baseline + 1, 'the render transform catches up at the mid-distance cadence');
  at(44, 1090, 'run');
  assert.equal(samples, baseline + 2, 'an animation state change applies immediately');
});

test('remote: a far (proxy) fisher hides the line and bobber with the rod instead of leaving them in the air', () => {
  const { others, step, pose, r } = setup({ remote: { x: 80, z: 0 } });
  others.fishing('p2', 'wait');
  const far = { id: 'p2', x: 80, y: 0, z: 0, yaw: 0, a: 'fish', pl: 'world', car: null };
  step(far);
  assert.equal(r().av.lodProxy.visible, true, 'far away: simple proxy body');
  assert.equal(r().fish.line.visible, false);
  assert.equal(r().fish.bobber.visible, false);
  step({ ...far, x: 1 });
  assert.equal(r().fish.line.visible, true, 'close again: line and bobber come back');
  assert.equal(r().fish.line.frustumCulled, false, 'moving line is not culled by a stale bounding sphere');
});

test('remote: bobber glows at night like my own', () => {
  const { others, step, pose, r } = setup();
  others.fishing('p2', 'wait');
  others.night = 1;
  step(pose(null, 'fish'));
  assert.equal(r().fish.bobber.getObjectByName('chem').material.color.getHexString(), 'b6ff3c');
});

test('fishing gear bends with the curved horizon like the island, so a far rod, line and bobber do not rise above the body', async () => {
  const { fishingGear } = await import('../src/game/worldSeaFishing.js');
  const g = fishingGear();
  const mats = [];
  for (const root of [g.rod, g.bobber, g.line]) root.traverse((o) => { if (o.material) mats.push(o.material); });
  assert.ok(mats.length >= 5);
  for (const m of mats) {
    const id = m.isSpriteMaterial ? 'sprite' : m.isMeshStandardMaterial ? 'physical' : 'basic';
    const src = THREE.ShaderLib[id === 'physical' ? 'standard' : id];
    const sh = { uniforms: {}, vertexShader: src.vertexShader, fragmentShader: src.fragmentShader };
    assert.equal(typeof m.onBeforeCompile, 'function', `${m.type} is patched`);
    m.onBeforeCompile(sh);
    assert.match(sh.vertexShader, /mvPosition\.y -= mvPosition\.z \* mvPosition\.z \* uCurve/, `${m.type} bends`);
    assert.ok(sh.uniforms.uCurve, `${m.type} gets the shared curve`);
  }
});
