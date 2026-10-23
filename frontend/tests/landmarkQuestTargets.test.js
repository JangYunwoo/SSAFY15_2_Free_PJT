import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LANDMARKS } from '../src/game/seoulMap.js';

test('every server landmark quest destination matches its building entrance', () => {
  const sql = readFileSync(new URL('../../backend/src/main/resources/db/migration/V67__landmark_real_positions.sql', import.meta.url), 'utf8');
  const targets = [...sql.matchAll(/\('([A-Z_0-9]+)','([a-z_0-9]+)',(-?[\d.]+),(-?[\d.]+)\)/g)];
  assert.equal(targets.length, 16);
  for (const [, code, id, x, z] of targets) {
    const building = LANDMARKS.find((l) => l.id === id);
    assert.ok(building?.door, `${code} must refer to a building entrance`);
    assert.ok(Math.abs(Number(x) - building.x - building.door[0]) < 1e-6, `${code}: entrance x`);
    assert.ok(Math.abs(Number(z) - building.z - building.door[1]) < 1e-6, `${code}: entrance z`);
  }
});

// 서버 NPC 자리(V67) = frontend 이야기 NPC 자리 · 협동 공사 현장(application.yml) = LANDMARKS 'coopsite' 중심
test('server story NPC positions and the coop site follow the moved landmarks', async () => {
  const { STORY_NPCS } = await import('../src/game/storyQuest.js');
  const sql = readFileSync(new URL('../../backend/src/main/resources/db/migration/V67__landmark_real_positions.sql', import.meta.url), 'utf8');
  const npcs = Object.fromEntries([...sql.matchAll(/\('([A-Z_]+_GUIDE)',(-?[\d.]+),(-?[\d.]+)\)/g)].map(([, code, x, z]) => [code, [Number(x), Number(z)]]));
  assert.equal(Object.keys(npcs).length, 3);
  for (const [code, npc] of Object.entries(STORY_NPCS)) assert.deepEqual(npcs[code], [npc.x, npc.z], `${code} server position`);
  const yml = readFileSync(new URL('../../backend/src/main/resources/application.yml', import.meta.url), 'utf8');
  const [, x, z] = yml.match(/id: gwanghwa-site[\s\S]*?x: (-?[\d.]+)\s+z: (-?[\d.]+)/);
  const site = LANDMARKS.find((l) => l.id === 'coopsite');
  assert.deepEqual([Number(x), Number(z)], [site.x, site.z]);
});
