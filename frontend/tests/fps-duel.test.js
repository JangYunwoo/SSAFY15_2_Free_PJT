import test from 'node:test';
import assert from 'node:assert/strict';
import { createFpsDuel } from '../src/game/fps/duel.js';
import { FIXED_DT, PLAYER_RULES } from '../src/game/fps/core.js';
import { WEAPONS, WEAPON_IDS } from '../src/game/fps/weapons.js';

const floor = { id: 'floor', x: 0, y: -0.3, z: 0, width: 40, height: 0.6, depth: 40 };
const arena = { spawn: { x: 0, y: 0, z: 13, yaw: 0 }, solids: [floor], targets: [] };
const participant = (duel, id) => duel.snapshot().players.find(player => player.id === id);
const advance = (duel, ticks) => { for (let i = 0; i < ticks; i++) duel.step(); return duel.snapshot(); };

async function match(options = {}) {
 const duel = await createFpsDuel({ arena, ...options });
 assert.equal(duel.join('a', 'Alpha'), true);
 assert.equal(duel.join('b', 'Bravo'), true);
 let seq = 0;
 return {
   duel,
   input(id, fields = {}) { return duel.submitInput(id, { epoch: duel.snapshot().epoch, lifeId: participant(duel, id).lifeId, seq: seq++, ...fields }); },
   fireUntil(predicate, both = false) {
     for (let i = 0; i < 1200; i++) {
       this.input('a', { fireHeld: true, aimHeld: true, yaw: 0 });
       if (both) this.input('b', { fireHeld: true, aimHeld: true, yaw: Math.PI });
       const state = duel.step();
       if (predicate(state)) return state;
     }
     assert.fail('The requested combat outcome did not occur');
   },
 };
}

test('rooms reserve two seats, start together, and expose plain snapshots', async () => {
 const duel = await createFpsDuel({ code: 'ABCD', arena });
 assert.equal(duel.snapshot().phase, 'waiting');
 assert.equal(duel.join('a', 'Alpha'), true);
 assert.equal(duel.join('a', 'Again'), false);
 assert.equal(duel.snapshot().players[0].actor.player.z, 13);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 0, moveX: 1 }), false);
 assert.equal(duel.join('b', 'Bravo'), true);
 assert.equal(duel.join('c', 'Third'), false);
 assert.equal(duel.snapshot().phase, 'playing');
 assert.equal(participant(duel, 'b').actor.player.z, -13);
 assert.equal(participant(duel, 'b').actor.player.yaw, Math.PI);
 assert.equal(duel.voteRematch('a', 1), false);
 assert.deepEqual(JSON.parse(JSON.stringify(duel.snapshot())), duel.snapshot());
 duel.setConnected('b', false);
 assert.equal(duel.join('c', 'Replacement'), false);
 duel.dispose();
});

test('four body hits kill, dead inputs do nothing, and respawn resets motion and ammo', async () => {
 const session = await match({ respawnSeconds: 0.1 });
 const { duel } = session;
 session.input('b', { fireHeld: true, yaw: 1 });
 duel.step();
 assert.equal(participant(duel, 'b').actor.rifle.magazine, 29);
 session.fireUntil(state => state.players.find(player => player.id === 'b').hp === 0);
 const dead = participant(duel, 'b');
 assert.equal(dead.deaths, 1);
 assert.equal(dead.actor.player.alive, false);
 assert.equal(participant(duel, 'a').kills, 1);
 assert.equal(duel.snapshot().events.filter(event => event.type === 'hit' && event.targetId === 'b').length, 4);
 const ack = dead.ack;
 assert.equal(session.input('b', { moveX: 1, jumpPressed: true, fireHeld: true }), false);
 advance(duel, 11);
 assert.equal(participant(duel, 'b').hp, 0);
 duel.step();
 const alive = participant(duel, 'b');
 assert.equal(alive.hp, 100);
 assert.equal(alive.lifeId, dead.lifeId + 1);
 assert.equal(alive.actor.rifle.magazine, 30);
 assert.equal(alive.actor.rifle.reserve, 150);
 assert.equal(Math.abs(alive.actor.player.vx), 0);
 assert.equal(Math.abs(alive.actor.player.vz), 0);
 assert.equal(alive.actor.player.z, -13);
 assert.equal(alive.ack, ack);
 assert.equal(duel.snapshot().events.filter(event => event.type === 'respawn').length, 1);
 assert.equal(duel.submitInput('b', { epoch: 1, lifeId: dead.lifeId, seq: 999, fireHeld: true }), false);
 assert.equal(duel.submitInput('b', { epoch: 1, lifeId: alive.lifeId, seq: 999, fireHeld: true }), true);
 duel.step();
 assert.equal(participant(duel, 'b').actor.rifle.magazine, 29);
 duel.dispose();
});

