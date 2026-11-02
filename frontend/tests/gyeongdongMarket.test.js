import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { GYEONGDONG_MARKET_PLAN } from '../src/game/gyeongdongMarketPlan.js';

const P = GYEONGDONG_MARKET_PLAN;
const SCALE = 1.5, CENTER = [59, -30]; // 부지 가운데 (landmarkSites dx · dz 를 반영한 섬 좌표)

test('농부의마켓은 16×16 정사각형 광장 (곧게 편 율곡로 북쪽) · 서쪽 목문 입구', () => {
  const sites = readFileSync(new URL('../src/data/landmarkSites.js', import.meta.url), 'utf8');
  assert.match(sites, /gyeongdong: \{[^\n]+size: \[8, 8\][^\n]+door: \[-4, 0\][^\n]+dx: 2\.5, dz: -10/);
  assert.ok(Math.abs(P.half * SCALE - 8) < 0.01, '한 변 16');
  assert.deepEqual(P.bounds, { x0: -P.half, x1: P.half, z0: -P.half, z1: P.half });
  assert.ok(P.entrance.x < -P.half + 0.5, '입구는 서쪽 면');
});

test('여섯 노점(약재 노점 뺌)은 품목 · 차양이 모두 다르고 북 · 동 · 남 세 면 테두리에서 안쪽을 봄', () => {
  const stalls = P.stalls;
  assert.equal(stalls.length, 6);
  assert.equal(new Set(stalls.map((s) => s.id)).size, 6);
  assert.equal(new Set(stalls.map((s) => s.name)).size, 6);
  assert.equal(new Set(stalls.map((s) => s.awning.join('/'))).size, 6);
  const edge = P.half - 1.5, face = (s) => (s.z < -edge ? 'N' : s.z > edge ? 'S' : s.x > edge ? 'E' : 'W');
  assert.deepEqual([...new Set(stalls.map(face))].sort(), ['E', 'N', 'S']);
  for (const s of stalls) {
    // 앞(+z 를 rot 만큼 돌린 쪽)이 광장 가운데를 봄
    const fx = Math.sin(s.rot), fz = Math.cos(s.rot);
    assert.ok(fx * -s.x + fz * -s.z > 0, `${s.id} 앞이 가운데`);
  }
});

test('가운데는 분수 · 분수와 노점 · 먹거리 · 자판기 사이는 한 바퀴 돌 만큼 비움', () => {
  const clear = P.clearRing;
  assert.ok(clear - P.fountain.r >= 1.8, '분수 둘레 화단 + 통로 폭 (모델 단위 · 16×16 광장)');
  const things = [...P.stalls.map((s) => [s.x, s.z, 1.15]), ...P.food.tables.map(([x, z]) => [x, z, 0.75 + 0.72]), ...P.vending.map(([x, z]) => [x, z, 0.4]), [...P.trash, 0.3]];
  for (const [x, z, r] of things) assert.ok(Math.hypot(x, z) - r >= clear, `${x},${z}`);
  const market = readFileSync(new URL('../src/game/gyeongdongMarket.js', import.meta.url), 'utf8');
  assert.doesNotMatch(market, /addPottery|addJar|옹기/, '옹기 · 장독 진열 없음');
  assert.match(market, /benchSpot\(l\.x \+ Math\.cos\(a\)/, '분수 가장자리 앉기');
});

test('채소 상인은 기존 농장 판매창에 연결되고 야간 전구는 가로등 상태를 따른다', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const world = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  const market = readFileSync(new URL('../src/game/gyeongdongMarket.js', import.meta.url), 'utf8');
  assert.match(engine, /nearest\.kind === 'marketFarmShop'.+openShopPanel\('farmshop'\)/);
  assert.match(world, /marketBulbMats.+LAMP_DIM.+LAMP_LIT/);
  assert.match(market, /new THREE\.InstancedMesh\([^\n]+bulbMat/);
  assert.match(market, /flagSets = colors\.map\([^\n]+InstancedMesh/);
  assert.equal(P.features.tables, P.food.tables.length);
  assert.equal(P.features.tableSeats, P.food.tables.length * 3);
  assert.match(market, /benchSpot\(.+\[0\], \{ label: '의자에 앉기', table: \[l\.x \+ x \* s, l\.z \+ z \* s\] \}\)/);
});

test('과일 퀘스트 상인 DB 좌표는 청과 노점 앞과 일치하고 과일은 분수 꽃 화단 바깥 산책로에', () => {
  const guide = readFileSync(new URL('../../backend/src/main/resources/db/migration/V20261029200408__move_gyeongdong_market_square.sql', import.meta.url), 'utf8');
  const [lx, lz] = P.fruitSeller;
  const m = guide.match(/\{"x":([\d.-]+),"y":0,"z":([\d.-]+)\}/);
  assert.ok(m);
  assert.ok(Math.abs(Number(m[1]) - (CENTER[0] + lx * SCALE)) < 1e-6 && Math.abs(Number(m[2]) - (CENTER[1] + lz * SCALE)) < 1e-6);
  const fruit = P.stalls.find((s) => s.id === 'fruit');
  assert.ok(Math.hypot(lx - fruit.x, lz - fruit.z) < 2.6, '보리는 청과 노점 바로 앞');
  const spots = readFileSync(new URL('../../backend/src/main/resources/db/migration/V20261029200408__move_gyeongdong_market_square.sql', import.meta.url), 'utf8');
  const pts = [...spots.matchAll(/\('FRUIT_\d+',([\d.-]+),([\d.-]+)\)/g)].map((x) => [Number(x[1]), Number(x[2])]);
  assert.equal(pts.length, 10);
  for (const [x, z] of pts) {
    const r = Math.hypot(x - CENTER[0], z - CENTER[1]) / SCALE;
    assert.ok(r > P.flowerbed.rOut + 0.3 && r < P.clearRing, `${x},${z} 분수 꽃 화단 바깥 산책로`);
  }
});
