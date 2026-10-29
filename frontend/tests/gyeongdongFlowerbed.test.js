import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { GYEONGDONG_MARKET_PLAN as P } from '../src/game/gyeongdongMarketPlan.js';
import { BED_COMBOS, QUADS, SOIL, bedColliderRects, bedGroundY, bedLamps, bloomCenter, flowerbedLayout, fountainSeatAngles, quadOf, soilDist } from '../src/game/gyeongdongFlowerbedPlan.js';

const B = P.flowerbed, SCALE = 1.5, CENTER = [59, -30];
const PLAYER_R = 0.3 / SCALE; // 걷기 충돌 반지름 (collision.js 기본 0.3 · 모델 단위)
const inRect = (x, z, [x0, x1, z0, z1], pad = 0) => x > x0 - pad && x < x1 + pad && z > z0 - pad && z < z1 + pad;
const blocked = (x, z, pad = 0) => bedColliderRects().some((r) => inRect(x, z, r, pad));
const L = flowerbedLayout();

test('화단: 분수 받침돌에서 바깥 경계석까지 링 · 노점 · 먹거리와 사이에 넉넉한 산책로', () => {
  assert.ok(Math.abs(B.rIn - (P.fountain.r + 0.24)) < 1e-9, '안쪽은 분수 받침돌에 붙음');
  assert.ok(B.rOut * 2 * SCALE < 16 * 0.55, '바깥 지름이 광장 한 변의 55% 안 (16×16)');
  assert.ok(B.rOut < P.clearRing - 0.5, '화단 바깥에 한 바퀴 산책로');
  // 화단 테두리에서 가장 가까운 노점 앞 · 파라솔 의자 · 자판기까지 섬 단위 1.8 넘게 (사람 셋이 나란히)
  const chairs = P.food.tables.flatMap(([x, z]) => [[-0.72, 0], [0.72, 0], [0, -0.72]].map(([dx, dz]) => [x + dx, z + dz, 0.3]));
  const things = [...P.stalls.map((s) => [s.x, s.z, 0.45]), ...chairs, ...P.food.tables.map(([x, z]) => [x, z, 0.52]), ...P.vending.map(([x, z]) => [x, z, 0.3])];
  for (const [x, z, r] of things) assert.ok((Math.hypot(x, z) - r - B.rOut) * SCALE > 1.8, `${x},${z}`);
});

test('십자 통로 넷: 서쪽 입구 · 북 · 동 · 남 노점 쪽 · 두 사람이 나란히 지나가는 폭 · 분수 가장자리까지 막힘 없음', () => {
  assert.ok(B.path * 2 * SCALE >= 4 * 0.3 + 0.5, '통로 폭 (섬 단위) ≥ 두 사람 + 여유');
  for (const [dx, dz] of [[-1, 0], [0, -1], [1, 0], [0, 1]]) {
    // 통로 가운데 · 양옆 한 사람 자리씩 (어깨 나란히): 산책로 → 분수 받침돌까지 걸을 수 있음
    for (const off of [-0.32, 0, 0.32].map((o) => o / SCALE)) {
      for (let t = B.rOut + 0.6; t >= B.rIn + 0.15; t -= 0.05) {
        const x = dx * t + dz * off, z = dz * t + dx * off;
        assert.ok(!blocked(x, z, PLAYER_R * (off === 0 ? 1 : 0.5)), `통로 ${dx},${dz} 막힘 @${t.toFixed(2)}`);
      }
    }
  }
  // 입구는 서쪽 면 가운데 (통로 축)
  assert.equal(P.entrance.x < 0 && Math.abs(0) < B.path, true);
});

