import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFpsWorld, createFpsSimulation, FIXED_DT, PROJECTILE_LIMITS } from '../src/game/fps/core.js';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { WEAPONS, WEAPON_IDS, WEAPON_MENU_GROUPS, weaponIdForKey } from '../src/game/fps/weapons.js';
const floor = { id: 'floor', x: 0, y: -.3, z: 0, width: 400, height: .6, depth: 400 };
const arena = (solids = [], targets = []) => ({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [floor, ...solids], targets });
const target = (id, x = 0, z = -5) => ({ id, x, y: 1.4, z, width: .8, height: 2, depth: .15, maxHp: 200 });
async function world(t, id = 'bow', map = arena()) { const w = await createFpsWorld(map); t.after(() => w.dispose()); w.addPlayer('a'); w.resetPlayer('a', undefined, id); return w; }
function advance(w, ticks, input) { const events = []; for (let i = 0; i < ticks; i++) events.push(...w.step(input === undefined ? {} : { a: input }).events); return events; }
function launch(w, id = 'bow', ticks = 1) {
 advance(w, ticks, { fireHeld: true });
 if (id === 'bow') return w.step({ a: { fireHeld: false } });
 const timing = WEAPONS[id].projectile.throw;
 advance(w, Math.ceil((timing.holdToAim ? timing.releaseSeconds : timing.windupSeconds) / FIXED_DT), timing.holdToAim ? { fireHeld: false } : undefined);
 return w.snapshot();
}

test('original 28 profiles retain prior fields alongside machine gun penetration and digit selection', async () => {
 const baseline = JSON.parse(await readFile(new URL('./fixtures/fps-original-twenty-eight.json', import.meta.url)));
 assert.deepEqual(WEAPON_IDS.slice(0, 28), Object.keys(baseline));
 const balance = { sniper: { magazineSize: 3 }, flamethrower: { damage: 6 }, dmr: { magazineSize: 5 }, lmg: { magazineSize: 100, damage: 11.2, wallDamage: 28 }, auto_shotgun: { magazineSize: 10 } };
 for (const [id, rule] of Object.entries(baseline)) assert.deepEqual({...WEAPONS[id],assetUrl:rule.assetUrl}, {...rule,...(balance[id] || {}),...(['lmg','laser_lmg'].includes(id)?{penetration:{maxThickness:1.25,damageScale:.65},wallDamage:28}:{})}, id);
 assert.deepEqual(WEAPON_IDS.slice(28), ['bow', 'ricochet_disc', 'lob_bomb']);
 assert.deepEqual(WEAPON_MENU_GROUPS[0], { label: '활 · 투척', ids: WEAPON_IDS.slice(28) });
 assert.deepEqual(Array.from({ length: 10 }, (_, i) => weaponIdForKey(`Digit${(i + 1) % 10}`)), Object.keys(baseline).slice(0, 10));
});

test('bow tap and full charge launch one delayed ballistic arrow with captured attack identity', async t => {
 for (const ticks of [1, 108, 160]) {
  const w = await world(t, 'bow', arena([], [target('victim')]));
  advance(w, ticks, { fireHeld: true });
  assert.equal(w.player('a').stats.shots, 0); assert.equal(w.player('a').rifle.magazine, null);
  assert.equal(w.player('a').rifle.chargeProgress, Math.min(1, ticks / 108));
  const shot = w.step({ a: { fireHeld: false } });
  assert.equal(shot.events.filter(e => e.type === 'shot').length, 1); assert.equal(shot.events.some(e => e.type === 'hit'), false);
  assert.equal(shot.targets[0].hp, 200); assert.equal(shot.projectiles.length, 1); assert.equal(w.player('a').rifle.magazine, null);
  const projectile = shot.projectiles[0];
  assert.equal(projectile.ageTicks, 0); assert.ok(projectile.velocity.z <= -18); assert.ok(projectile.velocity.z >= -42);
  const next = w.step(); assert.ok(next.projectiles[0].position.y < projectile.position.y);
  const events = advance(w, 50);
  const hit = events.find(e => e.type === 'hit'); assert.ok(hit); assert.equal(hit.attackId, 1); assert.equal(hit.weaponId, 'bow');
  assert.equal(hit.damage, ticks >= 108 ? 100 : 30 + 70 / 108); assert.ok(Number.isFinite(hit.nx + hit.ny + hit.nz + hit.x + hit.y + hit.z));
  assert.equal(w.snapshot().projectiles.length, 0); assert.equal(w.player('a').stats.shots, 1); assert.equal(w.player('a').stats.hits, 1);
 }
});

