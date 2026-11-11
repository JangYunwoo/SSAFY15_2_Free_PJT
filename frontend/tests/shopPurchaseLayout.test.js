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

test('desktop has adjacent details and mobile caps the catalog separately', async () => {
  const css = await readFile(new URL('../src/components/shopPurchaseLayout.css', import.meta.url), 'utf8');
  assert.match(css, /grid-template-columns: minmax\(0, 1fr\) 250px/);
  assert.match(css, /shop-purchase-catalog[^}]*overflow-y: auto/s);
  assert.match(css, /@media \(max-width: 640px\)[\s\S]*max-height: 20dvh/);
});
