import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FruitQuest } from '../src/game/quest.js';
import { questApi } from '../src/api/questApi.js';
import { authApi } from '../src/api/authApi.js';
import { walletApi } from '../src/api/walletApi.js';
const deferred = () => { let resolve; const promise = new Promise((r) => { resolve = r; }); return { promise, resolve }; };
const controller = () => Object.assign(Object.create(FruitQuest.prototype), {
  generation: 1, owner: 'A', run: null, ready: true, busy: false, refreshFlight: null, fruits: [], publish() {},
  giver: { x: 0, z: 0 }, marker: { sprite: { visible: false }, update(symbol) { this.symbol = symbol; } },
});

test('old owner refresh and reward responses are discarded after stop/account change', async () => {
  const q = controller(), runs = deferred(); let coins = 0, success = 0;
  q.onCoins = () => coins++; q.placeFruits = () => { throw new Error('old fruit response applied'); };
  questApi.myQuestRuns = () => runs.promise;
  questApi.listSpawns = async () => [];
  walletApi.wallet = async () => ({ coinBalance: 100 });
  authApi.me = async () => ({ player: { id: 'A' } });
  const refreshing = q.refresh(); await new Promise(setImmediate); q.stop(); q.owner = 'B';
  runs.resolve([{ questCode: 'FRUIT_DELIVERY_001', status: 'IN_PROGRESS' }]); await refreshing;
  assert.equal(q.run, null); assert.equal(coins, 0);
  authApi.me = async () => ({ player: { id: 'B' } });
  const reward = deferred(); q.actions = { key: () => 'pending', done: () => { throw new Error('old key cleared'); } };
  const claiming = q.action('claim:old', () => reward.promise, () => success++);
  await new Promise(setImmediate); q.stop(); q.owner = 'C';
  reward.resolve({ coinBalance: 100 }); await claiming;
  assert.equal(success, 0); assert.equal(q.busy, false);
});

test('refresh ignores expired/failed runs; available is server-controlled and meshes are reused', async () => {
  const q = controller();
  authApi.me = async () => ({ player: { id: 'A' } });
  questApi.myQuestRuns = async () => [
    { questCode: 'FRUIT_DELIVERY_001', status: 'EXPIRED', questRunId: 'old' },
    { questCode: 'FRUIT_DELIVERY_001', status: 'FAILED', questRunId: 'failed' },
    { questCode: 'FRUIT_DELIVERY_001', status: 'IN_PROGRESS', questRunId: 'current' },
  ];
  const cleared=[]; q.actions = { done: (action) => cleared.push(action) };
  const spawn = { id: 'fruit1', position: { x: 32, z: -10 }, available: false };
  questApi.listSpawns = async () => [spawn]; walletApi.wallet = async () => ({ coinBalance: 0 });
  q.world = { scene: new THREE.Scene(), interactables: [], groundY: () => 0 };
  q.fruitGeo = new THREE.SphereGeometry(.24); q.leafGeo = new THREE.SphereGeometry(.1);
  await q.refresh(); q.update(0, 1);
  assert.equal(q.run.questRunId, 'current');
  assert.ok(cleared.includes('collect:current:fruit1')); // 확인된 수집의 이전 키를 다음 회차에 재사용하지 않음
  assert.equal(q.fruits[0].it.hidden, true);
  const mesh = q.fruits[0].mesh;
  spawn.available = true; await q.refresh(); q.update(0, 2);
  assert.equal(q.fruits[0].mesh, mesh); assert.equal(q.fruits[0].it.hidden, false);
  const ring = mesh.children.find((child) => child.geometry?.type === 'RingGeometry');
  assert.ok(ring.position.y > 0 && !ring.material.depthWrite);
  assert.equal(ring.material.color.getHexString(), 'ffe27a');
  assert.equal(q.fruits[0].apple.scale.x, 1.2);
  spawn.available = false; await q.refresh(); q.update(0, Date.now() + 999999);
  assert.equal(q.fruits[0].it.hidden, true); // 시간만 지났다고 과일을 다시 표시하지 않는다
  q.placeFruits([]); assert.equal(q.world.interactables.length, 0); assert.equal(q.world.scene.children.length, 0);
  q.fruitGeo.dispose(); q.leafGeo.dispose();
});
