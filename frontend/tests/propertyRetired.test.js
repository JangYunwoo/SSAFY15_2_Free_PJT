import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PROPERTY_LOTS } from '../src/data/propertyLots.js';
import { buildPropertyBuildings } from '../src/game/propertyBuildings.js';

// V20261026041813: 차고 · 정비소는 판매 중지 → 건물은 풍경으로 남고 문 앞 "매물 상세 보기" · 지도 핀은 없음
test('retired garages and workshops keep their buildings but lose the for-sale prompt and map pin', () => {
  const retired = PROPERTY_LOTS.filter((l) => l.retired).map((l) => l.parcelCode).sort();
  assert.deepEqual(retired, [], '북악 팔각정 뒤 차고 101 · 102호 · 정비소 202호 · 잠실~천호 정비소 201호는 지도에서 지움');
  assert.ok(PROPERTY_LOTS.filter((l) => l.retired).every((l) => ['SMALL_GARAGE', 'WORKSHOP'].includes(l.propertyClass)));
  // 간판 글씨 캔버스(signTexture)만 흉내 — 그리기 결과는 이 테스트와 상관없음
  const ctx = new Proxy({}, { get: (t, k) => (k === 'measureText' ? () => ({ width: 10 }) : typeof k === 'string' && k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
  const previous = globalThis.document;
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  try {
  const world = { scene: new THREE.Scene(), interactables: [], signSpots: [], landmarkPins: [], addCollider() {}, groundY: () => 0 };
  buildPropertyBuildings(world);
  assert.deepEqual(world.interactables.map((it) => it.parcelCode), [], '하늘아파트를 없애서 분양 중인 섬 위 매물 건물은 없음');
  assert.deepEqual(world.landmarkPins.map((p) => p.id), []);
  assert.equal(world.scene.children.filter((c) => c.name?.startsWith('property-')).length, PROPERTY_LOTS.length, '건물은 모두 남음');
  } finally { globalThis.document = previous; }
});