test('map cover and near muzzle obstruction block player damage', async () => {
 const obstacles = [
   { id: 'cover', x: 0, y: 1, z: 0, width: 3, height: 2, depth: 0.5 },
   { id: 'muzzle', x: 0.17, y: 1.48, z: 12.65, width: 0.16, height: 0.14, depth: 0.12 },
 ];
 for (const obstacle of obstacles) {
   const session = await match({ arena: { ...arena, solids: [floor, obstacle] } });
   advance(session.duel, 24);
   session.input('a', { fireHeld: true, aimHeld: true });
   session.duel.step();
   assert.equal(participant(session.duel, 'a').actor.stats.shots, 1);
   assert.equal(participant(session.duel, 'b').hp, 100);
   assert.equal(session.duel.snapshot().events.some(event => event.type === 'hit'), false);
   session.duel.dispose();
 }
});

test('first to three wins and both connected votes reset the match epoch', async () => {
 const session = await match({ respawnSeconds: 0.1 });
 const { duel } = session;
 const finished = session.fireUntil(state => state.phase === 'finished');
 assert.equal(finished.winnerId, 'a');
 assert.equal(participant(duel, 'a').kills, 3);
 assert.equal(participant(duel, 'b').deaths, 3);
 const life = participant(duel, 'b').lifeId;
 const frozen = participant(duel, 'a').actor;
 assert.equal(session.input('a', { moveX: 1, fireHeld: true }), false);
 advance(duel, 50);
 assert.deepEqual(participant(duel, 'a').actor, frozen);
 assert.equal(duel.voteRematch('a', 0), false);
 assert.equal(duel.voteRematch('a', 1), true);
 assert.equal(duel.snapshot().phase, 'finished');
 assert.deepEqual(duel.snapshot().rematchVotes, ['a']);
 assert.equal(duel.voteRematch('a', 1), true);
 assert.equal(duel.voteRematch('b', 1), true);
 const fresh = duel.snapshot();
 assert.equal(fresh.epoch, 2);
 assert.equal(fresh.phase, 'playing');
 assert.equal(fresh.time, 0);
 assert.equal(fresh.tick, 0);
 assert.equal(fresh.winnerId, null);
 assert.ok(fresh.players.every(player => player.hp === 100 && player.kills === 0 && player.deaths === 0 && player.ack === -1 && player.actor.rifle.magazine === 30));
 assert.equal(participant(duel, 'b').lifeId, life + 1);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 999, moveX: 1 }), false);
 assert.equal(duel.submitInput('a', { epoch: 2, lifeId: participant(duel, 'a').lifeId, seq: 0, moveX: 1 }), true);
 duel.step();
 assert.equal(participant(duel, 'a').ack, 0);
 duel.dispose();
});

