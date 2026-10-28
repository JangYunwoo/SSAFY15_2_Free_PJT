import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { GYEONGDONG_MARKET_PLAN } from '../src/game/gyeongdongMarketPlan.js';

test('경동시장 확장 부지와 서쪽 입구를 고정한다', () => {
  const sites = readFileSync(new URL('../src/data/landmarkSites.js', import.meta.url), 'utf8');
  assert.match(sites, /gyeongdong: \{[^\n]+size: \[11\.5, 4\][^\n]+door: \[-4, 0\][^\n]+dx: 6, dz: 2/);
  assert.deepEqual(GYEONGDONG_MARKET_PLAN.bounds, { x0: -7.5, x1: 7.5, z0: -2.55, z1: 2.55 });
});

test('일곱 노점은 품목과 차양이 모두 다르고 중앙 통로를 비운다', () => {
  const stalls = GYEONGDONG_MARKET_PLAN.stalls;
  assert.equal(stalls.length, 7);
  assert.equal(new Set(stalls.map((stall) => stall.id)).size, 7);
  assert.equal(new Set(stalls.map((stall) => stall.name)).size, 7);
  assert.equal(new Set(stalls.map((stall) => stall.awning.join('/'))).size, 7);
  assert.ok(stalls.every((stall) => Math.abs(stall.z) > GYEONGDONG_MARKET_PLAN.clearAisleHalfWidth));
  assert.deepEqual(stalls.filter((stall) => stall.side < 0).length, 4);
  assert.deepEqual(stalls.filter((stall) => stall.side > 0).length, 3);
});

test('채소 상인은 기존 농장 판매창에 연결되고 야간 전구는 가로등 상태를 따른다', () => {
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const world = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  const market = readFileSync(new URL('../src/game/gyeongdongMarket.js', import.meta.url), 'utf8');
  assert.match(engine, /nearest\.kind === 'marketFarmShop'.+openShopPanel\('farmshop'\)/);
  assert.match(world, /marketBulbMats.+LAMP_DIM.+LAMP_LIT/);
  assert.match(market, /new THREE\.InstancedMesh\([^\n]+bulbMat/);
  assert.match(market, /flagSets = colors\.map\([^\n]+InstancedMesh/);
  assert.equal(GYEONGDONG_MARKET_PLAN.features.stringBulbs, 30);
  assert.equal(GYEONGDONG_MARKET_PLAN.features.tables, 3);
  assert.equal(GYEONGDONG_MARKET_PLAN.features.tableSeats, 9);
  assert.match(market, /benchSpot\(.+\[0\]\)/);
});

test('과일 퀘스트 상인 DB 좌표는 청과 노점 앞과 일치한다', () => {
  const migration = readFileSync(new URL('../../backend/src/main/resources/db/migration/V20261028041721__move_fruit_guide_to_market_stall.sql', import.meta.url), 'utf8');
  const [lx, lz] = GYEONGDONG_MARKET_PLAN.fruitSeller;
  const expected = [62.5 + lx * 1.5, -18 + lz * 1.5];
  const match = migration.match(/\{"x":([\d.-]+),"y":0,"z":([\d.-]+)\}/);
  assert.ok(match);
  assert.deepEqual([Number(match[1]), Number(match[2])], expected);
});
