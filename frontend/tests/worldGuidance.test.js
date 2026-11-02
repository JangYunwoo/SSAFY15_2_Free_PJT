import test from 'node:test';
import assert from 'node:assert/strict';
import { nearestLand, landChecker } from '../src/game/guideLand.js';
import { boatLegFor, boardMessage, boatGuideHud, compassWord } from '../src/game/boatGuide.js';
import { BUYER_ARROWS, BUYER_SPOT, arrowYaw } from '../src/game/marketBuyerGuide.js';
import { MarketNavigation, MARKET_NAVIGATION } from '../src/game/marketNavigation.js';
import { clearSegment } from '../src/game/navigation.js';
import { NpcWalker } from '../src/game/npcWalker.js';

// x < 0 은 땅, 0 ≤ x < 20 은 강 (z 가 -1~1 이면 다리), x ≥ 20 은 건너편 땅
const WATER = 0, BRIDGE = 6, GRASS = 1;
const tileAt = (x, z) => (x < 0 || x >= 20 ? GRASS : Math.abs(z) <= 1 ? BRIDGE : WATER);
const world = { map: { tileAt }, canWalk: (x, z) => tileAt(x, z) !== WATER };
const isLand = landChecker(world, { WATER, BRIDGE });

test('guide NPC snaps from water or a bridge to the nearest land', () => {
  assert.deepEqual(nearestLand(isLand, -3, 4), { x: -3, z: 4, snapped: false });
  const fromBridge = nearestLand(isLand, 4, 0);
  assert.ok(fromBridge.snapped && isLand(fromBridge.x, fromBridge.z));
  assert.ok(fromBridge.x < 0 && fromBridge.x > -0.6, '다리 시작 쪽 물가');
  const fromRiver = nearestLand(isLand, 17, 6);
  assert.ok(fromRiver.x >= 20 && fromRiver.x < 20.6, '더 가까운 건너편 물가');
  assert.equal(nearestLand(isLand, 10, 0, { maxRadius: 5 }), null, '반경 안에 땅이 없으면 옮기지 않음');
  assert.equal(nearestLand(isLand, NaN, 0), null);
});

test('story follow stops at the shore instead of walking onto the bridge', () => {
  const target = { x: 10, z: 0 };
  const w = new NpcWalker({ home: { x: -5, z: 0 }, speed: 3, canWalk: world.canWalk, route: () => null,
    placeSpot: () => null, whereIs: (id) => (id === 'me' ? target : null) });
  const snap = (p) => nearestLand(isLand, p.x, p.z);
  assert.equal(w.summon('me', { x: 14, z: 1.5 }, { snap }), true);
  assert.ok(isLand(w.x, w.z), '물 위로 불러도 땅에 나타남');
  w.x = -5; w.z = 0;
  w.keepFollowing('me', { snap });
  for (let t = 0; t < 10; t += 0.1) w.update(0.1);
  assert.ok(isLand(w.x, w.z) && w.x > -0.7, `물가까지 와서 기다림 (${w.x.toFixed(2)})`);
});

const piers = [
  { id: 'ichon', name: '이촌', x: 0, z: 0, boatAt: [0, 2] },
  { id: 'farm', name: '농장섬', x: 200, z: 10, boatAt: [200, 8] },
  { id: 'gangwon', name: '강원 아일랜드', x: 0, z: 300, boatAt: [0, 298] },
];

test('boat guidance continues to the destination pier and then the final target', () => {
  // 농장섬 안내: 선착장까지 걷는 안내 뒤 정해 둔 섬 선착장 + 섬 안 목적지
  const farmer = { x: 205, z: 25, name: '농부' };
  assert.deepEqual(boatLegFor({ piers, from: piers[0], hint: 'farm', final: farmer }), { pier: piers[1], final: farmer });
  // 일반: 물 건너 목적지로 걷는 중 배를 타면 목적지에 가장 가까운 선착장
  const leg = boatLegFor({ piers, from: piers[0], place: { x: 0, z: 320, name: '카지노' } });
  assert.equal(leg.pier.id, 'gangwon'); assert.equal(leg.final.name, '카지노');
  // 탄 선착장 근처 목적지는 배 안내 없음
  assert.equal(boatLegFor({ piers, from: piers[0], place: { x: 5, z: 5 } }), null);
  assert.equal(boatLegFor({ piers, from: piers[0] }), null);
  assert.equal(boardMessage(piers[0], piers[1]), '동쪽 농장섬 선착장으로 가세요. 도착하면 E로 내려요.');
  assert.equal(compassWord({ x: 0, z: 0 }, { x: 0, z: -10 }), '북');
  const hud = boatGuideHud({ x: 0, z: 8 }, piers[1], 0, 10);
  assert.equal(hud.mode, 'boat'); assert.equal(hud.steps, 200); assert.equal(hud.angle, 90); assert.equal(hud.arrived, false);
  assert.equal(boatGuideHud({ x: 199, z: 8 }, piers[1], 0, 10).arrived, true);
});

test('fish buyer floor arrows run on walkable market floor from the entrance to the buyer', () => {
  const nav = new MarketNavigation(), walk = (x, z) => nav.canWalk(x, z, 0);
  const points = [{ x: MARKET_NAVIGATION.spawn[0], z: MARKET_NAVIGATION.spawn[2] }, ...BUYER_ARROWS, BUYER_SPOT];
  for (const p of points) assert.ok(walk(p.x, p.z), `걸을 수 있는 바닥 (${p.x}, ${p.z})`);
  for (let i = 1; i < points.length; i++) assert.ok(clearSegment(walk, points[i - 1], points[i]), `막히지 않은 통로 ${i}`);
  for (let i = 0; i < BUYER_ARROWS.length; i++) {
    assert.ok(Math.abs(Math.abs(arrowYaw(BUYER_ARROWS, i)) - Math.PI) < 0.01, '화살표는 모두 입구에서 정면(-z)을 가리킴');
    assert.equal(BUYER_ARROWS[i].x, MARKET_NAVIGATION.spawn[0], '입구와 같은 줄 (꺾이지 않음)');
  }
});
