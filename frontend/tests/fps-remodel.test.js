import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFpsWorld, FIXED_DT, PROJECTILE_LIMITS } from '../src/game/fps/core.js';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { WEAPONS } from '../src/game/fps/weapons.js';

const ids = ['ricochet_disc'];
const arena = { spawn: { x: 0, y: 80, z: 0, yaw: 0 }, solids: [], targets: [] };
const timing = id => ({ windup: Math.ceil(WEAPONS[id].projectile.throw.windupSeconds / FIXED_DT), follow: Math.ceil(WEAPONS[id].projectile.throw.followThroughSeconds / FIXED_DT), cadence: Math.round(WEAPONS[id].shotInterval / FIXED_DT) });
async function world(t, id) { const w = await createFpsWorld(arena); t.after(() => w.dispose()); w.addPlayer('a'); w.resetPlayer('a', undefined, id); return w; }
function advance(w, ticks, input) { const events = []; for (let i = 0; i < ticks; i++) events.push(...w.step(input ? { a: input } : {}).events); return events; }

test('playful weapons preserve original rules except assets, throw gesture timing and copy, and unlimited bow ammunition', async () => {
 const original = JSON.parse(await readFile(new URL('./fixtures/fps-original-playful.json', import.meta.url)));
 for (const [id, baseline] of Object.entries(original)) {
  const current = structuredClone(WEAPONS[id]);
  current.assetUrl = baseline.assetUrl; delete current.projectile.throw;
  if (id === 'bow') { current.magazineSize = baseline.magazineSize; current.reserve = baseline.reserve; current.ammoMode = baseline.ammoMode; }
  if (id === 'ricochet_disc') { current.magazineSize = baseline.magazineSize; current.reserve = baseline.reserve; }
  if (id === 'lob_bomb') { for (const key of ['modeLabel', 'magazineSize', 'reserve', 'reloadSeconds', 'ammoMode']) current[key] = baseline[key]; delete current.projectile.previewTrajectory; }
  assert.deepEqual(current, baseline, id);
 }
});

