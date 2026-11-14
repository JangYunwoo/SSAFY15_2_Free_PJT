import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aiCard, createCreationOptions, customizeCard, entryTab, flowOn, formatDuration, MODE, MODE_TAB, normalizeOptions,
} from '../src/vehicle/creationFlow.js';

const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const OPTS = { flowEnabled: true, ai: { available: true, costCoins: 100, estimatedSeconds: 60 } };

test('server options turn the new entry on; G-key opens land on the entry, explicit tabs stay as asked', async () => {
  const store = createCreationOptions(async () => OPTS);
  assert.equal(flowOn(store.get()), null, 'unknown while loading');
  assert.equal(entryTab('draw', store.get()), 'home', 'loading shows the entry (it waits for the cards)');
  await store.refresh('acc-1');
  assert.equal(flowOn(store.get()), true);
  assert.equal(entryTab('draw', store.get()), 'home');
  assert.equal(entryTab('shop', store.get()), 'shop', 'race HUD "buy a car" goes straight to the shop');
  assert.equal(entryTab('draw', store.get(), { phone: true }), 'draw', 'the phone garage keeps its own screen');
  assert.equal(entryTab('draw', store.get(), { direct: true }), 'draw', 'the showroom opens the drawing canvas immediately');
});

test('feature flag OFF or a failed options call falls back to the old garage (draw tab first)', async () => {
  const off = createCreationOptions(async () => ({ ...OPTS, flowEnabled: false }));
  await off.refresh('acc-1');
  assert.equal(flowOn(off.get()), false);
  assert.equal(entryTab('draw', off.get()), 'draw');

  const broken = createCreationOptions(async () => { throw Object.assign(new Error('down'), { status: 503 }); });
  await broken.refresh('acc-1');
  assert.equal(broken.get().status, 'failed');
  assert.equal(entryTab('draw', broken.get()), 'draw');

  const weird = createCreationOptions(async () => ({ flowEnabled: 'yes' }));
  await weird.refresh('acc-1');
  assert.equal(flowOn(weird.get()), false, 'anything but true keeps the old screen');
});

test('switching accounts drops the old value and ignores a late response for the previous account', async () => {
  const first = deferred(), second = deferred();
  const queue = [first.promise, second.promise];
  const store = createCreationOptions(() => queue.shift());
  const a = store.refresh('acc-a');
  const b = store.refresh('acc-b');
  assert.equal(store.get().account, 'acc-b');
  second.resolve({ ...OPTS, ai: { ...OPTS.ai, available: false } });
  await b;
  first.resolve(OPTS); // late answer for acc-a
  await a;
  assert.equal(store.get().account, 'acc-b');
  assert.equal(store.get().ai.available, false, 'acc-a answer must not overwrite acc-b');
});

test('reopening keeps the last value on screen while it refreshes (no flicker back to loading)', async () => {
  const later = deferred();
  const answers = [Promise.resolve(OPTS), later.promise];
  const store = createCreationOptions(() => answers.shift());
  await store.refresh('acc-1');
  const again = store.refresh('acc-1');
  assert.equal(store.get().status, 'ready');
  later.resolve({ ...OPTS, ai: { ...OPTS.ai, available: false } });
  await again;
  assert.equal(store.get().ai.available, false);
});

test('AI card shows server cost and time; offline disables only the AI card', () => {
  const ready = { status: 'ready', ...normalizeOptions(OPTS) };
  assert.deepEqual(aiCard(ready, 500), { state: 'ready', disabled: false, preparationOnly: false, cost: 100, time: '약 1분', short: false });
  assert.equal(aiCard(ready, 50).short, true, 'not enough bells is a note, not a block');
  assert.equal(aiCard(ready, 50).disabled, false);

  const offline = { status: 'ready', ...normalizeOptions({ ...OPTS, ai: { ...OPTS.ai, available: false } }) };
  assert.equal(aiCard(offline, 500).state, 'offline');
  assert.equal(aiCard(offline, 500).disabled, true);
  assert.equal(aiCard({ status: 'loading' }, 500).disabled, true, 'no double entry while loading');

  assert.equal(customizeCard([{ appearanceKind: 'PROCEDURAL' }]).state, 'ready', 'customize does not depend on the AI worker');
});

test('customize card offers the free base car when the player has nothing customizable', () => {
  assert.equal(customizeCard(null).state, 'loading');
  assert.equal(customizeCard([]).state, 'grant');
  assert.equal(customizeCard([{ appearanceKind: 'GLB' }]).state, 'grant', 'AI-made cars are not customizable yet');
  assert.equal(customizeCard([{ appearanceKind: 'GLB' }, { appearanceKind: 'PROCEDURAL' }]).state, 'ready');
});

test('normalizeOptions rejects bad numbers and the modes map to existing garage tabs', () => {
  const n = normalizeOptions({ flowEnabled: true, ai: { available: 1, costCoins: -5, estimatedSeconds: 'x' } });
  assert.deepEqual(n.ai, { available: false, costCoins: null, estimatedSeconds: null, v2: { enabled: false, modes: [] },
    modeAvailability: {LEGACY:false,GAME_DESIGN:false,REALISTIC_PHOTO:false}, unavailableReason:'지원하는 생성 서버가 준비되지 않았습니다.' });
  assert.equal(formatDuration(45), '약 45초');
  assert.equal(formatDuration(150), '약 3분');
  assert.equal(formatDuration(null), null);
  assert.deepEqual(MODE_TAB, { [MODE.AI]: 'draw', [MODE.CUSTOMIZE]: 'custom' });
});

test('public V2 preparation is independent from initialized generation modes', () => {
  const prep={status:'ready',...normalizeOptions({flowEnabled:true,ai:{available:false,v2:{enabled:true,modes:['GAME_DESIGN','REALISTIC_PHOTO']},modeAvailability:{GAME_DESIGN:false,REALISTIC_PHOTO:false,LEGACY:false}}})};
  assert.equal(aiCard(prep,500).disabled,false);
  assert.equal(aiCard(prep,500).preparationOnly,true);
  assert.deepEqual(prep.ai.modeAvailability,{LEGACY:false,GAME_DESIGN:false,REALISTIC_PHOTO:false});
  const partial=normalizeOptions({ai:{available:true,modeAvailability:{GAME_DESIGN:true,REALISTIC_PHOTO:false}}});
  assert.deepEqual(partial.ai.modeAvailability,{LEGACY:false,GAME_DESIGN:true,REALISTIC_PHOTO:false});
  const old=normalizeOptions({ai:{available:true}});
  assert.deepEqual(old.ai.modeAvailability,{LEGACY:true,GAME_DESIGN:false,REALISTIC_PHOTO:false});
});
