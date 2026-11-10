import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createFpsWorld, createFpsSimulation, FIXED_DT, BEAM_HOLD_TICKS } from '../src/game/fps/core.js';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { FpsDuelClient } from '../src/game/fps/duel-client.js';
import { FirearmEffects } from '../src/game/fps/firearm-effects.js';
import { FpsPresentation } from '../src/game/fps/presentation.js';
import { WEAPONS, WEAPON_IDS } from '../src/game/fps/weapons.js';
import { reloadLabel } from '../src/game/fps/rifle-motion.js';

const ids = ['laser_smg', 'laser_rifle', 'laser_lmg'];
const arena = { spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [{ id: 'floor', x: 0, y: -.3, z: 0, width: 80, height: .6, depth: 80 }], targets: [] };
const input = { fireHeld: true, yaw: 0, pitch: 0 };
const equip = (world, id = 'a', weaponId = 'laser_smg') => {
  const checkpoint = world.checkpoint(id);
  checkpoint.arsenal.activeId = weaponId;
  world.restore(id, checkpoint);
};
const setup = async t => {
  const world = await createFpsWorld(arena);
  world.addPlayer('a'); equip(world);
  t.after(() => world.dispose());
  return world;
};
const ray = { weaponId: 'laser_smg', remainingTicks: 18, x: 0, y: 1.6, z: 0, dx: 0, dy: 0, dz: -1, distance: 8, contact: { kind: 'miss' } };

test('hold lease survives short gaps and expires at exactly eighteen missing ticks without extra shots', async t => {
  const world = await setup(t);
  assert.equal(world.step({ a: input }).players[0].beam.remainingTicks, BEAM_HOLD_TICKS);
  for (let i = 1; i < BEAM_HOLD_TICKS; i++) {
    const actor = world.step().players[0];
    assert.equal(actor.beam.remainingTicks, BEAM_HOLD_TICKS - i);
    assert.equal(actor.stats.shots, 1);
  }
  assert.equal(world.step().players[0].beam, null);
  assert.ok(world.step({ a: input }).players[0].beam);
  assert.equal(world.step({ a: { fireHeld: false } }).players[0].beam, null);
});

test('authoritative held geometry follows new aim on a tick with no damage shot', async t => {
  const world = await setup(t);
  const first = world.step({ a: input });
  const next = world.step({ a: { ...input, yaw: .3, pitch: .15 } });
  assert.equal(next.events.some(event => event.type === 'shot' || event.type === 'hit'), false);
  assert.equal(next.players[0].rifle.magazine, first.players[0].rifle.magazine);
  assert.notEqual(next.players[0].beam.dx, first.players[0].beam.dx);
  assert.notEqual(next.players[0].beam.dy, first.players[0].beam.dy);
  assert.equal(next.players[0].beam.remainingTicks, 18);
});

for (const id of ids) test(`${id} keeps cadence damage and ammo while aim follows between shots`, async t => {
  const world = await createFpsWorld({ ...arena, targets: [{ id: 'target', x: 0, y: 1.6, z: -6, width: 6, height: 3, depth: 1, maxHp: 10000 }] });
  t.after(() => world.dispose()); world.addPlayer('a'); equip(world, 'a', id);
  const shotTicks = [];
  for (let tick = 0; tick < 120; tick++) {
    const state = world.step({ a: input });
    if (state.events.some(event => event.type === 'shot')) shotTicks.push(tick);
    assert.ok(state.players[0].beam);
  }
  const interval = Math.ceil(WEAPONS[id].shotInterval / FIXED_DT - 1e-9);
  assert.deepEqual(shotTicks, Array.from({ length: Math.ceil(120 / interval) }, (_, i) => i * interval));
  const before = world.snapshot();
  assert.equal(before.players[0].rifle.magazine, WEAPONS[id].magazineSize - shotTicks.length);
  assert.equal(before.targets[0].hp, 10000 - shotTicks.length * WEAPONS[id].damage);
  const first = world.previewBeam('a', input);
  const second = world.previewBeam('a', { ...input, yaw: .4, pitch: .2 });
  assert.notEqual(first.dx, second.dx); assert.notEqual(first.dy, second.dy);
  assert.deepEqual(world.snapshot(), before);
  assert.equal(WEAPONS[id].hipSpread + WEAPONS[id].aimSpread + WEAPONS[id].visualRecoil + WEAPONS[id].cameraRecoil, 0);
});

