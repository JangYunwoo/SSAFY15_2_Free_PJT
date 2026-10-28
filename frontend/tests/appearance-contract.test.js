import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import CASES from '../../shared/resident-appearance/fixtures/schema-cases.v1.json' with { type: 'json' };
import { CONTRACT, canonicalAppearanceRecipe, validateAppearanceRecipe } from '../src/appearance/contract.js';

const root = new URL('../../shared/resident-appearance/', import.meta.url);
const sort = (value) => Array.isArray(value)
  ? value.map(sort)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sort(value[key])]))
    : value;

test('shared appearance cases have identical verdicts and paths', () => {
  assert.equal(CASES.cases.length, 10);
  for (const entry of CASES.cases) {
    const result = validateAppearanceRecipe(entry.data);
    assert.equal(result.ok, entry.valid, entry.name);
    if (!entry.valid) assert.ok(result.errors[0].path.startsWith(entry.errorPath), entry.name);
    if (entry.canonical) assert.equal(canonicalAppearanceRecipe(entry.data), entry.canonical, entry.name);
  }
});

test('declared template digests match canonical manifests', async () => {
  for (const template of CONTRACT.templates) {
    const manifest = JSON.parse(await readFile(new URL(template.file, root), 'utf8'));
    const digest = createHash('sha256').update(JSON.stringify(sort(manifest))).digest('hex');
    assert.equal(digest, template.sha256, template.code);
  }
});

test('canonicalization is stable after repeated parsing', () => {
  const recipe = CASES.cases[0].data;
  const once = canonicalAppearanceRecipe(recipe);
  assert.equal(canonicalAppearanceRecipe(JSON.parse(once)), once);
});
