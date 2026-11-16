import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CAR_CATEGORIES, CAR_LINEUP } from '../src/game/carLineup.js';
import { buildCarShape, shapeSignature } from '../src/game/carShapes.js';
import { ALL_REAL_MODELS, realChassis, resetRealCars } from '../src/game/realCars.js';
import { chassisTemplate, makeChassisBody } from '../src/game/vehicleChassis.js';
import { shopFallbackModels } from '../src/game/vehicleModels.js';

const SLOTS = new Set(['body', 'secondary', 'trim', 'glass', 'light-head', 'light-tail']);
const migrationDir = new URL('../../backend/src/main/resources/db/migration/', import.meta.url);
const sides = JSON.parse(fs.readFileSync(new URL('../../shared/vehicle-customization/templates/chassis-sides.v2.json', import.meta.url), 'utf8'));

test('lineup keys, names and shapes are all unique', () => {
  const keys = CAR_LINEUP.map((c) => c.key), names = CAR_LINEUP.map((c) => c.name), sigs = CAR_LINEUP.map((c) => shapeSignature(c.spec));
  assert.equal(new Set(keys).size, keys.length, 'duplicate key');
  assert.equal(new Set(names).size, names.length, 'duplicate name');
  assert.equal(new Set(sigs).size, sigs.length, 'two cars share a shape');
  for (const c of CAR_LINEUP) {
    assert.match(c.key, /^[a-z0-9-]{3,40}$/, c.key);
    assert.ok(CAR_CATEGORIES.includes(c.category), c.key);
    assert.ok(c.name.length <= 40);
  }
  for (const cat of CAR_CATEGORIES) assert.ok(CAR_LINEUP.some((c) => c.category === cat), `no ${cat} car`);
});

test('every lineup car builds a wheel-less body with paint slots and sane dimensions', () => {
  for (const c of CAR_LINEUP) {
    const { parts, chassis } = buildCarShape({ key: c.key, ...c.spec });
    assert.ok(parts.every((p) => SLOTS.has(p.slot) && p.geometry.userData.shared), c.key);
    for (const slot of ['body', 'glass', 'light-head', 'light-tail']) assert.ok(parts.some((p) => p.slot === slot), `${c.key} ${slot}`);
    assert.ok(chassis.look.length <= 2.9 && chassis.look.width <= 1.9 && chassis.look.height <= 1.42, `${c.key} ${JSON.stringify(chassis.look)}`);
    assert.ok(chassis.wheelZ[0] > 0 && chassis.wheelZ[1] < 0 && chassis.wheelX > 0.4, c.key);
    for (const p of parts) {
      const bb = p.geometry.boundingBox;
      assert.ok(bb.min.y >= 0 - 1e-6, `${c.key} ${p.slot} below ground`);
      assert.ok([...p.geometry.attributes.position.array].every(Number.isFinite), `${c.key} ${p.slot} NaN`);
    }
  }
});

test('a lineup model key drives the island body and wheel spots without any GLB download', () => {
  resetRealCars();
  const c = CAR_LINEUP.find((x) => x.key === 'us-pickup-ranch');
  const tpl = chassisTemplate(c.bodyClass, undefined, c.grade, c.key);
  assert.equal(tpl.realModel, c.key);
  assert.equal(tpl.attachment.wheelRadius, realChassis(c.bodyClass, c.key).wheelRadius);
  const body = makeChassisBody(c.bodyClass, '#ff0000', { grade: c.grade, realModel: c.key });
  assert.equal(body.userData.chassis.realModel, c.key);
  assert.ok(body.children.some((m) => m.userData.seoulislandPaintSlot === 'primary'));
});

test('server migration, shared side regions and shop fallback list every lineup car', () => {
  const sql = fs.readdirSync(migrationDir).filter((f) => f.endsWith('.sql')).map((f) => fs.readFileSync(new URL(f, migrationDir), 'utf8')).join('\n');
  const fallback = new Map(shopFallbackModels().map((m) => [m.modelCode, m]));
  for (const c of CAR_LINEUP) {
    assert.ok(sql.includes(`('${c.key}', '${c.bodyClass}', '${c.grade}', '${c.name}'`), `${c.key} missing in migration`);
    assert.ok(sql.includes(`"realModel":"${c.key}"`), `${c.key} realModel`);
    assert.ok(ALL_REAL_MODELS[c.key], c.key);
    assert.equal(sides.models[c.key]?.bodyClass, c.bodyClass, `${c.key} not in chassis-sides.v2.json (node scripts/build-chassis-sides.mjs)`);
    assert.equal(fallback.get(c.key)?.appearance?.realModel, c.key);
  }
});
