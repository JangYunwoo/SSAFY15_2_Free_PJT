import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createRifleAsset, createWeaponViews } from '../src/game/fps/rifle-view.js';
import { FpsPresentation } from '../src/game/fps/presentation.js';
import { WEAPONS, WEAPON_IDS } from '../src/game/fps/weapons.js';
// @covers frontend/public/fps-assets/dongle-bow-v2.glb
// @covers frontend/public/fps-assets/dongle-lob_bomb-v4.glb

async function source(id) {
  const bytes = await readFile(new URL(`../public${WEAPONS[id].assetUrl}`, import.meta.url));
  return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
}

async function avatar(t) {
  const factories = Object.fromEntries(await Promise.all(['rifle', 'bow', 'lob_bomb'].map(async id => [id, createRifleAsset(await source(id))])));
  const presentation = Object.assign(Object.create(FpsPresentation.prototype), {
    scene: new THREE.Scene(), duelActors: new Map(), reducedMotion: false,
    rifleAsset: createWeaponViews(Object.fromEntries(WEAPON_IDS.map(id => [id, factories[id] || factories.rifle]))),
  });
  t.after(() => presentation.syncDuelPlayers([], 'self', 0));
  const player = { id: 'remote', hp: 100, connected: true, lifeId: 1, actor: {
    player: { x: 2, y: .2, z: -3, yaw: .7, pitch: .3, stance: 'standing', grounded: true, alive: true, vx: 0, vz: 0 },
    rifle: { weaponId: 'lob_bomb', phase: 'ready', magazine: 5, gestureId: 1 },
  } };
  const update = (rifle = {}, pose = {}, dt = 0) => {
    Object.assign(player.actor.rifle, rifle); Object.assign(player.actor.player, pose);
    presentation.syncDuelPlayers([player], 'self', dt);
    presentation.scene.updateMatrixWorld(true);
    return presentation.duelActors.get(player.id);
  };
  return { presentation, player, update };
}

function bombGap(model) {
  const body = model.weapon.getObjectByName('round_jade_grenade');
  const hand = model.hands[1].getWorldPosition(new THREE.Vector3());
  const center = new THREE.Box3().setFromObject(body).getCenter(new THREE.Vector3());
  const hit = new THREE.Raycaster(hand, center.sub(hand).normalize()).intersectObject(body, true)[0];
  assert.ok(hit, 'the throwing hand points into the rendered bomb shell');
  return hit.distance - .11;
}

test('remote bomb hand touches the real v4 shell at ready, held aim and refill across pitch, yaw and crouch', async t => {
  const { update } = await avatar(t);
  for (const stance of ['standing', 'crouched']) for (const pitch of [-.6, 0, .3, .7]) for (const yaw of [-1.4, .7, 2.2]) {
    for (const rifle of [
      { phase: 'ready', throwProgress: 0, throwReleased: false },
      { phase: 'preparing', throwProgress: .28, throwReleased: false },
      { phase: 'throwing', throwProgress: .72, throwReleased: true },
      { phase: 'throwing', throwProgress: .85, throwReleased: true },
      { phase: 'ready', throwProgress: 0, throwReleased: false },
    ]) {
      const model = update(rifle, { pitch, yaw, stance });
      const gap = bombGap(model);
      assert.ok(gap >= -.06 && gap <= .015, `visible shell contact gap ${gap} at ${stance}, pitch ${pitch}, phase ${rifle.phase}`);
      assert.deepEqual(model.hands[0].position.toArray(), [-.36, stance === 'crouched' ? .62 : .95, -.15]);
    }
  }
});

test('remote bomb hand continues through release, retrieves the refill and resets without leaving hands in midair', async t => {
  const { update, player } = await avatar(t);
  let model = update(), previous = model.hands[1].position.clone(), releasePosition;
  for (let i = 0; i <= 200; i++) {
    const progress = i / 200;
    model = update({ phase: progress <= .28 ? 'preparing' : 'throwing', throwProgress: progress, throwReleased: progress >= .4 });
    const position = model.hands[1].position;
    assert.ok(position.distanceTo(previous) < .045, `continuous hand movement at ${progress}`);
    if (progress === .4) releasePosition = position.clone();
    if (progress === .6) assert.ok(position.distanceTo(releasePosition) > .15, 'empty hand returns after the throw');
    if (progress >= .72) assert.ok(bombGap(model) <= .015, 'refill is in the moving hand');
    previous.copy(position);
  }
  update({ phase: 'preparing', throwProgress: .28, throwReleased: false });
  model = update({ phase: 'ready', throwProgress: 0 });
  assert.ok(bombGap(model) <= .015, 'cancel restores the ready grip');
  model = update({ weaponId: 'rifle', phase: 'ready' });
  assert.deepEqual(model.hands.map(hand => hand.position.toArray()), [[-.36, .95, -.15], [.36, .95, -.15]]);
  update({ weaponId: 'lob_bomb', phase: 'throwing', throwProgress: .55, throwReleased: true });
  player.lifeId++;
  model = update({ phase: 'ready', throwProgress: 0, throwReleased: false });
  assert.ok(bombGap(model) <= .015, 'respawn clears the released hand pose');
  player.connected = false; update();
  assert.equal(model.rifleView.handPose(), null);
  assert.deepEqual(model.hands.map(hand => hand.position.toArray()), [[-.36, .95, -.15], [.36, .95, -.15]]);
});

