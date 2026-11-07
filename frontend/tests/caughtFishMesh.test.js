import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { CAUGHT_FISH_BODIES, CM, PERSON_HEIGHT, animateCaughtFish, buildCaughtFish, caughtFishLength, disposeCaughtFish } from '../src/game/caughtFishMesh.js';
import { FISH_SHAPES } from '../src/fishdex/fishSilhouette.js';
import { fishArt } from '../src/fishdex/fishArt.js';

const bodySize = (pivot) => {
  const body = pivot.getObjectByName('body');
  body.geometry.computeBoundingBox();
  return body.geometry.boundingBox.getSize(new THREE.Vector3()); // 몸 길이 1 기준 (x 길이 · y 높이 · z 두께)
};
const triangles = (pivot) => {
  let n = 0;
  pivot.traverse((o) => { if (o.geometry) n += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  return n;
};

// Value: protects=낚아 든 3D 물고기가 어종 체형 · 2D 그림 색 · 지느러미 · 눈을 갖추고 가볍게 유지됨; fails_when=체형이 모두 같거나 등 · 배 색이 2D 와 다르거나 지느러미 · 눈 하이라이트가 빠지거나 폴리곤이 커짐; why_new=3D 물고기 신규; seam=worldSeaFishing.showHeldFish 가 서버 어획(shape · color · grade · lengthCm)으로 부름; no_claim=실제 화면에서의 보기 좋음
test('every dex body shape builds a fish with fins, eyes with a glint and its own proportions', () => {
  assert.deepEqual([...CAUGHT_FISH_BODIES].sort(), [...FISH_SHAPES].sort(), '3D body types follow the 2D silhouette shapes');
  const CREATURE_PARTS = { shrimp: ['legs', 'antennae', 'tail'], crab: ['legs', 'claws'], squid: ['fins', 'tail'], octopus: ['tail'] };
  for (const shape of FISH_SHAPES) {
    const fish = buildCaughtFish({ shape, color: '#4a7aa8', lengthCm: 30 });
    const parts = CREATURE_PARTS[shape] ? ['body', 'eye', 'glint', ...CREATURE_PARTS[shape]] : ['body', 'tail', 'ventral', 'pectoral', 'eye', 'glint'];
    for (const name of parts) assert.ok(fish.getObjectByName(name), `${shape} has ${name}`);
    assert.ok(triangles(fish) < 10000, `${shape} stays low poly (${triangles(fish)})`);
    disposeCaughtFish(fish);
  }
  const eel = bodySize(buildCaughtFish({ shape: 'eel' }));
  const round = bodySize(buildCaughtFish({ shape: 'round' }));
  const flat = bodySize(buildCaughtFish({ shape: 'flat' }));
  assert.ok(round.y > eel.y * 2.5, 'a round fish is much taller than an eel');
  assert.ok(flat.y > flat.z * 4, 'a flat fish is tall and thin');
  assert.equal(buildCaughtFish({ shape: 'unknown' }).userData.shape, 'stream');
});

test('the back is darker and the belly lighter, with the same colors as the 2D art', () => {
  const fish = buildCaughtFish({ shape: 'stream', color: '#4a7aa8' });
  const geo = fish.getObjectByName('body').geometry;
  const pos = geo.attributes.position, col = geo.attributes.color;
  let top = 0, bottom = 0;
  for (let i = 0; i < pos.count; i++) { if (pos.getY(i) > pos.getY(top)) top = i; if (pos.getY(i) < pos.getY(bottom)) bottom = i; }
  const art = fishArt({ color: '#4a7aa8' });
  const at = (i) => new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHexString();
  assert.equal(`#${at(top)}`, art.back, 'the back uses the 2D back color');
  assert.equal(`#${at(bottom)}`, art.belly, 'the belly uses the 2D belly color');
});

test('only S and S+ fish sparkle, the fish flaps while held and everything is disposed', () => {
  assert.ok(buildCaughtFish({ grade: 'S' }).userData.sparkle);
  assert.ok(buildCaughtFish({ grade: 'S+' }).getObjectByName('sparkle'));
  assert.equal(buildCaughtFish({ grade: 'A' }).userData.sparkle, null);

  const fish = buildCaughtFish({ grade: 'S+', lengthCm: 60, shape: 'tuna' });
  assert.equal(fish.userData.length, caughtFishLength(60));
  animateCaughtFish(fish, 0.1);
  const a = fish.userData.tail.rotation.y;
  animateCaughtFish(fish, 0.3);
  assert.notEqual(fish.userData.tail.rotation.y, a, 'the tail flaps');

  const scene = new THREE.Scene();
  scene.add(fish);
  const disposed = new Set();
  fish.traverse((o) => { for (const item of [o.geometry, o.material]) item?.addEventListener('dispose', () => disposed.add(item)); });
  const owned = new Set();
  fish.traverse((o) => { if (o.geometry) owned.add(o.geometry); if (o.material) owned.add(o.material); });
  disposeCaughtFish(fish);
  assert.equal(fish.parent, null);
  assert.equal(disposed.size, owned.size, 'every geometry and material is disposed');
});

// Value: protects=물고기 크기가 사람 비율 (키 160cm 주민 기준: 작은 물고기는 손바닥, 큰 물고기는 사람 몸만큼); fails_when=작은 물고기가 사람만 하거나 큰 물고기가 사람보다 커짐; why_new=사람 비율 크기 신규; seam=주민 키 1.36(seoulMap PERSON 0.8 × 1.7); no_claim=화면 구도
test('fish size follows a 160cm resident: small fish palm-sized, big fish up to a person', () => {
  assert.ok(Math.abs(PERSON_HEIGHT - 1.7 * 0.8) < 1e-9, 'resident height = 1.7 x PERSON');
  assert.ok(Math.abs(caughtFishLength(5) - 17 * CM) < 1e-9, 'a tiny fish is still palm-sized');
  assert.ok(Math.abs(caughtFishLength(40) - 40 * CM) < 1e-9, 'a 40cm fish is 40cm next to a 160cm person');
  assert.ok(Math.abs(caughtFishLength(250) - PERSON_HEIGHT) < 1e-9, 'the biggest fish is as long as a person is tall');
});

// Value: protects=몸통 면이 바깥을 봐서 눈알이 몸에 붙어 보이고 반대편 눈이 비치지 않음; fails_when=몸통 삼각형 감는 순서가 뒤집혀 안쪽 면이 그려짐(눈이 떠 보임); why_new=섬 방식으로 다시 만든 몸통; seam=buildCaughtFish 의 body; no_claim=보기 좋음
test('the body faces outward so the eyes sit on it', () => {
  for (const shape of CAUGHT_FISH_BODIES) {
    const geo = buildCaughtFish({ shape }).getObjectByName('body').geometry;
    const pos = geo.attributes.position, idx = geo.index, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    // 몸 축 높이 (새우 배처럼 휘는 몸은 마디마다 가운데가 다르다): x 구간마다 정점 y 평균
    const bins = new Map(), bin = (x) => Math.round(x * 40);
    for (let i = 0; i < pos.count; i++) { const k = bin(pos.getX(i)), e = bins.get(k) || [0, 0]; e[0] += pos.getY(i); e[1]++; bins.set(k, e); }
    const axisY = (x) => { const e = bins.get(bin(x)); return e ? e[0] / e[1] : 0; };
    let out = 0, total = 0;
    for (let i = 0; i < idx.count; i += 3) {
      a.fromBufferAttribute(pos, idx.getX(i)); b.fromBufferAttribute(pos, idx.getX(i + 1)); c.fromBufferAttribute(pos, idx.getX(i + 2));
      const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a));
      if (n.lengthSq() < 1e-14) continue;
      const mid = a.clone().add(b).add(c).divideScalar(3);
      total++; if (n.y * (mid.y - axisY(mid.x)) + n.z * mid.z > 0) out++;
    }
    assert.ok(out / total > 0.9, `${shape} body triangles face outward (${out}/${total})`);
  }
});

