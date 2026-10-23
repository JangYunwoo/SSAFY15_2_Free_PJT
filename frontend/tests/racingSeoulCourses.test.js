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
const length = (p) => p.reduce((s, a, i) => s + Math.hypot(a[0] - p[(i + 1) % p.length][0], a[1] - p[(i + 1) % p.length][1]), 0);

test('티어별 실제 맵: 실버 · 골드 서울 5곳, 플래티넘 F1 8곳, 다이아 F1 전부 — 모두 데이터 파일 있음', () => {
  assert.equal(maps.tiers.silver.length, 5);
  assert.equal(maps.tiers.gold.length, 5);
  assert.equal(maps.tiers.platinum.length, 8);
  assert.equal(maps.tiers.diamond.length, Object.keys(CIRCUIT_FILES).length);
  for (const tier of ['silver', 'gold']) for (const id of maps.tiers[tier]) assert.ok(id.startsWith('seoul-') && existsSync(new URL(`${id}.json`, dir)), id);
  for (const tier of ['platinum', 'diamond']) {
    for (const id of maps.tiers[tier]) assert.ok(existsSync(new URL(`../src/racing/world/tracks/data/${CIRCUIT_FILES[id]}.csv`, import.meta.url)), id);
  }
});

test('서울 코스: 닫힌 실제 도로 · 반경 · 겹침 검사 통과, 메뉴 정보 = 파일', () => {
  for (const meta of maps.seoul) {
    const c = read(`${meta.id}.json`);
    const layout = seoulLayout(c);
    assert.equal(layout.street, true);
    const km = length(c.points) / 1000;
    assert.ok(Math.abs(km - meta.km) < 0.02 && km > 1.5 && km < 8, `${meta.id} ${km}`);
    // 검사는 5 m 간격 (굽기와 같은 규칙): 2.5 m 점에서 하나 건너.
    const p = c.points.filter((_, i) => i % 2 === 0);
    const check = checkTrack(p, { ...TRACK_RULES.gold, roadWidth: c.roadWidth, runoff: c.runoff, minRadius: 13, straight: [0, 1e9], corners: [0, 1e9] });
    assert.ok(check.ok, `${meta.id}: ${check.reason}`);
    assert.ok(c.roads.length >= 2 && c.attribution.includes('OpenStreetMap'), meta.id);
  }
});

test('기준 기록 표: 티어마다 그 티어 실제 맵 전부, 서울 코스 checksum 일치', () => {
  for (const [tier, ids] of Object.entries(maps.tiers)) {
    for (const id of ids) {
      const r = refs.tiers[tier][id];
      assert.ok(r && r.refLap > 30 && r.checkpoints.length === refs.sectors && r.sectorMin.length === refs.sectors, `${tier} ${id}`);
      if (id.startsWith('seoul-')) assert.equal(r.shape, hashString(JSON.stringify(read(`${id}.json`).points)), id);
    }
  }
});