test('duplicate, stale and invalid sequences are rejected and ack follows consumption', async () => {
 const { duel } = await match();
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 2, moveX: 1 }), true);
 assert.equal(participant(duel, 'a').ack, -1);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 2, fireHeld: true }), false);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 1, fireHeld: true }), false);
 assert.equal(duel.submitInput('a', { epoch: 0, lifeId: 1, seq: 3, fireHeld: true }), false);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: Infinity }), false);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: -1 }), false);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 3, fireHeld: true }), true);
 duel.step();
 assert.equal(participant(duel, 'a').ack, 2);
 assert.equal(participant(duel, 'a').actor.rifle.magazine, 30);
 duel.step();
 assert.equal(participant(duel, 'a').ack, 3);
 assert.equal(participant(duel, 'a').actor.rifle.magazine, 29);
 advance(duel, 60);
 assert.equal(participant(duel, 'a').actor.rifle.magazine, 29);
 assert.equal(participant(duel, 'a').ack, 3);
 duel.dispose();
});

test('input flooding is bounded and never advances faster than one fixed frame per tick', async () => {
 const { duel } = await match();
 const paced = (await match()).duel;
 let accepted = 0;
 for (let seq = 0; seq < 2000; seq++) accepted += Number(duel.submitInput('a', { epoch: 1, lifeId: 1, seq, moveX: 100, dt: 100 }));
 assert.equal(accepted, 240);
 assert.equal(participant(duel, 'a').actor.player.x, 0);
 duel.step();
 assert.ok(Math.abs(participant(duel, 'a').actor.player.x - PLAYER_RULES.speed * FIXED_DT) < 0.001);
 assert.equal(participant(duel, 'a').ack, 228);
 advance(duel, 119);
 for (let seq = 0; seq < 120; seq++) {
   paced.submitInput('a', { epoch: 1, lifeId: 1, seq, moveX: 1 });
   paced.step();
 }
 assert.ok(participant(duel, 'a').actor.player.x <= participant(paced, 'a').actor.player.x);
 assert.ok(participant(duel, 'a').actor.player.x <= PLAYER_RULES.speed);
 assert.equal(participant(duel, 'a').ack, 239);
 advance(duel, 120);
 const stopped = participant(duel, 'a').actor.player.x;
 advance(duel, 60);
 assert.equal(participant(duel, 'a').actor.player.x, stopped);
 duel.dispose();
 paced.dispose();
});

test('a delayed burst drops old movement without losing button edges or speeding up physics', async () => {
 const { duel } = await match();
 advance(duel, 24);
 for (let seq = 0; seq < 120; seq++) {
   duel.submitInput('a', { epoch: 1, lifeId: 1, seq, moveX: 1, jumpPressed: seq === 0, fireHeld: seq === 0 });
 }
 duel.step();
 assert.equal(participant(duel, 'a').ack, 108);
 assert.ok(participant(duel, 'a').actor.player.x <= PLAYER_RULES.speed * FIXED_DT + 0.001);
 assert.equal(participant(duel, 'a').actor.stats.shots, 1);
 assert.equal(duel.snapshot().events.filter(event => event.type === 'jump').length, 1);
 advance(duel, 11);
 assert.equal(participant(duel, 'a').ack, 119);
 const before = participant(duel, 'a').actor.player.x;
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 120, moveX: -1 }), true);
 duel.step();
 assert.ok(participant(duel, 'a').actor.player.x < before);
 assert.equal(duel.snapshot().events.filter(event => event.type === 'jump').length, 1);
 for (let seq = 121; seq < 241; seq++) {
   duel.submitInput('a', { epoch: 1, lifeId: 1, seq, reloadPressed: seq === 121 });
 }
 duel.step();
 assert.equal(participant(duel, 'a').actor.rifle.phase, 'reloading');
 advance(duel, 11);
 assert.equal(duel.snapshot().events.filter(event => event.type === 'reload-start').length, 1);
 duel.dispose();
});

test('a queued jump edge fires once while neutral frames continue gravity', async () => {
 const session = await match();
 const { duel } = session;
 advance(duel, 24);
 session.input('a', { jumpPressed: true });
 duel.step();
 assert.ok(participant(duel, 'a').actor.player.vy > 0);
 advance(duel, 240);
 assert.equal(participant(duel, 'a').actor.player.grounded, true);
 assert.equal(duel.snapshot().events.filter(event => event.type === 'jump').length, 1);
 duel.dispose();
});

