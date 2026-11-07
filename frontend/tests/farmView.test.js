import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CROP } from '../src/data/catalog.js';
import { FARM_ITEMS, SELLABLE, plotState, clockSkew, farmSummary, earliestReady, leftText, growSeconds, durationText, josa } from '../src/game/farmView.js';

const plot = (o) => ({ slot: 0, cropCode: null, stage: 0, stages: null, needsWater: false, harvestable: false, readyAt: null, harvestAt: null, ...o });

test('plot state follows the server flags for any number of stages', () => {
  assert.equal(plotState(plot({})).kind, 'empty');
  assert.equal(plotState(plot({ cropCode: 'LETTUCE', stages: 3, needsWater: true })).kind, 'sprout');
  assert.equal(plotState(plot({ cropCode: 'LETTUCE', stages: 3, needsWater: true })).water, true);
  assert.equal(plotState(plot({ cropCode: 'LETTUCE', stage: 1, stages: 3, readyAt: '2026-10-22T00:01:00Z' })).kind, 'growing');
  assert.equal(plotState(plot({ cropCode: 'LETTUCE', stage: 3, stages: 3, harvestable: true })).kind, 'ripe');
  assert.equal(plotState(plot({ cropCode: 'LETTUCE', stage: 3, stages: 3, harvestable: true })).icon, CROP.LETTUCE.icon);
  // 단계 1개 작물: 새싹 다음 바로 수확
  assert.equal(plotState(plot({ cropCode: 'LETTUCE', stage: 1, stages: 1, harvestable: true })).kind, 'ripe');
  // crops.json 에서 빠진 작물은 손대지 않음
  assert.equal(plotState(plot({ cropCode: 'POTATO', stage: 1, stages: null })).kind, 'unknown');
});

test('summary counts thirsty and ripe plots and finds the earliest timer', () => {
  const farm = { plots: [
    plot({ cropCode: 'LETTUCE', stages: 3, needsWater: true }),
    plot({ cropCode: 'LETTUCE', stage: 3, stages: 3, harvestable: true }),
    plot({ cropCode: 'TOMATO', stage: 1, stages: 3, readyAt: '2026-10-22T00:05:00Z', harvestAt: '2026-10-22T00:15:00Z' }),
    plot({ cropCode: 'TOMATO', stage: 2, stages: 3, readyAt: '2026-10-22T00:02:00Z', harvestAt: '2026-10-22T00:02:00Z' }),
    plot({}),
  ] };
  assert.deepEqual(farmSummary(farm), { water: 1, ripe: 1, next: Date.parse('2026-10-22T00:02:00Z'), harvest: Date.parse('2026-10-22T00:02:00Z') });
  assert.equal(earliestReady([farm, { plots: [] }]), Date.parse('2026-10-22T00:02:00Z'));
  assert.equal(earliestReady([{ plots: [plot({})] }]), null);
});

test('times are shown in the player language and corrected by the server clock', () => {
  assert.equal(leftText(65_000), '1:05');
  assert.equal(leftText(0), '곧');
  assert.equal(leftText(3_780_000), '1시간 3분');
  assert.equal(clockSkew('2026-10-22T00:00:10Z', Date.parse('2026-10-22T00:00:00Z')), 10_000);
  assert.equal(growSeconds(CROP.LETTUCE, 1), 540);
  assert.equal(growSeconds(CROP.LETTUCE, 6), 90, '시연 배속 6 → 90초');
  assert.equal(durationText(90), '2분');
  assert.equal(durationText(45), '45초');
  assert.equal(durationText(5400), '1시간 30분');
});

test('item table names seeds, crops and the rare crop with catalog prices', () => {
  assert.equal(FARM_ITEMS.SEED_LETTUCE.name, '상추 씨앗');
  assert.equal(FARM_ITEMS.CROP_GOLDEN_STRAWBERRY.price, 400);
  assert.deepEqual(SELLABLE.map((s) => s.code), ['CROP_LETTUCE', 'CROP_TOMATO', 'CROP_STRAWBERRY', 'CROP_GOLDEN_STRAWBERRY']);
  assert.equal(FARM_ITEMS.FERTILIZER.role, 'fertilizer', '비료는 가방 이름만 있고 팔 수 없음');
});

