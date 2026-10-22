// 7단계: 모든 차종 스티커 (차종 옆면 템플릿 · 좌우 방향 · 보호 마스크 golden · z-order · 저장 해시 · 비호환 차단 · 원격)
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { template, sharedJson, VEHICLE } from './vehicleTestUtil.js';
import { chassisSidesDocument, chassisTemplateFor, rasterizeChassis, chassisSideRegions } from '../src/vehicle/chassisSides.js';
import { decalFit, compatibleClasses, fitMessage, chassisFitCases } from '../src/vehicle/decalFit.js';
import { composite, compositeBoth, rawRgbaSha256 } from '../src/vehicle/compositor.js';
import { buildCustomizedBody, decalSurfaceGeometry } from '../src/vehicle/vehicleAppearance.js';
import { defaultCustomization, MAX_DECALS } from '../src/vehicle/customization.js';
import { validateCustomization } from '../src/vehicle/schema.js';
import { syncArtifacts } from '../src/vehicle/customizationApi.js';
import { encodePng } from '../src/vehicle/png.js';
import { chassisLook } from '../src/vehicle/proceduralVehicle.js';
import { RemoteCar, ModelCache } from '../src/game/remoteCars.js';

const NEW = ['KEI', 'SEDAN', 'SUV', 'SPORTS'];
const ALL = ['OPEN', ...NEW];
const stock = (id, o = {}) => ({ ref: { kind: 'stock', stockId: id }, side: 'left', x: 0.5, y: 0.6, scale: 0.12, rotation: 0, flipX: false, opacity: 1, ...o });
const doc = (decals, extra = {}) => ({ ...defaultCustomization(VEHICLE), bodyColor: '#2266CC', secondaryColor: '#FFCC00', decals, ...extra });
// 차체 패널 아래쪽 한가운데 (모든 차종에서 창 · 바퀴 · 범퍼를 피하는 자리)
const SAFE = { x: 0.5, y: 0.66, scale: 0.1 };

test('shared chassis-sides.v1.json is exactly what the code builds (regions + protected/body/secondary mask golden hashes)', async () => {
  assert.deepEqual(await chassisSidesDocument(), sharedJson('templates/chassis-sides.v1.json'));
  // 백엔드 ChassisFitTest 가 같은 답을 내는지 보는 사례도 지금 코드 결과 그대로
  assert.deepEqual(chassisFitCases(), sharedJson('fixtures/chassis-fit-cases.v1.json'));
});

test('masks: protected ⊂ body, secondary ∩ protected = ∅, no body pixel on windows, wheel arches or bumpers', () => {
  for (const cls of NEW) {
    const { masks, regions } = rasterizeChassis(cls), W = 1024, H = 512;
    let body = 0;
    for (let py = 0; py < H; py += 2) for (let px = 0; px < W; px += 2) {
      const o = (py * W + px) * 4, x = px + 0.5, y = py + 0.5;
      const b = masks.body.data[o + 3], p = masks.protected.data[o + 3], s = masks.secondary.data[o + 3];
      if (b) body++;
      if (p) assert.ok(b, `${cls} protected outside body @${px},${py}`);
      assert.ok(!(p && s), `${cls} secondary overlaps protected @${px},${py}`);
      const blocked = [...regions.windows, ...regions.wheelArches, ...regions.bumpers].some((r) => (r.shape === 'circle'
        ? (x - r.cx) ** 2 + (y - r.cy) ** 2 < r.radius ** 2 : x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1));
      if (blocked) assert.ok(!b, `${cls} body pixel on a protected part @${px},${py}`);
    }
    assert.ok(body > 10000, `${cls} has a usable body area`);
    assert.ok(regions.windows.length >= 1 && regions.bumpers.length === 2 && regions.wheelArches.length === 2, cls);
  }
});

