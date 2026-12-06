import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { focusGame, isTextEntry, leaveDialogOnMove, reclaimHudInput, closeHudMenu } from '../src/game/inputFocus.js';
import { navigationControls, stopAutoOnEscape } from '../src/game/navigationControls.js';
import { isFreeCameraLookKey, isFreeCameraMoveKey } from '../src/game/freeCamera.js';
import { filmingCommand, nextFilmingPanel } from '../src/game/filmingControls.js';

const source = fs.readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const keyboard = source.slice(source.indexOf('  function onKeyDown(e) {'), source.indexOf('  const onKeyUp ='));
const close = source.slice(source.indexOf('  function closeDialog() {'), source.indexOf('  function islandClock()'));
function fixture(mode = 'world') {
  const state = { filmingPanel: 'none' }, actions = [], keys = new Set();
  const doc = { activeElement: null, querySelectorAll: () => menu.open ? [menu] : [] };
  const canvas = { tagName: 'CANVAS', ownerDocument: doc, closest: () => null, focus() { doc.activeElement = canvas; actions.push('focus'); } };
  const menu = { open: false, ownerDocument: doc, contains: (node) => node === summary || node === button };
  const target = (tagName, id = '') => ({ tagName, id, closest: (selector) => selector === '#hud' ? {} : selector === 'details.hud-menu' ? menu : null });
  const summary = target('SUMMARY'), button = target('BUTTON'), prompt = target('BUTTON', 'prompt');
  prompt.closest = (selector) => selector === '#hud' ? {} : null;
  const context = { mode, ui: { get: () => state, set: (patch) => Object.assign(state, patch) }, canvas, keys, dialog: null,
    freeCam: null, isFreeCameraLookKey, isFreeCameraMoveKey, FILMING_ENABLED: true, filming: null, filmingUiHidden: false, filmingCommand,
    startFreeCamera() { context.freeCam = { keys: new Set() }; actions.push('freeCameraOn'); },
    stopFreeCamera() { context.freeCam = null; actions.push('freeCameraOff'); },
    toggleFilmingPanel() { state.filmingPanel = nextFilmingPanel(state.filmingPanel); actions.push(state.filmingPanel); },
    focusGame, isTextEntry, leaveDialogOnMove, reclaimHudInput, navigationControls, stopAutoOnEscape, worldFocused: true,
    movementAccess: () => navigationControls(state, { dialog: context.dialog }),
    MOVE_KEYS: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
    PTT_KEY: 'KeyB', NOTEBOOK_KEY: 'KeyJ', voice: { active: false, setPushToTalk() {} },
    pointerLook: { locked: false, toggle() { actions.push('mouseLook'); } },
    tour: null, firstTut: null, cab: null, subway: null, trainRide: null, navigation: null, boatGuide: null, goal: null, homePlacing: null, follow: null, seaFishing: { active: false },
    interior: {}, ride: { req: null, riding: false }, car: { driving: false }, taxi: { riding: false }, seated: false,
    hideHint() {}, jump: () => actions.push('jump'), interact: () => actions.push('interact'),
    api: { requestExit() { state.exitConfirm = true; actions.push('requestExit'); } },
    interactInside: () => actions.push('inside'), standUp: () => actions.push('stand'),
    placeHere: () => actions.push('place'), advanceFirstTutorial: () => actions.push('tutorial'), homePanelKey: () => false,
    save: { member: false }, npcMic: { cancel() {} }, npcSpeaker: { stop() {} }, clearInterval() {},
  };
  vm.createContext(context);
  const down = vm.runInContext(`${close}\n${keyboard}\nonKeyDown;`, context);
  const event = (code, node = doc.activeElement || canvas, rest = {}) => ({ code, repeat: false, target: node, preventDefault() { this.defaultPrevented = true; }, ...rest });
  return { state, actions, keys, doc, canvas, menu, summary, button, prompt, context, down, event };
}

test('L toggles mouse look during play, but not while typing or holding the key', () => {
  const h = fixture();
  const first = h.event('KeyL'); h.down(first);
  assert.equal(first.defaultPrevented, true);
  assert.deepEqual(h.actions, ['mouseLook']);
  h.down(h.event('KeyL', h.canvas, { repeat: true }));
  h.down(h.event('KeyL', { tagName: 'INPUT' }));
  assert.deepEqual(h.actions, ['mouseLook']);
  h.context.mode = 'title'; h.down(h.event('KeyL'));
  assert.deepEqual(h.actions, ['mouseLook']);
});