// Value: protects=서버 어종마다 3D 생김새가 따로 있음 (새 어종이 체형 기본값으로 조용히 빠지지 않음); fails_when=fish-catalog 에 어종을 더하고 caughtFishSpecies.js 에 안 넣음 · 눈이 2개가 아님; why_new=어종별 생김새 표; seam=buildCaughtFish(speciesCode); no_claim=보기 좋음
test('every catalog species has its own 3D look with exactly two eyes', async () => {
  const { readFileSync } = await import('node:fs');
  const { FISH_SPECIES } = await import('../src/game/caughtFishSpecies.js');
  const catalog = JSON.parse(readFileSync(new URL('../../backend/src/main/resources/fishing/fish-catalog.v2.json', import.meta.url), 'utf8'));
  for (const s of catalog.species) {
    assert.ok(s.code in FISH_SPECIES, `${s.code} has a 3D look`);
    const fish = buildCaughtFish({ ...s, speciesCode: s.code, lengthCm: s.cm[1] });
    let eyes = 0;
    fish.traverse((o) => { if (o.name === 'eye') eyes++; });
    assert.equal(eyes, 2, `${s.code} has two eyes`);
    disposeCaughtFish(fish);
  }
  assert.deepEqual(Object.keys(FISH_SPECIES).filter((k) => !catalog.species.some((s) => s.code === k)), [], 'no stale species');
});

