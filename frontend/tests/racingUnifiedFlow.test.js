import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// 레이싱 센터 공통 흐름 (center/raceSetup.ts · flags.ts): 혼자 · 멀티가 같은 클래스 · 차 · 보조 표를 쓰고, 성능과 외형이 나뉜다.
const root = resolve(import.meta.dirname, '..');
mkdirSync(join(root, 'node_modules/.cache'), { recursive: true });
const dir = mkdtempSync(join(root, 'node_modules/.cache/racing-flow-'));
const entry = join(dir, 'entry.ts');
writeFileSync(entry, `export * from ${JSON.stringify(join(root, 'src/racing/center/raceSetup.ts'))};
export { racingFlow } from ${JSON.stringify(join(root, 'src/racing/flags.ts'))};
export { TIERS, ASSIST_PROFILES, DIAMOND_ASSISTS } from ${JSON.stringify(join(root, 'src/racing/tiers.ts'))};`);
const out = join(dir, 'flow.mjs');
await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', nodePaths: [join(root, 'node_modules')] });
const F = await import(pathToFileURL(out).href);
test.after(() => rmSync(dir, { recursive: true, force: true }));

const tiersJson = JSON.parse(readFileSync(join(root, '../shared/racing-tiers.json'), 'utf8'));

test('클래스 4개 = 카트 · GT4 · GT3 · F1, 보조 프로필은 클래스마다 하나씩 기본', () => {
  assert.deepEqual(F.classCatalog().map((c) => [c.tier, c.vehicleClass, c.assistProfile]), [
    ['silver', 'kart', 'KART_ASSISTED'],
    ['gold', 'gt4', 'GT4_BALANCED'],
    ['platinum', 'gt3', 'GT3_LIMITED'],
    ['diamond', 'f1', 'F1_RAW'],
  ]);
  for (const t of tiersJson.tiers) assert.equal(tiersJson.assistProfiles[t.assistProfile].tier, t.id, `${t.id} 기본 보조가 자기 클래스 것`);
});

test('혼자 · 멀티는 같은 클래스 · 같은 차 목록, 다른 것은 playType · roomId 뿐', () => {
  const sel = { mode: 'race', tier: 'gold', carId: 'gt4-media-blue', diamondAssist: 'off', trackId: 'seoul-namsan', drawnId: 'abc', goldLivery: false };
  const solo = F.buildSetup(sel, { playType: 'solo' });
  const multi = F.buildSetup(sel, { playType: 'multiplayer', roomId: 'room-1', friendly: true });
  const strip = ({ playType, roomId, mode, ...rest }) => rest;
  assert.deepEqual(strip(solo), strip(multi));
  assert.equal(solo.playType, 'solo');
  assert.equal(multi.roomId, 'room-1');
  assert.deepEqual(F.validateSetup(solo), []);
  assert.deepEqual(F.validateSetup(multi), []);
  for (const t of F.TIERS) {
    const ids = F.classCarIds(t.id);
    assert.ok(ids.length >= 6, `${t.id} 차 ${ids.length}대`);
    assert.ok(ids.every((id) => id.startsWith(`${t.body}-`)), `${t.id} 차는 ${t.body}- 차 (서버 carFitsTier 와 같은 규칙)`);
  }
});

test('외형(그린 차 · 보상 리버리)은 성능 모델 · 보조를 바꾸지 않는다', () => {
  const base = { mode: 'ranked', tier: 'diamond', carId: 'f1-ferrari', diamondAssist: 'off', trackId: null };
  const plain = F.buildSetup({ ...base, drawnId: null }, { playType: 'solo' });
  const drawn = F.buildSetup({ ...base, drawnId: 'd1' }, { playType: 'solo' });
  const gold = F.buildSetup({ ...base, drawnId: null, goldLivery: true }, { playType: 'solo' });
  assert.equal(plain.performanceModelId, 'f1-standard');
  for (const x of [drawn, gold]) {
    assert.equal(x.performanceModelId, plain.performanceModelId);
    assert.equal(x.assistProfile, plain.assistProfile);
    assert.equal(x.carId, plain.carId);
  }
  assert.deepEqual(drawn.appearanceSource, { kind: 'drawn', drawnId: 'd1' });
  assert.equal(drawn.ownedVehicleId, 'd1');
  assert.deepEqual(gold.appearanceSource, { kind: 'reward', rewardId: 'gold-livery' });
  // 보상 리버리는 F1 클래스만
  assert.deepEqual(F.buildSetup({ ...base, tier: 'gold', carId: 'gt4-strada-red', drawnId: null, goldLivery: true }, { playType: 'solo' }).appearanceSource, { kind: 'class-default' });
});

