import test from 'node:test';
import assert from 'node:assert/strict';
import { FpsDuelInterface } from '../src/game/fps/duel-interface.js';

test('gamepad confirmation activates focused links and enters with gamepad input', t => {
  const previous = globalThis.document;
  globalThis.document = { activeElement: null };
  t.after(() => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; });
  const actions = [];
  const link = { dataset: {}, click() { actions.push('link'); }, focus() { document.activeElement = this; } };
  const enter = { dataset: { action: 'enter' }, focus() { document.activeElement = this; } };
  const ui = Object.assign(Object.create(FpsDuelInterface.prototype), {
    stack: ['pause'], focusable: () => [link, enter], act: (...args) => actions.push(args),
  });
  link.focus();
  ui.navigateGamepad(0, true);
  ui.navigateGamepad(1, false);
  assert.equal(document.activeElement, enter);
  ui.navigateGamepad(0, true);
  assert.deepEqual(actions, ['link', ['enter', 'gamepad']]);
});

function view() {
  const nodes = new Map();
  const ui = Object.assign(Object.create(FpsDuelInterface.prototype), {
    stack: ['lobby'], controls: { rematch: {} }, show() {},
    root: {
      querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, { dataset: {}, classList: { toggle() {} } }); return nodes.get(selector); },
      classList: { toggle() {} }, style: { setProperty() {} },
    },
  });
  return { ui, text: selector => nodes.get(selector)?.textContent };
}

function room(winnerId, phase = 'finished') {
  const actor = { rifle: { magazine: 30, reserve: 150, phase: 'ready', reloadProgress: 0 } };
  return { roomCode: 'ABC123', epoch: 1, winKills: 3, phase, winnerId, rematchVotes: [], players: [
    { id: 'a', name: '나', connected: true, hp: 100, kills: 3, actor },
    { id: 'b', name: '친구', connected: true, hp: 100, kills: 3, actor },
  ] };
}

test('result UI distinguishes a draw from either winner and shows the rematch vote', () => {
  const { ui, text } = view();
  for (const [winner, label] of [[null, '무승부예요!'], ['a', '내가 이겼어요!'], ['b', '다음에는 이겨봐요!']]) {
    ui.accept(room(winner), 'a', false);
    assert.equal(ui.mode, 'result');
    assert.equal(text('[data-result]'), `${label} 3 : 3`);
    assert.equal(ui.controls.rematch.disabled, false);
  }
  ui.accept({ ...room('a'), rematchVotes: ['a'] }, 'a', false);
  assert.equal(ui.controls.rematch.disabled, true);
  assert.equal(ui.controls.rematch.textContent, '상대방 동의를 기다리는 중');
});

test('live snapshots keep the pause menu above play until the match ends', () => {
  const { ui } = view();
  ui.accept(room(null, 'playing'), 'a', true);
  assert.equal(ui.mode, 'playing');
  ui.pause();
  ui.accept(room(null, 'playing'), 'a', false);
  assert.equal(ui.mode, 'pause');
  ui.accept(room('a'), 'a', false);
  assert.equal(ui.mode, 'result');
});

import { readFileSync } from 'node:fs';
import { FpsInterface, weaponChoices, weaponSlots, updateWeapon, setWeaponAim } from '../src/game/fps/interface.js';

test('battle practice pause exposes the restored menu and returns focus to resume', () => {
  let focused = false;
  const guide = {}, resume = { focus() { focused = true; } };
  const panel = { hidden: true, querySelector(selector) { return selector.includes('guide') ? guide : resume; } };
  const ui = Object.assign(Object.create(FpsInterface.prototype), {
    stack: ['playing'], screen: { setAttribute(){}, removeAttribute(){} }, menu: {}, battlePause: panel, root: { dataset: {} },
    actions: { getGuide: () => false },
  });
  ui.pause();
  assert.equal(panel.hidden, false);
  assert.equal(ui.menu.hidden, true);
  assert.equal(guide.textContent, '첫 경기 안내 켜기');
  assert.equal(focused, true);
  ui.resume();
  assert.equal(panel.hidden, true);
  assert.equal(ui.screen.hidden, true);
});

