import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as THREE from 'three';
import { createFishingSpaceInput, createFishingTurnInput } from '../src/game/fishingKeyboard.js';
import { WorldSeaFishing } from '../src/game/worldSeaFishing.js';
import { createBite, hookResult } from '../src/game/fishingBite.js';

const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const event = (rest = {}) => ({ code: 'Space', target: { tagName: 'BUTTON' },
  preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...rest });
function fixture() {
  const state = { active: true, phase: 'bite' }, actions = [];
  const input = createFishingSpaceInput({ context: () => state, press: () => actions.push('press'), release: () => actions.push('release') });
  return { state, actions, input };
}

test('bite Space preempts phone buttons, map controls and menus without moving their focus', () => {
  for (const tagName of ['BUTTON', 'SUMMARY', 'DIV', 'CANVAS']) {
    const h = fixture(), target = { tagName, focus() { assert.fail('must keep the panel focus'); } };
    const down = event({ target }); assert.equal(h.input.down(down), true);
    assert.equal(down.defaultPrevented, true); assert.equal(down.stopped, true);
    h.input.down(event({ target, repeat: true })); h.input.down(event({ target }));
    assert.deepEqual(h.actions, ['press'], 'holding one key cannot produce more taps');
    const up = event({ target }); assert.equal(h.input.up(up), true); assert.equal(up.defaultPrevented, true);
    h.input.down(event({ target })); h.input.up(event({ target }));
    assert.deepEqual(h.actions, ['press', 'release', 'press', 'release']);
  }
});

test('typing, IME composition and browser shortcuts retain Space instead of reeling', () => {
  const targets = ['INPUT', 'TEXTAREA', 'SELECT'].map(tagName => ({ tagName }));
  targets.push({ tagName: 'DIV', isContentEditable: true }, { tagName: 'SPAN', closest: () => ({ role: 'textbox' }) });
  for (const target of targets) {
    const h = fixture(), down = event({ target }); assert.equal(h.input.down(down), false);
    assert.equal(h.input.up(event({ target })), false); assert.deepEqual(h.actions, []); assert.equal(down.defaultPrevented, undefined);
  }
  for (const flag of ['isComposing', 'ctrlKey', 'altKey', 'metaKey', 'defaultPrevented', 'repeat']) {
    const h = fixture(); assert.equal(h.input.down(event({ [flag]: true })), false); assert.deepEqual(h.actions, []);
  }
});

test('overlay Space ignores in-flight, waiting and pending-catch phases and respects blocking screens', () => {
  for (const phase of ['off', 'fly', 'wait', 'claim', 'retrieve']) {
    const h = fixture(); h.state.phase = phase;
    assert.equal(h.input.down(event()), false); assert.deepEqual(h.actions, []);
  }
  for (const state of [{ active: false }, { blocked: true }]) {
    const h = fixture(); Object.assign(h.state, state);
    assert.equal(h.input.down(event()), false); assert.deepEqual(h.actions, []);
  }
  const h = fixture(); assert.equal(h.input.down(event({ code: 'Enter' })), false);
  assert.equal(h.input.up(event({ code: 'KeyE' })), false);
});

test('keyup remains owned after the final tap or a focus change and blur/session reset releases ownership', () => {
  const h = fixture(); h.input.down(event()); h.state.phase = 'claim';
  h.input.down(event({ repeat: true }));
  const up = event({ target: { tagName: 'TEXTAREA' } });
  assert.equal(h.input.up(up), true); assert.equal(up.stopped, true);
  assert.deepEqual(h.actions, ['press', 'release']); assert.equal(h.input.up(event()), false);
  h.state.phase = 'bite'; h.input.down(event()); h.input.reset();
  assert.equal(h.input.up(event()), false); h.input.down(event());
  assert.deepEqual(h.actions, ['press', 'release', 'press', 'press']);
  h.state.active = false; assert.equal(h.input.up(event()), true);
  assert.equal(h.actions.at(-1), 'press', 'old keyup must not manipulate an inactive fishing session');
});

test('real fishing press/release advances the mash while a phone button stays focused', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  Object.assign(fishing, { phase: 'bite', held: false, run: { ...createBite(), phase: 'hook', challenge: { presses: 3, windowMs: 2000 }, hookMs: 100 },
    mash() {}, land() { this.phase = 'claim'; } });
  const input = createFishingSpaceInput({ context: () => ({ active: fishing.active, phase: fishing.phase }),
    press: () => fishing.press(), release: () => fishing.release() });
  for (let i = 0; i < 3; i++) { input.down(event()); input.up(event()); fishing.run.hookMs += 100; }
  assert.equal(fishing.phase, 'claim'); assert.equal(fishing.held, false);
  assert.deepEqual(hookResult(fishing.run), { presses: 3, hookMs: 300 });
});