test('image right = vehicle front on every class and both sides (2D canvas and 3D decal surface)', async () => {
  const base = await template();
  for (const cls of ALL) {
    const t = chassisTemplateFor(cls, base);
    for (const side of ['left', 'right']) {
      // 앞쪽(x=0.68 → z=+0.47 m) 스티커가 그려진 픽셀은 캔버스 오른쪽 절반 (모든 차종에서 앞바퀴 아치 뒤 · 차체 안)
      const d = doc([stock('star-01', { side, x: 0.68, y: 0.66, scale: 0.06 })]);
      const plain = composite(t, doc([]), side), with1 = composite(t, d, side);
      let changed = 0;
      for (let p = 0; p < plain.length / 4; p++) if (plain[p * 4] !== with1[p * 4] || plain[p * 4 + 2] !== with1[p * 4 + 2]) { changed++; assert.ok(p % 1024 > 512, `${cls} ${side} decal drawn at rear`); }
      assert.ok(changed > 50, `${cls} ${side} decal visible`);
      // 3D: u 가 클수록 차 앞(+z), left 면은 +x 쪽 · right 면은 -x 쪽
      const geo = decalSurfaceGeometry(t.manifest, t.masks.body, side);
      const pos = geo.attributes.position, uv = geo.attributes.uv;
      assert.ok(pos.count > 100, `${cls} ${side} surface`);
      for (let i = 0; i < pos.count; i += 7) {
        if (uv.getX(i) > 0.6) assert.ok(pos.getZ(i) > 0, `${cls} ${side} front u is not +z`);
        if (uv.getX(i) < 0.4) assert.ok(pos.getZ(i) < 0, `${cls} ${side} rear u is not -z`);
        assert.ok(side === 'left' ? pos.getX(i) > 0 : pos.getX(i) < 0, `${cls} ${side} wrong side`);
      }
    }
  }
});

test('z-order: later decals cover earlier ones, swapping changes the hash; same input = same hash; saved hash = compositor hash', async () => {
  const t = chassisTemplateFor('SUV', await template());
  const a = stock('circle-01', { ...SAFE, scale: 0.12 }), b = stock('star-01', { ...SAFE, scale: 0.12 });
  const ab = composite(t, doc([a, b]), 'left'), ba = composite(t, doc([b, a]), 'left');
  const [h1, h2, h3] = await Promise.all([rawRgbaSha256(ab), rawRgbaSha256(ba), rawRgbaSha256(composite(t, doc([a, b]), 'left'))]);
  assert.notEqual(h1, h2);
  assert.equal(h1, h3);
  // 저장(cache 올리기)이 보내는 해시 · 차종이 합성 결과와 같다
  const sent = [];
  const sides = compositeBoth(t, doc([a, b]));
  const res = await syncArtifacts({ customizationId: 'c1', version: 3, sides, bodyClass: 'SUV' },
    { upload: async () => ({ fileId: 'f' }), put: async (id, side, body) => { sent.push({ side, ...body }); return { url: 'u' }; } });
  assert.ok(res.every((r) => r.ok));
  assert.equal(sent.find((s) => s.side === 'left').rawRgbaSha256, h1);
  assert.ok(sent.every((s) => s.bodyClass === 'SUV' && s.version === 3));
});

test('fit: stickers on the lower body fit every class; windows, wheels, bumpers block with a reason', () => {
  const safe = doc([stock('star-01', SAFE), stock('heart-01', { ...SAFE, side: 'right', x: 0.45 })]);
  assert.deepEqual(compatibleClasses(safe), ALL);
  // KEI 창(높이 0.82~1.18 m)에 큰 스티커
  const win = doc([stock('circle-01', { x: 0.5, y: 0.32, scale: 0.15 })]);
  const kei = decalFit(win, 'KEI');
  assert.equal(kei.ok, false);
  assert.equal(kei.problems[0].reason, 'window');
  assert.match(fitMessage('KEI', kei), /경차에는 스티커 1번이 창문에 가려져요/);
  // 뒷바퀴 위
  const wheel = decalFit(doc([stock('circle-01', { x: 0.17, y: 0.72, scale: 0.12 })]), 'SUV');
  assert.equal(wheel.problems[0].reason, 'wheel');
  // 앞 범퍼 끝
  const bump = decalFit(doc([stock('stripe-01', { x: 0.995, y: 0.62, scale: 0.02, rotation: 90 })]), 'SEDAN');
  assert.equal(bump.ok, false);
  assert.ok(['bumper', 'outside'].includes(bump.problems[0].reason));
  // 크기를 모르는 올린 그림은 맞지 않음으로
  assert.equal(decalFit(doc([{ ...stock('star-01', SAFE), ref: { kind: 'upload', fileId: 'nope' } }]), 'KEI').problems[0].reason, 'unknown');
  // 10개 제한 그대로
  assert.equal(MAX_DECALS, 10);
  assert.equal(validateCustomization(doc(Array.from({ length: 11 }, () => stock('star-01', SAFE)))).ok, false);
});