test('disconnect freezes actors, weapon timers and respawns, then resumes or forfeits', async () => {
 const session = await match({ respawnSeconds: 0.1, reconnectSeconds: 0.5 });
 const { duel } = session;
 session.fireUntil(state => state.players.find(player => player.id === 'b').hp === 0);
 session.input('a', { reloadPressed: true, jumpPressed: true });
 duel.step();
 duel.setConnected('b', false);
 const paused = duel.snapshot();
 assert.equal(paused.pausedForReconnect, true);
 assert.equal(session.input('a', { fireHeld: true }), false);
 advance(duel, 30);
 const frozen = duel.snapshot();
 assert.equal(frozen.tick, paused.tick + 30);
 assert.equal(frozen.time, paused.time);
 assert.deepEqual(frozen.players.map(player => player.checkpoint), paused.players.map(player => player.checkpoint));
 assert.equal(participant(duel, 'b').respawnIn, paused.players.find(player => player.id === 'b').respawnIn);
 duel.setConnected('b', true);
 assert.equal(duel.snapshot().pausedForReconnect, false);
 advance(duel, 12);
 assert.equal(participant(duel, 'b').hp, 100);
 duel.setConnected('b', false);
 advance(duel, 59);
 assert.equal(duel.snapshot().phase, 'playing');
 duel.step();
 assert.equal(duel.snapshot().phase, 'finished');
 assert.equal(duel.snapshot().winnerId, 'a');
 assert.equal(duel.snapshot().events.at(-1).reason, 'disconnect-timeout');
 assert.equal(duel.voteRematch('a', 1), false);
 duel.dispose();
});

test('simultaneous lethal hits trade and simultaneous winning scores draw', async () => {
 const session = await match({ winKills: 1 });
 const finished = session.fireUntil(state => state.phase === 'finished', true);
 assert.equal(finished.winnerId, null);
 assert.equal(finished.events.at(-1).reason, 'draw');
 assert.ok(finished.players.every(player => player.hp === 0 && player.kills === 1 && player.deaths === 1));
 session.duel.dispose();
});

test('leaving a waiting room frees its seat and leaving a match forfeits', async () => {
 const duel = await createFpsDuel({ arena });
 duel.join('a', 'Alpha');
 assert.equal(duel.leave('unknown'), false);
 assert.equal(duel.leave('a'), true);
 assert.equal(duel.join('b', 'Bravo'), true);
 assert.equal(participant(duel, 'b').actor.player.z, 13);
 duel.join('c', 'Charlie');
 duel.leave('b');
 assert.equal(duel.snapshot().phase, 'finished');
 assert.equal(duel.snapshot().winnerId, 'c');
 duel.dispose();
});

test('event history is bounded with strictly increasing identifiers', async () => {
 const { duel } = await match();
 for (let i = 0; i < 300; i++) {
   duel.setConnected('a', false);
   duel.setConnected('a', true);
 }
 const events = duel.snapshot().events;
 assert.equal(events.length, 256);
 assert.ok(events.every((event, index) => event.epoch === 1 && (index === 0 || event.eventId > events[index - 1].eventId)));
 duel.dispose();
});

test('weapon input validation leaves sequence and selection unchanged on rejection', async () => {
 const { duel } = await match();
 for (const weaponId of ['bad', '__proto__', 'toString', null, 2, undefined]) {
   assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 1, weaponId }), false);
 }
 assert.equal(participant(duel, 'a').acceptedSeq, -1);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 1, weaponId: 'smg' }), true);
 assert.equal(participant(duel, 'a').ack, -1);
 duel.step();
 assert.equal(participant(duel, 'a').ack, 1);
 assert.equal(participant(duel, 'a').actor.weaponId, 'rifle');
 assert.equal(participant(duel, 'a').actor.rifle.phase, 'switching');
 advance(duel, 60);
 assert.equal(participant(duel, 'a').actor.weaponId, 'smg');
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 1, weaponId: 'pistol' }), false);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 0, seq: 2, weaponId: 'pistol' }), false);
 duel.step();
 assert.equal(participant(duel, 'a').actor.weaponId, 'smg');
 duel.dispose();
});

