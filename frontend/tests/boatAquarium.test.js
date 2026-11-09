import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { AQUARIUMS, aquariumCapacity, assignFish, swimPose, fishLength, seedOf, aquariumLod, AQUARIUM_LOD } from '../src/game/aquariumSwim.js';
import { pendingKeys } from '../src/game/pendingKeys.js';
import { BOAT_AQUARIUM_ERROR, friendlyError } from '../src/api/boatAquariumApi.js';
import { dockView } from '../src/game/boatDock.js';
import { ITEMS } from '../src/data/catalog.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');

// ---------- 수족관 ----------

test('수족관 수용량은 서버 AquariumRules · shared/items.json 과 같다', () => {
  const java = read('../../backend/src/main/java/com/ssafy/seoulisland/property/AquariumRules.java');
  for (const [id, { capacity }] of Object.entries(AQUARIUMS)) {
    assert.match(java, new RegExp(`"${id}", ${capacity}\\b`), `서버 ${id}`);
    assert.equal(ITEMS[id]?.kind, 'furniture', `${id} 가구`);
    assert.equal(ITEMS[id]?.aquarium, capacity, `items.json ${id}.aquarium`);
  }
  assert.equal(aquariumCapacity(['aquarium_small', 'aquarium_large', 'sofa']), 13);
});

test('물고기는 배치 순서대로 수족관을 채우고, 넘치면 마지막 수족관에 (사라지지 않음)', () => {
  const fish = Array.from({ length: 11 }, (_, i) => ({ id: `f${i}` }));
  const parts = assignFish(['aquarium_small', 'aquarium_medium'], fish);
  assert.deepEqual(parts.map((p) => p.length), [3, 8]);
  assert.equal(parts.flat().length, 11);
  assert.deepEqual(assignFish([], fish), []);
});

test('헤엄치는 물고기는 어느 순간에도 수조 밖으로 나가지 않는다', () => {
  for (const { inner } of Object.values(AQUARIUMS)) {
    for (const id of ['a', 'b', 'c', 'fish-123', 'zzz']) {
      for (const cm of [5, 30, 120, 400]) {
        const len = fishLength(cm, inner), seed = seedOf(id);
        assert.ok(len > 0 && len <= inner.w * 0.4 + 1e-9, `길이 ${len}`);
        for (let t = 0; t < 400; t += 0.37) {
          const p = swimPose(seed, t, inner, len);
          assert.ok(Math.abs(p.x) + len * 0.5 <= inner.w / 2 + 1e-6, `x ${p.x}`);
          assert.ok(Math.abs(p.z) <= inner.d / 2 + 1e-6, `z ${p.z}`);
          assert.ok(p.y >= inner.y0 && p.y <= inner.y0 + inner.h, `y ${p.y}`);
          assert.ok(Number.isFinite(p.heading));
        }
      }
    }
  }
});

test('같은 물고기는 모든 화면에서 같은 자리 (서버 없이 시간으로 정함) · 물고기마다 경로가 다름', () => {
  const inner = AQUARIUMS.aquarium_medium.inner;
  assert.deepEqual(swimPose(seedOf('x'), 12.5, inner), swimPose(seedOf('x'), 12.5, inner));
  assert.notDeepEqual(swimPose(seedOf('x'), 12.5, inner), swimPose(seedOf('y'), 12.5, inner));
});

test('멀리 있는 수족관은 덜 자주 움직이고, 아주 멀면 물고기를 숨긴다', () => {
  assert.equal(aquariumLod(2), 'full');
  assert.equal(aquariumLod(AQUARIUM_LOD.slow + 1), 'slow');
  assert.equal(aquariumLod(AQUARIUM_LOD.hidden + 1), 'hidden');
  assert.equal(aquariumLod(NaN), 'full');
});

