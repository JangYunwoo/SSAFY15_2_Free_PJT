import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { SnowField } from '../src/game/snowField.js';

const center = new THREE.Vector3(0, 2, 0);
const makeField = (options = {}) => new SnowField(new THREE.Scene(), {
  texture: new THREE.Texture(), ...options,
});
const horizontalPositions = (field) => {
  const positions = new Set();
  for (let i = 0; i < field.visibleCount; i++) {
    const offset = i * 3;
    positions.add(`${field.positions[offset]},${field.positions[offset + 2]}`);
  }
  return positions;
};

test('맵 좌표와 낙하 높이가 서로 묶여 줄무늬를 만들지 않는다', () => {
  const field = makeField();
  const flakes = field.tile(0, 0, 2).flakes;
  const count = flakes.length / 6;
  const correlation = (a, b) => {
    let sumA = 0, sumB = 0, sumAA = 0, sumBB = 0, sumAB = 0;
    for (let i = 0; i < count; i++) {
      const x = flakes[i * 6 + a], y = flakes[i * 6 + b];
      sumA += x; sumB += y; sumAA += x * x; sumBB += y * y; sumAB += x * y;
    }
    return (count * sumAB - sumA * sumB) /
      Math.sqrt((count * sumAA - sumA ** 2) * (count * sumBB - sumB ** 2));
  };
  assert.ok(Math.abs(correlation(0, 2)) < 0.15);
  assert.ok(Math.abs(correlation(1, 2)) < 0.15);
  field.dispose();
});

test('눈의 낙하 높이는 카메라가 아니라 해당 지면 높이를 기준으로 한다', () => {
  const field = makeField({ groundY: (x) => x >= 0 ? 5 : 0 });
  field.setEnabled(true);
  field.update(0, new THREE.Vector3(0, 30, 0));
  let positive = 0, negative = 0;
  for (let i = 0; i < field.visibleCount; i++) {
    const offset = i * 3;
    const x = field.positions[offset], y = field.positions[offset + 1];
    if (x >= 0) { assert.ok(y >= 4.95 && y < 16.95); positive++; }
    else { assert.ok(y >= -0.05 && y < 11.95); negative++; }
  }
  assert.ok(positive > 0 && negative > 0);
  field.dispose();
});

test('맵 구역에 고정된 눈을 한 Points 객체로 그리고 80m 밖은 제외한다', () => {
  const scene = new THREE.Scene();
  const field = new SnowField(scene, { texture: new THREE.Texture() });
  assert.equal(scene.children.length, 1);
  assert.equal(field.points.isPoints, true);
  assert.equal(field.points.visible, false);
  field.setEnabled(true);
  field.update(0, center);
  assert.ok(field.visibleCount > field.count * 0.9 && field.visibleCount < field.count * 1.1);
  assert.equal(field.geometry.drawRange.count, field.visibleCount);
  for (let i = 0; i < field.visibleCount; i++) {
    const offset = i * 3;
    assert.ok(Math.hypot(field.positions[offset], field.positions[offset + 2]) <= 80.001);
  }
  const firstX = field.positions[0];
  const firstZ = field.positions[2];
  const firstY = field.positions[1];
  field.update(0.1, center);
  assert.equal(field.positions[0], firstX);
  assert.equal(field.positions[2], firstZ);
  assert.ok(field.positions[1] < firstY);
  field.setEnabled(false);
  const stopped = field.positions.slice();
  field.update(1, center);
  assert.deepEqual(field.positions, stopped);
  field.dispose();
  assert.equal(scene.children.length, 0);
});

test('눈에 다가가도 공통으로 보이는 눈송이의 맵 좌표가 바뀌지 않는다', () => {
  const field = makeField();
  field.setEnabled(true);
  field.update(0, center);
  const before = horizontalPositions(field);
  const tracked = [];
  for (let i = 0; i < field.visibleCount; i++) {
    const offset = i * 3;
    const x = field.positions[offset], z = field.positions[offset + 2];
    if (x > 20 && x < 40 && Math.abs(z) < 15) tracked.push(`${x},${z}`);
  }
  assert.ok(tracked.length > 10);
  field.update(0, new THREE.Vector3(20, 2, 0));
  const after = horizontalPositions(field);
  assert.ok([...before].filter((position) => after.has(position)).length > 1000);
  for (const position of tracked) assert.ok(after.has(position));
  field.dispose();
});

test('눈송이 목표는 2000개로 고정되고 날씨 전환은 투명도만 바꾼다', () => {
  const field = makeField();
  assert.equal(field.count, 2000);
  field.setEnabled(true);
  field.update(0, center);
  assert.ok(field.visibleCount > 1800 && field.visibleCount < 2200);
  const fullCount = field.visibleCount;
  const fullAlpha = field.colors[3];
  field.setIntensity(0.5);
  field.update(0, center);
  assert.equal(field.visibleCount, fullCount);
  assert.equal(field.colors[3], fullAlpha * 0.5);
  assert.equal(field.count, 2000);
  field.setIntensity(2);
  assert.equal(field.intensity, 1);
  field.setIntensity(-1);
  assert.equal(field.intensity, 0);
  field.dispose();
});