test('queue overflow preserves same-weapon intent and never moves old weapon fire or reload to a new one', async () => {
 for (const survivorId of ['rifle', 'smg']) {
   const session = await match();
   const { duel } = session;
   session.input('a', { weaponId: 'smg' });
   duel.step();
   advance(duel, 60);
   session.input('a', { fireHeld: true, yaw: 1 });
   duel.step();
   session.input('a', { weaponId: 'rifle' });
   duel.step();
   advance(duel, 60);
   for (let i = 0; i < 120; i++) session.input('a', { weaponId: i < 108 ? 'rifle' : survivorId, fireHeld: i === 0, jumpPressed: i === 0 });
   duel.step();
   assert.equal(participant(duel, 'a').actor.stats.shots, survivorId === 'rifle' ? 2 : 1);
   assert.equal(participant(duel, 'a').actor.weaponId, 'rifle');
   assert.equal(participant(duel, 'a').actor.rifle.phase, survivorId === 'rifle' ? 'ready' : 'switching');
   assert.equal(duel.snapshot().events.filter(event => event.type === 'jump').length, 1);
   advance(duel, 60);
   for (let i = 0; i < 120; i++) session.input('a', { weaponId: i < 108 ? 'rifle' : survivorId, reloadPressed: i === 0 });
   duel.step();
   assert.equal(participant(duel, 'a').actor.rifle.phase, survivorId === 'rifle' ? 'reloading' : 'ready');
   advance(duel, 20);
   assert.equal(participant(duel, 'a').actor.stats.shots, survivorId === 'rifle' ? 2 : 1);
   duel.dispose();
 }
});

test('overflow resolves omitted weapon IDs in order without treating an old rifle press as SMG fire', async () => {
 const session = await match();
 const { duel } = session;
 session.input('a', { weaponId: 'smg' });
 duel.step();
 advance(duel, 60);
 for (let i = 0; i < 120; i++) {
   session.input('a', { ...(i === 0 ? { weaponId: 'rifle', fireHeld: true } : i === 1 ? { weaponId: 'smg' } : {}) });
 }
 duel.step();
 assert.equal(participant(duel, 'a').actor.weaponId, 'smg');
 assert.equal(participant(duel, 'a').actor.stats.shots, 0);
 advance(duel, 20);
 for (let i = 0; i < 120; i++) session.input('a', { fireHeld: i === 0 });
 duel.step();
 assert.equal(participant(duel, 'a').actor.stats.shots, 1);
 advance(duel, 20);
 for (let i = 0; i < 120; i++) session.input('a', { ...(i === 0 ? { weaponId: 'pistol' } : {}) });
 duel.step();
 assert.equal(participant(duel, 'a').actor.rifle.phase, 'switching');
 advance(duel, 60);
 assert.equal(participant(duel, 'a').actor.weaponId, 'pistol');
 duel.dispose();
});

test('pistol input gaps and a compacted press never manufacture a release', async () => {
 const session = await match();
 const { duel } = session;
 session.input('a', { weaponId: 'pistol' });
 duel.step();
 advance(duel, 60);
 session.input('a', { fireHeld: true });
 duel.step();
 advance(duel, 60);
 session.input('a', { fireHeld: true });
 duel.step();
 assert.equal(participant(duel, 'a').actor.stats.shots, 1);
 for (let i = 0; i < 120; i++) session.input('a', { weaponId: 'pistol', fireHeld: i > 0 });
 duel.step();
 assert.equal(participant(duel, 'a').actor.stats.shots, 1);
 advance(duel, 60);
 session.input('a', { fireHeld: false });
 duel.step();
 session.input('a', { fireHeld: true });
 duel.step();
 assert.equal(participant(duel, 'a').actor.stats.shots, 2);
 duel.dispose();
});

