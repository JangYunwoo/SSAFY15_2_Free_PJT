import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GYEONGBOK_LAP_CHECKPOINTS, GYEONGBOK_LAP_GUIDE_WAIT, gyeongbokLapGuideCorners, gyeongbokLapIndex, insideGyeongbokLapCheckpoint, gyeongbokLapPath } from '../src/game/gyeongbokLap.js';

// 궁궐 담장(섬 좌표 x −10 ~ 12, z −46 ~ −24) · 남쪽 큰길(z ≈ −21) · 광화문광장(z > −20)
const WALL = { x0: -10.3, x1: 12.3, z0: -46.3, z1: -23.7 };
const insidePalace = ({ x, z }) => x > WALL.x0 && x < WALL.x1 && z > WALL.z0 && z < WALL.z1;

test('Gyeongbok lap is six checkpoints clockwise around the palace walls: gate-left, west, NW, NE, east, gate-right', () => {
  assert.deepEqual(GYEONGBOK_LAP_CHECKPOINTS.map((checkpoint) => checkpoint.code), [
    'GYEONGBOK_LAP_GATE_WEST', 'GYEONGBOK_LAP_WEST_WALL', 'GYEONGBOK_LAP_NORTHWEST',
    'GYEONGBOK_LAP_NORTHEAST', 'GYEONGBOK_LAP_EAST_WALL', 'GYEONGBOK_LAP_GATE_EAST',
  ]);
  const [gateWest, west, northWest, northEast, east, gateEast] = GYEONGBOK_LAP_CHECKPOINTS;
  // 남 → 서 → 북 → 동 → 남 (위에서 보면 시계방향)
  assert.ok(gateWest.x < 1 && gateEast.x > 1, 'front gate left and right');
  assert.ok(west.x < WALL.x0 && northWest.x < WALL.x0 && northWest.z < WALL.z0);
  assert.ok(northEast.x > WALL.x1 && northEast.z < WALL.z0 && east.x > WALL.x1);
  assert.ok(west.z < gateWest.z && northWest.z < west.z && east.z > northEast.z && gateEast.z > east.z);
  assert.equal(gyeongbokLapIndex([]), 0);
  assert.equal(gyeongbokLapIndex([{ stepCode: 'GYEONGBOK_LAP_GATE_WEST' }]), 1);
  assert.equal(gyeongbokLapIndex(GYEONGBOK_LAP_CHECKPOINTS.map(({ code }) => code)), -1);
});

test('the loop hugs the outside of the walls and never reaches the plaza or the road', () => {
  for (const checkpoint of GYEONGBOK_LAP_CHECKPOINTS) {
    const points = [checkpoint, ...gyeongbokLapGuideCorners(checkpoint)];
    for (const p of points) {
      assert.ok(!insidePalace(p), `${checkpoint.code} inside the palace`);
      assert.ok(p.z < -22, `${checkpoint.code} on the road or plaza at z ${p.z}`);
      const gap = Math.max(WALL.x0 - p.x, p.x - WALL.x1, WALL.z0 - p.z, p.z - WALL.z1);
      assert.ok(gap <= 2.5, `${checkpoint.code} ${gap.toFixed(1)} away from the wall`);
    }
    // 담에 붙은 원이 담 안까지 들어가지 않을 만큼 작다
    assert.ok(checkpoint.radius >= 2 && checkpoint.radius <= 3);
  }
  assert.ok(!insidePalace(GYEONGBOK_LAP_GUIDE_WAIT) && GYEONGBOK_LAP_GUIDE_WAIT.z < -22);
});

test('Gyeongbok checkpoint uses its configured radius', () => {
  const west = GYEONGBOK_LAP_CHECKPOINTS[1];
  assert.equal(insideGyeongbokLapCheckpoint(west, west.x, west.z), true);
  assert.equal(insideGyeongbokLapCheckpoint(west, west.x + west.radius + 0.01, west.z), false);
});

test('each visible guide draws only the current clockwise outside leg, turning at the wall corners', () => {
  assert.deepEqual(gyeongbokLapGuideCorners(GYEONGBOK_LAP_CHECKPOINTS[1]), [
    { x: -12.3, z: -22.6 }, { x: -12.3, z: -35 },
  ]);
  assert.deepEqual(gyeongbokLapGuideCorners(GYEONGBOK_LAP_CHECKPOINTS[5]), [
    { x: 14.3, z: -22.6 }, { x: 6.5, z: -22.6 },
  ]);
});

test('guide joins each leg at the actual route endpoint and rejects incomplete paths', () => {
  const checkpoint = GYEONGBOK_LAP_CHECKPOINTS[1], start = { x: -4.5, z: -22.6 };
  const calls = [];
  const route = (from, target) => {
    calls.push({ from, target });
    return [from, calls.length === 1 ? { x: -11.5, z: -22.6 } : target];
  };
  const path = gyeongbokLapPath(start, checkpoint, (p) => p, route);
  assert.deepEqual(calls[1].from, path[1]);
  assert.deepEqual(path.at(-1), { x: checkpoint.x, z: checkpoint.z });
  assert.equal(gyeongbokLapPath(start, checkpoint, () => null, route), null);
  assert.equal(gyeongbokLapPath(start, checkpoint, (p) => p, () => null), null);
  assert.equal(gyeongbokLapPath(start, checkpoint, (p) => p, (a) => [a, { x: -10, z: -24 }]), null);
});

test('다른 안내가 끝나면 같은 경복궁 체크포인트의 안내를 복구한다', () => {
  const source = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const condition = source.match(/if \((!mainStoryTour\.sending && \(mainStoryTour\.checkpoint !== checkpointIndex[^\n]+)\) \{/)[1];
  const shouldDraw = new Function('mainStoryTour', 'checkpointIndex', 'navigationDotsOwner', 'walkGuide', 'carNav', 'boatGuide', 'now', `return ${condition}`);
  const tour = { checkpoint: 2, sending: false };
  const guide = (owner, walk = null, car = null, boat = null) => shouldDraw(tour, 2, owner, { current: walk }, { current: car }, boat, 10000);
  assert.equal(guide(null), true);
  assert.equal(guide('navigation', {}), false);
  assert.equal(guide('main-story-gyeongbok-lap'), false);
  assert.equal(guide(null, null, {}, null), false);
  assert.equal(guide(null, null, null, {}), false);
});
