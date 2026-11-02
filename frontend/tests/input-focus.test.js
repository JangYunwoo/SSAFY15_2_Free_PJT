import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { focusGame, isTextEntry, leaveDialogOnMove, reclaimHudInput, closeHudMenu } from '../src/game/inputFocus.js';
import { navigationControls, stopAutoOnEscape } from '../src/game/navigationControls.js';

const source = fs.readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
const keyboard = source.slice(source.indexOf('  function onKeyDown(e) {'), source.indexOf('  const onKeyUp ='));
const close = source.slice(source.indexOf('  function closeDialog() {'), source.indexOf('  function islandClock()'));
function fixture(mode = 'world') {
  const state = {}, actions = [], keys = new Set();
  const doc = { activeElement: null, querySelectorAll: () => menu.open ? [menu] : [] };
  const canvas = { tagName: 'CANVAS', ownerDocument: doc, closest: () => null, focus() { doc.activeElement = canvas; actions.push('focus'); } };
  const menu = { open: false, ownerDocument: doc, contains: (node) => node === summary || node === button };
  const target = (tagName, id = '') => ({ tagName, id, closest: (selector) => selector === '#hud' ? {} : selector === 'details.hud-menu' ? menu : null });
  const summary = target('SUMMARY'), button = target('BUTTON'), prompt = target('BUTTON', 'prompt');
  prompt.closest = (selector) => selector === '#hud' ? {} : null;
  const context = { mode, ui: { get: () => state, set: (patch) => Object.assign(state, patch) }, canvas, keys, dialog: null,
    focusGame, isTextEntry, leaveDialogOnMove, reclaimHudInput, navigationControls, stopAutoOnEscape, worldFocused: true,
    movementAccess: () => navigationControls(state, { dialog: context.dialog }),
    MOVE_KEYS: ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
    PTT_KEY: 'KeyB', NOTEBOOK_KEY: 'KeyJ', voice: { active: false, setPushToTalk() {} },
    tour: null, firstTut: null, cab: null, subway: null, trainRide: null, navigation: null, goal: null, homePlacing: null, seaFishing: { active: false },
    interior: {}, ride: { req: null, riding: false }, car: { driving: false }, taxi: { riding: false }, seated: false,
    hideHint() {}, jump: () => actions.push('jump'), interact: () => actions.push('interact'),
    api: { requestExit() { state.exitConfirm = true; actions.push('requestExit'); } },
    save: { member: false }, npcMic: { cancel() {} }, npcSpeaker: { stop() {} }, clearInterval() {},
  };
  vm.createContext(context);
  const down = vm.runInContext(`${close}\n${keyboard}\nonKeyDown;`, context);
  const event = (code, node = doc.activeElement || canvas, rest = {}) => ({ code, repeat: false, target: node, preventDefault() { this.defaultPrevented = true; }, ...rest });
  return { state, actions, keys, doc, canvas, menu, summary, button, prompt, context, down, event };
}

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
