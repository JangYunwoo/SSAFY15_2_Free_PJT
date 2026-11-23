import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkTrack, hashString, TRACK_RULES } from '../src/racing/world/TrackGenerator.ts';
import { CIRCUIT_FILES } from '../src/racing/world/tracks/circuits.ts';
import { seoulLayout } from '../src/racing/world/tracks/seoul.ts';

const dir = new URL('../../shared/racing-tracks/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
const maps = read('maps.json');
const refs = read('refs.json');
const offered = new Set(Object.values(maps.offer ?? {}).flat());
const length = (p) => p.reduce((s, a, i) => s + Math.hypot(a[0] - p[(i + 1) % p.length][0], a[1] - p[(i + 1) % p.length][1]), 0);

// 서울 실제 코스(OSM) + 동글서울 지도 코스(seoul-isl-*, scripts/racing-island-courses.mjs, 레이싱 경험 5단계) + F1 서킷
const island = (id) => id.startsWith('seoul-isl-');
// 실제 서킷 모양 카트 블록 서킷 (scripts/racing-kart-circuits.mjs): 2026-11-22 시연용으로 0.45~0.55 km, 한 바퀴 30초 안팎
const kartCircuit = (id) => /^seoul-isl-kart-.+-v3$/.test(id);
test('티어별 실제 맵: 서울 코스 · 동글서울 지도 코스 · F1 서킷 — 모두 데이터 파일 있음, 클래스마다 섬 코스 4곳 이상', () => {
  assert.ok(maps.tiers.silver.length >= 5 + 4 && maps.tiers.gold.length >= 5 + 4);
  assert.ok(maps.tiers.platinum.length >= 8 + 4);
  assert.ok(maps.tiers.diamond.length >= Object.keys(CIRCUIT_FILES).length + 4);
  for (const [tier, ids] of Object.entries(maps.tiers)) assert.ok(ids.filter(island).length >= (tier === 'silver' ? 6 : 4), `${tier} 섬 코스`);
  for (const tier of ['silver', 'gold']) for (const id of maps.tiers[tier]) assert.ok(id.startsWith('seoul-') && existsSync(new URL(`${id}.json`, dir)), id);
  for (const tier of ['platinum', 'diamond']) {
    for (const id of maps.tiers[tier]) assert.ok(island(id) ? existsSync(new URL(`${id}.json`, dir)) : existsSync(new URL(`../src/racing/world/tracks/data/${CIRCUIT_FILES[id]}.csv`, import.meta.url)), id);
  }
});

test('서울 코스: 닫힌 실제 도로 · 반경 · 겹침 검사 통과, 메뉴 정보 = 파일', () => {
  for (const meta of maps.seoul) {
    const c = read(`${meta.id}.json`);
    const layout = seoulLayout(c);
    assert.equal(layout.street, true);
    const km = length(c.points) / 1000;
    // 동글서울 클래스 코스는 한 바퀴 30초 목표라 클래스 속도에 맞춰 짧다. 외부 OSM 코스는 기존 장거리.
    const ranges = { kart: [0.3, 0.6], gt4: [0.5, 0.95], gt3: [0.65, 1.15], f1: [0.9, 1.55] };
    const kind = Object.keys(ranges).find((x) => meta.id.startsWith(`seoul-isl-${x}-`) && (x === 'kart' || offered.has(meta.id)));
    const [lo, hi] = kartCircuit(meta.id) ? [0.4, 0.6] : kind ? ranges[kind] : [1.5, 8];
    assert.ok(Math.abs(km - meta.km) < 0.02 && km > lo && km < hi, `${meta.id} ${km}`);
    // 검사는 5 m 간격 (굽기와 같은 규칙): 2.5 m 점에서 하나 건너.
    const p = c.points.filter((_, i) => i % 2 === 0);
    // 다리(heights)가 있으면 위 · 아래 길은 간격 검사에서 뺀다 (용산: 8자 교차)
    const check = checkTrack(p, { ...TRACK_RULES.gold, roadWidth: c.roadWidth, runoff: c.runoff, minRadius: kind === 'kart' ? 9 : 13, straight: [0, 1e9], corners: [0, 1e9] }, c.heights?.filter((_, i) => i % 2 === 0));
    assert.ok(check.ok, `${meta.id}: ${check.reason}`);
    // 자체 지도 (실제 서킷 모양 카트 코스는 그 중심선 출처도 함께)
    if (island(meta.id)) assert.ok(c.attribution.includes('동글서울') && (kartCircuit(meta.id) ? /TUMFTM|OpenStreetMap/.test(c.attribution) : !c.attribution.includes('OpenStreetMap')), meta.id);
    else assert.ok(c.roads.length >= 2 && c.attribution.includes('OpenStreetMap'), meta.id);
  }
});

test('기준 기록 표: 티어마다 그 티어 실제 맵 전부, 서울 코스 checksum 일치', () => {
  for (const [tier, ids] of Object.entries(maps.tiers)) {
    for (const id of ids) {
      const r = refs.tiers[tier][id];
      assert.ok(r && r.refLap > 15 && r.checkpoints.length === refs.sectors && r.sectorMin.length === refs.sectors, `${tier} ${id}`);
      if ((maps.offer?.[tier] ?? []).includes(id)) assert.ok(r.refLap < (kartCircuit(id) ? 32 : 30), `${tier} ${id} 기준 랩 ${r.refLap}초`);
      if (id.startsWith('seoul-')) assert.equal(r.shape, hashString(JSON.stringify(read(`${id}.json`).points)), id);
    }
  }
});

test('카트 블록 서킷: 실제 서킷 모양 5곳만 맵 고르기에 (0.5 km · 한 바퀴 30초쯤), 역방향 없음, 카드 값 · 다리', () => {
  const kart = maps.offer.silver.filter((id) => id.startsWith('seoul-isl-kart-'));
  assert.deepEqual(kart, ['gwangjin', 'gangnam', 'seocho', 'yongsan', 'nowon'].map((g) => `seoul-isl-kart-${g}-v3`));
  for (const ids of [maps.tiers.silver, maps.offer.silver, maps.seoul.map((s) => s.id)]) assert.ok(!ids.some((id) => /^seoul-isl-kart-.*-rev$/.test(id)), 'kart -rev');
  for (const id of kart) {
    const c = read(`${id}.json`);
    assert.ok(c.card.corners >= 2 && c.km <= 0.6 && c.card.difficulty >= 1 && c.card.difficulty <= 5, id);
    assert.equal(!!c.heights, id === 'seoul-isl-kart-yongsan-v3', `${id} 다리`);
    if (c.heights) assert.ok(c.heights.length === c.points.length && Math.max(...c.heights) > 5, id);
  }
});