test('release reload switch empty death pause and reset stop beams, and checkpoint is isolated', async t => {
  const world = await setup(t);
  world.step({ a: input });
  const saved = world.checkpoint('a');
  const original = structuredClone(saved);
  saved.arsenal.beamHold.remainingTicks = 1;
  assert.equal(world.checkpoint('a').arsenal.beamHold.remainingTicks, 18);
  for (const stop of [{ fireHeld: false }, { ...input, reloadPressed: true }, { ...input, weaponId: 'laser_rifle' }]) {
    world.restore('a', original);
    assert.equal(world.previewBeam('a', stop), null);
    assert.equal(world.step({ a: stop }).players[0].beam, null);
  }
  world.restore('a', original); original.arsenal.beamHold.remainingTicks = 2;
  assert.equal(world.player('a').beam.remainingTicks, 18);
  const lastRound = world.checkpoint('a');
  lastRound.arsenal.inventory.laser_smg.magazine = 1; lastRound.arsenal.cooldown = 0;
  world.restore('a', lastRound);
  assert.equal(world.step({ a: input }).players[0].beam, null);
  assert.equal(world.previewBeam('a', input), null);
  world.restore('a', original); world.setAlive('a', false);
  assert.equal(world.player('a').beam, null); assert.equal(world.previewBeam('a', input), null);
  world.resetPlayer('a', arena.spawn, 'laser_smg'); world.step({ a: input }); world.stopBeams();
  assert.equal(world.player('a').beam, null);
  world.step({ a: input }); world.reset(); assert.equal(world.player('a').beam, null);
  const simulation = await createFpsSimulation(arena); t.after(() => simulation.dispose());
  const state = simulation.checkpoint(); state.arsenal.activeId = 'laser_smg'; simulation.restore(state);
  assert.ok(simulation.step(input).beam); simulation.stopBeams(); assert.equal(simulation.snapshot().beam, null);
});

test('read-only preview uses current proxy pose and victim identity, excludes self dead disappeared and respects walls', async t => {
  const world = await setup(t);
  const before = world.checkpoint('a');
  const proxy = (id, x, z, alive = true, stance = 'standing') => ({ id, player: { x, y: 0, z, alive, stance } });
  world.setQueryPlayers([proxy('a', 0, -1), proxy('b', 0, -3)]);
  let beam = world.previewBeam('a', input);
  assert.equal(beam.contact.kind, 'victim'); assert.equal(beam.contact.targetId, 'b'); assert.ok(beam.distance < 3);
  world.setQueryPlayers([proxy('b', 0, -8)]);
  beam = world.previewBeam('a', input); assert.equal(beam.contact.targetId, 'b'); assert.ok(beam.distance > 7);
  world.setQueryPlayers([proxy('b', 3, -8)]); assert.equal(world.previewBeam('a', input).contact.kind, 'miss');
  world.setQueryPlayers([proxy('b', 0, -3, true, 'crouched')]); assert.equal(world.previewBeam('a', input).contact.kind, 'miss');
  world.setQueryPlayers([proxy('b', 0, -3, false)]); assert.equal(world.previewBeam('a', input).contact.kind, 'miss');
  for (let i = 0; i < 100; i++) world.setQueryPlayers([proxy(`b${i}`, 0, -3)]);
  world.setQueryPlayers([]); assert.equal(world.previewBeam('a', input).contact.kind, 'miss');
  assert.deepEqual(world.checkpoint('a'), before); assert.equal(world.snapshot().players.length, 1);
  const blocked = await createFpsWorld({ ...arena, solids: [...arena.solids, { id: 'wall', x: 0, y: 1.5, z: -2, width: 4, height: 3, depth: .2 }] });
  t.after(() => blocked.dispose()); blocked.addPlayer('a'); equip(blocked); blocked.setQueryPlayers([proxy('b', 0, -3)]);
  beam = blocked.previewBeam('a', input); assert.equal(beam.contact.kind, 'surface'); assert.equal(beam.contact.solidId, 'wall'); assert.ok(beam.distance < 2);
  const close = blocked.checkpoint('a'); close.position.z = -1.75; blocked.restore('a', close);
  beam = blocked.previewBeam('a', input); assert.equal(beam.blockedByMuzzle, true); assert.ok(beam.distance < .3);
});