// Value: protects=새우 · 게 · 오징어 · 문어가 물고기 몸이 아니라 제 생김새(다리 · 집게 · 더듬이 · 팔 · 지느러미)로 3D 가 만들어지고, 매달린 채 다리 · 팔이 꼼지락거리며 2D 도감 그림과 같은 카메라 규칙으로 찍힘; fails_when=갑각류 · 두족류가 stream 물고기로 빠짐 · 다리 · 팔이 없음 · 눈이 2개가 아님 · 움직임이 멈춤 · 앞모습 카메라가 정면 납작 시점으로 돌아감; why_new=수산생물 200종; seam=buildCaughtFish(shape) · animateCaughtFish · fishArtCamera; no_claim=보기 좋음
test('crustaceans and cephalopods build their own 3D bodies that wiggle and match the dex camera', async () => {
  const { fishArtCamera, frontDirection, sideDirection } = await import('../src/fishdex/fishArtCamera.js');
  const size = (shape) => { const g = buildCaughtFish({ shape, color: '#c8783a' }).userData.inner; g.rotation.set(0, 0, 0); g.position.set(0, 0, 0); g.scale.setScalar(1); g.updateMatrixWorld(true); return new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()); };
  for (const shape of ['shrimp', 'crab', 'squid', 'octopus']) {
    const f = buildCaughtFish({ shape, color: '#c8783a', lengthCm: 20, grade: 'S' });
    assert.equal(f.userData.shape, shape, `${shape} is not drawn as a fish`);
    assert.equal(f.userData.creature, true);
    let eyes = 0; f.traverse((o) => { if (o.name === 'eye') eyes++; });
    assert.equal(eyes, 2, `${shape} has two eyes`);
    assert.ok(f.userData.sparkle, 'rare creatures sparkle too');
    const moving = [f.userData.tail, ...(f.userData.wiggle || []).map((w) => w.obj)].filter(Boolean);
    assert.ok(moving.length >= 1, `${shape} has moving limbs`);
    animateCaughtFish(f, 0.2);
    const before = moving.map((o) => o.rotation.toArray().join());
    animateCaughtFish(f, 0.55);
    assert.ok(moving.some((o, i) => o.rotation.toArray().join() !== before[i]), `${shape} limbs move`);
    const box = new THREE.Box3().setFromObject(f.userData.inner);
    for (const view of ['side', 'front']) {
      const { camera, width, height } = fishArtCamera(shape, view, box);
      assert.ok(width > 0 && height > 0 && camera.isCamera, `${shape} ${view} camera`);
    }
    disposeCaughtFish(f);
  }
  // 게는 옆보다 넓다 · 문어 팔은 몸보다 길다
  const crab = size('crab');
  assert.ok(crab.z > crab.y * 2.5, 'a crab is wide and flat');
  assert.ok(size('octopus').x > 0.9, 'octopus arms trail behind the mantle');
  // 앞모습은 정면(머리 축)이 아니라 옆 · 위가 보이게 비스듬히
  for (const shape of ['stream', 'shrimp', 'crab', 'squid', 'octopus']) {
    const d = frontDirection(shape);
    assert.ok(Math.abs(d.x) < 0.95 && (Math.abs(d.z) > 0.25 || d.y > 0.5), `${shape} front view shows the body side`);
  }
  assert.equal(sideDirection('stream').z, 1, 'fish side view looks straight at the flank like the 2D art');
});