test('화단 안은 못 들어감: 구역 안 어디든 충돌 상자 · 통로 · 산책로는 비움', () => {
  let n = 0;
  for (let x = -B.rOut; x <= B.rOut; x += 0.04) for (let z = -B.rOut; z <= B.rOut; z += 0.04) {
    const r = Math.hypot(x, z);
    if (r < P.fountain.r + 0.1) continue; // 분수 충돌이 막음
    if (quadOf(x, z) && r < B.rOut - 0.12) { n++; assert.ok(blocked(x, z, PLAYER_R), `화단 안 ${x.toFixed(2)},${z.toFixed(2)}`); }
    if (Math.abs(x) < B.path - 0.01 || Math.abs(z) < B.path - 0.01) assert.ok(!blocked(x, z), `통로 ${x.toFixed(2)},${z.toFixed(2)}`);
  }
  assert.ok(n > 1000);
  for (let a = 0; a < Math.PI * 2; a += 0.02) assert.ok(!blocked(Math.cos(a) * (B.rOut + 0.15), Math.sin(a) * (B.rOut + 0.15)), '산책로');
});

test('분수 가장자리 앉기 여덟 자리는 통로 끝 · 부르는 자리 · 일어서는 자리는 통로 안', () => {
  const seats = fountainSeatAngles();
  assert.equal(seats.length, P.features.fountainSeats);
  for (const a of seats) {
    for (const d of [0.45, 0.75].map((v) => v / SCALE)) { // benchSpot: 부르는 자리 0.45 · 일어서는 자리 0.75 (섬 단위)
      const r = P.fountain.r - 0.1 + d, x = Math.cos(a) * r, z = Math.sin(a) * r;
      assert.ok(!quadOf(x, z) && !blocked(x, z, PLAYER_R * 0.6), `${a.toFixed(2)} 자리 앞 ${d}`);
    }
  }
});

test('가로등 넷: 구역마다 바깥 대각선 (화단 · 통로 · 과일 자리와 겹치지 않음)', () => {
  const lamps = bedLamps();
  assert.equal(lamps.length, 4);
  const fruit = readFileSync(new URL('../../backend/src/main/resources/db/migration/V20261029200408__move_gyeongdong_market_square.sql', import.meta.url), 'utf8');
  const spots = [...fruit.matchAll(/\('FRUIT_\d+',([\d.-]+),([\d.-]+)\)/g)].map((m) => [(Number(m[1]) - CENTER[0]) / SCALE, (Number(m[2]) - CENTER[1]) / SCALE]);
  assert.equal(spots.length, 10);
  for (const [x, z] of lamps) {
    assert.ok(Math.hypot(x, z) > B.rOut + 0.1 && Math.hypot(x, z) < P.clearRing, '화단 바로 바깥');
    assert.ok(Math.abs(x) > B.path + 1 && Math.abs(z) > B.path + 1, '통로 밖 (대각선)');
    for (const [fx, fz] of spots) assert.ok(Math.hypot(x - fx, z - fz) * SCALE > 0.8, '과일 자리와 떨어짐');
  }
  for (const [x, z] of spots) { const r = Math.hypot(x, z); assert.ok(r > B.rOut + 0.3 && r < P.clearRing && !blocked(x, z, PLAYER_R), '과일은 화단 바깥 산책로'); }
});

test('꽃: 흙에 박힌 줄기 · 잎 1~2장 · 거의 곧게 섬 · 덤불과 안 겹침', () => {
  assert.ok(L.flowers.length > 200, `꽃 ${L.flowers.length}`); // 16×16 광장의 작은 화단 (23×23 일 때는 400 넘게)
  assert.equal(L.bushes.length, 8);
  for (const q of QUADS) assert.ok(L.bushes.filter((b) => b.q === q).length >= 1 && L.bushes.filter((b) => b.q === q).length <= 2);
  for (const f of L.flowers) {
    const [x, y, z] = f.a, g = bedGroundY(x, z);
    assert.ok(soilDist(x, z, f.q) > 0.03, '흙 안');
    assert.ok(y < g - 0.01 && f.a[1] + f.u[1] * f.len > g + 0.1, '줄기 아래 끝은 흙 속 · 위는 흙 위');
    assert.ok(Math.acos(f.u[1]) < 0.12, '비스듬히 꽂히지 않음');
    assert.ok(f.leaves.length >= 1 && f.leaves.length <= 2);
    const c = bloomCenter(f);
    for (const b of L.bushes) assert.ok(Math.hypot(c[0] - b.x, c[2] - b.z) > b.r * 0.85, '송이가 덤불 속에 묻히지 않음');
  }
});

