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

// Value: protects=persisted explored cells hydrate into stable world-space centers; fails_when=refresh drops cells or center math changes; why_new=landmark discovery coverage does not exercise exploration cells; seam=none; no_claim=canvas rendering (unit only)
test('explored map cells survive refresh and expose their world-space centers', async () => {
  const discovery = new PlaceDiscovery({
    discoveries: async () => ({ restricted: true, fogEnabled: true, places: [], exploredCells: [{ cellX: -2, cellZ: 3 }] }),
  });
  discovery.setOwner('player');
  await discovery.refresh();

  assert.deepEqual(discovery.explored(), [{ cellX: -2, cellZ: 3, x: -18, z: 42 }]);
});

// Value: protects=an explored cell is persisted once and locally revealed; fails_when=known-cell deduplication or server-cell hydration is removed; why_new=the refresh test never exercises the walking write path; seam=none; no_claim=canvas rendering (unit only)
test('walking into a new map cell records it once and reveals it locally', async () => {
  let requests = 0;
  const discovery = new PlaceDiscovery({
    exploreCurrentArea: async () => { requests += 1; return { cellX: 2, cellZ: -1 }; },
    discoverVisit: async () => {},
  });
  discovery.owner = 'player';
  discovery.restricted = true;
  discovery.observe({ x: 25, z: -3 }, []);
  await new Promise((resolve) => setTimeout(resolve, 0));

  discovery.lastProbe = -Infinity;
  discovery.observe({ x: 25, z: -3 }, []);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(requests, 1);
  assert.deepEqual(discovery.explored(), [{ cellX: 2, cellZ: -1, x: 30, z: -6 }]);
});

// Value: protects=a transient API failure does not permanently block map discovery; fails_when=pendingCell remains stuck after rejection; why_new=the success-path test cannot observe rejection cleanup; seam=none; no_claim=network transport behavior (mocked API)
test('a failed exploration request can be retried on the next probe', async () => {
  let requests = 0;
  const discovery = new PlaceDiscovery({
    exploreCurrentArea: async () => {
      requests += 1;
      if (requests === 1) throw new Error('offline');
      return { cellX: 0, cellZ: 0 };
    },
    discoverVisit: async () => {},
  });
  discovery.owner = 'player';
  discovery.restricted = true;

  discovery.observe({ x: 2, z: 3 }, []);
  await new Promise((resolve) => setTimeout(resolve, 0));
  discovery.lastProbe = -Infinity;
  discovery.observe({ x: 2, z: 3 }, []);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(requests, 2);
  assert.deepEqual(discovery.explored(), [{ cellX: 0, cellZ: 0, x: 6, z: 6 }]);
});

// Value: protects=exploration state is isolated per owner and disabled outside restricted story mode; fails_when=owner changes leak cells or unrestricted observation writes; why_new=walking tests set state directly for one owner; seam=none; no_claim=account lifecycle integration (unit only)
test('changing owner clears explored cells and unrestricted players do not write them', async () => {
  let requests = 0;
  const discovery = new PlaceDiscovery({
    exploreCurrentArea: async () => { requests += 1; return { cellX: 1, cellZ: 1 }; },
  });
  discovery.setOwner('first');
  discovery.exploredCells.add('4:5');

  discovery.setOwner('second');
  discovery.observe({ x: 13, z: 13 }, []);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepEqual(discovery.explored(), []);
  assert.equal(requests, 0);
});

// Value: protects=late exploration responses cannot leak a previous owner's map into the next account; fails_when=response handling ignores owner generation; why_new=the owner-reset test has no in-flight request; seam=none; no_claim=account lifecycle integration (unit only)
test('an exploration response from the previous owner is ignored after account change', async () => {
  let resolveExplore;
  const discovery = new PlaceDiscovery({
    exploreCurrentArea: () => new Promise((resolve) => { resolveExplore = resolve; }),
    discoverVisit: async () => {},
  });
  discovery.setOwner('first');
  discovery.restricted = true;
  discovery.observe({ x: 13, z: 13 }, []);

  discovery.setOwner('second');
  resolveExplore({ cellX: 1, cellZ: 1 });
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepEqual(discovery.explored(), []);
  assert.equal(discovery.pendingCell, null);
});

// Value: protects=a stale refresh cannot erase exploration completed after it began; fails_when=refresh replaces rather than merges monotonic discovery state; why_new=other refresh tests have no concurrent local discovery; seam=none; no_claim=network scheduling outside the controlled promise (unit only)
test('a delayed refresh preserves cells explored while the request was in flight', async () => {
  let resolveRefresh;
  const discovery = new PlaceDiscovery({
    discoveries: () => new Promise((resolve) => { resolveRefresh = resolve; }),
  });
  discovery.setOwner('player');
  const refreshing = discovery.refresh();
  discovery.exploredCells.add('1:1');

  resolveRefresh({ restricted: true, fogEnabled: true, places: [], exploredCells: [] });
  await refreshing;

  assert.deepEqual(discovery.explored(), [{ cellX: 1, cellZ: 1, x: 18, z: 18 }]);
});

test('known places are confirmed only during the discovery objective and stale owners are ignored', async () => {
  let resolveVisit;
  let calls = 0;
  const discovery = new PlaceDiscovery({
    discoverVisit: () => { calls++; return new Promise((resolve) => { resolveVisit = resolve; }); },
    discoveries: async () => ({ restricted: true, places: [{ placeCode: 'karaoke' }], exploredCells: [] }),
    exploreCurrentArea: async () => ({ cellX: 0, cellZ: 0 }),
  });
  discovery.setOwner('first');
  discovery.restricted = true;
  discovery.codes.add('karaoke');
  const landmark = [{ id: 'karaoke', x: 0, z: 0 }];
  assert.equal(discovery.observe({ x: 0, z: 0 }, landmark), undefined);
  discovery.lastProbe = -Infinity;
  const pending = discovery.observe({ x: 0, z: 0 }, landmark, true);
  assert.equal(calls, 1);
  discovery.setOwner('second');
  resolveVisit();
  assert.equal(await pending, false);
  discovery.restricted = true;
  discovery.codes.add('karaoke');
  const next = discovery.observe({ x: 0, z: 0 }, landmark, true);
  resolveVisit();
  assert.equal(await next, true);
});