test('F7 toggles free camera; its movement keys do not move or jump the avatar', () => {
  const h = fixture();
  h.down(h.event('F7'));
  assert.deepEqual(h.actions, ['freeCameraOn']);
  for (const code of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft']) h.down(h.event(code));
  assert.equal(h.keys.size, 0);
  assert.deepEqual([...h.context.freeCam.keys], ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft']);
  assert.deepEqual(h.actions, ['freeCameraOn']);
  h.down(h.event('F7'));
  assert.equal(h.context.freeCam, null);
  assert.deepEqual(h.actions, ['freeCameraOn', 'freeCameraOff']);
});

test('F2 cycles hidden, filming and performance panels once per key press without stopping the camera', () => {
  const h = fixture();
  h.down(h.event('F7'));
  const first = h.event('F2'); h.down(first);
  assert.equal(first.defaultPrevented, true);
  assert.equal(h.state.filmingPanel, 'filming');
  h.down(h.event('F2', h.canvas, { repeat: true }));
  assert.equal(h.state.filmingPanel, 'filming');
  assert.notEqual(h.context.freeCam, null);
  h.down(h.event('F2'));
  assert.equal(h.state.filmingPanel, 'performance');
  h.down(h.event('F2'));
  assert.equal(h.state.filmingPanel, 'none');
  assert.deepEqual(h.actions, ['freeCameraOn', 'filming', 'performance', 'none']);
});

test('F7 camera stays active after focus loss and UI updates, but ends when the session expires', () => {
  const state = {};
  const actions = [];
  let notify;
  const context = {
    mode: 'world', freeCam: { keys: new Set() }, drag: { on: false, pointerId: null },
    ui: { get: () => state, subscribe: (callback) => { notify = callback; return () => {}; } },
    pointerLookAllowed: () => false,
    pointerLook: { locked: false, release: () => actions.push('releasePointer') },
    cancelCanvasDrag: () => actions.push('cancelDrag'),
    stopFreeCamera() { context.freeCam = null; actions.push('stopCamera'); },
  };
  vm.createContext(context);
  const subscription = source.slice(source.indexOf('  const offCasinoPointer = ui.subscribe('), source.indexOf('  const firstTutorialBlocksPointer ='));
  vm.runInContext(subscription, context);

  notify(); // Browser blur makes pointerLookAllowed false during a normal UI refresh.
  state.phone = {};
  notify(); // Opening a temporary overlay must not discard camera position.
  assert.notEqual(context.freeCam, null);
  assert.deepEqual(actions, []);

  state.authExpired = true;
  notify();
  assert.equal(context.freeCam, null);
  assert.deepEqual(actions, ['stopCamera']);
});

test('free camera does not start in an interior or while typing', () => {
  const interior = fixture('interior'); interior.down(interior.event('F7'));
  assert.deepEqual(interior.actions, []);
  const typing = fixture(); typing.down(typing.event('F7', { tagName: 'INPUT' }));
  assert.deepEqual(typing.actions, []);
});

test('arrow keys control only the free camera look while it is active', () => {
  const h = fixture(); h.down(h.event('F7'));
  for (const code of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
    const event = h.event(code); h.down(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(h.context.freeCam.keys.has(code), true);
    assert.equal(h.keys.has(code), false);
  }
});

test('actual engine hands movement from an open or closed HUD menu to the world in one press', () => {
  for (const mode of ['world', 'interior']) for (const open of [false, true]) {
    const h = fixture(mode); h.menu.open = open; h.doc.activeElement = h.summary;
    const e = h.event('KeyW'); h.down(e);
    assert.equal(h.menu.open, false); assert.equal(h.doc.activeElement, h.canvas);
    assert.equal(h.keys.has('KeyW'), true); assert.equal(e.defaultPrevented, true);
  }
});
test('native Space activation cannot reopen a menu or NPC after returning to play', () => {
  const h = fixture(); h.doc.activeElement = h.prompt;
  const e = h.event('Space'); h.down(e);
  if (!e.defaultPrevented) h.context.interact(); // Browser default activation of the previously clicked prompt.
  assert.deepEqual(h.actions, ['focus', 'jump']); assert.equal(h.context.dialog, null);
  h.doc.activeElement = h.summary; const menuSpace = h.event('Space'); h.down(menuSpace);
  assert.equal(menuSpace.defaultPrevented, true); assert.equal(h.menu.open, false);
});

test('Space cannot interact indoors or advance dialogue; E still works in both modes',()=>{
  for(const mode of ['world','interior']){
    const h=fixture(mode);h.context.dialog={lines:['안녕'],i:0,shown:2};
    h.down(h.event('Space'));assert.deepEqual(h.actions,[]);
    h.down(h.event('KeyE'));assert.deepEqual(h.actions,['interact']);
  }
  const h=fixture('interior');h.down(h.event('Space'));assert.deepEqual(h.actions,[]);
  h.down(h.event('KeyE'));assert.deepEqual(h.actions,['inside']);
  for(const mode of ['world','interior']){
    const h=fixture(mode);h.context.dialog={lines:['안녕'],i:0,shown:2};
    const e=h.event('Space',h.prompt);h.down(e);
    if(!e.defaultPrevented)h.context.interact();
    assert.deepEqual(h.actions,[],'포커스가 남은 E 버튼도 Space의 기본 클릭을 막는다');
  }
});

test('Space neither stands up nor advances tutorials/tours, while their existing confirmation keys work',()=>{
  const seat=fixture();seat.context.seated=true;seat.down(seat.event('Space'));assert.deepEqual(seat.actions,[]);
  const tutorial=fixture();tutorial.context.firstTut={phase:'cutscene',confirm:false};
  tutorial.down(tutorial.event('Space'));assert.deepEqual(tutorial.actions,[]);
  tutorial.down(tutorial.event('KeyE'));assert.deepEqual(tutorial.actions,['tutorial']);
  const tour=fixture();tour.context.tour={skip:()=>tour.actions.push('skip')};
  tour.down(tour.event('Space'));assert.deepEqual(tour.actions,[]);
  tour.down(tour.event('KeyE'));assert.deepEqual(tour.actions,['skip']);
});

test('furniture placement and elevator confirmation exclude Space but preserve E and Enter',()=>{
  const h=fixture('interior');h.context.interior.placing=true;
  h.down(h.event('Space'));assert.deepEqual(h.actions,[]);
  h.down(h.event('KeyE'));h.down(h.event('Enter'));assert.deepEqual(h.actions,['place','place']);
  const elevator=source.slice(source.indexOf('  function elevatorKey(e) {'),source.indexOf('  function openShopPanel('));
  h.context.pickFloor=floor=>h.actions.push(floor);h.state.elevator={sel:2,floors:[{floor:3}]};
  const key=vm.runInContext(`${elevator}\nelevatorKey;`,h.context);
  key(h.event('Space'));assert.deepEqual(h.actions,['place','place']);
  key(h.event('KeyE'));key(h.event('Enter'));assert.deepEqual(h.actions,['place','place',2,2]);
});

test('try-room placement no longer accepts Space and its E confirmation still saves',async()=>{
  const h=fixture('interior');let placed=0;
  h.context.tryRoom={placing:true,confirm:async()=>{placed++;return null;}};
  Object.assign(h.context,{sfx:{step(){},miss(){}},syncTryRoom(){},toast(){}});
  const block=source.slice(source.indexOf('  function tryRoomKey(e) {'),source.indexOf('  let insideNearest'));
  const key=vm.runInContext(`${block}\ntryRoomKey;`,h.context);
  assert.equal(key(h.event('Space')),false);assert.equal(placed,0);
  assert.equal(key(h.event('KeyE')),true);await Promise.resolve();assert.equal(placed,1);
});

test('Space keeps its dedicated jump, camera and fishing actions',()=>{
  const walk=fixture();walk.down(walk.event('Space'));assert.deepEqual(walk.actions,['jump']);
  const photo=fixture();photo.state.photo={};photo.context.api={snapPhoto:()=>photo.actions.push('photo')};
  photo.down(photo.event('Space'));assert.deepEqual(photo.actions,['photo']);
  const fish=fixture();fish.context.seaFishing={active:true,press:()=>fish.actions.push('cast')};
  fish.down(fish.event('Space'));assert.deepEqual(fish.actions,['cast']);
});
test('actual dialogue close clears held interaction and returns focus before movement resumes', () => {
  const h = fixture();h.keys.add('KeyE');h.doc.activeElement = h.prompt;
  h.context.dialog = { lines: ['안녕'], i: 0, shown: 2 }; h.state.dialog = {};
  h.down(h.event('Escape'));assert.equal(h.context.dialog, null);assert.equal(h.doc.activeElement, h.canvas);
  assert.equal(h.keys.has('KeyE'), false);
  h.down(h.event('KeyW'));assert.equal(h.keys.has('KeyW'), true);assert.equal(h.context.dialog, null);
  assert.equal(h.actions.includes('interact'), false);
});
test('interior Escape opens logout only when no dialogue or panel is active', () => {
  const idle = fixture('interior');
  const esc = idle.event('Escape'); idle.down(esc);
  assert.equal(esc.defaultPrevented, true);
  assert.deepEqual(idle.actions, ['requestExit']);
  idle.down(idle.event('Escape'));
  assert.deepEqual(idle.actions, ['requestExit']);

  const dialogue = fixture('interior');
  dialogue.context.dialog = { lines: ['안녕'], i: 0, shown: 2 };
  dialogue.state.dialog = {};
  dialogue.down(dialogue.event('Escape'));
  assert.equal(dialogue.context.dialog, null);
  assert.equal(dialogue.actions.includes('requestExit'), false);

  const bag = fixture('interior'); bag.state.bag = {};
  bag.down(bag.event('Escape'));
  assert.equal(bag.actions.includes('requestExit'), false);
});
test('walking away closes a non-editing NPC dialogue without selecting an answer or reopening it', () => {
  for (const mode of ['world', 'interior']) {
    const h = fixture(mode); h.context.dialog = { choice: {}, lines: ['선택'], i: 0, shown: 2 };h.state.dialog = {};
    h.doc.activeElement = h.prompt;
    h.down(h.event('KeyD')); assert.equal(h.context.dialog, null);assert.equal(h.keys.has('KeyD'), true);
    h.down(h.event('KeyD', h.canvas, { repeat: true }));assert.equal(h.context.dialog, null);
    assert.equal(h.actions.includes('interact'), false);
  }
  assert.equal(leaveDialogOnMove({ code: 'ArrowDown', target: { tagName: 'CANVAS' } }, { choice: {} }), false);
});
test('text fields, composition, shortcuts and open panels keep their own input', () => {
  for (const node of [{ tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true }]) {
    const h = fixture(); h.context.dialog = {};h.doc.activeElement = node;
    h.down(h.event('KeyW')); assert.deepEqual([...h.keys], []); assert.notEqual(h.context.dialog, null);assert.equal(h.doc.activeElement, node);
  }
  for (const panel of ['phone', 'bag', 'questLog', 'shop', 'exitConfirm', 'tutorialDialogOpen']) {
    const h = fixture();h.state[panel] = {};h.doc.activeElement = h.button;h.down(h.event('KeyW'));
    assert.equal(h.keys.has('KeyW'), false);assert.equal(h.doc.activeElement, h.button);
  }
  const h = fixture();
  for (const extra of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { isComposing: true }, { defaultPrevented: true }]) {
    assert.equal(reclaimHudInput(h.event('KeyW', h.summary, extra), h.canvas, { manual: true }), false);
  }
  assert.equal(isTextEntry({ tagName: 'DIV', closest: () => ({}) }), true);
});
test('Enter, Tab and Space retain keyboard access to an open menu', () => {
  const h = fixture();h.menu.open = true;
  for (const code of ['Enter', 'Tab', 'Space']) {
    const e = h.event(code, h.summary);h.down(e);assert.equal(e.defaultPrevented, undefined);assert.equal(h.menu.open, true);
  }
});
test('closing a menu restores stale menu focus but never steals focus from a new text field', () => {
  const h = fixture();h.menu.open = true;h.doc.activeElement = h.button;
  closeHudMenu(h.menu, h.canvas);assert.equal(h.doc.activeElement, h.canvas);
  h.menu.open = true;const input = { tagName: 'INPUT' };h.doc.activeElement = input;
  closeHudMenu(h.menu, h.canvas);assert.equal(h.doc.activeElement, input);
  h.menu.open = true;h.doc.activeElement = h.summary;closeHudMenu(h.menu, h.canvas, false);
  assert.equal(h.doc.activeElement, h.summary);assert.equal(h.menu.open, false);
});

test('a repeated dialogue cleanup does not clear new movement or steal a new panel focus', () => {
  const h = fixture();h.context.dialog = { lines: ['완료'] };h.context.closeDialog();
  h.keys.add('KeyW');const input = { tagName: 'INPUT' };h.doc.activeElement = input;
  h.context.closeDialog();assert.equal(h.keys.has('KeyW'), true);assert.equal(h.doc.activeElement, input);
});

test('a movement key on an auto-sailing water taxi switches to manual steering and keeps the boat guide', () => {
  const h = fixture();
  h.context.boatGuide = { automatic: true };
  h.context.boatAutoManual = () => { h.actions.push('boatManual'); h.context.boatGuide.automatic = false; };
  h.context.stopNavigation = () => h.actions.push('stop');
  h.down(h.event('KeyW'));
  assert.deepEqual(h.actions.filter((a) => a === 'boatManual' || a === 'stop'), ['boatManual']);
  h.context.boatGuide.automatic = true;
  h.down(h.event('Escape'));
  assert.ok(h.actions.includes('stop'), 'Esc stops the automatic boat like the car');
});


function fishingChatFixture() {
  const h = fixture();
  h.context.net = { online: true };
  h.context.prefs = { set() {} };
  h.context.CHAT_HIDDEN = 'chat-hidden';
  h.context.toast = () => h.actions.push('offline');
  h.context.seaFishing = { active: true, cancelInput() { h.actions.push('cancelFishingInput'); }, press() { h.actions.push('fishPress'); }, release() { h.actions.push('fishRelease'); } };
  h.context.endSeaFishing = () => h.actions.push('endFishing');
  const start = source.indexOf('  function openChat() {');
  vm.runInContext(source.slice(start, source.indexOf('  // ---------- 화면 전환', start)), h.context);
  const upSource = source.split('\n').find(line => line.includes('const onKeyUp ='));
  h.up = vm.runInContext(upSource + '\nonKeyUp;', h.context);
  const pointerSource = source.split('\n').find(line => line.includes('const onPointerUpWin ='));
  h.pointerUp = vm.runInContext(pointerSource + '\nonPointerUpWin;', h.context);
  return h;
}

test('Enter opens chat while fishing, releases held input and restores hidden chat', () => {
  const h = fishingChatFixture(); h.keys.add('KeyA'); h.keys.add('Space'); h.state.chatHidden = true;
  const e = h.event('Enter'); h.down(e);
  assert.equal(e.defaultPrevented, true);
  assert.equal(h.state.chatOpen, true); assert.equal(h.state.chatHidden, false);
  assert.equal(h.keys.size, 0); assert.equal(h.context.seaFishing.active, true);
  assert.deepEqual(h.actions, ['cancelFishingInput']);
});

test('fishing chat ignores held Enter and preserves the offline chat restriction', () => {
  const h = fishingChatFixture();
  h.down(h.event('Enter', h.canvas, { repeat: true }));
  assert.equal(h.state.chatOpen, undefined); assert.deepEqual(h.actions, []);
  h.context.net.online = false; h.down(h.event('Enter'));
  assert.equal(h.state.chatOpen, undefined); assert.deepEqual(h.actions, ['offline']);
});

test('chat focus prevents fishing actions, rotation, exit and pointer releases', () => {
  const h = fishingChatFixture(); h.state.chatOpen = true;
  const input = { tagName: 'INPUT' };
  for (const node of [h.canvas, input]) for (const code of ['Space', 'KeyA', 'KeyD', 'KeyE', 'Escape', 'Enter']) h.down(h.event(code, node));
  h.up(h.event('Space', input)); h.up(h.event('Space', h.canvas)); h.pointerUp({ button: 0 });
  assert.deepEqual(h.actions, []); assert.equal(h.keys.size, 0);
  h.state.chatOpen = false; h.down(h.event('Space')); h.up(h.event('Space'));
  assert.deepEqual(h.actions, ['fishPress', 'fishRelease']);
});

test('clicking the fishing canvas closes chat without casting or reeling', () => {
  const h = fishingChatFixture(); h.state.chatOpen = true;
  h.context.firstTutorialBlocksPointer = () => false;
  h.context.api.closeChat = () => { h.state.chatOpen = false; h.actions.push('closeChat'); };
  const begin = source.indexOf('  const onDown = (e) => {');
  const pointer = source.slice(begin, source.indexOf('  const onMove = (e) => {', begin));
  const down = vm.runInContext(pointer + '\nonDown;', h.context);
  down({ button: 0 });
  assert.equal(h.state.chatOpen, false); assert.deepEqual(h.actions, ['closeChat']);
});