test('보유 GLB 차량은 외형으로 선택되고 클래스 성능은 그대로다', () => {
  const base = { mode: 'race', tier: 'gold', carId: 'gt4-media-blue', diamondAssist: 'off', trackId: 'seoul-namsan', drawnId: null };
  const plain = F.buildSetup(base, { playType: 'solo' });
  const asset = F.buildSetup({ ...base, appearanceKey: 'asset:car-1' }, { playType: 'solo' });
  assert.deepEqual(asset.appearanceSource, { kind: 'asset', assetId: 'car-1' });
  assert.equal(asset.ownedVehicleId, 'car-1');
  assert.equal(asset.performanceModelId, plain.performanceModelId);
  assert.equal(asset.assistProfile, plain.assistProfile);
  assert.deepEqual(F.validateSetup(asset), []);
  assert.deepEqual(F.validateSetup({ ...asset, ownedVehicleId: 'other' }), ['ownedVehicleId']);
});

test('잘못된 조합은 검사에서 걸린다 (다른 클래스 차 · 보조 · 혼자인데 방)', () => {
  const ok = F.buildSetup({ mode: 'race', tier: 'silver', carId: 'kart-red', diamondAssist: 'off', trackId: 'seoul-namsan', drawnId: null }, { playType: 'solo' });
  assert.deepEqual(F.validateSetup({ ...ok, carId: 'f1-ferrari' }), ['carId']);
  assert.deepEqual(F.validateSetup({ ...ok, carId: 'practice-amg' }), ['carId']);
  assert.deepEqual(F.validateSetup({ ...ok, assistProfile: 'F1_RAW' }), ['assistProfile']);
  assert.deepEqual(F.validateSetup({ ...ok, performanceModelId: 'f1-standard' }), ['performanceModelId']);
  assert.deepEqual(F.validateSetup({ ...ok, roomId: 'x' }), ['roomId']);
  assert.deepEqual(F.validateSetup({ ...ok, ownedVehicleId: 'someone-else' }), ['ownedVehicleId']);
  assert.deepEqual(F.validateSetup({ ...ok, trackId: 'nowhere' }, ['seoul-namsan']), ['trackId']);
  assert.deepEqual(F.validateSetup({ ...ok, trackId: 'random-silver-123' }, ['seoul-namsan']), []);
});

test('보조: 카트 · GT 는 클래스 고정, F1 은 기본 무보조 (다이아 보조 고르기는 연습 보조 프로필)', () => {
  assert.equal(F.assistProfileFor('silver', 'easy'), 'KART_ASSISTED');
  assert.equal(F.assistProfileFor('gold'), 'GT4_BALANCED');
  assert.equal(F.assistProfileFor('platinum'), 'GT3_LIMITED');
  assert.equal(F.assistProfileFor('diamond'), 'F1_RAW');
  assert.equal(F.assistProfileFor('diamond', 'off'), 'F1_RAW');
  assert.equal(F.assistProfileFor('diamond', 'mid'), 'F1_PRACTICE_MID');
  assert.equal(F.assistProfileFor('diamond', 'easy'), 'F1_PRACTICE_EASY');
  for (const a of F.DIAMOND_ASSISTS) assert.ok(F.ASSIST_PROFILES.some((p) => p.tier === 'diamond' && p.diamondAssist === a.id), `다이아 보조 ${a.id} 프로필`);
  assert.ok(!F.assistFitsTier('gold', 'KART_ASSISTED'));
});

