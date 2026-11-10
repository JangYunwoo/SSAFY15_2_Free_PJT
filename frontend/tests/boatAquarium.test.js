import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { AQUARIUMS, aquariumCapacity, assignFish, swimPose, fishLength, seedOf, aquariumLod, AQUARIUM_LOD,
  fishSlots, packFish, canAddFish, smallestTankFor, SLOT_STEPS, BIGGEST_SLOTS, FISH_SCALE,
  fishSize, fishHabit, fishPose, swimLanes, SAND_M } from '../src/game/aquariumSwim.js';
import { aquariumFishModel } from '../src/game/aquariumFish.js';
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
  // 길이 제한 · 칸 나누기도 서버와 같은 숫자
  for (const [id, { maxCm }] of Object.entries(AQUARIUMS)) {
    assert.match(java, new RegExp(`"${id}", ${Number.isFinite(maxCm) ? maxCm : 'Integer\\.MAX_VALUE'}\\)?[,)]`), `서버 ${id} 최대 길이`);
  }
  assert.match(java, new RegExp(`SLOT_STEPS = \\{${SLOT_STEPS.map(([cm, n]) => `\\{${cm}, ${n}\\}`).join(', ')}\\}`));
  assert.match(java, new RegExp(`BIGGEST_SLOTS = ${BIGGEST_SLOTS};`));
});

test('물고기 크기: 길이로 칸을 차지하고, 수족관마다 넣을 수 있는 최대 길이가 있다', () => {
  assert.deepEqual([6, 30, 31, 80, 81, 150, 151, 350].map(fishSlots), [1, 1, 2, 2, 4, 4, 6, 6]);
  assert.equal(smallestTankFor(40), 'aquarium_small');
  assert.equal(smallestTankFor(41), 'aquarium_medium');
  assert.equal(smallestTankFor(101), 'aquarium_large');
  const small = ['aquarium_small'];
  assert.equal(canAddFish(small, [], { id: 'a', lengthCm: 60 }), 'tooBig');
  assert.equal(canAddFish(small, [{ id: 'a', lengthCm: 25 }, { id: 'b', lengthCm: 35 }], { id: 'c', lengthCm: 10 }), 'full', '1칸 + 2칸 = 3칸');
  assert.equal(canAddFish([], [], { id: 'a', lengthCm: 10 }), 'none');
  assert.equal(canAddFish(['aquarium_small', 'aquarium_large'], [], { id: 'a', lengthCm: 350 }), 'ok');
  assert.equal(canAddFish(['aquarium_large'], [{ id: 'a', lengthCm: 200 }], { id: 'b', lengthCm: 160 }), 'full', '6칸 + 6칸 > 10칸');
});

test('나누기는 서버와 같은 순서: 큰 물고기부터, 들어갈 수 있는 가장 작은 수족관에', () => {
  // AquariumServiceTest.packingRulesMatchTheClient 와 같은 예
  assert.deepEqual(packFish(['aquarium_large', 'aquarium_small'], [{ id: 'a', lengthCm: 10 }, { id: 'b', lengthCm: 200 }, { id: 'c', lengthCm: 35 }]), [1, 0, 1]);
  assert.equal(packFish(['aquarium_large'], [{ id: 'a', lengthCm: 200 }, { id: 'b', lengthCm: 160 }]), null);
  const parts = assignFish(['aquarium_large', 'aquarium_small'], [{ id: 'a', lengthCm: 10 }, { id: 'b', lengthCm: 200 }]);
  assert.deepEqual(parts.map((p) => p.map((f) => f.id)), [['b'], ['a']]);
});

test('못 나누는 예전 데이터도 물고기를 버리지 않고, 넘치면 마지막 수족관에', () => {
  const fish = Array.from({ length: 11 }, (_, i) => ({ id: `f${i}`, lengthCm: 10 }));
  const parts = assignFish(['aquarium_small', 'aquarium_medium'], fish);
  assert.deepEqual(parts.map((p) => p.length), [3, 8]);
  assert.equal(parts.flat().length, 11);
  assert.deepEqual(assignFish([], fish), []);
});

test('보이는 크기: 모든 수족관이 같은 비율이라 큰 물고기가 더 크게 보인다', () => {
  const { inner } = AQUARIUMS.aquarium_large;
  assert.equal(fishLength(100, inner), 100 / 100 * FISH_SCALE);
  const tuna = { x: 1, y: 0.47, z: 0.29 }; // 참치 · 새치 체형 (모형 크기)
  assert.ok(fishSize(350, inner, tuna).length > fishSize(100, inner, tuna).length * 2, '흑새치 350cm 는 100cm 물고기보다 2배 넘게');
  assert.ok(fishSize(8, inner, tuna).length > 0.08, '8cm 송사리도 보이는 크기');
  for (const [a, b] of [[8, 30], [30, 60], [60, 100], [100, 200]]) assert.ok(fishSize(a, inner, tuna).length < fishSize(b, inner, tuna).length, `${a} < ${b}`);
  assert.ok(fishLength(350, inner) <= inner.w * 0.7);
  // 넣을 수 있는 가장 큰 물고기도 수조 폭 안
  for (const { maxCm, inner: tank } of Object.values(AQUARIUMS)) {
    const cm = Number.isFinite(maxCm) ? maxCm : 420;
    assert.ok(fishLength(cm, tank) < tank.w, `${cm}cm`);
  }
});

