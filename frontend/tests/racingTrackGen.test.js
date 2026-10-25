import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  checkTrack, dailyPoolIndex, dailyTrackId, generateTrack, hashString, kstDate, parseDailyTrackId, parseRandomTrackId, randomTrackId, TRACK_RULES,
} from '../src/racing/world/TrackGenerator.ts';

const TIERS = ['silver', 'gold', 'platinum', 'diamond'];
const pool = (tier) => JSON.parse(readFileSync(new URL(`../../shared/racing-seed-pool/${tier}.json`, import.meta.url), 'utf8'));
const length = (p) => p.reduce((s, a, i) => s + Math.hypot(a[0] - p[(i + 1) % p.length][0], a[1] - p[(i + 1) % p.length][1]), 0);

test('같은 시드 → 같은 맵, 먼 시드 → 다른 맵 (가까운 시드는 다시 뽑기로 같을 수 있음)', () => {
  for (const tier of TIERS) {
    const a = generateTrack(4242, tier), b = generateTrack(4242, tier), c = generateTrack(777777, tier);
    assert.deepEqual(a.layout.points, b.layout.points);
    assert.notDeepEqual(a.layout.points, c.layout.points);
  }
});

test('티어 길이 범위 · 출발선 원점', () => {
  for (const tier of TIERS) {
    const [lo, hi] = TRACK_RULES[tier].km;
    for (let s = 1; s <= 30; s++) {
      const g = generateTrack(s, tier);
      const km = length(g.layout.points) / 1000;
      assert.ok(km >= lo * 0.9 && km <= hi * 1.05, `${tier} ${s}: ${km}`);
      assert.deepEqual(g.layout.points[0], [0, 0]);
      assert.equal(g.layout.id, randomTrackId(tier, s));
    }
  }
});

test('검사: 8자(교차)는 떨어짐', () => {
  const pts = [];
  for (let i = 0; i < 400; i++) {
    const t = (i / 400) * Math.PI * 2;
    pts.push([Math.sin(t) * 400, Math.sin(t) * Math.cos(t) * 300]);
  }
  assert.equal(checkTrack(pts, TRACK_RULES.diamond).ok, false);
});

test('id 파싱', () => {
  assert.deepEqual(parseRandomTrackId('random-gold-123456'), { tier: 'gold', seed: 123456 });
  assert.equal(parseRandomTrackId('random-bronze-1'), null);
  assert.equal(parseRandomTrackId('monza'), null);
  assert.deepEqual(parseDailyTrackId(dailyTrackId('silver', '2026-10-23')), { tier: 'silver', date: '2026-10-23' });
});

test('오늘의 서킷: 한국 날짜 · 풀 안 · 날짜마다 정해짐', () => {
  assert.equal(kstDate(Date.UTC(2026, 9, 23, 14, 59)), '2026-10-23');
  assert.equal(kstDate(Date.UTC(2026, 9, 23, 15, 0)), '2026-10-24');
  const i = dailyPoolIndex('2026-10-23', 'gold', 500);
  assert.equal(i, dailyPoolIndex('2026-10-23', 'gold', 500));
  assert.ok(i >= 0 && i < 500);
  const days = new Set(Array.from({ length: 30 }, (_, d) => dailyPoolIndex(`2026-11-${String(d + 1).padStart(2, '0')}`, 'gold', 500)));
  assert.ok(days.size > 20);
});

test('시드 풀: 브라우저 생성기로 다시 만든 맵 = 풀 (앞 25개)', () => {
  for (const tier of TIERS) {
    const p = pool(tier);
    assert.equal(p.tier, tier);
    assert.ok(p.count >= 100 && p.seeds.length === p.count);
    for (const e of p.seeds.slice(0, 25)) {
      const g = generateTrack(e.seed, tier);
      assert.equal(g.attempts, 1, `${tier} ${e.seed}: 풀 시드는 첫 시도에 통과`);
      assert.equal(hashString(JSON.stringify(g.layout.points)), e.shape, `${tier} ${e.seed}`);
      assert.ok(e.refLap > 0 && e.sectorMin.length === p.sectors && e.checkpoints.length === p.sectors);
    }
  }
});
