import test from 'node:test';
import assert from 'node:assert/strict';
import { FpsSfxAudio } from '../src/game/fps/sfx-audio.js';
import { SfxPlayer } from '../src/game/fps/sfx-player.js';

function fixture() {
 const calls = [], stopped = [];
 const player = { play: (id, action, options) => calls.push({ id, action, options }), stop: (match = () => true) => stopped.push(match), load: async () => null, moveLoop() {}, setListener() {}, dispose() {}, inspect: () => ({}) };
 return { audio: new FpsSfxAudio(null, { player, now: () => 100 }), calls, stopped };
}
const point = (x, y, z) => ({ x, y, z });

test('events play once, reload cues follow progress, and interrupted reloads stop', () => {
 const { audio, calls, stopped } = fixture();
 const shot = { type: 'shot', actorId: 'a', weaponId: 'rifle', attackId: 1, rays: [] };
 audio.consume([shot, { ...shot }], { epoch: 1, selfId: 'a' });
 assert.equal(calls.filter(c => c.action === 'shot').length, 1);
 audio.consume([{ type: 'reload-start', actorId: 'a', weaponId: 'rifle', magazine: 0 }, { type: 'reload-progress', actorId: 'a', weaponId: 'rifle', progress: .9 }], { epoch: 1, selfId: 'a' });
 assert.ok(calls.some(c => c.action === 'bolt_pull'));
 audio.consume([{ type: 'weapon-switch-start', actorId: 'a', fromId: 'rifle', toId: 'bow' }], { epoch: 1, selfId: 'a' });
 assert.ok(stopped.some(match => match({ owner: 'a', group: 'reload' })));
 audio.consume([{ type: 'reload-end', actorId: 'a', weaponId: 'rifle' }], { epoch: 1, selfId: 'a' });
 assert.equal(calls.filter(c => c.action === 'bolt_pull').length, 1);
});

test('surface contacts and projectile impacts select matching materials', () => {
 const { audio, calls } = fixture();
 audio.consume([{ type: 'surface-contact', weaponId: 'bat', attackId: 1, contact: { solidKind: 'wood' }, ...point(1, 2, 3) },
  { type: 'projectile-impact', weaponId: 'bow', attackId: 2, projectileId: 'p', solidKind: 'wood', ...point(4, 5, 6) }], { epoch: 1 });
 assert.deepEqual(calls.map(c => [c.id, c.action]), [['bat', 'impact_wood'], ['bow', 'impact_wood']]);
});

test('only a remote arrow passing nearby plays passby, once per projectile', () => {
 const { audio, calls } = fixture();
 audio.consume([], { epoch: 1, selfId: 'self' });
 const arrow = (id, actorId, x) => ({ id, actorId, kind: 'arrow', position: point(x, 0, 0) });
 audio.syncWorld({ projectiles: [arrow('own', 'self', -2), arrow('remote', 'other', -2)] }, point(0, 0, 0));
 audio.syncWorld({ projectiles: [arrow('own', 'self', 2), arrow('remote', 'other', 2)] }, point(0, 0, 0));
 audio.syncWorld({ projectiles: [arrow('remote', 'other', -2)] }, point(0, 0, 0));
 assert.equal(calls.filter(c => c.action === 'passby').length, 1);
});

test('flame and disc loops stop on deactivation and projectile removal', () => {
 const { audio, calls, stopped } = fixture();
 audio.consume([{ type: 'shot', actorId: 'a', weaponId: 'flamethrower', attackId: 1 }, { type: 'shot', actorId: 'a', weaponId: 'ricochet_disc', attackId: 2, projectileId: 'disc' }], { epoch: 1, selfId: 'a' });
 assert.ok(calls.some(c => c.options.loopKey === 'flame:a'));
 assert.ok(calls.some(c => c.options.loopKey === 'disc:disc'));
 audio.syncWorld({ projectiles: [] }, point(0, 0, 0));
 assert.ok(stopped.some(match => match({ loopKey: 'disc:disc' })));
 audio.setActive(false);
 assert.ok(stopped.some(match => match({ owner: 'a', group: 'flame' })));
});

function context() {
 const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
 const node = () => ({ connect(target) { return target; }, disconnect() {} });
 return { state: 'running', currentTime: 0, destination: node(), createGain: () => ({ ...node(), gain: param() }), createDynamicsCompressor: () => ({ ...node(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }), createStereoPanner: () => ({ ...node(), pan: param() }), createBufferSource: () => ({ ...node(), start() {}, stop() {} }), decodeAudioData: async () => ({}) };
}

test('voice eviction progresses even while a previous voice is fading', () => {
 const player = new SfxPlayer(context());
 for (let i = 1; i <= 6; i++) player.buffers.set(`rifle_shot_0${i}.wav`, {});
 for (let i = 0; i < 32; i++) player.play('rifle', 'shot');
 player.stop();
 player.play('rifle', 'shot');
 assert.equal(player.inspect().voices, 32);
 player.dispose();
});

test('failed loads can be retried', async () => {
 let resolve, attempts = 0;
 const player = new SfxPlayer(context(), { fetcher: () => { attempts++; return attempts === 1 ? Promise.reject(new Error('offline')) : new Promise(r => { resolve = r; }); } });
 const clip = { file: 'test.wav' };
 assert.equal(await player.load(clip), null);
 const pending = player.load(clip);
 resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
 assert.ok(await pending); assert.equal(attempts, 2);
 player.dispose();
});


test('simulation publishes reload magazine and delayed melee and arrow surface contacts', async t => {
 const { createFpsWorld, FIXED_DT } = await import('../src/game/fps/core.js');
 const floor = { id: 'floor', kind: 'ground', x: 0, y: -.3, z: 0, width: 40, height: .6, depth: 40 };
 const wall = { id: 'wall', kind: 'wood', x: 0, y: 1.5, z: -1, width: 4, height: 3, depth: .1 };
 const world = await createFpsWorld({ spawn: { x: 0, y: 0, z: 0, yaw: 0 }, solids: [floor, wall], targets: [] });
 t.after(() => world.dispose());
 world.addPlayer('a');
 world.step({ a: { fireHeld: true } });
 const start = world.step({ a: { reloadPressed: true } }).events.find(e => e.type === 'reload-start');
 assert.equal(start.magazine, 29);
 world.resetPlayer('a', undefined, 'bat');
 const swing = world.step({ a: { fireHeld: true } });
 assert.equal(swing.events.some(e => e.type === 'surface-contact'), false);
 const contacts = [];
 for (let i = 0; i < Math.ceil(.5 / FIXED_DT); i++) contacts.push(...world.step().events.filter(e => e.type === 'surface-contact'));
 assert.equal(contacts.length, 1);
 assert.equal(contacts[0].contact.solidKind, 'wood');
 world.resetPlayer('a', undefined, 'bow');
 world.step({ a: { fireHeld: true } });
 world.step({ a: { fireHeld: false } });
 const events = [];
 for (let i = 0; i < 60; i++) events.push(...world.step().events);
 assert.equal(events.find(e => e.type === 'projectile-impact')?.solidKind, 'wood');
});

test('removing a remote actor stops its ongoing sounds', () => {
 const { audio, stopped } = fixture();
 audio.consume([{ type: 'shot', actorId: 'remote', weaponId: 'flamethrower', attackId: 1 }], { epoch: 1, selfId: 'self' });
 audio.retainActors(new Set(['self']));
 assert.ok(stopped.some(match => match({ owner: 'remote', group: 'flame' })));
 assert.equal(audio.actors.has('remote'), false);
});