test('헤엄치는 물고기는 어느 순간에도 수조 밖으로 나가지 않는다', () => {
  for (const { inner } of Object.values(AQUARIUMS)) {
    for (const id of ['a', 'b', 'c', 'fish-123', 'zzz']) {
      for (const cm of [5, 30, 120, 400]) {
        const len = fishLength(cm, inner), seed = seedOf(id);
        assert.ok(len > 0 && len <= inner.w * 0.7 + 1e-9, `길이 ${len}`);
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
  assert.match(src, /catch \{\s*const g = fallbackFish\(/);
  assert.match(src, /return aquariumFishModel\(f, habit\)/, '모든 어종 · 체형 그림 (수산시장 6종 모형이 아님)');
  assert.match(src, /fitSlots\(list, spec\.capacity\)/);
  assert.match(src, /school\.visible = lod !== 'hidden'/);
});

// ---------- 어종 모습 · 체형별 움직임 ----------

// 서버 fish_species.shape 에 있는 체형 전부
const SHAPES = ['stout', 'deep', 'tuna', 'stream', 'shrimp', 'squid', 'slender', 'flat', 'crab', 'shark', 'octopus', 'goby', 'eel', 'round', 'grouper', 'catfish'];

test('체형별 사는 모습: 게 · 새우 · 문어는 바닥, 넙치는 누움, 나머지는 헤엄', () => {
  assert.deepEqual(['crab', 'shrimp', 'octopus'].map(fishHabit), ['bottom', 'bottom', 'bottom']);
  assert.equal(fishHabit('flat'), 'lie');
  for (const s of ['tuna', 'shark', 'eel', 'squid', 'round', undefined]) assert.equal(fishHabit(s), 'swim');
});

test('모든 체형이 실제 모형으로 그려지고 (기본 물고기 아님) 길이 1 · 가운데 원점으로 맞춰짐', () => {
  for (const shape of SHAPES) {
    const habit = fishHabit(shape);
    const g = aquariumFishModel({ speciesCode: 'TEST_' + shape, shape, color: '#88aacc' }, habit);
    assert.ok(!g.userData.fallback, shape);
    const { x, y, z } = g.userData.dims;
    assert.equal(x, 1);
    assert.ok(y > 0 && z > 0, `${shape} ${y} ${z}`);
    if (habit === 'lie') assert.ok(y < z, '넙치는 누워서 납작 (높이 < 폭)');
  }
});

test('어떤 체형 · 크기 · 수조라도 머리 · 꼬리 · 등 · 배가 수조 밖으로 안 나감 (개복치처럼 높은 물고기 포함)', () => {
  const tall = { x: 1, y: 1.1, z: 0.3 }; // 개복치처럼 키가 큰 몸
  const dimsList = SHAPES.map((shape) => [shape, aquariumFishModel({ speciesCode: 'TEST_' + shape, shape, color: '#888888' }, fishHabit(shape)).userData.dims]);
  dimsList.push(['round', tall]);
  for (const [name, { inner, maxCm }] of Object.entries(AQUARIUMS)) {
    for (const [shape, dims] of dimsList) {
      const habit = fishHabit(shape);
      for (const cm of [5, 40, Math.min(maxCm, 120), Math.min(maxCm, 420)]) {
        const size = fishSize(cm, inner, dims, habit);
        assert.ok(size.height <= inner.h - SAND_M + 1e-9, `${name} ${shape} ${cm}cm 높이 ${size.height}`);
        for (const id of ['a', 'zz', 'fish-7']) {
          for (let t = 0; t < 300; t += 0.41) {
            const lane = habit === 'swim' ? { i: (t | 0) % 3, n: 3 } : null; // 층을 나눠도 수조 안
            const p = fishPose(seedOf(id), t, inner, size, habit, lane);
            const c = Math.cos(p.heading), s = Math.sin(p.heading), hl = size.length / 2;
            // 머리 · 꼬리 끝 (heading 회전: 로컬 +X → (cos, -sin))
            for (const k of [1, -1]) {
              assert.ok(Math.abs(p.x + k * c * hl) <= inner.w / 2 + 1e-6, `${name} ${shape} ${cm}cm x`);
              assert.ok(Math.abs(p.z - k * s * hl) <= inner.d / 2 + 1e-6, `${name} ${shape} ${cm}cm z ${p.z} ${p.heading}`);
            }
            assert.ok(p.y - size.height / 2 >= inner.y0 + SAND_M - 1e-6, `${name} ${shape} 모래 아래`);
            assert.ok(p.y + size.height / 2 <= inner.y0 + inner.h + 1e-6, `${name} ${shape} 물 위`);
            if (habit !== 'swim') assert.ok(Math.abs(p.y - (inner.y0 + SAND_M + size.height / 2)) < 1e-9, '바닥 생물은 모래 위');
          }
        }
      }
    }
  }
});

test('헤엄치는 물고기는 마리마다 다른 층 (큰 물고기부터 아래) · 바닥 생물은 층 없음', () => {
  const fish = [
    { id: 'small', habit: 'swim', size: { height: 0.05 } },
    { id: 'crab', habit: 'bottom', size: { height: 0.04 } },
    { id: 'big', habit: 'swim', size: { height: 0.4 } },
  ];
  assert.deepEqual(swimLanes(fish), [{ i: 1, n: 2 }, null, { i: 0, n: 2 }]);
  const { inner } = AQUARIUMS.aquarium_large;
  const ys = [0, 1, 2].map((i) => fishPose(0.3, 5, inner, { length: 0.3, height: 0.1, width: 0.05 }, 'swim', { i, n: 3 }).y);
  assert.ok(ys[0] < ys[1] && ys[1] < ys[2], '층마다 높이가 다름');
});

test('보이는 크기는 실제 길이를 따르되, 몸이 높은 물고기는 수조 높이에 맞춰 줄어듦', () => {
  const { inner } = AQUARIUMS.aquarium_large;
  const slim = fishSize(100, inner, { x: 1, y: 0.3, z: 0.2 });
  assert.equal(slim.length, 0.5);
  const tall = fishSize(250, inner, { x: 1, y: 1.1, z: 0.3 });
  assert.ok(tall.height <= (inner.h - SAND_M) * 0.85 + 1e-9);
  assert.ok(tall.length < 1.25, '그대로면 1.25m 인데 높이 때문에 줄어듦');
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

test('수족관 · 선착장 창은 클릭된다: #hud 의 pointer-events: none 을 켜고, 버그 신고 · ❗ 단추보다 위', () => {
  const css = read('../src/styles/style.css');
  const rule = css.match(/\.aquarium-panel, \.boat-dock \{([^}]*)\}/)?.[1] || '';
  assert.match(rule, /pointer-events:\s*auto/);
  const z = (sel) => Number(css.split(/\r?\n/).find((l) => l.startsWith(`${sel} {`))?.match(/z-index:\s*(\d+)/)?.[1]);
  const panelZ = Number(rule.match(/z-index:\s*(\d+)/)?.[1]);
  assert.ok(panelZ > z('.beta-feedback-button'), '버그 신고 단추보다 위');
  assert.ok(panelZ > z('.quest-bang'), '❗ 단추보다 위');
  // 배경 · 둥근 모서리는 공통 .panel 에서
  assert.match(read('../src/components/AquariumPanel.jsx'), /className="panel shop-panel aquarium-panel"/);
  assert.match(read('../src/components/BoatDockPanel.jsx'), /className="panel shop-panel boat-dock"/);
});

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

test('보트도 자동차처럼 이미지를 올려 만든다: 같은 검사 · 읽기, 올린 이미지가 있으면 판 대신 그 이미지로 3D', () => {
  const src = read('../src/components/BoatGarage.jsx');
  assert.match(src, /import \{ ACCEPT, checkImageFile, readImage, UPLOAD_ERRORS \} from '\.\.\/vehicle\/drawing3d\/imageInput\.js'/);
  assert.match(src, /type="file" accept=\{ACCEPT\}/, '파일 고르기 (png · jpg · webp)');
  assert.match(src, /📁 이미지 올리기/);
  const pick = src.slice(src.indexOf('async function pickFile'), src.indexOf('async function build'));
  assert.match(pick, /checkImageFile\(file\)/, '형식 · 크기 먼저 검사');
  assert.match(pick, /UPLOAD_ERRORS\[r\.code\]/, '못 읽으면 쉬운 안내');
  const build = src.slice(src.indexOf('async function build'), src.indexOf('const saved ='));
  assert.ok(build.indexOf('if (upload)') < build.indexOf('board.isEmpty()'), '올린 이미지가 판보다 먼저');
  assert.match(build, /load: async \(\) => image, blob, view: 'side'/, '원본 파일을 저장 · 3D 는 옆모습');
  assert.match(src, /이미지 빼고 직접 그리기/, '이미지를 빼고 다시 그릴 수 있음');
  assert.match(src, /URL\.revokeObjectURL\(upload\.url\)/, '미리보기 URL 정리');
});
