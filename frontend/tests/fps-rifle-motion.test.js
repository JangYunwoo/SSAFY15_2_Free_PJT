import test from 'node:test';
import assert from 'node:assert/strict';
import { createRifleMotion, reloadLabel } from '../src/game/fps/rifle-motion.js';

const frame = () => ({ player: { vx: 0, vz: 0, grounded: true, yaw: 0, pitch: 0 }, rifle: { phase: 'ready', magazine: 30, reloadProgress: 0 }, input: {} });
const advance = (motion, state, seconds, dt = 0.01) => { let pose; for (let i = 0; i < Math.round(seconds / dt); i++) pose = motion.update(state, dt); return pose; };

test('aim aligns sights exactly and reloading returns to hip', () => {
  const motion = createRifleMotion(); const state = frame();
  state.input = { aimHeld: true, sprintHeld: true }; state.player.vx = 6;
  motion.consume([{ type: 'shot' }, { type: 'land' }]);
  const aimed = advance(motion, state, 1);
  assert.equal(aimed.ads, 1); assert.deepEqual(aimed.position, [0, -0.12, -0.68]); assert.deepEqual(aimed.rotation, [0, 0, 0]);
  state.rifle.phase = 'reloading'; state.player.vx = 0; state.input.sprintHeld = false;
  const hip = advance(motion, state, 2);
  assert.equal(hip.ads, 0); assert.ok(Math.abs(hip.position[0] - 0.235) < 0.001);
});

test('inactive freezes pose and discards events', () => {
  const motion = createRifleMotion(); const state = frame(); state.player.vx = 4;
  const before = advance(motion, state, 0.3); state.active = false;
  motion.consume([{ type: 'shot' }, { type: 'land' }]);
  assert.deepEqual(motion.update(state, 0.05), before);
  assert.deepEqual(motion.update(state, 0.05), before);
  state.active = true; assert.equal(motion.update(state, 0.01).bolt, 0);
});

test('motion is stable across frame rates and wraps look angles', () => {
  const state = frame(); state.input.aimHeld = true;
  const a = advance(createRifleMotion(), state, 0.2, 0.01);
  const b = advance(createRifleMotion(), state, 0.2, 0.02);
  assert.ok(Math.abs(a.ads - b.ads) < 1e-10);
  const motion = createRifleMotion(); state.input.aimHeld = false; state.player.yaw = Math.PI - 0.001;
  motion.update(state, 0.01); state.player.yaw = -Math.PI + 0.001;
  assert.ok(Math.abs(motion.update(state, 0.01).position[0] - 0.235) < 0.001);
});

test('impulses are bounded, decay, and reset clears history', () => {
  const motion = createRifleMotion(); const state = frame();
  motion.consume(Array.from({ length: 100 }, () => ({ type: 'shot' })).concat([{ type: 'land' }]));
  const kick = motion.update(state, 0.01);
  assert.ok(kick.bolt > 0 && kick.bolt <= 0.03); assert.ok(kick.position[1] < -0.19);
  assert.ok(advance(motion, state, 2).bolt < 1e-8);
  motion.consume([{ type: 'shot' }]); motion.reset();
  assert.deepEqual(motion.update(state, 0.01), createRifleMotion().update(state, 0.01));
});

test('reduced motion removes decorative responses while aim remains available', () => {
  const motion = createRifleMotion({ reducedMotion: true }); const state = frame(); state.player.vx = 4;
  motion.update(state, 0.01); state.player.yaw = 1;
  motion.consume([{ type: 'shot' }, { type: 'jump' }, { type: 'land' }]);
  const pose = motion.update(state, 0.01);
  assert.deepEqual(pose.position, [0.235, -0.235, -0.68]); assert.equal(pose.bolt, 0);
  state.player.vx = 7; state.input.sprintHeld = true;
  assert.deepEqual(motion.update(state, .01).rotation, [0, 0, 0]);
  state.input.aimHeld = true; assert.equal(advance(motion, state, 1).ads, 1);
});

test('reload labels describe ammunition and reload stages', () => {
  const rifle = frame().rifle;
  assert.equal(reloadLabel(rifle), '오른쪽 클릭으로 정밀 조준'); rifle.magazine = 0;
  assert.equal(reloadLabel(rifle), 'R을 눌러 장전해요'); rifle.phase = 'reloading';
  for (const progress of [0, .30, .50]) { rifle.reloadProgress = progress; assert.equal(reloadLabel(rifle), '탄창을 분리하고 있어요'); }
  rifle.reloadProgress = .60; assert.equal(reloadLabel(rifle), '새 탄창을 넣고 있어요');
  rifle.reloadProgress = .75; assert.equal(reloadLabel(rifle), '장전을 마무리하고 있어요');
});

test('motion can turn off and back on without recreating the active weapon',()=>{
  const motion=createRifleMotion(),state=frame();
  motion.consume([{type:'shot',weaponId:'rifle'}]);assert.ok(motion.update(state,.01).bolt>0);
  motion.setReducedMotion(true);motion.consume([{type:'shot',weaponId:'rifle'}]);
  assert.equal(motion.update(state,.01).bolt,0);
  motion.setReducedMotion(false);motion.consume([{type:'shot',weaponId:'rifle'}]);
  assert.ok(motion.update(state,.01).bolt>0);
});

test('switching suppresses ADS and describes both switch stages before restoring aim', () => {
  const motion=createRifleMotion(),state=frame();state.input.aimHeld=true;
  assert.equal(advance(motion,state,1).ads,1);
  Object.assign(state.rifle,{weaponId:'rifle',phase:'switching',transition:{fromId:'rifle',toId:'bat',progress:0}});
  assert.equal(reloadLabel(state.rifle),'무기를 집어넣는 중');
  assert.ok(advance(motion,state,.2).ads<.05);
  state.rifle.weaponId='bat';assert.equal(reloadLabel(state.rifle),'무기를 꺼내는 중');
  state.rifle.weaponId='rifle';state.rifle.phase='ready';state.rifle.transition=null;
  assert.equal(advance(motion,state,1).ads,1);
});
