import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { FISH_SHAPES, fishSilhouette } from '../src/fishdex/fishSilhouette.js';
import { catchText } from '../src/game/worldSeaFishing.js';
import { cardTitle, filterSpecies, hintText, rate, sortSpecies } from '../src/fishdex/fishDexView.js';

const catalog = JSON.parse(readFileSync(new URL('../../backend/src/main/resources/fishing/fish-catalog.v2.json', import.meta.url), 'utf8'));

const list = [
  { code: 'A1', obtained: true, name: '참돔', rank: 10, grade: 'S', water: 'SEA', zones: ['SOUTH_COAST'], lastCaughtAt: '2026-10-30T00:00:00Z' },
  { code: 'B1', obtained: false, rank: 1, grade: 'S+', water: 'SEA', zones: ['JEJU_REEF'], minAccess: 'OFFSHORE_BOAT' },
  { code: 'C1', obtained: true, name: '고등어', rank: 27, grade: 'B', water: 'SEA', zones: ['SOUTH_COAST', 'EAST_COAST'], lastCaughtAt: '2026-10-31T00:00:00Z' },
  { code: 'D1', obtained: false, rank: 30, grade: 'C', water: 'FRESH', zones: ['HAN_RIVER'], minAccess: 'SHORE' },
];

test('every public catalog species has a 2D silhouette shape drawn in-repo', () => {
  for (const s of catalog.species) {
    assert.ok(FISH_SHAPES.includes(s.shape), `${s.code} shape ${s.shape}`);
    const p = fishSilhouette(s.shape);
    assert.match(p.body, /^M[\d.]+ [\d.]+ C/);
    assert.ok(!/NaN/.test(p.body + p.tail + p.fin), `${s.code} path has no NaN`);
  }
  assert.equal(fishSilhouette('unknown-shape').body, fishSilhouette('stream').body);
});

test('filters by grade, zone, water and owned state', () => {
  assert.deepEqual(filterSpecies(list, { grade: 'S' }).map((s) => s.code), ['A1']);
  assert.deepEqual(filterSpecies(list, { zone: 'SOUTH_COAST' }).map((s) => s.code), ['A1', 'C1']);
  assert.deepEqual(filterSpecies(list, { water: 'FRESH' }).map((s) => s.code), ['D1']);
  assert.deepEqual(filterSpecies(list, { owned: 'no' }).map((s) => s.code), ['B1', 'D1']);
  assert.equal(filterSpecies(list, {}).length, 4);
});

test('sorts by price rank, rarity, name and recent catch with unobtained last where names are hidden', () => {
  assert.deepEqual(sortSpecies(list, 'price').map((s) => s.code), ['B1', 'A1', 'C1', 'D1']);
  assert.deepEqual(sortSpecies(list, 'rarity').map((s) => s.code), ['B1', 'A1', 'C1', 'D1']);
  assert.deepEqual(sortSpecies(list, 'name').map((s) => s.code), ['C1', 'A1', 'B1', 'D1']);
  assert.deepEqual(sortSpecies(list, 'recent').map((s) => s.code), ['C1', 'A1', 'B1', 'D1']);
});

test('collection rate rounds down and hints never reveal the name', () => {
  assert.deepEqual(rate(34, 35), { obtained: 34, total: 35, pct: 97 });
  assert.equal(rate(35, 35).pct, 100);
  assert.equal(rate(0, 0).pct, 0);
  assert.equal(cardTitle(list[1]), '???');
  assert.equal(hintText(list[1], { JEJU_REEF: { name: '제주 암초' } }), '제주 암초 · 먼바다 낚싯배');
});

test('fish picture shows an unknown silhouette without the name and a colored fish once caught', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const mod = await vite.ssrLoadModule('/src/components/PhoneFishDex.jsx');
    const unknown = renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { shape: 'deep', obtained: false } }));
    assert.match(unknown, /아직 낚지 않은 물고기 실루엣/);
    assert.match(unknown, /#2b3440/);
    const known = renderToStaticMarkup(React.createElement(mod.FishPicture, { species: { shape: 'deep', obtained: true, name: '참돔', color: '#d67768' } }));
    assert.match(known, /참돔 그림/);
    assert.match(known, /#d67768/);
  } finally { await vite.close(); }
});

test('collection rewards show titles and coins without explanatory notes', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { FishDexMilestones } = await vite.ssrLoadModule('/src/components/PhoneFishDex.jsx');
    const html = renderToStaticMarkup(React.createElement(FishDexMilestones, { milestones: [
      { count: 5, coins: 30, note: '미끼 상자 대신 소액 냥 (미끼 무료)', reached: true },
      { count: 25, title: '전국 어부', note: '낚싯배 이용료 할인', reached: false },
    ] }));
    assert.match(html, /5종.*30냥/);
    assert.match(html, /25종.*전국 어부/);
    assert.doesNotMatch(html, /미끼|낚싯배|\(|\)/);
  } finally { await vite.close(); }
});

test('the catch message shows grade and a new collection entry', () => {
  assert.equal(catchText({ name: '송사리', lengthCm: 4 }, 1), '송사리 4cm 낚았다! · 지금까지 1마리');
  assert.equal(catchText({ name: '참돔', lengthCm: 40, grade: 'S', salePrice: 70, collection: { newSpecies: true } }, 3),
    '[S] 참돔 40cm 낚았다! · 지금까지 3마리 · 판매가 70냥 · 📖 도감 새 등록!');
});