test('missing inputs freeze charge; checkpoint copies and movement prediction cannot mutate combat', async t => {
 const w = await world(t); advance(w, 30, { fireHeld: true });
 const checkpoint = w.checkpoint('a'); const expected = structuredClone(checkpoint.arsenal);
 checkpoint.arsenal.charge.ticks = 100; assert.equal(w.checkpoint('a').arsenal.charge.ticks, 30);
 advance(w, 200); assert.deepEqual(w.checkpoint('a').arsenal, expected);
 const restored = w.checkpoint('a'); w.restore('a', restored); restored.arsenal.charge.ticks = 1;
 assert.equal(w.checkpoint('a').arsenal.charge.ticks, 30);
 for (let i = 0; i < 120; i++) assert.equal(w.step({ a: { fireHeld: false, fireCancelled: true, reloadPressed: true, weaponId: 'lob_bomb' } }, { weapons: false }).events.some(e => e.type === 'shot'), false);
 assert.deepEqual(w.checkpoint('a').arsenal, expected);
 w.step({ a: { fireHeld: false } });
 const flight = structuredClone(w.snapshot().projectiles), combat = w.checkpoint('a');
 for (let i = 0; i < 240; i++) w.step({ a: { fireHeld: true, reloadPressed: true } }, { weapons: false });
 assert.deepEqual(w.snapshot().projectiles, flight); assert.deepEqual(w.checkpoint('a').arsenal, combat.arsenal); assert.deepEqual(w.checkpoint('a').stats, combat.stats);
});

test('cancel, switch, death and reset suppress charged release', async t => {
 for (const action of ['cancel', 'switch', 'death', 'reset']) {
  const w = await world(t); advance(w, 50, { fireHeld: true });
  if (action === 'cancel') w.step({ a: { fireCancelled: true, fireHeld: false } });
  if (action === 'switch') w.step({ a: { weaponId: 'rifle', fireHeld: false } });
  if (action === 'death') w.setAlive('a', false);
  if (action === 'reset') w.resetPlayer('a');
  assert.equal(w.checkpoint('a').arsenal.charge, null, action);
  w.step({ a: { fireHeld: false } }); assert.equal(w.player('a').stats.shots, 0, action); assert.equal(w.snapshot().projectiles.length, 0);
 }
 const w = await world(t); advance(w, 10, { fireHeld: true }); w.cancelPreparedAttacks();
 assert.equal(w.player('a').rifle.phase, 'ready'); assert.equal(w.step({ a: { fireHeld: false } }).events.some(e => e.type === 'shot'), false);
});

test('radius-aware sweeps stop at thin cover, including a muzzle obstruction, and hit an edge grazing target', async t => {
 for (const z of [-.08, -2]) {
  const w = await world(t, 'bow', arena([{ id: 'thin', x: 0, y: 2, z, width: 4, height: 4, depth: .015 }], [target('victim')]));
  launch(w, 'bow', 108); const events = advance(w, 30);
  assert.equal(events.filter(e => e.type === 'projectile-impact').length, 1); assert.equal(w.snapshot().targets[0].hp, 200); assert.equal(w.snapshot().projectiles.length, 0);
 }
 const grazing = { ...target('edge', .19, -1), width: .3 };
 const w = await world(t, 'bow', arena([], [grazing])); launch(w, 'bow', 108);
 assert.equal(advance(w, 10).filter(e => e.type === 'hit').length, 1);
});

test('earliest contact and exact contact ties use stable victim IDs', async t => {
 const w = await world(t, 'bow', arena([], [target('z-last', 0, -2), target('a-first', 0, -2), target('nearer', 0, -1)]));
 launch(w, 'bow', 108); assert.equal(advance(w, 20).find(e => e.type === 'hit').targetId, 'nearer');
 const tie = await world(t, 'bow', arena([], [target('z-last', 0, -2), target('a-first', 0, -2)]));
 launch(tie, 'bow', 108); assert.equal(advance(tie, 20).find(e => e.type === 'hit').targetId, 'a-first');
});