const send = (duel, id, seq, extra) => assert.equal(duel.submitInput(id, { epoch: 1, lifeId: 1, seq, ...extra }), true);
test('backlog compaction respects continuous release and preserves pulse fire jump and reload', async t => {
  for (const weaponId of ['laser_smg', 'laser_pistol']) {
    const duel = await createFpsDuel({ arena }); t.after(() => duel.dispose()); duel.join('a', 'A'); duel.join('b', 'B');
    send(duel, 'a', 0, { weaponId }); duel.step(); for (let i = 0; i < 65; i++) duel.step();
    for (let seq = 1; seq <= 40; seq++) send(duel, 'a', seq, { weaponId, fireHeld: seq === 1, jumpPressed: seq === 1 });
    let state = duel.step(), actor = state.players[0].actor;
    assert.ok(state.events.some(event => event.type === 'jump'));
    assert.equal(actor.stats.shots, weaponId === 'laser_smg' ? 0 : 1); assert.equal(actor.beam, null);
    for (let i = 0; i < 12; i++) duel.step();
    send(duel, 'a', 41, { weaponId, fireHeld: true }); duel.step();
    for (let seq = 42; seq < 82; seq++) send(duel, 'a', seq, { weaponId, reloadPressed: seq === 42 });
    state = duel.step(); assert.equal(state.players[0].actor.rifle.phase, 'reloading'); assert.equal(state.players[0].actor.beam, null);
  }
});

test('disconnect and finish clear frozen authority snapshots and rematch starts stopped', async t => {
  const duel = await createFpsDuel({ arena, winKills: 1 }); t.after(() => duel.dispose()); duel.join('a', 'A'); duel.join('b', 'B');
  for (const id of ['a', 'b']) send(duel, id, 0, { weaponId: 'laser_rifle' });
  duel.step(); for (let i = 0; i < 65; i++) duel.step();
  for (const id of ['a', 'b']) send(duel, id, 1, { fireHeld: true });
  assert.ok(duel.step().players.every(player => player.actor.beam));
  duel.setConnected('b', false); assert.ok(duel.snapshot().players.every(player => player.actor.beam === null));
  duel.setConnected('b', true); assert.ok(duel.snapshot().players.every(player => player.actor.beam === null));
  let state;
  for (let seq = 2; seq < 120; seq++) {
    send(duel, 'a', seq, input); state = duel.step(); if (state.phase === 'finished') break;
  }
  assert.equal(state.phase, 'finished'); assert.ok(state.players.every(player => player.actor.beam === null));
  assert.equal(state.players.find(player => player.id === 'b').hp, 0);
  duel.voteRematch('a', 1); duel.voteRematch('b', 1);
  assert.equal(duel.snapshot().epoch, 2); assert.ok(duel.snapshot().players.every(player => player.actor.beam === null));
});

async function clientSetup(t) {
  let now = 1000;
  const authority = await createFpsWorld(arena); authority.addPlayer('a'); authority.addPlayer('b', { x: 0, y: 0, z: -4 });
  equip(authority, 'a'); equip(authority, 'b'); authority.step({ a: input, b: input });
  const client = new FpsDuelClient({ now: () => now });
  client.session = { playerId: 'a', roomCode: 'TEST', resumeToken: 'test' }; client.connected = true;
  client.world = await createFpsWorld(arena); client.world.addPlayer('a');
  t.after(() => { client.close(); authority.dispose(); });
  const frame = (tick, ack = 0) => ({ tick, epoch: 1, phase: 'playing', pausedForReconnect: false, players: ['a', 'b'].map(id => ({ id, hp: 100, connected: true, lifeId: 1, ack, actor: authority.player(id), checkpoint: authority.checkpoint(id) })) });
  client.accept(frame(1));
  return { client, authority, frame, setNow: value => { now = value; } };
}

test('freshness only advances on new ticks and duplicate or older snapshots cannot revive stopped beams', async t => {
  const { client, frame, setNow } = await clientSetup(t);
  assert.ok(client.previewBeam(input)); assert.equal(client.remoteBeams().length, 1);
  const initial = structuredClone(frame(1));
  setNow(1149); assert.equal(client.accept(initial), false); assert.equal(client.remoteBeams().length, 1);
  setNow(1150); assert.equal(client.previewBeam(input), null); assert.deepEqual(client.remoteBeams(), []);
  client.accept(frame(2)); assert.ok(client.previewBeam(input));
  const stop = frame(3); stop.players[1].actor.beam = null; client.accept(stop);
  assert.deepEqual(client.remoteBeams(), []); assert.equal(client.accept(initial), false); assert.deepEqual(client.remoteBeams(), []);
  const duplicate = frame(3); assert.equal(client.accept(duplicate), false); assert.deepEqual(client.remoteBeams(), []);
  const paused = frame(4); paused.pausedForReconnect = true; client.accept(paused);
  assert.equal(client.previewBeam(input), null); assert.equal(client.accept(duplicate), false);
  const sameTickActive = frame(4); assert.equal(client.accept(sameTickActive), false); assert.equal(client.previewBeam(input), null);
  const nextEpoch = frame(0); nextEpoch.epoch = 2; client.accept(nextEpoch);
  assert.equal(client.acceptedBeamFrame.epoch, 2); assert.equal(client.accept(initial), false);
});