for (const id of ids) {
 test(`${id} prepares without spending and releases once after movement with the current aim`, async t => {
  const w = await world(t, id), { windup, follow } = timing(id);
  const before = w.player('a');
  const pressed = w.step({ a: { fireHeld: true } });
  assert.equal(pressed.projectiles.length, 0); assert.equal(pressed.events.some(e => e.type === 'shot'), false);
  assert.equal(w.player('a').rifle.throwReleased, false);
  assert.equal(w.player('a').rifle.phase, 'throwing'); assert.equal(w.player('a').rifle.throwProgress, 0);
  assert.equal(advance(w, windup - 1, { fireHeld: true }).some(e => e.type === 'shot'), false);
  assert.equal(w.player('a').rifle.magazine, before.rifle.magazine); assert.equal(w.player('a').stats.shots, 0);
  const shot = w.step({ a: { fireHeld: false, yaw: .8, pitch: .2, moveX: 1 } });
  assert.equal(shot.events.filter(e => e.type === 'shot').length, 1); assert.equal(shot.projectiles.length, 1);
  const p = shot.projectiles[0], actor = w.player('a');
  assert.equal(p.ageTicks, 0); assert.equal(p.position.x, actor.player.x); assert.equal(p.position.z, actor.player.z);
  assert.ok(Math.abs(p.velocity.x + Math.sin(.8) * Math.cos(.2) * WEAPONS[id].projectile.speed) < 1e-10);
  assert.ok(Math.abs(p.velocity.y - (Math.sin(.2) * WEAPONS[id].projectile.speed + (WEAPONS[id].projectile.lift || 0))) < 1e-10);
  assert.equal(actor.rifle.throwProgress, .4); assert.equal(actor.rifle.throwReleased, true);
  assert.equal(actor.rifle.magazine, before.rifle.magazine - 1); assert.equal(actor.stats.shots, 1);
  advance(w, follow - 1); assert.equal(w.player('a').rifle.phase, 'throwing');
  advance(w, 1); assert.equal(w.player('a').rifle.phase, 'ready'); assert.equal(w.player('a').rifle.throwProgress, 0);
  advance(w, 120, { fireHeld: true }); assert.equal(w.player('a').stats.shots, 1, 'a press during cooldown cannot queue a throw');
  w.step({ a: { fireHeld: false } }); w.step({ a: { fireHeld: true } });
  advance(w, 120, { fireHeld: true }); assert.equal(w.player('a').stats.shots, 2);
  advance(w, 120, { fireHeld: true }); assert.equal(w.player('a').stats.shots, 2, 'holding cannot prepare a third throw');
 });

 test(`${id} accepted clicks continue without input and preserve the original press cadence`, async t => {
  const w = await world(t, id), { windup, cadence } = timing(id);
  w.step({ a: { fireHeld: true } });
  const first = advance(w, windup);
  assert.equal(first.filter(e => e.type === 'shot').length, 1);
  const firstTick = w.snapshot().tick;
  advance(w, cadence - windup - 1, { fireHeld: false });
  assert.ok(w.checkpoint('a').arsenal.cooldown > 0);
  w.step({ a: { fireHeld: true } });
  assert.equal(w.player('a').rifle.phase, 'throwing'); assert.equal(w.player('a').rifle.throwReleased, false);
  assert.equal(w.player('a').stats.shots, 1);
  assert.equal(advance(w, windup).filter(e => e.type === 'shot').length, 1);
  assert.equal(w.snapshot().tick - firstTick, cadence);
 });

 test(`${id} cancellation on its exact release tick wins and costs no ammunition`, async t => {
  for (const action of ['cancel', 'switch', 'reload', 'pause', 'death', 'reset', 'remove']) {
   const w = await world(t, id), { windup } = timing(id);
   w.step({ a: { fireHeld: true } }); advance(w, windup - 1);
   if (action === 'cancel') w.step({ a: { fireHeld: true, fireCancelled: true } });
   if (action === 'switch') w.step({ a: { weaponId: 'rifle', fireHeld: false } });
   if (action === 'reload') w.step({ a: { reloadPressed: true, fireHeld: true } });
   if (action === 'pause') { w.cancelPreparedAttacks(); w.step(); }
   if (action === 'death') { w.setAlive('a', false); w.step(); }
   if (action === 'reset') { w.resetPlayer('a'); w.step(); }
   if (action === 'remove') { w.removePlayer('a'); w.step(); }
   advance(w, 120, { fireHeld: false });
   assert.equal(w.snapshot().projectiles.length, 0, action);
   if (w.player('a')) { assert.equal(w.player('a').stats.shots, 0, action); assert.equal(w.player('a').inventory[id].magazine, WEAPONS[id].magazineSize, action); assert.equal(w.checkpoint('a').arsenal.pendingThrow, null); }
  }
 });

 test(`${id} release survives pose cancellation and a deep checkpoint cannot advance in prediction`, async t => {
  const w = await world(t, id), { windup } = timing(id);
  w.step({ a: { fireHeld: true } }); advance(w, 5);
  const checkpoint = w.checkpoint('a'); checkpoint.arsenal.pendingThrow.ticks = 999;
  assert.equal(w.checkpoint('a').arsenal.pendingThrow.ticks, 5);
  const copy = w.checkpoint('a'); w.restore('a', copy); copy.arsenal.pendingThrow.ticks = 999;
  const expected = w.checkpoint('a');
  for (let i = 0; i < 120; i++) w.step({ a: { fireHeld: false, fireCancelled: true, reloadPressed: true, weaponId: 'rifle' } }, { weapons: false });
  assert.deepEqual(w.checkpoint('a').arsenal, expected.arsenal); assert.deepEqual(w.checkpoint('a').stats, expected.stats); assert.equal(w.snapshot().projectiles.length, 0);
  advance(w, windup - 5); const flight = w.snapshot().projectiles[0]; assert.ok(flight);
  for (const cancel of ['pause', 'switch', 'reload']) {
   const current = w.checkpoint('a'); current.arsenal.activeId = id; current.arsenal.pendingSwitch = null; current.arsenal.inventory[id].reload = 0;
   current.arsenal.pendingThrow = { weaponId: id, ticks: windup, released: true }; w.restore('a', current);
   if (cancel === 'pause') w.cancelPreparedAttacks();
   else w.step({ a: cancel === 'switch' ? { weaponId: 'rifle' } : { reloadPressed: true } });
   assert.equal(w.checkpoint('a').arsenal.pendingThrow, null); assert.equal(w.snapshot().projectiles[0].id, flight.id); assert.equal(w.player('a').stats.shots, 1);
  }
 });

 test(`${id} rejects empty preparation and rechecks ammunition at release`, async t => {
  const w = await world(t, id), { windup } = timing(id);
  const empty = w.checkpoint('a'); empty.arsenal.inventory[id].magazine = 0; w.restore('a', empty);
  const rejection = w.step({ a: { fireHeld: true } }); assert.equal(rejection.events[0].type, 'empty'); assert.equal(w.checkpoint('a').arsenal.pendingThrow, null);
  w.resetPlayer('a'); w.step({ a: { fireHeld: true } }); advance(w, windup - 1);
  const depleted = w.checkpoint('a'); depleted.arsenal.inventory[id].magazine = 0; w.restore('a', depleted);
  w.step(); assert.equal(w.player('a').stats.shots, 0); assert.equal(w.player('a').rifle.magazine, 0); assert.equal(w.checkpoint('a').arsenal.pendingThrow, null);
 });
}