test('harvest messages pick the right Korean particle for each crop name', () => {
  assert.equal(josa('상추', '을', '를'), '상추를');
  assert.equal(josa('토마토', '을', '를'), '토마토를');
  assert.equal(josa('황금딸기', '을', '를'), '황금딸기를');
  assert.equal(josa('작물', '을', '를'), '작물을');
  assert.equal(josa('딸기', '과', '와'), '딸기와');
  assert.equal(josa('희귀 작물', '과', '와'), '희귀 작물과');
});

test('E prompts tell the player what pressing E will do on each plot', async () => {
  const { plotPrompt } = await import('../src/game/farmView.js');
  const now = Date.parse('2026-10-22T00:00:00Z');
  assert.equal(plotPrompt(plot({ slot: 2 }), now), '🌱 씨앗 심기 (3번 칸)');
  assert.equal(plotPrompt(plot({ cropCode: 'LETTUCE', stages: 3, needsWater: true }), now), '💧 상추에 물 주기');
  assert.equal(plotPrompt(plot({ cropCode: 'TOMATO', stage: 3, stages: 3, harvestable: true }), now), '🧺 토마토 거두기');
  const growing = plot({ cropCode: 'LETTUCE', stage: 1, stages: 3, readyAt: '2026-10-22T00:01:05Z', harvestAt: '2026-10-22T00:05:05Z' });
  assert.equal(plotPrompt(growing, now), '상추 자라는 중 · 다 자라기까지 5:05');
  const fz = { fertilizers: 2 };
  assert.equal(plotPrompt(growing, now, fz), '🧪 상추에 비료 주기 · 바로 수확');
  assert.equal(plotPrompt(plot({ cropCode: 'LETTUCE', stages: 3, needsWater: true }), now, fz), '💧 상추에 물 주기', '물이 먼저');
  // 빈 칸: 고른 씨앗이면 E 한 번에 심기, 여러 종류면 R 로 바꾸기
  const bag = { SEED_LETTUCE: 2, SEED_TOMATO: 1 };
  assert.equal(plotPrompt(plot({ slot: 0 }), now, { inventory: bag, seed: 'TOMATO' }), '🍅 토마토를 심기 (1번 칸) · R 씨앗 바꾸기');
  assert.equal(plotPrompt(plot({ slot: 0 }), now, { inventory: bag }), '🌱 심을 씨앗 고르기 (1번 칸)');
  assert.equal(plotPrompt(plot({ slot: 0 }), now, { inventory: { SEED_LETTUCE: 3 }, seed: 'TOMATO' }), '🥬 상추를 심기 (1번 칸)', '한 종류뿐이면 그것');
});

test('the remembered seed is planted until it runs out, then the player picks again', async () => {
  const { plantingSeed } = await import('../src/game/farmView.js');
  assert.equal(plantingSeed({ SEED_LETTUCE: 1, SEED_TOMATO: 1 }, 'TOMATO').crop.code, 'TOMATO');
  assert.equal(plantingSeed({ SEED_LETTUCE: 1, SEED_TOMATO: 0, SEED_STRAWBERRY: 2 }, 'TOMATO').crop, null, '다 떨어지면 고르기');
  assert.equal(plantingSeed({ SEED_LETTUCE: 1, SEED_TOMATO: 0 }, 'TOMATO').crop.code, 'LETTUCE');
  assert.deepEqual(plantingSeed({}, 'TOMATO'), { crop: null, kinds: 0 });
});

