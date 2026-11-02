import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ROADS from '../src/data/roads.json' with { type: 'json' };
import { SeoulMap, T, ZN } from '../src/game/seoulMap.js';

test('빈 땅(구역 없음 · 섬 안)에는 모래 칸이 없음 — 한강 · 지천 강둑 모래도 잔디 (공원 · 숲 · 랜드마크 모래는 그대로)', () => {
  const m = new SeoulMap();
  let empty = 0, park = 0;
  for (let k = 0; k < m.tile.length; k++) if (m.tile[k] === T.SAND) { if (m.zone[k] === ZN.NONE && m.gu[k] >= 0) empty++; if (m.zone[k] === ZN.PARK) park++; }
  assert.equal(empty, 0);
  assert.ok(park > 0, '한강공원 모래는 남음');
});

test('성수대교 남단: 다리 끝에서 강가를 돌아 도산대로와 고리를 만들던 올림픽대로 토막이 없음', () => {
  const end = [53, 66.75];
  const fromEnd = ROADS.roads.filter((r) => [r.points[0], r.points.at(-1)].some((p) => Math.hypot(p[0] - end[0], p[1] - end[1]) < 0.1));
  assert.deepEqual(fromEnd.map((r) => r.name).sort(), ['도산대로', '성수대교', '언주로']);
});

test('길가 벤치는 공원(ZN.PARK) 안에만', () => {
  const src = readFileSync(new URL('../src/game/props.js', import.meta.url), 'utf8');
  assert.match(src, /if \(bench && zone !== ZN\.PARK\) \{ benchTaken\.add\(ck\); continue; \}/);
});