test('bow support hand stays on the v2 grip while the draw hand follows the nock and release recovery', async t => {
  const { update } = await avatar(t);
  let model = update({ weaponId: 'bow', phase: 'ready', chargeProgress: 0 });
  const support = model.hands[0].position.clone(), readyDraw = model.hands[1].position.clone();
  for (let i = 0; i <= 20; i++) {
    model = update({ phase: 'charging', chargeProgress: i / 20 });
    assert.ok(model.hands[0].position.distanceTo(support) < 1e-6);
    const grip = new THREE.Box3().setFromObject(model.weapon.getObjectByName('compact_wrapped_grip')).getCenter(new THREE.Vector3());
    assert.ok(model.hands[0].getWorldPosition(new THREE.Vector3()).distanceTo(grip) < .04);
    const nock = model.weapon.getObjectByName('arrow_nock').getWorldPosition(new THREE.Vector3());
    assert.ok(model.hands[1].getWorldPosition(new THREE.Vector3()).distanceTo(nock) < .09);
  }
  assert.ok(model.hands[1].position.distanceTo(readyDraw) > .19);
  model.rifleView.consume([{ type: 'shot', weaponId: 'bow', projectileId: 'one', charge: 1 }]);
  let previous = model.hands[1].position.clone();
  for (let i = 0; i < 20; i++) {
    model = update({ phase: 'ready', chargeProgress: 0 }, {}, 1 / 60);
    assert.ok(model.hands[1].position.distanceTo(previous) < .035);
    previous.copy(model.hands[1].position);
  }
  assert.ok(model.hands[1].position.distanceTo(readyDraw) < 1e-6);
  model = update({ phase: 'charging', chargeProgress: .8 }, { stance: 'crouched', pitch: -.5 });
  const nock = model.weapon.getObjectByName('arrow_nock').getWorldPosition(new THREE.Vector3());
  assert.ok(model.hands[1].getWorldPosition(new THREE.Vector3()).distanceTo(nock) < .09);
  model = update({ weaponId: 'rifle', phase: 'ready' });
  assert.deepEqual(model.hands.map(hand => hand.position.toArray()), [[-.36, .62, -.15], [.36, .62, -.15]]);
});

test('hand anchors exist only for world views and release all model resources', async () => {
  const asset = createRifleAsset(await source('lob_bomb'));
  const local = asset.create({ weaponId: 'lob_bomb' }), remote = asset.create({ weaponId: 'lob_bomb', world: true });
  assert.equal(local.handPose(), null);
  assert.ok(remote.handPose()?.[1]);
  remote.root.visible = false; assert.equal(remote.handPose(), null);
  remote.dispose(); assert.equal(remote.handPose(), null); local.dispose();
});

test('remote hands fill repeated 20 Hz snapshots and keep refill contact at 60 Hz', async t => {
  const { update } = await avatar(t);
  let model = update({ phase: 'throwing', throwProgress: .4, throwReleased: true });
  let previous = model.hands[1].position.clone(), betweenSnapshots = 0;
  const duration = WEAPONS.lob_bomb.projectile.throw.followThroughSeconds;
  for (let frame = 0; frame < Math.ceil(duration * 60); frame++) {
    const progress = Math.min(1, .4 + Math.floor(frame / 3) * .05 / duration * .6);
    model = update({ throwProgress: progress }, {}, 1 / 60);
    const step = model.hands[1].position.distanceTo(previous);
    assert.ok(step < .16, `60 Hz hand step ${step} at source ${progress}`);
    if (frame % 3 && step > .001) betweenSnapshots++;
    if (model.rifleView.inspect().animation.weaponVisible) assert.ok(bombGap(model) <= .015);
    previous.copy(model.hands[1].position);
  }
  assert.ok(betweenSnapshots >= 10, 'hand motion continues between authoritative snapshots');
});