test('farmer Bori picks one line from the farm state, ripe first, then water, then waiting', async () => {
  const { farmerLine } = await import('../src/game/farmView.js');
  const now = Date.parse('2026-10-22T00:00:00Z');
  assert.equal(farmerLine({ member: false }).action, null);
  assert.equal(farmerLine({ member: true, loaded: false }).line, '텃밭 일은 꾸준함이 제일이여.');
  const none = farmerLine({ member: true, loaded: true, farms: [] });
  assert.equal(none.action, 'claim', 'no farm yet: offers to claim a lot at the farm shop');
  assert.match(none.line, /여기서도 분양/);
  const farm = (plots) => [{ plots }];
  assert.match(farmerLine({ member: true, loaded: true, farms: farm([plot({ cropCode: 'LETTUCE', stage: 3, stages: 3, harvestable: true }), plot({ cropCode: 'LETTUCE', stages: 3, needsWater: true })]) }).line, /다 익었어/);
  assert.match(farmerLine({ member: true, loaded: true, farms: farm([plot({ cropCode: 'LETTUCE', stages: 3, needsWater: true }), plot({ cropCode: 'LETTUCE', stages: 3, needsWater: true })]) }).line, /물 줘야 하는 칸이 2개/);
  assert.match(farmerLine({ member: true, loaded: true, now, farms: farm([plot({ cropCode: 'LETTUCE', stage: 1, stages: 3, readyAt: '2026-10-22T00:00:10Z', harvestAt: '2026-10-22T00:00:30Z' })]) }).line, /다 자라기까지 0:30 남았구먼.*\n.*비료/s);
  assert.match(farmerLine({ member: true, loaded: true, farms: farm([plot({})]), inventory: {} }).line, /씨앗이 없구먼.*\n.*농장 상점/s);
  assert.match(farmerLine({ member: true, loaded: true, farms: farm([plot({})]), inventory: { SEED_TOMATO: 2 } }).line, /빈 칸 앞에서 E/);
});

test('phone farm grid matches the farm tower plot as seen from the camera facing', async () => {
  const { plotCell } = await import('../src/game/farmView.js');
  // 빌딩: 0번 줄 남쪽 · 서 → 동. 북쪽을 보면 지도처럼 12~15번 줄이 맨 위
  assert.deepEqual(plotCell(12, 'N'), [0, 0]);
  assert.deepEqual(plotCell(0, 'N'), [3, 0]);
  // 엘리베이터 쪽에서 남쪽을 보면 180도: 14번(북쪽 줄 서쪽에서 3번째)이 맨 아래 줄 2번째 (1102 QA 스크린샷)
  assert.deepEqual(plotCell(14, 'S'), [3, 1]);
  assert.deepEqual(plotCell(3, 'S'), [0, 0]);
  // 동쪽을 보면 위 = 동쪽 열 · 왼쪽 = 북쪽 줄
  assert.deepEqual(plotCell(15, 'E'), [0, 0]);
  assert.deepEqual(plotCell(0, 'W'), [0, 0]);
  for (const f of ['N', 'E', 'S', 'W']) assert.equal(new Set(Array.from({ length: 16 }, (_, s) => plotCell(s, f).join())).size, 16);
});

// 2026-11-06: 심기 · 수확은 위(남색) 알림 없이 소리만 — 칸 아래 물주기 · 씨뿌리기 표시로 충분. 희귀 작물만 알림
test('planting and a normal harvest show no top toast; only a rare harvest does', async () => {
  const { readFile } = await import('node:fs/promises');
  const farm = await readFile(new URL('../src/game/farm.js', import.meta.url), 'utf8');
  const plant = farm.slice(farm.indexOf('  plant(farm, plot) {'), farm.indexOf('  harvested(r, plot) {'));
  const harvested = farm.slice(farm.indexOf('  harvested(r, plot) {'), farm.indexOf('  async act(call, done) {'));
  assert.doesNotMatch(plant, /심었어요/);
  assert.match(plant, /farmApi\.plant\(farm\.farmId, plot\.slot, crop\.code\), \(\) => sfx\.click\(\)\)/);
  assert.equal((harvested.match(/toast\(/g) || []).length, 1, '희귀 작물 알림 하나만');
  assert.match(harvested, /if \(r\.rare\) \{ sfx\.gold\(\); toast\(/);
  const shop = await readFile(new URL('../src/components/FarmShop.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(shop, /shopFarmPlanted/);
});
