import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isCustomRacingLookKey, racingAssetLooks, racingLookKey } from '../src/racing/center/ownedLooks.js';

test('active owned GLB cars appear as selectable racing looks', () => {
  const items = [
    { assetId: 'car-1', lifecycleStatus: 'ACTIVE', appearanceKind: 'GLB', glbUrl: '/model.glb', modelCode: 'burger', appearance: { paint: { primary: '#ff0000' } } },
    { assetId: 'car-2', lifecycleStatus: 'ACTIVE', appearanceKind: 'PROCEDURAL', glbUrl: '/other.glb' },
    { assetId: 'car-3', lifecycleStatus: 'BURNED', appearanceKind: 'GLB', glbUrl: '/old.glb' },
    { assetId: 'car-4', lifecycleStatus: 'ACTIVE', appearanceKind: 'GLB', glbUrl: null },
  ];
  assert.deepEqual(racingAssetLooks(items), [{ id: 'car-1', source: 'asset', name: 'burger', colors: [], glbUrl: '/model.glb', thumbnailUrl: null, appearance: items[0].appearance }]);
});

test('look keys distinguish owned assets, hand drawn cars and the default', () => {
  assert.equal(racingLookKey({ id: 'a', source: 'asset' }), 'asset:a');
  assert.equal(racingLookKey({ id: 'a', source: 'drawn' }), 'drawn:a');
  assert.equal(racingLookKey(null), 'default');
});

test('the driver visibility option is available for both custom body sources', () => {
  assert.equal(isCustomRacingLookKey('asset:car-1'), true);
  assert.equal(isCustomRacingLookKey('drawn:car-2'), true);
  assert.equal(isCustomRacingLookKey('default'), false);
  assert.equal(isCustomRacingLookKey(undefined), false);
});