test('꽃: 같은 꽃 · 같은 색끼리 무리 · 덤불 쪽이 높고 테두리 쪽이 낮음 · 송이마다 조금씩 다름', () => {
  const key = (f) => `${f.kind}${f.color.map((v) => v.toFixed(1))}`;
  // 가장 가까운 이웃이 같은 무리인 꽃이 대부분 (한 송이씩 흩뿌리지 않음)
  let same = 0;
  for (const f of L.flowers) {
    let best = null, bd = Infinity;
    for (const o of L.flowers) { if (o === f) continue; const d = Math.hypot(o.a[0] - f.a[0], o.a[2] - f.a[2]); if (d < bd) { bd = d; best = o; } }
    if (best.kind === f.kind) same++;
  }
  assert.ok(same / L.flowers.length > 0.8, `같은 무리 이웃 ${(same / L.flowers.length).toFixed(2)}`);
  // 쓴 색 조합: 주황 튤립 · 빨강 · 노랑 코스모스 · 흰 데이지 · 흰 · 크림 히아신스 · 빨강 퐁퐁
  assert.deepEqual([...new Set(L.flowers.map((f) => f.kind))].sort(), ['cosmos', 'daisy', 'hyacinth', 'pompom', 'tulip']);
  assert.ok(new Set(L.flowers.map(key)).size >= 6);
  assert.equal(BED_COMBOS.length, 7);
  // 키: 테두리 가까운 꽃 < 안쪽(덤불 쪽) 꽃 (같은 종류끼리 평균)
  for (const kind of ['tulip', 'cosmos', 'pompom']) {
    const fl = L.flowers.filter((f) => f.kind === kind), edge = fl.filter((f) => soilDist(f.a[0], f.a[2], f.q) < 0.1), inner = fl.filter((f) => soilDist(f.a[0], f.a[2], f.q) > 0.22);
    if (edge.length < 3 || inner.length < 3) continue;
    const avg = (a) => a.reduce((s, f) => s + f.len, 0) / a.length;
    assert.ok(avg(edge) < avg(inner), `${kind} 테두리 ${avg(edge).toFixed(3)} < 안 ${avg(inner).toFixed(3)}`);
  }
  for (const k of ['len', 'k', 'ry']) assert.ok(new Set(L.flowers.map((f) => f[k].toFixed(5))).size > L.flowers.length * 0.8, `${k} 다양`);
  assert.deepEqual(flowerbedLayout(), L, '같은 씨앗이면 같은 배치');
  assert.ok(SOIL.rOut < B.rOut - B.curb, '흙은 경계석 · 잔디 테두리 안');
});

test('모양: 화분 · 돌 대신 화단 · 노점 꽃 모델 인스턴싱 · 구역 LOD · 바람 · 서울섬 가로등', () => {
  const market = readFileSync(new URL('../src/game/gyeongdongMarket.js', import.meta.url), 'utf8');
  const bed = readFileSync(new URL('../src/game/gyeongdongFlowerbed.js', import.meta.url), 'utf8');
  assert.doesNotMatch(market, /'pot'\], \[/, '분수 둘레 화분 없음');
  assert.match(market, /buildFountainFlowerbed\(ctx\)/);
  assert.match(bed, /wareGeometry\(kind\)[^\n]+wareGeometry\(kind, true\)/, '노점 꽃 모델 가까이 · 멀리');
  assert.match(bed, /new THREE\.InstancedMesh\(/);
  assert.match(bed, /lod\.addLevel\(hi, 0\); lod\.addLevel\(lo, NEAR\)/);
  assert.match(bed, /uSway/);
  assert.match(bed, /gardenLamps\.push\(\{[^\n]+kind: 'basic' \}\)/);
});
