import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';

const fish = { id: 'fish-1', speciesCode: 'MACKEREL', name: '고등어', grade: 'A', lengthCm: 32, color: '#4488aa', shape: 'fish' };
test('aquarium rows show species pictures and allow preview even when adding is blocked', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { FishRow, AquariumFishPreview } = await vite.ssrLoadModule('/src/components/AquariumPanel.jsx');
    const h = React.createElement;
    const html = renderToStaticMarkup(h(FishRow, { f: fish, action: '자리 없음', busy: true, selected: true, onPreview() {} }));
    assert.match(html, /fish\/MACKEREL.webp/);
    assert.match(html, /aria-pressed="true"/);
    assert.match(html, /class="aquarium-fish-pick"[^>]*aria-label/);
    assert.doesNotMatch(html.match(/<button[^>]*aquarium-fish-pick[^>]*>/)[0], /disabled/);
    assert.match(html, /disabled=""[^>]*>자리 없음/);
    const preview = renderToStaticMarkup(h(AquariumFishPreview, { fish }));
    assert.match(preview, /고등어 미리보기/);
    assert.match(preview, /옆모습/); assert.match(preview, /앞모습/);
    assert.match(preview, /32.0cm/);
    const readonly = renderToStaticMarkup(h(FishRow, { f: fish, onPreview() {} }));
    assert.doesNotMatch(readonly, /넣기|꺼내기/);
    assert.match(readonly, /미리보기/);
  } finally { await vite.close(); }
});
test('both aquarium and bag use the shared rarity, name, size ordering', async () => {
  const source = await readFile(new URL('../src/components/AquariumPanel.jsx', import.meta.url), 'utf8');
  assert.match(source, /sortFishInventory\(tank.fish \|\| \[\]\)/);
  assert.match(source, /sortFishInventory\(bag.list\)/);
  assert.match(source, /bagFish.map/);
});
