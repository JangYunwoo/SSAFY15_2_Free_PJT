import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, T, WK } from '../src/game/seoulMap.js';
import { bridgePierRows, pierColumns, PIER_CLEAR } from '../src/game/bridgePiers.js';
import { sebitParts, sebitWalkArea, floatingBoatBlocks, onIsland } from '../src/game/floatingIslands.js';
import { fountainJets } from '../src/game/glowSpots.js';
import { sailStep } from '../src/game/boatSail.js';
import { boatWater } from '../src/game/gangwonNav.js';

// 세빛섬: 반포대교 남단 바로 서쪽 강가 물 위에 떠 있는 섬 세 개 (세빛·솔빛·가빛) · 보행 다리로 삼각형 + 강둑 둘
//  다리 기둥·분수 물줄기와 떨어짐 · 배가 부딪힘 · 섬 칸은 물 그대로라 분수 노을 빛(물 칸 위만)도 그대로
const map = new SeoulMap();
const L = LANDMARKS.find((l) => l.id === 'sebitseom');
const banpo = map.bridgeInfo.find((b) => b.name === '반포대교');
const parts = sebitParts(L), area = sebitWalkArea(parts);
const island = (id) => parts.islands.find((i) => i.id === id);
const tileAt = (x, z) => { const [tx, tz] = map.t(x, z); return map.i(tx, tz); };
const water = (x, z) => map.tile[tileAt(x, z)] === T.WATER && map.wk[tileAt(x, z)] === WK.HAN;
const rim = (i) => Array.from({ length: 72 }, (_, k) => [i.x + Math.cos((k / 72) * Math.PI * 2) * i.rx, i.z + Math.sin((k / 72) * Math.PI * 2) * i.rz]);
const islandDist = (i, x, z) => (onIsland(i, x, z) ? 0 : Math.min(...rim(i).map(([px, pz]) => Math.hypot(px - x, pz - z))));

test('three islands of different sizes float on the Han just west of the Banpo Bridge south end', () => {
  const [sebit, solbit, gabit] = ['sebit', 'solbit', 'gabit'].map(island);
  assert.ok(gabit.rx * gabit.rz > sebit.rx * sebit.rz && sebit.rx * sebit.rz > solbit.rx * solbit.rz, 'gabit > sebit > solbit');
  assert.ok(sebit.x > solbit.x && sebit.x > gabit.x && gabit.z > solbit.z, 'sebit nearest the bridge · solbit north-west · gabit south-west');
  // 세빛섬 동쪽 끝에서 반포대교 상판(기울어진 띠)까지 4~8칸 (다리 바로 서쪽 · 분수 물줄기 밖)
  const ex = sebit.x + sebit.rx, ez = sebit.z, dx = ex - banpo.cx, dz = ez - banpo.cz, s = dx * banpo.ux + dz * banpo.uz, a = dx * banpo.vx + dz * banpo.vz;
  const gap = Math.hypot(Math.max(banpo.s0 - s, 0, s - banpo.s1), Math.max(Math.abs(a) - banpo.hw, 0));
  assert.ok(a < 0 && gap >= 4 && gap <= 8, `sebit east edge is ${gap.toFixed(2)} tiles ${a < 0 ? 'west' : 'east'} of the bridge deck`);
  for (const i of parts.islands) for (const [x, z] of [[i.x, i.z], ...rim(i).filter((_, k) => k % 6 === 0)]) assert.ok(water(x, z), `${i.name} (${x.toFixed(1)}, ${z.toFixed(1)}) is not river water`);
});

test('footbridges link the three islands and reach the south bank; the door sits on the bank in the park', () => {
  for (const w of parts.walks.filter((q) => q.bank)) assert.ok(map.isLand(tileAt(w.b[0], w.b[1])), `bank end (${w.b}) on land`);
  let gap = 0; const g = island('gabit');
  for (let z = g.z + g.rz + 0.5; water(g.x, z); z++) gap++;
  assert.ok(gap >= 1 && gap <= 2, `gabit is ${gap} tiles off the bank`);
  const door = [L.x + L.door[0], L.z + L.door[1]];
  // 반포한강공원 안 강둑 (공원을 걸어서 들어옴 · 차도 연결로 없음)
  assert.ok(map.isLand(tileAt(...door)) && map.hanParkOf[tileAt(...door)] === map.hanParkFrames.findIndex((f) => f?.id === 'banpo'), 'door on land in Banpo Hangang park');
  assert.ok(parts.walks.some((w) => w.bank && Math.hypot(w.b[0] - door[0], w.b[1] - door[1]) < 0.5), 'door at the sebit footbridge end');
  // 출입구에서 걸어서 세 섬 모두 (걷는 판 안으로만)
  const key = (x, z) => `${Math.round(x / 0.25)},${Math.round(z / 0.25)}`, seen = new Set([key(...door)]), q = [[door[0], door[1] - 0.6]];
  for (let h = 0; h < q.length; h++) for (const [dx, dz] of [[0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]]) {
    const x = q[h][0] + dx, z = q[h][1] + dz;
    if (!seen.has(key(x, z)) && area.inside(x, z)) { seen.add(key(x, z)); q.push([x, z]); }
  }
  for (const i of parts.islands) assert.ok(q.some(([x, z]) => onIsland(i, x, z)), `${i.name} is not reachable on foot`);
});

test('boats keep 8 tiles of open water from every bridge pier, and the fountain jets stay clear of the islands', () => {
  for (const p of bridgePierRows(map).flatMap(pierColumns)) for (const i of parts.islands) {
    const open = islandDist(i, p.x, p.z) - p.r;
    assert.ok(open >= PIER_CLEAR, `pier (${p.x}, ${p.z.toFixed(1)}) is ${open.toFixed(2)} tiles from ${i.name}`);
  }
  for (const j of fountainJets(map, banpo)) for (const [x, , z] of [j.ctrl, j.end]) for (const i of parts.islands) assert.ok(islandDist(i, x, z) > 1, `jet at (${x.toFixed(1)}, ${z.toFixed(1)}) touches ${i.name}`);
});

test('the water taxi bumps into the islands but still sails between sebit and the bridge', () => {
  const nav = (x, z) => boatWater(map, x, z), piers = floatingBoatBlocks(parts), g = island('gabit');
  // 서쪽에서 가빛섬 가운데로: 섬 앞에서 막힘
  const b = { x: g.x - g.rx - 5, z: g.z, heading: Math.PI / 2, v: 8 };
  for (let i = 0; i < 200; i++) { sailStep(nav, piers, b, 1 / 30); b.v = Math.max(b.v, 4); }
  assert.ok(b.x < g.x - g.rx + 0.2, `boat got onto gabit (${b.x.toFixed(2)})`);
  // 세빛섬 동쪽 끝과 반포대교 사이를 북쪽으로: 막히지 않음
  const s = island('sebit'), c = { x: (s.x + s.rx + banpo.x0) / 2, z: s.z + s.rz + 1, heading: Math.PI, v: 8 };
  for (let i = 0; i < 90; i++) { sailStep(nav, piers, c, 1 / 30); c.v = 8; }
  assert.ok(c.z < s.z - s.rz - 8, `blocked at ${c.z.toFixed(2)}`);
});
