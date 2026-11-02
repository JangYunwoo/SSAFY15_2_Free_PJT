import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import * as THREE from 'three';
import { BOAT_ANCHOR_SPEED, BOAT_SEA_HINT, boatFishingBlockedText, boatFishingSpot, boatTripWater } from '../src/game/boatFishing.js';
import { HX, HZ, NX, NZ, SeoulMap, T, WK } from '../src/game/seoulMap.js';
import { boatWater } from '../src/game/gangwonNav.js';
import { fishingWaterAt } from '../src/game/seaFishingShore.js';
import { WorldSeaFishing } from '../src/game/worldSeaFishing.js';

const trip = { id: 't1', boatType: 'FISHING_BOAT', zone: 'SOUTH_COAST', baitLeft: 120 };
const hanTrip = { id: 't2', boatType: 'SMALL_BOAT', zone: 'HAN_RIVER', baitLeft: 120 };

test('boat fishing starts only with a trip, on water, away from piers and when the boat is stopped', () => {
  assert.equal(boatFishingSpot({ trip: null, riding: true, v: 0, heading: 0, water: 'sea' }), null);
  assert.equal(boatFishingSpot({ trip, riding: false, v: 0, heading: 0, water: 'sea' }), null);
  assert.equal(boatFishingSpot({ trip, riding: true, v: 0, heading: 0, water: 'sea', nearPier: true }), null);
  assert.deepEqual(boatFishingSpot({ trip, riding: true, v: BOAT_ANCHOR_SPEED + 0.5, heading: 0, water: 'sea' }), { blocked: 'moving' });
  const spot = boatFishingSpot({ trip, riding: true, v: 0.1, heading: Math.PI / 2, water: 'sea' });
  assert.ok(Math.abs(spot.dx - 1) < 1e-9 && Math.abs(spot.dz) < 1e-9);
  assert.equal(spot.water, 'sea');
  assert.equal(boatFishingSpot({ trip: hanTrip, riding: true, v: 0, heading: 0, water: 'han' }).water, 'han');
});

// 신고 "배타고 나가서도 낚시 안되네": 바다 출항권(낚싯배)으로 한강에 멈추면 '배낚시 하기' 가 떠서 던졌다가
// 서버가 거절(FISH_ACCESS_DENIED)하고, 그 이유는 찌를 거두자마자 '던질 준비' 로 덮여 아무 말 없이 실패했다.
test('a stopped boat on water that does not match the ticket says where to go instead of offering a cast', () => {
  assert.equal(boatTripWater(trip), 'sea');
  assert.equal(boatTripWater(hanTrip), 'han');
  assert.deepEqual(boatFishingSpot({ trip, riding: true, v: 0, heading: 0, water: 'han' }), { blocked: 'needSea' });
  assert.deepEqual(boatFishingSpot({ trip: hanTrip, riding: true, v: 0, heading: 0, water: 'sea' }), { blocked: 'needHan' });
  assert.deepEqual(boatFishingSpot({ trip, riding: true, v: 0, heading: 0, water: null }), { blocked: 'noWater' }, 'streams · under bridges');
  // 지나가는 중에는 조용히 (항해 중 안내를 가리지 않음)
  assert.equal(boatFishingSpot({ trip, riding: true, v: 3, heading: 0, water: 'han' }), null);
  assert.equal(boatFishingSpot({ trip, riding: true, v: 3, heading: 0, water: null }), null);

  const sea = boatFishingBlockedText('needSea', trip);
  assert.match(sea.label, /낚싯배는 바다에서 낚시해요/);
  assert.ok(sea.message.includes(BOAT_SEA_HINT));
  assert.match(boatFishingBlockedText('needHan', hanTrip).message, /소형 보트 출항권은 한강에서만/);
  assert.match(boatFishingBlockedText('noWater', trip).message, /하천/);
  assert.match(boatFishingBlockedText('moving', trip).label, /멈추면/);
});

