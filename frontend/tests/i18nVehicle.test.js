import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import en from '../src/i18n/locales/en.js';
import ko from '../src/i18n/locales/ko.js';

const HANGUL = /[가-힣]/;
const SCREENS = [
  'VehicleCreationEntry.jsx',
  'WheelChoicePanel.jsx',
  'CarRidePanel.jsx',
  'ChassisPreview.jsx',
  'GarageVehicleList.jsx',
  'ShowroomTutorial.jsx',
  'VehiclePaintEditor.jsx',
  'VehiclePreview.jsx',
  'vehicleCustomization/BodyDesignPanel.jsx',
  'vehicleCustomization/ColorPanel.jsx',
  'vehicleCustomization/DecalInspector.jsx',
  'vehicleCustomization/DecalPanel.jsx',
  'vehicleCustomization/DrivingLook.jsx',
  'vehicleCustomization/PresetBar.jsx',
  'vehicleCustomization/PreviewCanvas.jsx',
  'vehicleCustomization/VehicleCustomizationPanel.jsx',
  'vehicleCustomization/PhotoAnalysis.jsx',
  'vehicleCustomization/DesignMarket.jsx',
  'vehicleCustomization/WheelPanel.jsx',
];
const codeLines = (source) => source.split(/\r?\n/)
  .map((line) => line.replace(/\/\*.*?\*\//g, '').replace(/(^|\s)\/\/.*$/, ''))
  .filter((line) => !/^\s*(\*|\/\*\*|\{\/\*)/.test(line));

test('vehicle translation keys stay paired and English contains no Hangul', () => {
  const keys = Object.keys(en).filter((key) => key.startsWith('vehicle'));
  assert.ok(keys.length >= 160, `expected broad vehicle coverage, got ${keys.length} keys`);
  for (const key of keys) {
    assert.equal(typeof ko[key], 'string', `missing Korean key: ${key}`);
    assert.doesNotMatch(en[key], HANGUL, `English key leaked Korean: ${key}`);
  }
});

test('vehicle entry and common customization panels route fixed copy through i18n', async () => {
  for (const name of SCREENS) {
    const source = await readFile(new URL(`../src/components/${name}`, import.meta.url), 'utf8');
    assert.match(source, /useI18n\(\)/, `${name} uses useI18n`);
    assert.deepEqual(codeLines(source).filter((line) => HANGUL.test(line)), [], `${name} still has Korean outside comments`);
  }
});

test('vehicle creation entry renders English without Korean leakage', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const [{ i18n }, { default: Entry }] = await Promise.all([
      vite.ssrLoadModule('/src/i18n.js'),
      vite.ssrLoadModule('/src/components/VehicleCreationEntry.jsx'),
    ]);
    const before = i18n.get();
    try {
      i18n.set('en');
      const html = renderToStaticMarkup(React.createElement(Entry, {
        options: { state: 'ready', enabled: true, cost: 1200, estimatedSeconds: 90 },
        coins: 300,
        vehicles: [],
        onPick() {},
      }));
      assert.doesNotMatch(html, HANGUL);
      assert.match(html, /Create a new car with AI/);
      assert.match(html, /Customize an existing car/);
    } finally { i18n.set(before); }
  } finally { await vite.close(); }
});
