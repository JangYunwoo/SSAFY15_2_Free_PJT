import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, T } from '../src/game/seoulMap.js';
import { lampGeometries } from '../src/game/nature.js';
import { strayGlows, fountainJets, lampMapTexture, GLOW_OBJECT_R } from '../src/game/glowSpots.js';

const map = new SeoulMap();

test('glows without a real object nearby are found (missing or too far)', () => {
  const ok = [1, 2, 1, 3, '#fff', [1.4, 1.2]], far = [10, 2, 10, 3, '#fff', [10 + GLOW_OBJECT_R + 0.1, 10]], none = [5, 2, 5, 3, '#fff'];
  assert.deepEqual(strayGlows([ok, far, none]), [far, none]);
});

// 반포대교 무지개분수: 빛은 강(물 칸) 위에만, 물줄기 가운데에서 GLOW_OBJECT_R 안
test('fountain glows sit over the river next to their water jet, never on land', () => {
  const b = map.bridgeInfo.find((x) => x.name === '반포대교');
  const jets = fountainJets(map, b), glows = jets.map((j) => j.glow).filter(Boolean);
  assert.ok(glows.length >= jets.length - 4, `${glows.length}/${jets.length} jets glow`);
  for (const g of glows) { const [tx, tz] = map.t(g[0], g[2]); assert.equal(map.tile[map.i(tx, tz)], T.WATER, `glow at ${g[0]},${g[2]}`); }
  assert.deepEqual(strayGlows(glows), []);
});

// 가로등 유리 불빛은 기둥에서 GLOW_OBJECT_R 안 (world.buildLamps 가 기둥 자리를 실물로 적음)
test('every street-lamp light is within reach of its post', () => {
  for (const [kind, L] of Object.entries(lampGeometries())) for (const [lx] of L.lights) assert.ok(Math.abs(lx) <= GLOW_OBJECT_R, `${kind} light ${lx}`);
});

// 빛 고임 그림: 캔버스 위쪽(z = -HZ)이 셰이더 v = 0 → 뒤집지 않아야 빛이 실물 아래에 깔림
test('lamp light map is not flipped (pools land under their lamps, not mirrored north-south)', () => {
  const tex = lampMapTexture({ width: 8, height: 8 });
  assert.equal(tex.flipY, false);
});

// 철길 옆 초록 불빛(등 없이 빛만)은 뺌 · 빛을 넣는 곳은 모두 실물 자리를 같이 적음
test('every glowSpots push records the real object it belongs to', () => {
  for (const f of ['world.js', 'city.js', 'railway.js', 'residenceBuildings.js', 'roseGarden.js']) {
    const src = readFileSync(new URL(`../src/game/${f}`, import.meta.url), 'utf8');
    for (const line of src.split('\n').filter((l) => /glowSpots\??\.push\(\[/.test(l))) assert.match(line, /, \[[^\]]+\]\]\)/, `${f}: ${line.trim()}`);
  }
});