test('equipped chassis car draws stickers on its own chassis; an incompatible design keeps colors and says why', async () => {
  const detail = (data) => ({ vehicleAssetId: VEHICLE, activeCustomization: { customizationId: 'p', version: 1, data, decalFiles: [] } });
  const ok = await chassisLook(detail(doc([stock('star-01', SAFE)])), { bodyClass: 'SPORTS', grade: 'RARE' }, { templateLoader: template });
  const surfaces = []; ok.traverse((o) => { if (/^decal-surface-/.test(o.userData.meshTag)) surfaces.push(o); });
  assert.equal(surfaces.length, 2);
  assert.equal(ok.userData.chassis.bodyClass, 'SPORTS');
  const bad = await chassisLook(detail(doc([stock('circle-01', { x: 0.45, y: 0.3, scale: 0.15 })])), { bodyClass: 'SPORTS', grade: 'COMMON' }, { templateLoader: template });
  assert.ok(bad.userData.decalBlocked?.message.includes('스포츠카'));
  let n = 0; bad.traverse((o) => { if (/^decal-surface-/.test(o.userData.meshTag)) n++; });
  assert.equal(n, 0);
});

test('remote cars get only the verified composite PNGs (never upload URLs), check the hash and drop late results', async () => {
  const base = await template(), t = chassisTemplateFor('KEI', base);
  const sides = compositeBoth(t, doc([stock('star-01', SAFE)]));
  const png = { l: await encodePng({ width: 1024, height: 512, data: sides.left }), r: await encodePng({ width: 1024, height: 512, data: sides.right }) };
  const hash = { l: await rawRgbaSha256(sides.left), r: await rawRgbaSha256(sides.right) };
  const asked = [];
  const art = { template: async () => base, load: async (url) => { asked.push(url); return png[url.slice(-1)]; } };
  const card = (h) => ({ vehicleAssetId: 'v1', glb: null, tpl: { bodyClass: 'KEI', grade: 'ELITE',
    look: { b: '#2266CC', s: '#FFCC00', f: 'matte', k: `p@1#${h}`, art: { l: { u: 'https://s/art-l', h: hash.l }, r: { u: 'https://s/art-r', h } } } } });
  const car = new RemoteCar(new THREE.Scene(), new ModelCache(() => Promise.reject(new Error('x'))), art);
  car.setVehicle(card(hash.r));
  assert.equal(await car.artReady, true);
  let n = 0; car.body.traverse((o) => { if (/^decal-surface-/.test(o.userData.meshTag)) n++; });
  assert.equal(n, 2);
  assert.deepEqual(asked.sort(), ['https://s/art-l', 'https://s/art-r']);
  // 해시가 다르면 색만
  car.setVehicle(card('0'.repeat(64)));
  assert.equal(await car.artReady, false);
  n = 0; car.body.traverse((o) => { if (/^decal-surface-/.test(o.userData.meshTag)) n++; });
  assert.equal(n, 0);
  // 받는 사이에 차가 바뀌면 늦은 결과는 버림
  car.setVehicle(card(hash.r));
  const pending = car.artReady;
  car.setVehicle({ vehicleAssetId: 'v2', glb: null, tpl: { bodyClass: 'SUV', grade: 'COMMON' } });
  assert.equal(await pending, false);
  assert.equal(car.body.userData.chassis.bodyClass, 'SUV');
  car.dispose();
  // 3D 차체에 붙인 면도 차종 차체 모양
  const g = buildCustomizedBody(t, doc([]), sides, { grade: 'COMMON' });
  assert.equal(g.userData.chassis.bodyClass, 'KEI');
  assert.ok(chassisSideRegions('KEI').windows.length > 0);
});
