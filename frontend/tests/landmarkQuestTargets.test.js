import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { LANDMARKS } from '../src/game/seoulMap.js';

// 랜드마크 좌표를 옮긴 마이그레이션(V67 부터)을 버전 순서로 읽어 code 마다 가장 최신 값 (나중 파일이 앞 파일을 덮음)
//  버전은 V1~V72 정수 또는 UTC 타임스탬프 (docs/db/README.md) → BigInt 로 비교
const DIR = new URL('../../backend/src/main/resources/db/migration/', import.meta.url);
const migrations = readdirSync(DIR).map((f) => [f.match(/^V(\d+)__/), f]).filter(([m]) => m && BigInt(m[1]) >= 67n)
  .sort(([a], [b]) => (BigInt(a[1]) < BigInt(b[1]) ? -1 : 1)).map(([, f]) => readFileSync(new URL(f, DIR), 'utf8'));
const latest = (re, row) => { const out = new Map(); for (const sql of migrations) for (const m of sql.matchAll(re)) out.set(m[1], row(m)); return out; };

test('every server landmark quest destination matches its building entrance', () => {
  const targets = latest(/\('([A-Z_0-9]+)','([a-z_0-9]+)',(-?[\d.]+),(-?[\d.]+)\)/g, (m) => m.slice(1));
  // 지운 랜드마크(흥인지문 · 숭례문)의 목표는 active=false 로 숨김 → 건물이 없어도 됨
  const hidden = new Set(migrations.flatMap((sql) => [...sql.matchAll(/SET active=false WHERE code IN \(([^)]*)\)/g)].flatMap((m) => m[1].match(/[A-Z_0-9]+/g))));
  assert.deepEqual([...hidden].sort(), ['HEUNGINJIMUN', 'SUNGNYEMUN']);
  for (const code of hidden) targets.delete(code);
  assert.equal(targets.size, 14);
  for (const [code, id, x, z] of targets.values()) {
    const building = LANDMARKS.find((l) => l.id === id);
    assert.ok(building?.door, `${code} must refer to a building entrance`);
    assert.ok(Math.abs(Number(x) - building.x - building.door[0]) < 1e-6, `${code}: entrance x`);
    assert.ok(Math.abs(Number(z) - building.z - building.door[1]) < 1e-6, `${code}: entrance z`);
  }
});

// 서버 NPC 자리(최신 마이그레이션) = frontend 이야기 NPC 자리 · 협동 공사 현장(application.yml) = LANDMARKS 'coopsite' 중심
test('server story NPC positions and the coop site follow the moved landmarks', async () => {
  const { STORY_NPCS } = await import('../src/game/storyQuest.js');
  const npcs = Object.fromEntries(latest(/\('([A-Z_]+_GUIDE)',(-?[\d.]+),(-?[\d.]+)\)/g, ([, , x, z]) => [Number(x), Number(z)]));
  assert.equal(Object.keys(npcs).length, 3);
  for (const [code, npc] of Object.entries(STORY_NPCS)) assert.deepEqual(npcs[code], [npc.x, npc.z], `${code} server position`);
  const yml = readFileSync(new URL('../../backend/src/main/resources/application.yml', import.meta.url), 'utf8');
  const [, x, z] = yml.match(/id: gwanghwa-site[\s\S]*?x: (-?[\d.]+)\s+z: (-?[\d.]+)/);
  const site = LANDMARKS.find((l) => l.id === 'coopsite');
  assert.deepEqual([Number(x), Number(z)], [site.x, site.z]);
});