test('practice cover hint shows cooldown and placement availability', () => {
  const ui=Object.assign(Object.create(FpsInterface.prototype),{battleKitHint:{}});
  ui.updateBattleKit({count:4,cooldown:4.1,held:true,preview:true,valid:true});
  assert.equal(ui.battleKitHint.textContent,'엄폐벽 재사용 5초');
  assert.deepEqual(ui.battleKit,{count:4,cooldown:4.1,held:true});
  ui.updateBattleKit({count:4,cooldown:0,held:true,preview:true,valid:false});
  assert.match(ui.battleKitHint.textContent,/설치할 바닥/);
  ui.updateBattleKit({count:4,cooldown:0,held:false,preview:false,valid:false});
  assert.equal(ui.battleKitHint.hidden,true);
});

test('weapon choice and HUD describe the requested and equipped weapons separately', () => {
  const choices = ['rifle', 'smg', 'pistol'].map(weaponChoice => ({ dataset: { weaponChoice }, setAttribute(key, value) { this[key] = value; } }));
  const slots = ['rifle', 'smg', 'pistol'].map(weaponSlot => ({ dataset: { weaponSlot }, classList: { toggle(key, value) { this[key] = value; } } }));
  const nodes = new Map();
  const root = { classList: { toggle() {} }, querySelectorAll(selector) { return selector.includes('choice') ? choices : slots; }, querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, { dataset: {}, classList: { toggle() {} } }); return nodes.get(selector); } };
  const ui = Object.assign(Object.create(FpsDuelInterface.prototype), { root });
  ui.setWeaponChoice('pistol');
  assert.deepEqual(choices.map(node => node['aria-pressed']), ['false', 'false', 'true']);
  ui.setWeaponChoice('unknown');
  assert.equal(ui.desiredWeaponId, 'pistol');
  updateWeapon(root, { weaponId: 'smg' });
  assert.equal(nodes.get('[data-weapon-name]').textContent, 'DS-02 기관단총');
  assert.equal(nodes.get('[data-magazine-size]').textContent, 32);
  assert.deepEqual(slots.map(node => node.classList['is-active']), [false, true, false]);
  updateWeapon(root, { weaponId: 'pistol' });
  assert.equal(nodes.get('[data-weapon-mode]').textContent, '단발');
  for (const [id, label, key] of [['rifle', '라이플', '1'], ['smg', '기관단총', '2'], ['pistol', '권총', '3']]) {
    const card = weaponChoices().match(new RegExp(`data-weapon-choice="${id}"[\\s\\S]*?</button>`))?.[0];
    assert.ok(card?.includes(label));
    assert.ok(card.includes(`· ${key}</small>`));
  }
  assert.match(weaponSlots(), /data-weapon-slots/);
});

test('melee, fuel and scope HUD follow the equipped weapon', () => {
  const nodes = new Map(), classes = new Set();
  const root = {
    querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, { dataset: {}, classList: { toggle() {} } }); return nodes.get(selector); },
    querySelectorAll() { return []; },
    classList: { toggle(name, enabled) { if (enabled) classes.add(name); else classes.delete(name); } },
  };
  const node = selector => root.querySelector(selector);
  setWeaponAim(root, true);
  updateWeapon(root, { weaponId: 'sniper', magazine: 5, reserve: 20, phase: 'ready' });
  assert.equal(classes.has('is-scoped'), true);
  assert.match(node('[data-weapon-state]').textContent, /스코프/);
  updateWeapon(root, { weaponId: 'bat', magazine: null, reserve: null, phase: 'ready' });
  assert.equal(classes.has('is-scoped'), false);
  assert.equal(classes.has('is-aiming'), false);
  assert.equal(node('[data-ammo]').textContent, '∞');
  assert.equal(node('[data-capacity]').hidden, true);
  assert.equal(node('[data-reload-control]').hidden, true);
  assert.match(node('[data-weapon-state]').textContent, /근접/);
  updateWeapon(root, { weaponId: 'flamethrower', magazine: 0, reserve: 100, phase: 'ready' });
  assert.equal(node('[data-capacity]').hidden, false);
  assert.match(node('[data-capacity-label]').textContent, /연료/);
  assert.match(node('[data-reload-action]').textContent, /보충/);
  assert.match(node('[data-weapon-state]').textContent, /보충/);
  updateWeapon(root, { weaponId: 'flamethrower', magazine: 0, reserve: 100, phase: 'reloading' });
  assert.match(node('[data-weapon-state]').textContent, /보충하고/);
  updateWeapon(root, { weaponId: 'ricochet_disc', magazine: 10, reserve: 15, phase: 'ready' });
  assert.equal(node('[data-magazine-size]').textContent, 10);
  assert.match(node('[data-capacity-label]').textContent, /탄창 용량/);
  assert.equal(node('[data-ammo]').textContent, 10);
  assert.equal(node('[data-reserve]').textContent, 15);
  updateWeapon(root, { weaponId: 'lob_bomb', magazine: null, reserve: 15, phase: 'preparing' });
  assert.equal(node('[data-ammo]').textContent, 15);
  assert.equal(node('[data-reload-control]').hidden, true);
  assert.equal(node('.fps-ammo-divider').hidden, true);
  assert.doesNotMatch(node('[data-weapon-state]').textContent, /궤적|취소/);
  updateWeapon(root, { weaponId: 'lob_bomb', magazine: null, reserve: 0, phase: 'ready' });
  assert.equal(classes.has('is-empty'), true);
  assert.match(node('[data-weapon-state]').textContent, /없어요/);
  setWeaponAim(root, false);
  assert.equal(classes.has('is-scoped'), false);
});

