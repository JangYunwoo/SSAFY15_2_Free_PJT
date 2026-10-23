import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SeoulMap, LANDMARKS, ZN } from '../src/game/seoulMap.js';
import { ROSE_TUNNEL as RT } from '../src/data/roseTunnel.js';
import { onRoseTunnel } from '../src/game/roseTunnelPlan.js';
import { tunnelArches, tunnelStats } from '../src/game/roseGarden.js';
import { segDist } from '../src/game/roadData.js';
import ROADS from '../src/data/roads.json' with { type: 'json' };

const map = new SeoulMap(), plan = map.roseTunnel;
const site = LANDMARKS.find((l) => l.id === 'rosepark'), door = [site.x + site.door[0], site.z + site.door[1]];
const lineDist = (x, z, pts) => Math.min(...pts.slice(1).map((b, i) => segDist(x, z, pts[i][0], pts[i][1], b[0], b[1])));

// 중랑천 동쪽 동부간선도로를 따라 약 5km (1칸 ≈ 100m) · 차도 바로 옆 (차도 끝에서 gap 만큼)
test('the rose tunnel runs about 5 km along the east side of the Dongbu expressway', () => {
  const open = plan.spine.filter((p) => p.open);
  assert.ok(open.length * RT.step + plan.spur.length * RT.step >= 48, `${open.length} arches + ${plan.spur.length} on the branch`);
  const lane = ROADS.roads.filter((r) => r.name === RT.road);
  for (const p of open) {
    const d = Math.min(...lane.map((r) => lineDist(p.x, p.z, r.points) - r.halfWidth));
    assert.ok(d > RT.half && d < RT.half + RT.gap + 0.6, `arch ${p.x.toFixed(1)},${p.z.toFixed(1)} is ${d.toFixed(2)} from the road edge`);
  }
});

// 다른 길(연결로)은 터널을 비운 자리로 지나가고, 부지와도 겹치지 않음 (T자 가지는 장미공원 출입구에서 멈춤)
test('no other road or landmark site runs through an arch', () => {
  const others = ROADS.roads.filter((r) => r.name !== RT.road);
  for (const p of tunnelArches(plan)) {
    for (const r of others) assert.ok(lineDist(p.x, p.z, r.points) > r.halfWidth + RT.half, `${r.name} through arch ${p.x.toFixed(1)},${p.z.toFixed(1)}`);
    for (const s of LANDMARKS) if (!s.inRiver && !s.island && s !== site) assert.ok(Math.abs(p.x - s.x) > s.hw + RT.half || Math.abs(p.z - s.z) > s.hd + RT.half, `${s.id} under arch`);
    assert.ok(p.x < site.x - site.hw, 'T branch stops at the garden entrance (does not run inside)');
  }
});

// T자: 터널 줄 가운데 갈림목에서 동쪽으로 장미공원 서쪽 출입구까지 · 출입구엔 차도 연결로가 없음 (걸어서 터널로)
test('a T branch leads from the tunnel to the rose garden west entrance', () => {
  const last = plan.spur.at(-1), first = plan.spur[0];
  assert.ok(Math.abs(last.x - door[0]) < RT.step && Math.abs(last.z - door[1]) < 1e-6, 'branch ends at the entrance');
  assert.ok(first.x - plan.junction.x < RT.half + RT.step + 0.5, 'branch starts at the tunnel');
  assert.ok(plan.spine.some((p) => p.pave && !p.open && Math.abs(p.z - door[1]) < 1), 'junction is open (no arch across the branch)');
  assert.ok(!ROADS.roads.some((r) => r.name === '연결로 (출입구 rosepark)'), 'no car connector to the garden');
});

// 이 구간 동부간선도로는 편도 1차선(2차선)
test('the Dongbu expressway beside the tunnel is one lane each way', () => {
  const nb = RT.narrow;
  for (const r of ROADS.roads.filter((x) => x.name === RT.road)) {
    const inside = r.points.filter(([x, z]) => x > nb.x[0] + 1 && x < nb.x[1] - 1 && z > nb.z[0] + 1 && z < nb.z[1] - 1);
    if (inside.length) assert.equal(r.lanes, 2, `${r.name} #${r.id}`);
  }
});

// 터널 자리 잔디는 랜드마크 구역 (나무·꽃·길가 소품·가로등이 안 들어옴) · 차도 칸은 그대로
test('tunnel ground is kept clear of trees and roadside props, roads untouched', () => {
  let n = 0;
  map.each(plan.junction.x - 12, plan.junction.x + 14, RT.z[0] - 2, RT.z[1] + 2, (k, x, z) => {
    if (!onRoseTunnel(plan, x, z)) return;
    if (map.roadClass[k]) return;
    if (map.zone[k] === ZN.LANDMARK) n++;
  });
  assert.ok(n > 60, `${n} tunnel tiles`);
  const s = tunnelStats(plan);
  assert.ok(s.tris < 300000, `${s.tris} triangles`);
});