test('local preview follows frame aim and release while pending reload or switch survives prediction until ack', async t => {
  const { client, frame, setNow } = await clientSetup(t);
  const original = client.world.checkpoint('a');
  const proxy = [{ id: 'b', player: { x: 0, y: 0, z: -2, alive: true } }];
  assert.equal(client.previewBeam(input, proxy).contact.targetId, 'b');
  assert.notEqual(client.previewBeam({ ...input, yaw: .2 }, proxy).dx, 0);
  assert.deepEqual(client.world.checkpoint('a'), original);
  assert.equal(client.previewBeam({ fireHeld: false }), null);
  client.advance({ ...input, reloadPressed: true });
  assert.equal(client.localActor().rifle.phase, 'ready'); assert.equal(client.previewBeam(input), null);
  client.accept(frame(2)); assert.equal(client.previewBeam(input), null);
  client.accept(frame(3, client.seq)); assert.ok(client.previewBeam(input));
  client.advance({ ...input, weaponId: 'laser_rifle' }); assert.equal(client.previewBeam(input), null);
  client.accept(frame(4)); assert.equal(client.previewBeam(input), null);
  client.accept(frame(5, client.seq)); assert.ok(client.previewBeam(input));
  client.connected = false; assert.equal(client.previewBeam(input), null); assert.deepEqual(client.remoteBeams(), []);
  client.connected = true; const dead = frame(6); dead.players[0].hp = 0; client.accept(dead); assert.equal(client.previewBeam(input), null);
  const short = frame(7); short.players[1].actor.beam.remainingTicks = 2; client.accept(short);
  setNow(1017); assert.equal(client.remoteBeams().length, 1);
  setNow(1150); assert.deepEqual(client.remoteBeams(), []);
  client.close(); assert.equal(client.previewBeam(input), null); assert.deepEqual(client.remoteBeams(), []);
});

test('fresh low-remaining snapshots bridge to renewals without flicker and stops still win', async t => {
  const {client,frame,setNow}=await clientSetup(t);
  const low=frame(2);low.players[1].actor.beam.remainingTicks=1;client.accept(low);
  setNow(1040);assert.equal(client.remoteBeams().length,1);
  const renewed=frame(3);renewed.players[1].actor.beam.remainingTicks=18;client.accept(renewed);
  setNow(1100);assert.equal(client.remoteBeams().length,1);
  const stopped=frame(4);stopped.players[1].actor.beam=null;client.accept(stopped);
  assert.deepEqual(client.remoteBeams(),[]);assert.equal(client.accept(low),false);assert.deepEqual(client.remoteBeams(),[]);
  const active=frame(5);client.accept(active);setNow(1249);assert.equal(client.remoteBeams().length,1);
  client.accept(active);setNow(1250);assert.deepEqual(client.remoteBeams(),[]);
});

test('query poses expose the exact rendered remote transform and stance', () => {
  const root = new THREE.Group(); root.position.set(1.25, .1, -3.75); root.rotation.y = .34;
  const presentation = { duelActors: new Map([['b', { root, pitch: .2, stance: 'crouched' }]]) };
  const pose = FpsPresentation.prototype.queryPlayers.call(presentation)[0];
  assert.deepEqual(pose, { id: 'b', player: { x: 1.25, y: .1, z: -3.75, yaw: .34, pitch: .2, stance: 'crouched', alive: true } });
  root.visible = false; assert.equal(FpsPresentation.prototype.queryPlayers.call(presentation)[0].player.alive, false);
});

test('persistent effects replace one beam per actor, follow paths and clean without trails', () => {
  for (const reducedMotion of [false, true]) {
    const scene = new THREE.Scene(), effects = new FirearmEffects(scene, { reducedMotion });
    for (const weaponId of ids) assert.equal(effects.emit({ type: 'shot', ...ray, weaponId }), false);
    effects.setBeams([{ actorId: 'a', beam: ray }]); effects.update(0);
    assert.equal(effects.inspect().continuousBeams.length, 1); assert.equal(effects.inspect().beams.length, 0);
    const record = effects.continuousBeams.get('a');
    for (let i = 0; i < 300; i++) {
      effects.setBeams([{ actorId: 'a', beam: { ...ray, dx: .2, distance: i + 1 } }]); effects.update(.016);
      assert.equal(effects.continuousBeams.get('a'), record);
    }
    let state = effects.inspect(); assert.equal(state.continuousBeams.length, 1); assert.deepEqual(state.continuousBeams[0].endpoint, [60, 1.6, -300]);
    effects.setBeams(Array.from({ length: 100 }, (_, i) => ({ actorId: String(i), beam: ray }))); effects.update(0);
    assert.equal(effects.inspect().continuousBeams.length, effects.inspect().capacities.continuousBeams);
    effects.setBeams(null); assert.deepEqual(effects.inspect().continuousBeams, []); assert.equal(scene.children[0].count, 0);
    effects.setBeams([{ actorId: 'a', beam: ray }]); effects.update(0); effects.clear(); assert.deepEqual(effects.inspect().continuousBeams, []);
    effects.dispose(); effects.setBeams([{ actorId: 'a', beam: ray }]); assert.deepEqual(effects.inspect().continuousBeams, []); assert.equal(scene.children.length, 0);
  }
});

