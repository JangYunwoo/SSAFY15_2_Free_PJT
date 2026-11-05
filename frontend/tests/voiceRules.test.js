// @covers frontend/src/components/VoiceControls.jsx
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  voiceGain, nextSubscribed, remotePlan, remotesByIdentity, talkAllowed, voiceStatusKey, classifyVoiceError,
  VOICE_NEAR, VOICE_FAR, SUBSCRIBE_IN, SUBSCRIBE_OUT, SPATIAL_TICK_MS, PTT_KEY,
} from '../src/game/voiceRules.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≈ ${b}`);

test('voice toggle uses a crossed microphone while off and a plain microphone while on', () => {
  const controls = readFileSync(new URL('../src/components/VoiceControls.jsx', import.meta.url), 'utf8');
  assert.match(controls, /<VoiceMicIcon muted=\{!on\} \/>\{t\('voiceLabel'\)\}/);
  assert.match(controls, /\{muted \? \(\s*<path d="M2 2l20 20[^"\n]+" \/>\s*\) : \(\s*<path d="M9 5[^"\n]+" \/>/);
  assert.doesNotMatch(controls, /🔇/);
});

test('fixed product constants: 4m/18m gain, 22m/24m hysteresis, 250ms tick, B to talk', () => {
  assert.equal(VOICE_NEAR, 4); assert.equal(VOICE_FAR, 18);
  assert.equal(SUBSCRIBE_IN, 22); assert.equal(SUBSCRIBE_OUT, 24);
  assert.equal(SPATIAL_TICK_MS, 250);
  assert.equal(PTT_KEY, 'KeyB');
});

test('gain fixtures: 4m=1, 10m smoothstep, 18m=0, 22m/24m=0, monotonic', () => {
  close(voiceGain(0), 1);
  close(voiceGain(4), 1);
  const t = (10 - 4) / 14;
  close(voiceGain(10), 1 - t * t * (3 - 2 * t));
  assert.ok(voiceGain(10) > 0.5 && voiceGain(10) < 0.7, `10m = ${voiceGain(10)}`);
  close(voiceGain(11), 0.5);
  close(voiceGain(18), 0);
  close(voiceGain(22), 0);
  close(voiceGain(24), 0);
  assert.equal(voiceGain(NaN), 0);
  let prev = 1;
  for (let d = 0; d <= 20; d += 0.25) { const g = voiceGain(d); assert.ok(g <= prev + 1e-12); prev = g; }
});

test('subscription hysteresis: start at <=22m, keep until >=24m', () => {
  assert.equal(nextSubscribed(false, 22), true);
  assert.equal(nextSubscribed(false, 22.5), false);
  assert.equal(nextSubscribed(true, 23.9), true);
  assert.equal(nextSubscribed(true, 24), false);
  assert.equal(nextSubscribed(true, Infinity), false);
});

test('21.5 <-> 22.5m round trips 20 times cause a single subscribe and no churn', () => {
  let sub = false, changes = 0;
  for (let i = 0; i < 20; i++) {
    for (const d of [21.5, 22.5]) { const next = nextSubscribed(sub, d); if (next !== sub) changes++; sub = next; }
  }
  assert.equal(changes, 1);
  assert.equal(sub, true);
});

test('distance walk 4 -> 10 -> 18 -> 24m changes volume and subscription per policy', () => {
  const me = { x: 0, z: 0, place: 'world' };
  let was = false;
  const at = (d) => { const p = remotePlan(me, { x: d, z: 0, place: 'world' }, was, false); was = p.subscribe; return p; };
  assert.deepEqual(at(4), { subscribe: true, volume: 1 });
  const ten = at(10); assert.equal(ten.subscribe, true); close(ten.volume, voiceGain(10));
  assert.deepEqual(at(18), { subscribe: true, volume: 0 });
  assert.deepEqual(at(23), { subscribe: true, volume: 0 }); // 히스테리시스로 유지
  assert.deepEqual(at(24), { subscribe: false, volume: 0 });
});

test('nothing is sent or heard unless both sides are on the island (world)', () => {
  const near = { x: 1, z: 1, place: 'world' };
  assert.equal(remotePlan({ x: 0, z: 0, place: 'shop:cafe' }, near, true, false).subscribe, false);
  assert.equal(remotePlan({ x: 0, z: 0, place: 'world' }, { ...near, place: 'mini:fishing' }, true, false).subscribe, false);
  assert.equal(remotePlan({ x: 0, z: 0, place: 'world' }, { ...near, place: 'train' }, false, false).subscribe, false);
  assert.equal(remotePlan({ x: 0, z: 0, place: 'world' }, undefined, true, false).subscribe, false);
  assert.equal(remotePlan({ x: 0, z: 0, place: 'world' }, near, false, true).volume, 0); // 개별 음소거
});

test('identity mapping uses the stable vk, never names; a reconnected resident replaces the stale one', () => {
  const m = remotesByIdentity([
    { id: 'r1', vk: 'player:a', name: '같은이름', x: 1, z: 0 },
    { id: 'r2', vk: 'player:b', name: '같은이름', x: 50, z: 0 },
    { id: 'r3', vk: null, name: '손님', x: 0, z: 0 },
    { id: 'r9', vk: 'player:a', name: '같은이름', x: 2, z: 0 }, // 다시 접속해 resident id 가 바뀜
  ]);
  assert.equal(m.size, 2);
  assert.equal(m.get('player:a').id, 'r9');
  assert.equal(m.get('player:b').x, 50);
});

test('push-to-talk gate fails closed on any blocker', () => {
  const ok = { mode: 'world', place: 'world', chatOpen: false, dialog: null, phone: null, hidden: false, focused: true };
  assert.equal(talkAllowed(ok), true);
  for (const bad of [{ mode: 'interior' }, { mode: 'title' }, { place: 'shop:cafe' }, { place: 'boat' }, { chatOpen: true }, { dialog: { name: 'npc' } },
    { phone: { app: null } }, { hidden: true }, { focused: false }, { typing: true }]) {
    assert.equal(talkAllowed({ ...ok, ...bad }), false, JSON.stringify(bad));
  }
  assert.equal(talkAllowed(null), false);
});

test('status keys and Korean labels cover every required state', () => {
  assert.equal(voiceStatusKey(null), 'off');
  assert.equal(voiceStatusKey({ status: 'connecting' }), 'connecting');
  assert.equal(voiceStatusKey({ status: 'reconnecting', mic: 'ok' }), 'reconnecting');
  assert.equal(voiceStatusKey({ status: 'failed' }), 'failed');
  assert.equal(voiceStatusKey({ status: 'listening', mic: 'denied' }), 'denied');
  assert.equal(voiceStatusKey({ status: 'listening', mic: 'nodevice' }), 'nodevice');
  assert.equal(voiceStatusKey({ status: 'talking', mic: 'ok', talking: true }), 'talking');
  assert.equal(voiceStatusKey({ status: 'listening', mic: 'ok' }), 'listening');
});

test('errors are classified without leaking raw messages', () => {
  assert.equal(classifyVoiceError({ name: 'NotAllowedError', message: 'secret device label' }, 'mic').mic, 'denied');
  assert.equal(classifyVoiceError({ failure: 'NotFound' }, 'mic').mic, 'nodevice');
  assert.match(classifyVoiceError({ status: 401 }, 'token').error, /로그인/);
  assert.match(classifyVoiceError({ status: 503, code: 'VOICE_DISABLED' }, 'token').error, /꺼져/);
  const raw = classifyVoiceError({ message: 'ICE failed candidate 10.0.0.1' }, 'connect');
  assert.equal(raw.status, 'failed');
  assert.ok(!raw.error.includes('10.0.0.1'));
});
