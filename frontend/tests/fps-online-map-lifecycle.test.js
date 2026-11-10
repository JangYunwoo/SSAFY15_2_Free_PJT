// @covers frontend/src/fps-online.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { getFpsMap } from '../src/game/fps/maps.js';

const settle = () => new Promise(resolve => setImmediate(resolve));

async function onlinePage() {
  const frames = [], preparations = [], maps = [], instances = [];
  let client, activeRenderer = null, disposePage;
  const canvas = { dataset:{},addEventListener() {}, removeEventListener() {} };
  const context = {
    URL, URLSearchParams, getFpsMap, FIXED_DT: 1 / 120, RIFLE_RULES: { magazineSize: 30, reserve: 150 }, PLAYER_RULES: { standingEye: 1.6 },
    location: { href: 'http://localhost/fps-online.html', search: '' }, history: { replaceState() {} },
    sessionStorage: { getItem() { return null; }, removeItem() {} }, navigator: { getGamepads() { return []; } },
    document: { fonts: { ready: Promise.resolve() }, getElementById() { return canvas; }, addEventListener() {}, removeEventListener() {} },
    addEventListener(type, fn) { if (type === 'pagehide') disposePage = fn; }, removeEventListener() {},
    requestAnimationFrame(fn) { frames.push(fn); },
    FpsDuelClient: class {
      constructor(options) { this.options = options; client = this; }
      localActor() { return null; }
      remoteBeams() { return []; }
      close() {}
    },
    FpsDuelInterface: class {
      constructor(root) { this.root=root;this.mode = 'lobby'; }
      ready() {} prefill() {} setAim() {} setWeaponChoice() {} accept() {} dispose() {} error(message) { throw new Error(message); }
      setMap(id) { maps.push(id); }
    },
    BattlePointerLock: class { dispose() {} },
    FpsPresentation: class {
      static create(canvas, map) {
        return new Promise(resolve => preparations.push({ map, finish() {
          assert.equal(activeRenderer, null, 'only one renderer may own the canvas');
          const instance = {
            map, renders: 0, disposed: false,
            syncDuelPlayers() { assert.equal(this.disposed, false); },
            render() { assert.equal(this.disposed, false); this.renders++; },
            dispose() { assert.equal(this.disposed, false); this.disposed = true; activeRenderer = null; },
          };
          instances.push(instance); activeRenderer = instance; resolve(instance);
          return instance;
        } }));
      }
    },
  };
  const source = readFileSync(new URL('../src/fps-online.js', import.meta.url), 'utf8')
    .replace(/^import .*;\r?$/gm, '').replaceAll('import.meta.env.DEV', 'false').replaceAll('import.meta.hot', 'false');
  runInNewContext(source, context);
  await settle();
  preparations[0].finish();
  await settle();
  return { frames, preparations, maps, instances, changeMap: client.options.onMap, evaluate:script=>runInNewContext(script,context),dispose: () => disposePage() };
}

test('online barrier selection cancels attacks without clearing held movement or rearming the gamepad',async()=>{
  const page=await onlinePage();
  page.evaluate("keys.add('KeyW');rearm=false;fireHeld=firePressed=aimHeld=reloadPressed=true;holdBarrier();");
  assert.equal(page.evaluate("keys.has('KeyW')"),true);
  assert.equal(page.evaluate('rearm'),false);
  assert.equal(page.evaluate('kitHeld'),true);
  assert.equal(page.evaluate('fireHeld||firePressed||aimHeld||reloadPressed'),false);
  page.evaluate('clearInput()');assert.equal(page.evaluate('keys.size'),0);assert.equal(page.evaluate('rearm'),true);
  page.dispose();
});

test('rendering survives delayed map creation and stale changes cannot replace the active map', async () => {
  const page = await onlinePage();
  page.frames.shift()(0);
  assert.equal(page.instances[0].renders, 1);
  let gardenCurrent = true;
  const gardenChange = page.changeMap(getFpsMap('garden'), () => gardenCurrent);
  await settle();
  assert.equal(page.instances[0].disposed, true);
  page.frames.shift()(16);
  assert.equal(page.frames.length, 1, 'loading schedules another animation frame');
  gardenCurrent = false;
  const latestChange = page.changeMap(getFpsMap('garden-small'), () => true);
  await settle();
  assert.equal(page.preparations.length, 2, 'the next renderer waits for the pending one to finish');
  const stale = page.preparations[1].finish();
  await gardenChange;
  await settle();
  assert.equal(stale.disposed, true);
  assert.deepEqual(page.maps, []);
  const latest = page.preparations[2].finish();
  await latestChange;
  assert.deepEqual(page.maps, ['garden-small']);
  page.frames.shift()(32);
  assert.equal(latest.renders, 1);
  assert.equal(page.frames.length, 1);
  page.dispose();
});

test('page disposal during map creation disposes the late renderer without publishing it', async () => {
  const page = await onlinePage();
  const change = page.changeMap(getFpsMap('garden'), () => true);
  await settle();
  page.dispose();
  const late = page.preparations[1].finish();
  await change;
  assert.equal(late.disposed, true);
  assert.deepEqual(page.maps, []);
  page.frames.shift()(16);
  assert.equal(page.frames.length, 0);
});