test('capacity acquired during preparation rejects release without spending or starting cooldown', async t => {
 const w = await world(t, 'lob_bomb');
 const arrow = owner => {
  const state = w.checkpoint(owner); state.arsenal.cooldown = 0; state.arsenal.inventory.bow.magazine = 6; w.restore(owner, state);
  w.step({ [owner]: { fireHeld: true } }); w.step({ [owner]: { fireHeld: false } });
 };
 for (let owner = 0; owner < 6; owner++) {
  const id = `owner-${owner}`; w.addPlayer(id, { x: 10 + owner * 5, y: 80, z: 0 }); w.resetPlayer(id, undefined, 'bow');
  for (let count = 0; count < (owner === 5 ? 7 : 8); count++) arrow(id);
 }
 assert.equal(w.snapshot().projectiles.length, PROJECTILE_LIMITS.world - 1);
 w.step({ a: { fireHeld: true } }); arrow('owner-5');
 assert.equal(w.snapshot().projectiles.length, PROJECTILE_LIMITS.world);
 advance(w, Math.ceil(WEAPONS.lob_bomb.projectile.throw.releaseSeconds / FIXED_DT), { fireHeld: false });
 assert.equal(w.player('a').stats.shots, 0); assert.equal(w.player('a').rifle.reserve, 15); assert.equal(w.checkpoint('a').arsenal.pendingThrow, null);
 assert.equal(w.checkpoint('a').arsenal.cooldown, 0);
 w.step({ a: { fireHeld: false } }); advance(w, 100);
 w.step({ a: { fireHeld: true } }); assert.equal(w.checkpoint('a').arsenal.pendingThrow, null);
 w.clearProjectiles();
 w.step({ a: { fireHeld: false } }); w.step({ a: { fireHeld: true } });
 assert.equal(w.player('a').rifle.phase, 'preparing');
 assert.equal(w.player('a').rifle.reserve, 15); assert.equal(w.player('a').stats.shots, 0);
});

async function duel(t, id) {
 const d = await createFpsDuel({ arena, reconnectSeconds: 20 }); t.after(() => d.dispose()); d.join('a', 'a'); d.join('b', 'b');
 let seq = 0;
 const send = input => d.submitInput('a', { epoch: d.snapshot().epoch, lifeId: d.snapshot().players[0].lifeId, seq: seq++, ...input });
 send({ weaponId: id }); for (let i = 0; i < 61; i++) d.step(); return { d, send };
}
test('room throw snapshots publish preparation and duplicate inputs cannot launch twice', async t => {
 const { d, send } = await duel(t, 'ricochet_disc');
 send({ fireHeld: true }); d.step();
 let actor = d.snapshot().players[0];
 assert.equal(actor.actor.rifle.phase, 'throwing'); assert.equal(actor.actor.rifle.throwProgress, 0); assert.equal(actor.checkpoint.arsenal.pendingThrow.released, false);
 assert.equal(d.submitInput('a', { epoch: d.snapshot().epoch, lifeId: actor.lifeId, seq: 1, fireHeld: true }), false);
 for (let i = 0; i < timing('ricochet_disc').windup; i++) d.step();
 actor = d.snapshot().players[0]; assert.equal(actor.actor.stats.shots, 1); assert.equal(actor.actor.rifle.throwReleased, true); assert.equal(d.snapshot().projectiles.length, 1);
});
test('disconnect, finish and flooded cancellation erase an unreleased throw', async t => {
 for (const action of ['disconnect', 'finish', 'flood']) {
  const { d, send } = await duel(t, 'lob_bomb'); send({ fireHeld: true }); d.step();
  if (action === 'disconnect') { d.setConnected('b', false); for (let i = 0; i < 10; i++) d.step(); d.setConnected('b', true); }
  if (action === 'finish') d.leave('b');
  if (action === 'flood') for (let i = 0; i < 120; i++) send({ fireHeld: true, fireCancelled: i === 100 });
  for (let i = 0; i < 100; i++) d.step();
  assert.equal(d.snapshot().players[0].actor.stats.shots, 0, action); assert.equal(d.snapshot().projectiles.length, 0, action);
  assert.equal(d.snapshot().players[0].checkpoint.arsenal.pendingThrow, null, action);
 }
});
