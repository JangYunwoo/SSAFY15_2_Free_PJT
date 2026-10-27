import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaceDiscovery } from '../src/game/placeDiscovery.js';

test('discovery codes reveal visited landmarks case-insensitively and keep the rest fogged', () => {
  const discovery = new PlaceDiscovery();
  discovery.restricted = true;
  discovery.fogged = true;
  discovery.codes = new Set(['gwanghwamun', 'hongdaepark']);

  assert.equal(discovery.allows('GWANGHWAMUN'), true);
  assert.equal(discovery.allows('hongdaePark'), true);
  assert.equal(discovery.allows('namsan'), false);
  assert.equal(discovery.showsMapReferenceLayers(), false);
  assert.deepEqual(discovery.revealed([{ id: 'hongdaePark' }, { id: 'namsan' }]), [{ id: 'hongdaePark' }]);

  discovery.fogged = false;
  assert.equal(discovery.showsMapReferenceLayers(), true);
});