test('actual engine captures bite input before phone/map guards and unregisters it on dispose', () => {
  const begin = engine.indexOf('  const fishingSpaceInput = createFishingSpaceInput(');
  const binding = engine.slice(begin, engine.indexOf('  function onKeyDown(e)', begin));
  const state = { phone: { app: 'mail' } }, actions = [], registrations = [];
  const context = { createFishingSpaceInput, createFishingTurnInput, keys: new Set(), mode: 'world', firstTut: null, ui: { get: () => state },
    seaFishing: { active: true, phase: 'bite', press: () => actions.push('press'), release: () => actions.push('release') },
    addEventListener: (...args) => registrations.push(args) };
  vm.createContext(context);
  const input = vm.runInContext(binding + '\nfishingSpaceInput;', context);
  for (const panel of ['phone', 'mapBig', 'bag', 'questLog', 'photo', 'chatOpen']) {
    state[panel] = true; assert.equal(input.down(event()), true); input.up(event()); state[panel] = false;
  }
  assert.equal(actions.length, 12);
  for (const block of ['agentConversation', 'authExpired', 'exitConfirm', 'tutorialDialogOpen']) {
    state[block] = true; assert.equal(input.down(event()), false); state[block] = false;
  }
  const adds = engine.split('\n').filter(line => /^\s+addEventListener\(/.test(line) && line.includes('fishingSpaceInput.')).join('\n');
  vm.runInContext(adds, context);
  assert.deepEqual(registrations.map(([name,,capture]) => [name, capture]), [['keydown', true], ['keyup', true], ['blur', undefined]]);
  assert.match(engine, /removeEventListener\('keydown', fishingSpaceInput\.down, true\)/);
  assert.match(engine, /removeEventListener\('keyup', fishingSpaceInput\.up, true\)/);
  assert.match(engine, /removeEventListener\('blur', fishingSpaceInput\.reset\)/);
});


test('phone and menu focus allow showcase skip, putting down the fish, and charging/releasing the next cast', () => {
  for (const tagName of ['BUTTON', 'SUMMARY', 'DIV']) {
    const fishing = Object.create(WorldSeaFishing.prototype);
    Object.assign(fishing, { phase: 'caught', held: false, holding: true, dismissT: 0, showcase: {},
      endShowcase() { this.showcase = null; }, hideCard() {}, hideHeldFish() {}, meter() {}, message() {},
      bobber: { visible: false }, from: new THREE.Vector3(), to: new THREE.Vector3(), tmp: new THREE.Vector3(),
      tip: { getWorldPosition: v => v.set(0, 1, 0) }, player: { position: new THREE.Vector3() }, spot: { dx: 0, dz: 1 }, power: 0.5 });
    const input = createFishingSpaceInput({ context: () => ({ active: true, phase: fishing.phase }),
      press: () => fishing.press('keyboard'), release: () => fishing.release('keyboard') });
    const target = { tagName, focus() { assert.fail('keep the existing window focus'); } };
    input.down(event({ target })); input.up(event({ target }));
    assert.equal(fishing.showcase, null); assert.equal(fishing.phase, 'caught');
    input.down(event({ target })); input.up(event({ target }));
    assert.equal(fishing.phase, 'ready'); assert.equal(fishing.held, false);
    input.down(event({ target })); input.down(event({ target, repeat: true }));
    assert.equal(fishing.phase, 'charge');
    input.up(event({ target })); assert.equal(fishing.phase, 'fly'); assert.equal(fishing.held, false);
  }
});

test('text entry and composition keep Space throughout results and casting', () => {
  for (const phase of ['ready', 'charge', 'caught']) for (const target of [{tagName:'INPUT'}, {tagName:'TEXTAREA'}, {tagName:'DIV',isContentEditable:true}]) {
    const h = fixture(); h.state.phase = phase;
    assert.equal(h.input.down(event({target})), false); assert.deepEqual(h.actions, []);
  }
});


test('fishing A/D works over phone buttons and other keys retain their existing handlers', () => {
  const keys = new Set(), state = { active: true, blocked: false };
  const input = createFishingTurnInput({ context: () => state, keys });
  for (const tagName of ['BUTTON', 'SUMMARY', 'DIV', 'CANVAS']) {
    for (const code of ['KeyA', 'KeyD']) {
      assert.equal(input.down(event({ code, target: { tagName } })), true);
      assert.ok(keys.has(code));
      assert.equal(input.up(event({ code })), true); assert.equal(keys.size, 0);
    }
  }
  for (const code of ['Space', 'KeyE', 'Escape', 'Enter', 'KeyP', 'KeyW', 'KeyS'])
    assert.equal(input.down(event({ code })), false, code);
});

test('fishing direction protects text entry, chat, dialogs and OS shortcuts; releases do not get stuck', () => {
  const keys = new Set(), state = { active: true, blocked: false };
  const input = createFishingTurnInput({ context: () => state, keys });
  for (const target of [{ tagName: 'INPUT' }, { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { isContentEditable: true }])
    assert.equal(input.down(event({ code: 'KeyA', target })), false);
  for (const flag of ['ctrlKey', 'altKey', 'metaKey', 'isComposing', 'defaultPrevented'])
    assert.equal(input.down(event({ code: 'KeyA', [flag]: true })), false);
  input.down(event({ code: 'KeyA' })); state.blocked = true;
  assert.equal(input.down(event({ code: 'KeyD' })), false);
  assert.equal(input.up(event({ code: 'KeyA' })), true); assert.equal(keys.size, 0);
  state.blocked = false; input.down(event({ code: 'KeyD' })); input.reset(); assert.equal(keys.size, 0);
  state.active = false; assert.equal(input.down(event({ code: 'KeyA' })), false);
});

test('captured A/D changes the actual fishing aim while ready and charging, without rotating a cast already in water', () => {
  const keys = new Set(); const input = createFishingTurnInput({ context: () => ({ active: true }), keys });
  const fishing = Object.create(WorldSeaFishing.prototype); fishing.spot = { dx: 0, dz: 1 };
  for (const phase of ['ready', 'charge']) {
    fishing.phase = phase;
    input.down(event({ code: 'KeyA' })); assert.ok(fishing.turn(Number(keys.has('KeyA')) - Number(keys.has('KeyD')), .1) > 0); input.up(event({ code: 'KeyA' }));
    input.down(event({ code: 'KeyD' })); assert.ok(fishing.turn(Number(keys.has('KeyA')) - Number(keys.has('KeyD')), .1) < 0); input.up(event({ code: 'KeyD' }));
  }
  fishing.phase = 'bite'; assert.equal(fishing.turn(1, .1), undefined);
  assert.match(engine, /addEventListener\('keydown', fishingDirectionInput.down, true\)/);
  assert.match(engine, /removeEventListener\('keyup', fishingDirectionInput.up, true\)/);
});

test('fishing E/Escape stops, Enter chats, Space reels, and chatting keeps gameplay keys out', () => {
  const start = engine.indexOf("    if (mode === 'world' && seaFishing.active) {");
  const branch = engine.slice(start, engine.indexOf("    if(mode==='world' && MOVE_KEYS.includes", start));
  for (const [code, action] of [['KeyE', 'stop'], ['Escape', 'stop'], ['Enter', 'chat'], ['Space', 'press']]) {
    const actions = [], state = { chatOpen: false };
    const ctx = { event: event({ code, target: { tagName: 'CANVAS' } }), mode: 'world', keys: new Set(),
      ui: { get: () => state }, seaFishing: { active: true, press: () => actions.push('press') },
      endSeaFishing: () => actions.push('stop'), openChat: () => actions.push('chat') };
    vm.runInNewContext(`(function(e){${branch}})(event)`, ctx); assert.deepEqual(actions, [action]);
    actions.length = 0; state.chatOpen = true;
    vm.runInNewContext(`(function(e){${branch}})(event)`, ctx); assert.deepEqual(actions, []);
  }
});

// @covers ../src/components/Phone.jsx
test('phone keeps P/Escape close and app-back shortcuts while fishing controls capture only A/D and Space', () => {
  const source = readFileSync(new URL('../src/components/Phone.jsx', import.meta.url), 'utf8');
  const start = source.indexOf('    const onKey = (e) => {');
  const binding = source.slice(start, source.indexOf("    addEventListener('keydown', onKey)", start));
  const actions = [], phone = { app: null };
  const ctx = { phone, sfx: { click() {} }, engine: { closePhone: () => actions.push('close'), phoneApp: app => actions.push(app) } };
  const onKey = vm.runInNewContext(binding + '\nonKey;', ctx);
  onKey(event({ code: 'KeyP' })); assert.deepEqual(actions, ['close']); actions.length = 0;
  onKey(event({ key: 'Escape' })); assert.deepEqual(actions, ['close']); actions.length = 0;
  phone.app = 'fishdex'; onKey(event({ key: 'Escape' })); assert.deepEqual(actions, [null]); actions.length = 0;
  onKey(event({ code: 'KeyP', target: { tagName: 'INPUT' } })); assert.deepEqual(actions, []);
});
