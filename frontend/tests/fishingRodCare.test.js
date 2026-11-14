// @covers frontend/src/game/worldSeaFishing.js
// @covers frontend/src/game/engine.js
// @covers frontend/src/api/fishingApi.js
// @covers frontend/src/styles/style.css
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WorldSeaFishing } from '../src/game/worldSeaFishing.js';

test('fishing can charge repeatedly without equipment status or repair requests', () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  Object.assign(fishing, { phase: 'ready', held: false,
    meter() {}, hideCard() {}, message() {},
    rodCare: { canCast() { throw new Error('obsolete equipment gate'); } },
  });
  fishing.press();
  assert.equal(fishing.phase, 'charge');
  assert.equal(fishing.held, true);
  fishing.phase='ready'; fishing.held=false; fishing.heldInputs.clear();
  fishing.press();
  assert.equal(fishing.phase, 'charge');
});

test('abandoned casts can still be cancelled without rod care', async () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  let cancelled;
  fishing.onCancel = fish => { cancelled = fish.castId; };
  fishing.cancelCast({ castId: 'abandoned' });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, 'abandoned');
});

test('the fishing interface no longer loads, polls or displays durability and repair controls', () => {
  for (const file of ['game/engine.js', 'game/worldSeaFishing.js', 'api/fishingApi.js', 'styles/style.css']) {
    const source = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /FishingRodCare|rodCare|sea-fishing-rod|repairRod|finishRodRepair|rodAttempt/);
  }
});
