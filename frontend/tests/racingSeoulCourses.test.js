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

// 서울 실제 코스(OSM) + 서울섬 지도 코스(seoul-isl-*, scripts/racing-island-courses.mjs, 레이싱 경험 5단계) + F1 서킷
const island = (id) => id.startsWith('seoul-isl-');
test('티어별 실제 맵: 서울 코스 · 서울섬 지도 코스 · F1 서킷 — 모두 데이터 파일 있음, 클래스마다 섬 코스 4곳 이상', () => {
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
    // 서울섬 클래스 코스는 한 바퀴 30초 목표라 클래스 속도에 맞춰 짧다. 외부 OSM 코스는 기존 장거리.
    const ranges = { kart: [0.3, 0.6], gt4: [0.5, 0.95], gt3: [0.65, 1.15], f1: [0.9, 1.55] };
    const kind = Object.keys(ranges).find((x) => meta.id.startsWith(`seoul-isl-${x}-`) && (x === 'kart' || offered.has(meta.id)));
    const [lo, hi] = kind ? ranges[kind] : [1.5, 8];
    assert.ok(Math.abs(km - meta.km) < 0.02 && km > lo && km < hi, `${meta.id} ${km}`);
    // 검사는 5 m 간격 (굽기와 같은 규칙): 2.5 m 점에서 하나 건너.
    const p = c.points.filter((_, i) => i % 2 === 0);
    const check = checkTrack(p, { ...TRACK_RULES.gold, roadWidth: c.roadWidth, runoff: c.runoff, minRadius: kind === 'kart' ? 9 : 13, straight: [0, 1e9], corners: [0, 1e9] });
    assert.ok(check.ok, `${meta.id}: ${check.reason}`);
    if (island(meta.id)) assert.ok(c.attribution.includes('서울섬') && !c.attribution.includes('OpenStreetMap'), meta.id); // 자체 지도
    else assert.ok(c.roads.length >= 2 && c.attribution.includes('OpenStreetMap'), meta.id);
  }
});

test('기준 기록 표: 티어마다 그 티어 실제 맵 전부, 서울 코스 checksum 일치', () => {
  for (const [tier, ids] of Object.entries(maps.tiers)) {
    for (const id of ids) {
      const r = refs.tiers[tier][id];
      assert.ok(r && r.refLap > 15 && r.checkpoints.length === refs.sectors && r.sectorMin.length === refs.sectors, `${tier} ${id}`);
      if ((maps.offer?.[tier] ?? []).includes(id)) assert.ok(r.refLap < 30, `${tier} ${id} 기준 랩 ${r.refLap}초 (30초 안)`);
      if (id.startsWith('seoul-')) assert.equal(r.shape, hashString(JSON.stringify(read(`${id}.json`).points)), id);
    }
  }
});
