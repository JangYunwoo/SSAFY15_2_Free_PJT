import test from 'node:test';
import assert from 'node:assert/strict';
import { SeoulMap, BRIDGES, T } from '../src/game/seoulMap.js';
import { bridgePlaces } from '../src/game/bridgePlaces.js';
import { groundMasks, walkableSurface } from '../src/game/terrainSurface.js';

test('each bridge name points to its own deck and navigation uses its land entrance', () => {
  const map = new SeoulMap();
  const { land, stream } = groundMasks(map);
  const pins = bridgePlaces(map, () => 1.7);
  assert.deepEqual(pins.map((p) => p.name), BRIDGES.map(([name]) => name));
  for (const pin of pins) {
    const bridge = map.bridgeInfo.find((b) => `bridge:${b.name}` === pin.id);
    const k = map.i(...map.t(pin.a.x, pin.a.z));
    assert.ok(bridge.tiles.includes(k), `${pin.name} label must point to its own bridge`);
    assert.equal(map.tile[k], T.BRIDGE);
    assert.equal(map.bkind[k], 1);
    assert.ok(walkableSurface(map, land, stream, pin.x, pin.z), `${pin.name} entrance must be walkable`);
    assert.ok(pin.a.y > 1.7);
  }
  const reversed = bridgePlaces({ ...map, bridgeInfo: [...map.bridgeInfo].reverse() }, () => 1.7);
  assert.deepEqual(reversed, [...pins].reverse(), 'bridge identity cannot depend on array order');
});