test('online HUD has no health panel and damage effect follows hits on the local player', () => {
  const source = readFileSync(new URL('../src/game/fps/duel-interface.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /data-health|fps-duel-health|fps-health-track/);
  const classes = new Set();
  const root = { classList: { add(value) { classes.add(value); }, remove(value) { classes.delete(value); } } };
  const ui = Object.assign(Object.create(FpsDuelInterface.prototype), { root, message() {} });
  ui.consume([{ type: 'hit', targetType: 'player', actorId: 'a', targetId: 'b' }], 'a');
  assert.equal(classes.has('has-hit'), true);
  assert.equal(classes.has('has-damage'), false);
  ui.consume([{ type: 'hit', targetType: 'player', actorId: 'b', targetId: 'a' }], 'a');
  assert.equal(classes.has('has-damage'), true);
  ui.clearDamage();
  assert.equal(classes.has('has-damage'), false);
});

test('switching HUD follows the actual stage and immediate aim input cannot show a scope', () => {
  const nodes=new Map(),classes=new Set();
  const slots=['sniper','bat','rifle'].map(id=>{const flags=new Set();return {dataset:{weaponSlot:id},flags,classList:{toggle(name,on){if(on)flags.add(name);else flags.delete(name);}}};});
  const root={querySelector(selector){if(!nodes.has(selector))nodes.set(selector,{dataset:{},classList:{toggle(){}}});return nodes.get(selector);},querySelectorAll(){return slots;},classList:{toggle(name,on){if(on)classes.add(name);else classes.delete(name);}}};
  updateWeapon(root,{weaponId:'sniper',magazine:5,reserve:25,phase:'ready'});setWeaponAim(root,true);
  assert.equal(classes.has('is-scoped'),true);
  const rifle={weaponId:'sniper',magazine:5,reserve:25,phase:'switching',transition:{fromId:'sniper',toId:'bat',progress:0}};
  updateWeapon(root,rifle);setWeaponAim(root,true);
  assert.equal(classes.has('is-switching'),true);assert.equal(classes.has('is-scoped'),false);assert.equal(classes.has('is-aiming'),false);
  assert.equal(slots[0].flags.has('is-active'),true);assert.equal(slots[1].flags.has('is-pending'),true);
  assert.match(root.querySelector('[data-weapon-state]').textContent,/집어넣는/);
  rifle.weaponId='bat';rifle.transition.progress=.5;updateWeapon(root,rifle);
  assert.match(root.querySelector('[data-weapon-state]').textContent,/꺼내는/);
  assert.equal(slots[1].flags.has('is-active'),true);
  rifle.weaponId='sniper';rifle.phase='ready';rifle.transition=null;updateWeapon(root,rifle);
  assert.equal(classes.has('is-switching'),false);assert.equal(classes.has('is-scoped'),true);
  assert.ok(slots.every(slot=>!slot.flags.has('is-pending')));
});
