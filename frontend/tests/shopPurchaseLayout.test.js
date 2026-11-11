import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { readFile } from 'node:fs/promises';

test('purchase details stay outside the scrolling catalog; no empty detail pane', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { default: Layout } = await vite.ssrLoadModule('/src/components/ShopPurchaseLayout.jsx');
    const h = React.createElement;
    const html = renderToStaticMarkup(h(Layout, { details: h('button', { disabled: true }, 'Buy') }, h('div', null, 'Catalog')));
    assert.match(html, /shop-purchase-catalog">.*Catalog.*<\/div><aside/);
    assert.match(html, /<aside[^>]*>.*<button disabled="">Buy<\/button>.*<\/aside>/);
    assert.match(html, /has-selection/);
    const empty = renderToStaticMarkup(h(Layout, { details: null }, 'Catalog'));
    assert.doesNotMatch(empty, /<aside|has-selection/);
  } finally { await vite.close(); }
});

test('compact shops keep the game visible and pin actions below a bounded catalog', async () => {
  const css = await readFile(new URL('../src/components/shopPurchaseLayout.css', import.meta.url), 'utf8');
  assert.match(css, /width: min\(470px/);
  assert.doesNotMatch(css, /850px|250px|shop-character-stage/);
  assert.match(css, /shop-purchase-details[^}]*position: sticky[^}]*bottom: 0/s);
  assert.match(css, /shop-purchase-catalog[^}]*overflow-y: auto/s);
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*max-height: 24dvh/);
});


test('item selection previews only on the game character and leaves purchase controls available', async () => {
  const source = await readFile(new URL('../src/components/CustomizationShop.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /ShopCharacterPreview|FurniturePreview|shopPreviewLook/);
  assert.match(source, /engine.previewLook\(wearPatch/);
  assert.match(source, /engine.buy\(item.id\)/);
  assert.match(source, /engine.changeLook\(\{ \[item.slot\]: item.id \}/);
});