test('server damage follows each weapon and respawn refills all weapons while retaining selection', async () => {
 for (const weaponId of ['rifle', 'smg', 'pistol']) {
   const session = await match({ respawnSeconds: 0.1 });
   const { duel } = session;
   session.input('a', { weaponId });
   session.input('b', { weaponId: 'smg' });
   duel.step();
   advance(duel, 60);
   session.input('a', { fireHeld: true, aimHeld: true });
   session.input('b', { fireHeld: true, yaw: 1 });
   duel.step();
   assert.equal(participant(duel, 'b').hp, 100 - WEAPONS[weaponId].damage);
   const hit = duel.snapshot().events.find(event => event.type === 'hit');
   assert.equal(hit.weaponId, weaponId);
   for (const key of ['x', 'y', 'z', 'dx', 'dy', 'dz', 'nx', 'ny', 'nz']) assert.ok(Number.isFinite(hit[key]));
   for (let i = 0; i < 1200 && participant(duel, 'b').hp > 0; i++) {
     session.input('a', { fireHeld: i % 60 === 59, aimHeld: true });
     duel.step();
   }
   assert.equal(participant(duel, 'b').hp, 0);
   advance(duel, 12);
   const reborn = participant(duel, 'b');
   assert.equal(reborn.hp, 100);
   assert.equal(reborn.actor.weaponId, 'smg');
   for (const id of WEAPON_IDS) {
     assert.equal(reborn.actor.inventory[id].magazine, WEAPONS[id].magazineSize);
     assert.equal(reborn.actor.inventory[id].reserve, WEAPONS[id].reserve);
   }
   duel.dispose();
 }
});

function approach(session) {
 for (let i = 0; i < 294; i++) {
   session.input('a', { moveZ: 1 });
   session.input('b', { moveZ: 1 });
   session.duel.step();
 }
}

test('authority accepts all new families and applies each victim hit once', async () => {
 for (const [weaponId, damage] of [['sniper', 100], ['shotgun', 120], ['whip', 45], ['bat', 65], ['flamethrower', 6]]) {
   const session = await match();
   const { duel } = session;
   if (weaponId !== 'sniper') approach(session);
   assert.equal(session.input('a', { weaponId }), true);
   duel.step();
   advance(duel, 60);
   session.input('a', { fireHeld: true, aimHeld: true });
   duel.step();
   if (WEAPONS[weaponId].attackType === 'melee') advance(duel, Math.ceil(WEAPONS[weaponId].windupSeconds / FIXED_DT));
   const hits = duel.snapshot().events.filter(event => event.type === 'hit' && event.actorId === 'a');
   assert.equal(hits.length, 1, weaponId);
   assert.equal(hits[0].damage, damage, weaponId);
   assert.equal(hits[0].attackType, WEAPONS[weaponId].attackType);
   assert.equal(hits[0].attackId, 1);
   assert.equal(participant(duel, 'b').hp, Math.max(0, 100 - damage));
   assert.equal(participant(duel, 'b').deaths, damage >= 100 ? 1 : 0);
   assert.equal(participant(duel, 'a').kills, damage >= 100 ? 1 : 0);
   assert.equal(duel.snapshot().events.filter(event => event.type === 'death').length, damage >= 100 ? 1 : 0);
   if (weaponId === 'shotgun') assert.equal(hits[0].pelletCount, 8);
   duel.dispose();
 }
});

