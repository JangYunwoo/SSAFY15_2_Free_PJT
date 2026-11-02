import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMix,
  exactShapeCombinationCount,
  maxAdditionalRooms,
  occupancyCombinationCount,
  occupancyCombinations,
  parseMix,
  smallLargeMatrix,
} from '../../tools/perf/battle-capacity-model.mjs';

test('battle capacity model parses and combines canonical team shapes', () => {
  assert.deepEqual(parseMix('1v1=2,4v4=1,1v1=3'), { '1v1': 5, '4v4': 1 });
});

test('battle capacity model rejects invalid or noncanonical mixes', () => {
  assert.throws(() => parseMix('4v1=1'), /unsupported canonical shape/);
  assert.throws(() => parseMix('1v1=17'), /invalid room count/);
  assert.deepEqual(
    { status: evaluateMix(parseMix('1v1=10,4v4=7')).status, reason: evaluateMix(parseMix('1v1=10,4v4=7')).reason },
    { status: 'WAIT', reason: 'ROOM_LIMIT' },
  );
});

test('battle capacity model keeps proven six 4v4 rooms and waits on seven', () => {
  assert.equal(evaluateMix(parseMix('4v4=6')).status, 'ALLOW');
  const seven = evaluateMix(parseMix('4v4=7'));
  assert.deepEqual({ status: seven.status, reason: seven.reason }, { status: 'WAIT', reason: 'SAFE_BUDGET' });
});

test('battle capacity model stops new rooms while host is busy or draining', () => {
  assert.equal(evaluateMix(parseMix('1v1=1'), { systemCpuPct: 79.9 }).status, 'ALLOW');
  assert.deepEqual(
    { status: evaluateMix(parseMix('1v1=1'), { systemCpuPct: 80 }).status, reason: evaluateMix(parseMix('1v1=1'), { systemCpuPct: 80 }).reason },
    { status: 'WAIT', reason: 'HOST_BUSY' },
  );
  assert.equal(evaluateMix({}, { draining: true }).reason, 'HOST_BUSY');
});

test('battle capacity model answers small-room plus large-room capacity', () => {
  const mix = parseMix('1v1=10');
  assert.equal(maxAdditionalRooms(mix, '1v7'), 4);
  assert.equal(evaluateMix(parseMix('1v1=10,1v7=4')).status, 'ALLOW');
  assert.equal(evaluateMix(parseMix('1v1=10,1v7=5')).status, 'WAIT');
  const matrix = smallLargeMatrix('1v1', '1v7');
  assert.deepEqual(matrix[10], { smallRooms: 10, largeRooms: 4 });
  assert.deepEqual(matrix[16], { smallRooms: 16, largeRooms: 0 });
});

test('battle capacity model reports and enumerates exhaustive search spaces', () => {
  assert.equal(exactShapeCombinationCount(), 601080390);
  assert.equal(occupancyCombinationCount(), 245157);
  assert.equal(Array.from(occupancyCombinations()).length, 245157);
});