test('the sea named in the hint is reachable by water taxi from the Han, west and east', () => {
  const map = new SeoulMap();
  let start = -1;
  for (let k = 0; k < NX * NZ && start < 0; k++) if (map.tile[k] === T.WATER && map.wk[k] === WK.HAN) start = k;
  const seen = new Uint8Array(NX * NZ), q = [start];
  seen[start] = 1;
  let west = false, east = false;
  for (let h = 0; h < q.length && !(west && east); h++) {
    const k = q[h], tx = k % NX, tz = (k / NX) | 0, x = tx + 0.5 - HX, z = tz + 0.5 - HZ;
    if (fishingWaterAt(map, x, z) === 'sea') { if (x < 0) west = true; else east = true; }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = tx + dx, nz = tz + dz;
      if (!map.inb(nx, nz) || seen[map.i(nx, nz)] || !boatWater(map, nx + 0.5 - HX, nz + 0.5 - HZ)) continue;
      seen[map.i(nx, nz)] = 1; q.push(map.i(nx, nz));
    }
  }
  assert.ok(west && east, 'sea fishing water is reachable west (Gangseo) and east (Gangdong) of the Han');
});

test('a cast the server rejects keeps its reason on screen after the bobber comes back', async () => {
  const tiles = new Uint8Array(100).fill(T.WATER), kinds = new Uint8Array(100).fill(WK.OUT);
  const fishing = Object.create(WorldSeaFishing.prototype);
  fishing.map = { tile: tiles, wk: kinds, t: (x, z) => [Math.floor(x), Math.floor(z)], inb: (x, z) => x >= 0 && z >= 0 && x < 10 && z < 10, i: (x, z) => z * 10 + x };
  fishing.player = new THREE.Group(); fishing.spot = { dx: 1, dz: 0 };
  fishing.tip = new THREE.Object3D(); fishing.tmp = new THREE.Vector3();
  fishing.from = new THREE.Vector3(); fishing.to = new THREE.Vector3();
  fishing.bobber = { position: new THREE.Vector3() };
  fishing.line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]));
  fishing.avatar = { joints: { armR: { rotation: { x: 0, z: 0 } } } };
  fishing.arm = fishing.armX = 0; fishing.reelEl = { hidden: true };
  let shown = '';
  fishing.message = (text) => { shown = text; }; fishing.meter = () => {};
  fishing.piers = () => [];
  const reason = '낚싯배 출항권은 바다에서 낚시해요. 강서 선착장 서쪽 한강 하구나 강동 선착장 동쪽 바다로 나가 주세요.';
  fishing.onCast = () => Promise.reject(new Error(reason));
  fishing.phase = 'charge'; fishing.held = true; fishing.power = 0;
  fishing.release();
  fishing.update(0.6, 0);
  assert.equal(fishing.phase, 'wait');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fishing.phase, 'retrieve');
  fishing.update(0.5, 0);
  assert.equal(fishing.phase, 'caught', 'the rejection is shown like a missed cast');
  assert.equal(shown, reason, 'not replaced by the ready text');
});

test('charter panel lists boats with destinations or shows the active trip', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { BoatCharterView } = await vite.ssrLoadModule('/src/components/FishBoatCharter.jsx');
    const boats = [{ code: 'SMALL_BOAT', label: '소형 보트', minLevel: 0, fee: 20, zones: [{ code: 'HAN_RIVER', name: '한강 · 하천' }] },
      { code: 'OFFSHORE_BOAT', label: '먼바다 낚싯배', minLevel: 15, fee: 100, zones: [{ code: 'JEJU_REEF', name: '제주 암초' }] }];
    const list = renderToStaticMarkup(React.createElement(BoatCharterView, { data: { enabled: true, trip: null, boats } }));
    assert.match(list, /소형 보트/);
    assert.match(list, /Lv 15/);
    assert.match(list, /제주 암초/);
    const active = renderToStaticMarkup(React.createElement(BoatCharterView,
      { data: { enabled: true, trip: { ...trip, boatType: 'OFFSHORE_BOAT', zone: 'JEJU_REEF' }, boats } }));
    assert.match(active, /먼바다 낚싯배 출항 중 · 제주 암초 · 미끼 120개/);
    const off = renderToStaticMarkup(React.createElement(BoatCharterView, { data: { enabled: false } }));
    assert.match(off, /쉬고 있어요/);
  } finally { await vite.close(); }
});