test('shotgun lethal trades award one death each, refill on a new life and reset on rematch', async () => {
 const session = await match({ winKills: 1 });
 const { duel } = session;
 approach(session);
 session.input('a', { weaponId: 'shotgun' });
 session.input('b', { weaponId: 'shotgun' });
 duel.step();
 advance(duel, 110);
 session.input('a', { fireHeld: true, aimHeld: true });
 session.input('b', { fireHeld: true, aimHeld: true });
 const ended = duel.step();
 assert.equal(ended.phase, 'finished');
 assert.equal(ended.winnerId, null);
 assert.equal(ended.events.filter(event => event.type === 'hit').length, 2);
 assert.equal(ended.events.filter(event => event.type === 'death').length, 2);
 assert.ok(ended.players.every(player => player.hp === 0 && player.deaths === 1 && player.kills === 1));
 assert.equal(duel.voteRematch('a', 1), true);
 assert.equal(duel.voteRematch('b', 1), true);
 assert.equal(duel.snapshot().epoch, 2);
 for (const player of duel.snapshot().players) {
   assert.equal(player.lifeId, 2);
   assert.equal(player.actor.weaponId, 'rifle');
   assert.equal(player.checkpoint.arsenal.pendingAttack, null);
   assert.equal(player.checkpoint.arsenal.pendingSwitch, null);
   for (const id of WEAPON_IDS) assert.deepEqual([player.actor.inventory[id].magazine, player.actor.inventory[id].reserve], [WEAPONS[id].magazineSize, WEAPONS[id].reserve]);
 }
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 9999, weaponId: 'shotgun', fireHeld: true }), false);
 duel.dispose();
});

test('death before melee contact cancels the hit and respawn rejects stale-life swings', async () => {
 const session = await match({ respawnSeconds: 0.1 });
 const { duel } = session;
 approach(session);
 session.input('a', { weaponId: 'whip' });
 session.input('b', { weaponId: 'sniper' });
 duel.step();
 advance(duel, 150);
 session.input('a', { fireHeld: true });
 session.input('b', { fireHeld: true, aimHeld: true });
 duel.step();
 assert.equal(participant(duel, 'a').hp, 0);
 assert.equal(participant(duel, 'a').checkpoint.arsenal.pendingAttack, null);
 advance(duel, 24);
 const reborn = participant(duel, 'a');
 assert.equal(reborn.lifeId, 2);
 assert.equal(reborn.hp, 100);
 assert.equal(reborn.actor.weaponId, 'whip');
 assert.equal(reborn.actor.rifle.magazine, null);
 assert.equal(reborn.checkpoint.arsenal.pendingAttack, null);
 assert.equal(duel.snapshot().events.some(event => event.type === 'hit' && event.actorId === 'a'), false);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 9999, weaponId: 'bat', fireHeld: true }), false);
 assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 2, seq: 9999, weaponId: 'bat', fireHeld: true }), true);
 duel.dispose();
});

test('reconnect freezes a pending swing and resumes exactly one contact without fresh input', async () => {
 const session = await match();
 const { duel } = session;
 approach(session);
 session.input('a', { weaponId: 'bat' });
 duel.step();
 advance(duel, 100);
 session.input('a', { fireHeld: true });
 duel.step();
 advance(duel, 5);
 const pending = participant(duel, 'a').checkpoint.arsenal;
 duel.setConnected('b', false);
 advance(duel, 60);
 assert.deepEqual(participant(duel, 'a').checkpoint.arsenal, pending);
 assert.equal(participant(duel, 'b').hp, 100);
 duel.setConnected('b', true);
 advance(duel, 100);
 assert.equal(participant(duel, 'b').hp, 35);
 assert.equal(duel.snapshot().events.filter(event => event.type === 'hit').length, 1);
 session.input('a', { fireHeld: true });
 duel.step();
 advance(duel, 100);
 assert.equal(duel.snapshot().events.filter(event => event.type === 'hit').length, 1);
 assert.equal(participant(duel, 'a').checkpoint.arsenal.pendingAttack, null);
 duel.dispose();
});