test('공통 흐름 순서 · 뒤로', () => {
  assert.deepEqual(F.FLOW_STEPS.solo, ['mode', 'class', 'car', 'design', 'map']);
  assert.deepEqual(F.FLOW_STEPS.multiplayer.slice(1), F.FLOW_STEPS.solo.slice(1), '클래스부터는 같은 화면');
  assert.equal(F.flowBack('class', 'solo'), 'mode');
  assert.equal(F.flowBack('class', 'multiplayer'), 'multi');
  assert.equal(F.flowBack('map', 'multiplayer'), 'design');
  assert.equal(F.flowBack('car', 'multiplayer', true), 'multi', '참가는 클래스가 정해져 있어 차 → 방 목록');
  assert.equal(F.flowBack('mode', 'solo'), null);
});

test('플래그: 기본 공통 흐름 · 빌드 VITE_RACING_UNIFIED_FLOW=0 · localStorage · 주소로 예전 화면', () => {
  assert.equal(F.racingFlow({}, '', null), 'unified');
  assert.equal(F.racingFlow({ VITE_RACING_UNIFIED_FLOW: '0' }, '', null), 'legacy');
  assert.equal(F.racingFlow({}, '', 'legacy'), 'legacy');
  assert.equal(F.racingFlow({ VITE_RACING_UNIFIED_FLOW: '0' }, '', 'unified'), 'unified');
  assert.equal(F.racingFlow({}, '?racingFlow=legacy', 'unified'), 'legacy', '주소가 먼저');
  assert.equal(F.racingFlow({}, '?racingFlow=weird', null), 'unified');
});

test('보조 프로필 (5단계): 카트 강한 보정 · GT4 중간 · GT3 제한 · F1_RAW 자동 보정 · 자동 복귀 없음', () => {
  const p = (id) => F.ASSIST_PROFILES.find((x) => x.id === id);
  const raw = p('F1_RAW');
  assert.equal(raw.outOfBounds, 0, 'F1 자동 트랙 복귀 없음 (R 로 직접)');
  assert.equal(raw.offTrackSlow, 0);
  assert.equal(raw.handHold, false, 'F1 손 조작 자동 감속 없음');
  assert.ok(p('KART_ASSISTED').offTrackSlow > 0 && p('KART_ASSISTED').outOfBounds > 0, '카트 트랙 복귀 보조');
  assert.ok(p('KART_ASSISTED').outOfBounds <= p('GT4_BALANCED').outOfBounds, '카트가 가장 빨리 복귀');
  for (const id of ['GT4_BALANCED', 'GT3_LIMITED']) assert.ok(p(id).outOfBounds > 0 && p(id).offTrackSlow === 0, id);
  // 코너 · 스핀 · 견인력 보조 세기: 카트 > GT4 > GT3 > F1(0)
  const a = (t) => F.TIERS.find((x) => x.id === t).assist;
  for (const k of ['corner', 'stability', 'traction']) assert.ok(a('silver')[k] > a('gold')[k] && a('gold')[k] > a('platinum')[k] && a('platinum')[k] > a('diamond')[k], k);
  assert.deepEqual(a('diamond'), { corner: 0, stability: 0, traction: 0, abs: false });
  // 랭크 · 방 = 클래스 기본 보조만 (assistProfileFor 기본값)
  for (const t of F.TIERS) assert.equal(F.assistProfileFor(t.id), t.assistProfile);
});

test('AI 실력은 클래스마다 차례로 (카트 쉽게 → F1 잘하게): 화면 AI pace · 서버 tierPace 같은 방향', async () => {
  const { readFileSync } = await import('node:fs');
  const rank = JSON.parse(readFileSync(join(root, '../shared/racing-rank.json'), 'utf8'));
  const c = rank.ai.clientPace, t = rank.ai.tierPace;
  assert.ok(c.silver < c.gold && c.gold < c.platinum && c.platinum < c.diamond, '화면 AI 빠르기 증가');
  assert.ok(t.silver > t.gold && t.gold > t.platinum && t.platinum > t.diamond, '서버 AI 기록 배수 감소 (= 빨라짐)');
});