test('disc reflects within its traveled segment and stops after two wall bounces', async t => {
 const walls = [-2, 2].map((z, i) => ({ id: `wall-${i}`, x: 0, y: 2, z, width: 5, height: 4, depth: .02 }));
 const w = await world(t, 'ricochet_disc', arena(walls)); launch(w, 'ricochet_disc');
 const events = advance(w, 100); const bounces = events.filter(e => e.type === 'projectile-bounce');
 assert.equal(bounces.length, 2); assert.deepEqual(bounces.map(e => e.bounces), [1, 2]);
 assert.ok(bounces[0].nz > .9); assert.ok(bounces[1].nz < -.9); assert.equal(w.snapshot().projectiles.length, 0);
 assert.equal(events.filter(e => e.type === 'projectile-impact').length, 1);
 const reflected = await world(t, 'ricochet_disc', arena([walls[0]], [target('behind', 0, 2)]));
 launch(reflected, 'ricochet_disc'); const hits = advance(reflected, 60).filter(e => e.type === 'hit');
 assert.equal(hits.length, 1); assert.equal(hits[0].damage, 55); assert.equal(hits[0].targetId, 'behind');
});

test('bomb has a real fuse, settles without contact damage, and splash respects cover and owner immunity', async t => {
 const wall = { id: 'wall', x: 0, y: 2, z: -2, width: 10, height: 5, depth: .1 };
 const visible = { ...target('visible', 1, -.4), y: 2 }, hidden = { ...target('hidden', 0, -3.3), y: 2 };
 const w = await world(t, 'lob_bomb', arena([wall], [visible, hidden])); launch(w, 'lob_bomb');
 const early = advance(w, 161); assert.equal(early.some(e => e.type === 'hit'), false);
 assert.equal(w.snapshot().projectiles[0].settled, true); assert.equal(w.snapshot().targets[0].hp, 200);
 const explosion = w.step(); assert.equal(explosion.events.filter(e => e.type === 'projectile-explosion').length, 1);
 const hits = explosion.events.filter(e => e.type === 'hit'); assert.deepEqual(hits.map(e => e.targetId), ['visible']);
 assert.ok(hits[0].damage > 0 && hits[0].damage <= 90); assert.equal(explosion.targets.find(t => t.id === 'hidden').hp, 200);
 assert.equal(explosion.projectiles.length, 0); assert.equal(advance(w, 50).some(e => e.type === 'hit'), false);
});

test('flight persists across switching and is removed on owner death, reset, removal and world reset', async t => {
 const w = await world(t); launch(w); const firstId = w.snapshot().projectiles[0].id;
 w.step({ a: { weaponId: 'rifle' } }); assert.equal(w.snapshot().projectiles[0].id, firstId);
 w.setAlive('a', false); assert.equal(w.snapshot().projectiles.length, 0);
 for (const action of ['resetPlayer', 'removePlayer', 'reset', 'clearProjectiles']) {
  if (!w.player('a')) w.addPlayer('a'); w.resetPlayer('a', undefined, 'bow'); launch(w);
  assert.notEqual(w.snapshot().projectiles[0].id, firstId);
  w[action]('a'); assert.equal(w.snapshot().projectiles.length, 0, action);
 }
});

test('owner and global projectile admission limits reject before spending ammo or shot counts', async t => {
 const w = await world(t, 'bow', arena());
 const fill = id => { const state = w.checkpoint(id); state.arsenal.cooldown = 0; w.restore(id, state); w.step({ [id]: { fireHeld: true } }); w.step({ [id]: { fireHeld: false } }); };
 w.resetPlayer('a', { x: 0, y: 80, z: 0 }, 'bow');
 for (let i = 0; i < PROJECTILE_LIMITS.owner; i++) fill('a');
 assert.equal(w.snapshot().projectiles.length, PROJECTILE_LIMITS.owner); fill('a');
 assert.equal(w.player('a').stats.shots, PROJECTILE_LIMITS.owner); assert.equal(w.player('a').rifle.magazine, null);
 for (let owner = 1; owner < 6; owner++) { const id = `owner-${owner}`; w.addPlayer(id, { x: owner * 10, y: 80, z: 0 }); w.resetPlayer(id, undefined, 'bow'); for (let i = 0; i < PROJECTILE_LIMITS.owner; i++) fill(id); }
 assert.equal(w.snapshot().projectiles.length, PROJECTILE_LIMITS.world);
 w.addPlayer('overflow', { x: 90, y: 80, z: 0 }); w.resetPlayer('overflow', undefined, 'bow'); fill('overflow');
 assert.equal(w.player('overflow').stats.shots, 0); assert.equal(w.player('overflow').rifle.magazine, null);
});