test('수족관 모형: 수족관 3종이 가구 모형에 있고, 물고기 모형을 못 만들면 기본 물고기 · 수용량까지만', () => {
  const src = read('../src/game/furnitureModels/aquarium.js');
  const index = read('../src/game/furnitureModels/index.js');
  assert.match(index, /\.\.\.AQUARIUM_MODELS/);
  for (const id of Object.keys(AQUARIUMS)) assert.match(src, new RegExp(`${ITEMS[id].style}: build`));
  assert.match(src, /catch \{\s*return fallbackFish\(/);
  assert.match(src, /list\.slice\(0, spec\.capacity\)/);
  assert.match(src, /school\.visible = lod !== 'hidden'/);
});

// ---------- 중복 요청 · 안내 ----------

test('재시도 키: 끝나기 전엔 같은 키 (통신 재시도 = 같은 요청), 끝나면 새 키', () => {
  let n = 0;
  const k = pendingKeys(() => `k${++n}`);
  assert.equal(k.get('put:1'), 'k1');
  assert.equal(k.get('put:1'), 'k1');
  assert.equal(k.get('put:2'), 'k2');
  k.done('put:1');
  assert.equal(k.get('put:1'), 'k3');
});

test('사용자에게는 내부 오류 코드를 보여 주지 않는다', () => {
  for (const [code, text] of Object.entries(BOAT_AQUARIUM_ERROR)) {
    assert.ok(!/[A-Z_]{4,}/.test(text), `${code}: ${text}`);
    assert.equal(friendlyError({ code, status: 409 }), text);
  }
  assert.equal(friendlyError({ code: 'SOMETHING_NEW', status: 500, message: 'SOMETHING_NEW' }, '잠시 뒤'), '잠시 뒤');
  assert.equal(friendlyError(new TypeError('Failed to fetch')), '잠시 뒤 다시 해 주세요.');
});

test('서버가 쓰는 보트 · 수족관 오류 코드는 모두 쉬운 안내가 있다', () => {
  // 새 보트 · 수족관 서비스가 던지는 코드 전부 + 다른 파일에 새로 넣은 코드
  const src = ['boat/BoatService.java', 'property/AquariumService.java']
    .map((f) => read(`../../backend/src/main/java/com/ssafy/seoulisland/${f}`)).join('\n');
  const codes = [...src.matchAll(/ApiProblem\(\d+, "([A-Z_]+)"/g)].map((m) => m[1]).filter((c) => c !== 'AUTH_REQUIRED');
  assert.ok(codes.length >= 10);
  codes.push('AQUARIUM_NOT_EMPTY', 'BOAT_LIMIT', 'BOAT_IN_USE', 'DRAWN_VEHICLE_IS_BOAT', 'FISH_BOAT_MOVING', 'FISH_BOAT_MOVED', 'FISH_BOAT_LEFT', 'FISH_BOAT_NOT_ON_WATER');
  for (const c of new Set(codes)) assert.ok(BOAT_AQUARIUM_ERROR[c], `안내 없음: ${c}`);
});

// ---------- 선착장 메뉴 ----------

test('선착장 메뉴: 고른 보트 꺼내기 · 여기 대 둔 보트 타기/회수 · 다른 선착장이면 안내', () => {
  const boats = [{ id: 'b1', name: '고래', selected: true }, { id: 'b2', name: '오리' }];
  let v = dockView({ items: boats, active: null }, 'ichon');
  assert.equal(v.rideLabel, '고래 꺼내서 타기');
  assert.equal(v.canRecall, false);
  v = dockView({ items: boats, active: { boatId: 'b2', aboard: false, pier: { id: 'ichon', name: '이촌' } } }, 'ichon');
  assert.equal(v.rideLabel, '오리 타기');
  assert.equal(v.canRecall, true);
  v = dockView({ items: boats, active: { boatId: 'b2', aboard: false, pier: { id: 'jamsil', name: '잠실' } } }, 'ichon');
  assert.equal(v.rideLabel, null, '다른 선착장에 있는 보트는 여기서 새로 꺼내지 않음');
  assert.equal(v.elsewhere.name, '잠실');
  assert.equal(dockView({ items: [{ id: 'b1', name: 'x' }], active: null }, 'ichon').rideLabel, null, '안 고르면 탈 보트 없음');
});

// ---------- 관리자 관측 ----------

test('관리자 보트 · 수족관 표: 서버 응답 칸을 모두 보이고, 실패 · 중복 요청은 많은 순', async () => {
  const { BOAT_AQUARIUM_STATS, BOAT_AQUARIUM_ACTION, eventRows } = await import('../admin/boatAquariumAdmin.js');
  const java = read('../../backend/src/main/java/com/ssafy/seoulisland/boat/BoatAquariumAdminController.java');
  for (const [k] of BOAT_AQUARIUM_STATS) assert.ok(java.includes(`out.put("${k}"`), k);
  const ctl = read('../../backend/src/main/java/com/ssafy/seoulisland/boat/BoatController.java') + read('../../backend/src/main/java/com/ssafy/seoulisland/property/AquariumController.java');
  for (const m of ctl.matchAll(/observed\(a, "([A-Z_]+)"/g)) assert.ok(BOAT_AQUARIUM_ACTION[m[1]], `관리자 이름 없음: ${m[1]}`);
  const rows = eventRows([{ action: 'BOAT_LAUNCH', outcome: 'DUPLICATE', code: '', count: 2 }, { action: 'AQUARIUM_PUT', outcome: 'FAILED', code: 'AQUARIUM_FULL', count: 5 }]);
  assert.deepEqual(rows.map((r) => [r.actionLabel, r.outcomeLabel, r.count]), [['물고기 넣기', '실패', 5], ['보트 꺼내기', '중복 요청', 2]]);
  assert.match(read('../admin/FishingAdmin.jsx'), /<BoatAquariumPanel \/>/);
});
