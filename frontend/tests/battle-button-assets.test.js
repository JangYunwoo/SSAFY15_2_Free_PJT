import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const css = new URL('../src/styles/battle-ui.css', import.meta.url);
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const images = [
  new URL('../public/battle-assets/ui/buttons/ranger-primary-v1.png', import.meta.url),
  new URL('../public/battle-assets/ui/buttons/ranger-paper-v1.png', import.meta.url),
];

test('image buttons leave transparent PNG margins clear in every interaction state', async () => {
  const source = await readFile(css, 'utf8');
  const rules = [...source.matchAll(/([^{}]*\.battle-ui-button[^{}]*)\{([^{}]*)\}/g)];
  for (const [, selector, declarations] of rules) {
    if (/data-ui-action=(?:quiet|danger)|battle-ui-choice/.test(selector)) continue;
    for (const [, value] of declarations.matchAll(/background(?:-color)?:([^;]+);/g)) {
      assert.equal(value, 'transparent', selector);
    }
    for (const [, value] of declarations.matchAll(/border-color:([^;]+);/g)) {
      assert.equal(value, 'transparent', selector);
    }
  }
  const base = rules.find(([, selector]) => selector.trim() === '.battle-ui .battle-ui-button')[2];
  assert.match(base, /border:1px solid transparent;/);
  assert.match(base, /background-color:transparent;/);
  assert.match(base, /border-image-source:var\(--battle-button-image\)/);
});

test('button states have no raised shadow and retain selection and keyboard focus rings', async () => {
  const source = await readFile(css, 'utf8');
  assert.doesNotMatch(source, /--battle-(?:button-depth|shadow-control)/);
  const buttonRules = [...source.matchAll(/([^{}]*\.battle-ui-button[^{}]*)\{([^{}]*)\}/g)];
  assert.ok(buttonRules.length > 0);
  for (const [, selector, declarations] of buttonRules) {
    for (const [, value] of declarations.matchAll(/box-shadow:([^;]+);/g)) {
      assert.equal(value, 'var(--battle-button-selection),var(--battle-button-focus-gap)', selector);
    }
    assert.doesNotMatch(declarations, /drop-shadow\(/, selector);
  }
  assert.match(source, /--battle-button-selection:inset 0 0 0 1px var\(--battle-selected-line\)/);
  assert.match(source, /\.battle-ui \.battle-ui-button:focus-visible \{ --battle-button-focus-gap:0 0 0 3px/);
});

test('button image URLs resolve to valid source PNGs', async () => {
  const source = await readFile(css, 'utf8');
  const catalog = JSON.parse(await readFile(new URL('../public/battle-assets/ui/buttons/provenance.json', import.meta.url), 'utf8'));
  for (const url of images) {
    const name = url.pathname.split('/').at(-1);
    assert.ok(source.includes(`/battle-assets/ui/buttons/${name}`), `${name} is referenced by production CSS`);
    const image = await readFile(url);
    assert.deepEqual(image.subarray(0, 8), pngSignature);
    assert.equal(image.toString('ascii', 12, 16), 'IHDR');
    assert.equal(image.readUInt32BE(16), 2172);
    assert.equal(image.readUInt32BE(20), 724);
    assert.equal(image[25], 6, 'PNG has an alpha channel');
    const provenance = catalog.assets.find(asset => asset.file === name);
    assert.ok(provenance, `${name} retains generation provenance`);
    assert.equal(createHash('sha256').update(image).digest('hex'), provenance.sha256, 'complete PNG matches the preserved generated original');
  }
});