test('new magazines reload independently and training exports authoritative flight', async t => {
 for (const id of ['ricochet_disc']) {
  const w = await world(t, id); assert.equal(w.player('a').rifle.magazine, 10); assert.equal(w.player('a').rifle.reserve, 15); launch(w, id); assert.equal(w.player('a').rifle.magazine, WEAPONS[id].magazineSize - 1);
  w.step({ a: { reloadPressed: true } }); assert.equal(w.player('a').rifle.phase, 'reloading');
  advance(w, 120); assert.equal(w.player('a').rifle.magazine, 10); assert.equal(w.player('a').rifle.reserve, 14);
 }
 const sim = await createFpsSimulation(arena()); t.after(() => sim.dispose());
 const saved = sim.checkpoint(); saved.arsenal.activeId = 'bow'; sim.restore(saved);
 sim.step({ fireHeld: true }); assert.equal(sim.step({ fireHeld: false }).projectiles.length, 1); sim.reset(); assert.equal(sim.snapshot().projectiles.length, 0);
});

async function duel(t) {
 const d = await createFpsDuel({ arena: arena(), reconnectSeconds: 20 }); t.after(() => d.dispose()); d.join('a', 'a'); d.join('b', 'b');
 let seq = 0;
 const send = input => d.submitInput('a', { epoch: d.snapshot().epoch, lifeId: d.snapshot().players[0].lifeId, seq: seq++, ...input });
 send({ weaponId: 'bow' }); for (let i = 0; i < 61; i++) d.step();
 return { d, send };
}

test('duel compaction preserves a tap before a long neutral tail and never invents held time', async t => {
 const { d, send } = await duel(t);
 for (let i = 0; i < 120; i++) send({ weaponId: 'bow', fireHeld: i === 0 });
 const before = d.snapshot().tick;
 d.step(); assert.equal(d.snapshot().players[0].actor.stats.shots, 0); assert.equal(d.snapshot().players[0].actor.rifle.chargeProgress, 1 / 108);
 d.step(); assert.equal(d.snapshot().players[0].actor.stats.shots, 1);
 for (let i = 0; i < 10; i++) d.step();
 assert.equal(d.snapshot().tick - before, 12); assert.equal(d.snapshot().players[0].ack, 120);
 const shot = d.snapshot().events.find(e => e.type === 'shot'); assert.equal(shot.charge, 1 / 108);
 for (let i = 0; i < 80; i++) d.step();
 for (let i = 0; i < 120; i++) send({ weaponId: 'bow', fireHeld: i < 100, fireCancelled: i === 100 });
 for (let i = 0; i < 12; i++) d.step();
 assert.equal(d.snapshot().players[0].actor.stats.shots, 1); assert.equal(d.snapshot().players[0].actor.rifle.phase, 'ready');
});

test('duel disconnect freezes flight and cancels charge; finish and rematch clear every projectile', async t => {
 const { d, send } = await duel(t); send({ fireHeld: true }); d.step(); send({ fireHeld: false }); d.step();
 const flight = structuredClone(d.snapshot().projectiles); assert.equal(flight.length, 1);
 d.setConnected('b', false); for (let i = 0; i < 50; i++) d.step(); assert.deepEqual(d.snapshot().projectiles, flight);
 d.setConnected('b', true); d.step(); assert.notDeepEqual(d.snapshot().projectiles, flight);
 for (let i = 0; i < 70; i++) d.step(); send({ fireHeld: true }); d.step(); assert.equal(d.snapshot().players[0].actor.rifle.phase, 'charging');
 d.setConnected('b', false); assert.equal(d.snapshot().players[0].actor.rifle.phase, 'ready'); d.setConnected('b', true);
 send({ fireHeld: false }); d.step(); assert.equal(d.snapshot().players[0].actor.stats.shots, 1);
 send({ fireHeld: true }); d.step(); send({ fireHeld: false }); d.step(); assert.equal(d.snapshot().projectiles.length, 1);
 d.leave('b'); assert.equal(d.snapshot().phase, 'finished'); assert.equal(d.snapshot().projectiles.length, 0);
 d.setConnected('b', true); const epoch = d.snapshot().epoch; d.voteRematch('a', epoch); d.voteRematch('b', epoch);
 assert.equal(d.snapshot().epoch, epoch + 1); assert.deepEqual(d.snapshot().projectiles, []); assert.equal(d.snapshot().players[0].actor.rifle.chargeProgress, 0);
 assert.equal(d.submitInput('a', { epoch, lifeId: 1, seq: 999, fireHeld: true }), false);
});

test('compaction favors the newest complete gesture and preserves its aim', async t => {
 const { d, send } = await duel(t);
 for (let i = 0; i < 120; i++) send({ weaponId: 'bow', fireHeld: i % 2 === 0, yaw: i * .01 });
 for (let i = 0; i < 12; i++) d.step();
 const shots = d.snapshot().events.filter(e => e.type === 'shot');
 assert.equal(shots.length, 1); assert.ok(Math.abs(shots[0].dx + Math.sin(1.19)) < 1e-6);
 assert.equal(shots[0].charge, 1 / 108); assert.equal(d.snapshot().players[0].ack, 120);
});