test('authority pauses either switch stage through reconnect and resumes a single midpoint and completion', async () => {
 for (const elapsed of [10, 40]) {
   const session = await match();
   const { duel } = session;
   session.input('a', { weaponId: 'bat' });
   duel.step();
   advance(duel, elapsed);
   const saved = participant(duel, 'a').checkpoint.arsenal;
   duel.setConnected('b', false);
   advance(duel, 120);
   assert.deepEqual(participant(duel, 'a').checkpoint.arsenal, saved);
   duel.setConnected('b', true);
   advance(duel, 60 - elapsed);
   assert.equal(participant(duel, 'a').actor.weaponId, 'bat');
   assert.equal(participant(duel, 'a').actor.rifle.phase, 'ready');
   const events = duel.snapshot().events.filter(event => event.actorId === 'a');
   assert.equal(events.filter(event => event.type === 'weapon-switch-start').length, 1);
   assert.equal(events.filter(event => event.type === 'weapon-equipped').length, 1);
   assert.equal(events.filter(event => event.type === 'weapon-switch-end').length, 1);
   duel.dispose();
 }
});

test('death cancels either switch stage and the new life keeps only its committed weapon', async () => {
 for (const elapsed of [10, 40]) {
   const session = await match({ respawnSeconds: .1 });
   const { duel } = session;
   session.input('b', { weaponId: 'sniper' });
   duel.step();
   advance(duel, 60);
   session.input('a', { weaponId: 'bat', fireHeld: true });
   duel.step();
   advance(duel, elapsed);
   assert.equal(participant(duel, 'a').actor.rifle.phase, 'switching');
   session.input('b', { fireHeld: true, aimHeld: true });
   duel.step();
   const dead = participant(duel, 'a');
   const retained = elapsed < 30 ? 'rifle' : 'bat';
   assert.equal(dead.hp, 0);
   assert.equal(dead.actor.weaponId, retained);
   assert.equal(dead.checkpoint.arsenal.pendingSwitch, null);
   advance(duel, 12);
   const reborn = participant(duel, 'a');
   assert.equal(reborn.lifeId, 2);
   assert.equal(reborn.actor.weaponId, retained);
   assert.equal(reborn.actor.rifle.phase, 'ready');
   assert.equal(reborn.checkpoint.arsenal.pendingSwitch, null);
   assert.equal(reborn.checkpoint.arsenal.triggerDown, false);
   assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 1, seq: 9999, weaponId: 'sniper', fireHeld: true }), false);
   assert.equal(duel.submitInput('a', { epoch: 1, lifeId: 2, seq: 9999, weaponId: 'pistol' }), true);
   duel.step();
   assert.deepEqual(participant(duel, 'a').actor.rifle.transition, { fromId: retained, toId: 'pistol', progress: 0 });
   duel.dispose();
 }
});

test('duplicate flame frames cannot repeat pulses and release consumes no fuel', async () => {
 const session = await match();
 const { duel } = session;
 approach(session);
 session.input('a', { weaponId: 'flamethrower' });
 duel.step();
 advance(duel, 60);
 const frame = { epoch: 1, lifeId: 1, seq: 5000, weaponId: 'flamethrower', fireHeld: true };
 assert.equal(duel.submitInput('a', frame), true);
 assert.equal(duel.submitInput('a', frame), false);
 duel.step();
 advance(duel, 60);
 assert.equal(participant(duel, 'a').actor.rifle.magazine, 99);
 assert.equal(participant(duel, 'b').hp, 90);
 assert.equal(duel.snapshot().events.filter(event => event.type === 'hit' && event.damageKind !== 'burn').length, 1);
 assert.equal(duel.snapshot().events.filter(event => event.damageKind === 'burn').length, 1);
 assert.equal(duel.submitInput('a', { ...frame, seq: 5001, fireHeld: false }), true);
 duel.step();
 assert.equal(participant(duel, 'a').actor.rifle.magazine, 99);
 duel.dispose();
});
