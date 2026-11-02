import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { BOAT_ANCHOR_SPEED, boatFishingSpot } from '../src/game/boatFishing.js';

const trip = { id: 't1', boatType: 'FISHING_BOAT', zone: 'SOUTH_COAST', baitLeft: 120 };

test('boat fishing starts only with a trip, on water, away from piers and when the boat is stopped', () => {
  assert.equal(boatFishingSpot({ trip: null, riding: true, v: 0, heading: 0, water: 'sea' }), null);
  assert.equal(boatFishingSpot({ trip, riding: false, v: 0, heading: 0, water: 'sea' }), null);
  assert.equal(boatFishingSpot({ trip, riding: true, v: 0, heading: 0, water: 'sea', nearPier: true }), null);
  assert.equal(boatFishingSpot({ trip, riding: true, v: 0, heading: 0, water: null }), null);
  assert.deepEqual(boatFishingSpot({ trip, riding: true, v: BOAT_ANCHOR_SPEED + 0.5, heading: 0, water: 'sea' }), { blocked: 'moving' });
  const spot = boatFishingSpot({ trip, riding: true, v: 0.1, heading: Math.PI / 2, water: 'han' });
  assert.ok(Math.abs(spot.dx - 1) < 1e-9 && Math.abs(spot.dz) < 1e-9);
  assert.equal(spot.water, 'han');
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