test('simulation lifecycle stops produce an empty effect set in the same render update', async t => {
  const world = await setup(t), effects = new FirearmEffects(new THREE.Scene()); t.after(() => effects.dispose());
  world.step({ a: input }); const held = world.checkpoint('a');
  const render = () => { effects.setBeams([{ actorId: 'a', beam: world.player('a').beam }]); effects.update(0); return effects.inspect().continuousBeams; };
  const stops = [
    () => world.step({ a: { fireHeld: false } }),
    () => world.step({ a: { ...input, reloadPressed: true } }),
    () => world.step({ a: { ...input, weaponId: 'laser_rifle' } }),
    () => { const last = world.checkpoint('a'); last.arsenal.inventory.laser_smg.magazine = 1; last.arsenal.cooldown = 0; world.restore('a', last); world.step({ a: input }); },
    () => world.setAlive('a', false),
    () => world.stopBeams(),
    () => world.reset(),
  ];
  for (const stop of stops) {
    world.restore('a', held); assert.equal(render().length, 1);
    stop(); assert.deepEqual(render(), []); assert.equal(effects.inspect().beams.length, 0);
  }
});

test('continuous paths use projected muzzle and obstruction rules while seven pulse weapons still emit finite shots', () => {
  const camera = new THREE.PerspectiveCamera(78, 16 / 9, .05, 140), weaponCamera = new THREE.PerspectiveCamera(62, 16 / 9, .01, 10);
  camera.position.y = 1.6;
  const effects = new FirearmEffects(new THREE.Scene()), muzzle = new THREE.Vector3(.15, -.1, -.6);
  const source = { kind: 'local', view: { emissionPose: () => ({ muzzle, rotation: new THREE.Quaternion() }) } };
  effects.setBeams([{ actorId: 'a', beam: ray, source }]); effects.update(0, { camera, weaponCamera });
  const first = effects.inspect().continuousBeams[0]; assert.equal(first.bridged, true); assert.equal(first.source, 'local');
  const screen = new THREE.Vector3(...first.start).project(camera), expected = muzzle.clone().project(weaponCamera);
  assert.ok(Math.abs(screen.x - expected.x) + Math.abs(screen.y - expected.y) < 1e-6);
  muzzle.x += .1; effects.update(0, { camera, weaponCamera }); assert.notDeepEqual(effects.inspect().continuousBeams[0].start, first.start);
  effects.setBeams([{ actorId: 'a', beam: { ...ray, blockedByMuzzle: true, distance: .2 }, source }]); effects.update(0, { camera, weaponCamera });
  assert.equal(effects.inspect().continuousBeams[0].bridged, false);
  effects.setBeams([]);
  const pulses = WEAPON_IDS.filter(id => WEAPONS[id].ammoKind === 'energycell' && !ids.includes(id)); assert.equal(pulses.length, 7);
  for (const weaponId of pulses) assert.equal(effects.emit({ type: 'shot', ...ray, weaponId }), true);
  effects.update(0); assert.equal(effects.inspect().beams.length, 7); assert.deepEqual(effects.inspect().continuousBeams, []);
  effects.update(1); assert.equal(effects.inspect().beams.length, 0); effects.dispose();
});

test('continuous UI names the hold action and keeps empty and reloading cell instructions', () => {
  for (const weaponId of ids) {
    assert.equal(WEAPONS[weaponId].modeLabel, '연속빔');
    assert.match(reloadLabel({ weaponId, phase: 'ready', magazine: 3 }), /누르는 동안/);
    assert.match(reloadLabel({ weaponId, phase: 'ready', magazine: 0 }), /R.*셀/);
    assert.match(reloadLabel({ weaponId, phase: 'reloading', magazine: 3 }), /에너지 셀/);
  }
});
