import test from 'node:test';
import assert from 'node:assert/strict';
import { GYEONGBOK_LAP_CHECKPOINTS, gyeongbokLapIndex, insideGyeongbokLapCheckpoint } from '../src/game/gyeongbokLap.js';

test('Gyeongbok lap follows the clockwise south-west-north-east-south route', () => {
  assert.deepEqual(GYEONGBOK_LAP_CHECKPOINTS.map((checkpoint) => checkpoint.code), [
    'GYEONGBOK_LAP_START', 'GYEONGBOK_LAP_WEST', 'GYEONGBOK_LAP_NORTH',
    'GYEONGBOK_LAP_EAST', 'GYEONGBOK_LAP_FINISH',
  ]);
  assert.equal(gyeongbokLapIndex([]), 0);
  assert.equal(gyeongbokLapIndex([{ stepCode: 'GYEONGBOK_LAP_START' }]), 1);
  assert.equal(gyeongbokLapIndex(GYEONGBOK_LAP_CHECKPOINTS.map(({ code }) => code)), -1);
});

test('Gyeongbok checkpoint uses its configured radius', () => {
  const west = GYEONGBOK_LAP_CHECKPOINTS[1];
  assert.equal(insideGyeongbokLapCheckpoint(west, west.x, west.z), true);
  assert.equal(insideGyeongbokLapCheckpoint(west, west.x + west.radius + 0.01, west.z), false);
});