test('compaction replaces an active bow charge with the newest complete gesture without an old shot', async t => {
 for (const chargeTicks of [30, 108]) {
  const { d, send } = await duel(t);
  for (let i = 0; i < chargeTicks; i++) { send({ fireHeld: true }); d.step(); }
  assert.equal(d.snapshot().players[0].actor.rifle.chargeProgress, chargeTicks / 108);
  for (let i = 0; i < 120; i++) send({ fireHeld: i % 2 === 1, yaw: i * .01 });
  const before = d.snapshot().tick;
  d.step();
  assert.equal(d.snapshot().players[0].actor.stats.shots, 0, 'the discarded charge must not fire at its retained predecessor release');
  for (let i = 1; i < 12 && d.snapshot().players[0].ack < chargeTicks + 120; i++) d.step();
  const snapshot = d.snapshot(), shots = snapshot.events.filter(e => e.type === 'shot');
  assert.equal(snapshot.players[0].ack, chargeTicks + 120, 'the newer open press must be consumed within the frame budget');
  assert.ok(snapshot.tick - before <= 12);
  assert.equal(shots.length, 1);
  assert.ok(Math.abs(shots[0].dx + Math.sin(1.18)) < 1e-6, 'the newest complete release supplies the shot aim');
  assert.equal(shots[0].charge, 1 / 108, 'discarded held frames do not add charge');
 }
});

test('compaction preserves a latest release of an authoritative full bow charge', async t => {
 for (const newerOpen of [false, true]) {
  const { d, send } = await duel(t);
  for (let i = 0; i < 108; i++) { send({ fireHeld: true }); d.step(); }
  for (let i = 0; i < 120; i++) send({ fireHeld: newerOpen && i === 119, yaw: i === 0 ? .7 : 1.5 });
  for (let i = 0; i < 12; i++) d.step();
  const snapshot = d.snapshot(), shots = snapshot.events.filter(e => e.type === 'shot');
  assert.equal(shots.length, 1); assert.equal(shots[0].charge, 1);
  assert.ok(Math.abs(shots[0].dx + Math.sin(.7)) < 1e-6);
  assert.equal(snapshot.players[0].ack, 228);
 }
});

test('compaction preserves cancel, reload and weapon boundaries for an authoritative bow charge', async t => {
 for (const control of [{ fireCancelled: true }, { weaponId: 'rifle' }]) {
  const { d, send } = await duel(t);
  for (let i = 0; i < 30; i++) { send({ fireHeld: true }); d.step(); }
  for (let i = 0; i < 120; i++) send({ fireHeld: i < 100, ...(i === 100 ? control : {}) });
  for (let i = 0; i < 12; i++) d.step();
  const snapshot = d.snapshot();
  assert.equal(snapshot.players[0].actor.stats.shots, 0);
  assert.equal(snapshot.players[0].actor.rifle.chargeProgress, 0);
  assert.equal(snapshot.players[0].ack, 150);
 }
});

test('bomb travels through victim contact and only settles on solid geometry', async t => {
 const w = await world(t, 'lob_bomb', arena([], [{ ...target('body', 0, -1.5), height: 4, y: 2 }]));
 launch(w, 'lob_bomb'); const events = advance(w, 25);
 assert.equal(events.some(e => e.type === 'hit'), false);
 const bomb = w.snapshot().projectiles[0]; assert.equal(bomb.settled, false); assert.ok(bomb.position.z < -2);
});

test('bow charges without ammunition, finite flights expire, and movement-only bow flooding keeps ack 228', async t => {
 const w = await world(t); const state = w.checkpoint('a'); state.arsenal.inventory.bow.magazine = 0; w.restore('a', state);
 launch(w); assert.equal(w.player('a').rifle.phase, 'ready'); assert.equal(w.player('a').stats.shots, 1);
 w.resetPlayer('a', { x: 0, y: 100, z: 0 }, 'bow'); launch(w); advance(w, 480); assert.equal(w.snapshot().projectiles.length, 0);
 const { d, send } = await duel(t); const initial = d.snapshot().players[0].ack;
 for (let i = 0; i < 240; i++) send({ weaponId: 'bow', moveX: 1 });
 d.step(); assert.equal(d.snapshot().players[0].ack, initial + 229); assert.equal(d.snapshot().players[0].actor.stats.shots, 0);
 for (let i = 0; i < 11; i++) d.step(); assert.equal(d.snapshot().players[0].ack, initial + 240);
});
