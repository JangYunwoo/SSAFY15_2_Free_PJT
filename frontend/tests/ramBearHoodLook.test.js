import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync, existsSync } from 'node:fs';

// 캐릭터 얼굴 캔버스 흉내 (node 에는 DOM 이 없음)
const ctx2d = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ addColorStop() {}, width: 1 })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ style: {}, width: 0, height: 0, getContext: () => ctx2d }) };
const { Avatar, defaultLook, HAT_FIT, PNG_SIZE, ANIMAL_HOOD, RAM_HORN } = await import('../src/game/character.js');
const { CUSTOM_ITEMS, wearPatch } = await import('../src/data/customization.js');

const look = (patch) => ({ ...defaultLook(), gender: 'f', hairStyle: 'short', hair: '#e8cf86', ...patch });
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20), b[25]]; };
const hsl = (m) => m.material.color?.getHSL?.({ h: 0, s: 0, l: 0 });
const boxOf = (av, pred) => { av.root.updateMatrixWorld(true); const b = new THREE.Box3(); for (const m of av.meshes) if (pred(m)) b.expandByObject(m); return b; };
const HOODS = { hood_ram_white: ['화이트 양 뿔 모자', 'ramhood', 'hat-white-ram-hood'], hood_bear_brown: ['브라운 곰 모자', 'bearfurhood', 'hat-brown-bear-hood'] };

test('양 뿔 모자 · 곰 모자: 모자 부위 · 900냥 · 개별 판매 (세트 · 희귀도 없음) · 그림 PNG 1024×1024 RGBA · 머리카락은 후드 껍질 속으로', () => {
  for (const [id, [name, style, png]] of Object.entries(HOODS)) {
    const it = CUSTOM_ITEMS[id];
    assert.deepEqual([it?.slot, it?.kind, it?.name, it?.style, it?.price, it?.png], ['hat', 'hat', name, style, 900, png], id);
    assert.ok(!it.reward && !('rarity' in it) && !('set' in it) && !it.gender, id);
    const file = new URL(`../public/textures/${png}.png`, import.meta.url);
    assert.ok(existsSync(file), png);
    assert.deepEqual(pngSize(file), [PNG_SIZE, PNG_SIZE, 6], png);
    assert.deepEqual(wearPatch('hat', id), { hat: id });
    assert.ok(HAT_FIT[style] && ANIMAL_HOOD[style], style);
    const hair = (hat) => new Avatar(look({ hairStyle: 'bob', hat })).meshes.find((m) => m.userData.hairPaint).geometry;
    assert.notEqual(hair(id), hair('none'), `${id}: 머리카락 누름`);
  }
  assert.deepEqual(CUSTOM_ITEMS.hood_ram_white.colors.slice(0, 4), ['#f6f2e6', '#f2ecd0', '#dcd2b0', '#c8864a'], '양털 · 테두리 · 뿔 색 (요청 색)');
  assert.deepEqual(CUSTOM_ITEMS.hood_bear_brown.colors.slice(0, 3), ['#8a4a2a', '#5a2c14', '#e8c890'], '털 · 테두리 안쪽 음영 · 귀 안쪽');
});

test('얼굴만 뚫린 털 후드: 얼굴보다 넓고 높게 · 턱 아래까지 감쌈 · 구멍은 볼까지 보이게 얼굴 폭에 맞춤 · 앞은 얼굴 깊이로 납작 (빈 공간 없음) · 사람 · 동물 모두', () => {
  for (const key of ['ramhood', 'bearfurhood']) {
    const S = ANIMAL_HOOD[key];
    assert.ok(S.hole.rx >= 4.9, key + ': 구멍 가로 반지름이 얼굴 반폭 (4.6) + 테두리보다 넓음 → 볼이 보임');
    assert.ok(S.rf < S.r[2] - 1.5 && S.rf >= 4.2, key + ': 앞은 얼굴 깊이 (4.4) 에 맞춰 납작 → 얼굴과 테두리 사이 빈 공간 없음');
  }
  for (const id of Object.keys(HOODS)) {
    for (const type of ['human', 'cat']) {
      const hat = new Avatar(look({ type, hat: id })).meshes.filter((m) => m.userData.part === 'hat');
      assert.ok(hat.filter((m) => m.geometry.type === 'TubeGeometry').length >= 2, `${id} ${type}: 얼굴 테두리`);
    }
    const av = new Avatar(look({ hat: id })), hat = boxOf(av, (m) => m.userData.part === 'hat'), face = boxOf(av, (m) => m === av.face);
    assert.ok(hat.min.x < face.min.x && hat.max.x > face.max.x && hat.max.y > face.max.y, `${id}: 얼굴보다 넓고 높게`);
    assert.ok(hat.min.y < face.min.y, `${id}: 턱 아래까지 감쌈`);
  }
});

test('양 뿔 모자: 양옆 말린 갈색 뿔 둘 (머리 바깥 · 위쪽에서 아래로 말림 · 마디 홈 결) · 뿔 아래 처진 양 귀 (안쪽 분홍) · 테두리 양털 뭉치', () => {
  const av = new Avatar(look({ hat: 'hood_ram_white' })), hat = av.meshes.filter((m) => m.userData.part === 'hat');
  const horns = hat.filter((m) => m.geometry.parameters === undefined && m.geometry.type === 'BufferGeometry' && m.material.map);
  assert.equal(horns.length, 2, '뿔 2개 (마디 홈 결 재질)');
  const shell = boxOf(av, (m) => m.userData.part === 'hat' && m.geometry.attributes.uv && m.geometry.index && m.geometry.attributes.position.count > 6000);
  for (const h of horns) {
    const b = new THREE.Box3().setFromObject(h), cx = (b.min.x + b.max.x) / 2;
    assert.ok(cx > shell.max.x - 0.6 || cx < shell.min.x + 0.6, '머리 양옆');
    assert.ok(b.max.x > shell.max.x || b.min.x < shell.min.x, '머리 밖으로 튀어나옴');
  }
  // 귀 안쪽 분홍: 붉은 빛 (색상이 빨강 쪽 · 채도) 이 도는 작은 구 · 안쪽 + 그늘 = 귀마다 2개
  const pink = hat.filter((m) => m.geometry.type === 'SphereGeometry' && (() => { const c = hsl(m); return (c.h < 0.06 || c.h > 0.94) && c.s > 0.25 && c.l > 0.6; })());
  assert.equal(pink.length, 2, '귀 안쪽 밝은 분홍 2개');
  const face = boxOf(av, (m) => m === av.face);
  for (const p of pink) { const b = new THREE.Box3().setFromObject(p); assert.ok(b.max.y < face.max.y && (b.min.x > face.max.x || b.max.x < face.min.x), '귀는 뿔 아래 · 볼 옆'); }
  assert.ok(hat.filter((m) => m.geometry.type === 'SphereGeometry').length >= 40, '테두리 양털 뭉치');
});

test('곰 모자: 정수리 양옆 동그란 곰 귀 (안쪽 베이지) · 얼굴 테 안쪽 짙은 음영 · 흰 점 없음', () => {
  const av = new Avatar(look({ hat: 'hood_bear_brown' })), hat = av.meshes.filter((m) => m.userData.part === 'hat'), face = boxOf(av, (m) => m === av.face);
  // 귀: 털색 구 둘 + 털보다 밝은 귀 안쪽 (안쪽 + 그늘) · 모두 얼굴보다 위
  const furL = hsl(hat[0]).l, inner = hat.filter((m) => m.geometry.type === 'SphereGeometry' && hsl(m).l > furL + 0.15);
  assert.equal(inner.length, 4, '귀 안쪽 베이지 (귀 2개 · 안쪽 + 그늘)');
  for (const m of inner) assert.ok(new THREE.Box3().setFromObject(m).min.y > face.max.y, '귀는 얼굴보다 위 (정수리 옆)');
  const rims = hat.filter((m) => m.geometry.type === 'TubeGeometry').map((m) => hsl(m).l);
  assert.ok(rims.length === 2 && Math.min(...rims) < Math.max(...rims) - 0.08, '테두리 안쪽 짙은 음영');
  const painters = readFileSync(new URL('../scripts/garment-png/painters.js', import.meta.url), 'utf8');
  assert.match(painters, /file: 'hat-brown-bear-hood', paint: animalHood, opts: \{ key: 'bearfurhood'[^}]*\} \}/);
  assert.doesNotMatch(painters.slice(painters.indexOf('function animalHood'), painters.indexOf('// ---------- ⑪')), /흰 점|dot/, '흰 점 그리지 않음');
  assert.ok(!CUSTOM_ITEMS.hood_bear_brown.colors.includes('#fbf6ee'));
  assert.match(painters, /file: 'hat-white-ram-hood', paint: animalHood, opts: \{ key: 'ramhood'/);
});

test('양갈래는 양 뿔 · 곰 모자 속으로 · 모자 없을 때는 그대로', () => {
  const strands = (hat) => { const av = new Avatar(look({ hairStyle: 'twintail', hat })); return av.meshes.filter((m) => m.userData.part !== 'hat' && (() => { for (let o = m.parent; o; o = o.parent) if (o === av.joints.head) return true; return false; })()).length; };
  const bare = strands('none');
  assert.ok(strands('hood_ram_white') < bare && strands('hood_bear_brown') < bare);
});

test('양 뿔: 처음 정면 모양 그대로 C 자로 말린 뿔 (튀어나온 원판 없음) · 옆모습 구멍은 소용돌이 안쪽 막으로 메움 · 앞머리는 얼굴 구멍 안에서 누르지 않음', () => {
  const { start, end, r0, r1 } = RAM_HORN;
  assert.ok(end - start > 300 && end - start < 360 && r1 < r0 / 3, '한 바퀴 가까이 말리며 안쪽으로 작아지는 C 자 소용돌이');
  const av = new Avatar(look({ hat: 'hood_ram_white' })), hat = av.meshes.filter((m) => m.userData.part === 'hat');
  const horns = hat.filter((m) => m.geometry.type === 'BufferGeometry' && m.material.map && m.geometry.attributes.position.count < 6000);
  assert.equal(horns.length, 2);
  assert.ok(!hat.some((m) => m.geometry.type === 'SphereGeometry' && m.scale.y > 2.5 * m.scale.x), '가운데 메움 원판 없음');
  const g = horns[0].geometry, p = g.attributes.position, ring = 17, rings = p.count / ring, v = new THREE.Vector3(), c = new THREE.Vector3();
  const radiusAt = (i) => { c.set(0, 0, 0); for (let k = 0; k < ring - 1; k++) c.add(v.fromBufferAttribute(p, i * ring + k)); c.divideScalar(ring - 1); return v.fromBufferAttribute(p, i * ring).distanceTo(c); };
  const base = radiusAt(Math.floor(rings * 0.05));
  assert.ok(base > radiusAt(Math.floor(rings * 0.85)) * 1.5 && base > 0.3, '밑동은 굵고 끝으로 가늘어짐');
  const webs = hat.filter((m) => m.material.side === THREE.DoubleSide && !m.material.map && m.geometry.type === 'BufferGeometry');
  assert.equal(webs.length, 2, '뿔마다 소용돌이 안쪽 막 (양면)');
  const wi = webs[0].geometry.index.array, wn = webs[0].geometry.attributes.position.count;
  assert.ok(wi.length / 3 >= wn - 1, '막이 끝 → 밑동 사이 쐐기까지 한 바퀴 다 메움 (옆에서 털이 비치는 틈 없음)');
  // 앞머리: 납작한 앞쪽이어도 얼굴 구멍 안은 누르지 않음 (구멍 위 · 옆은 누름)
  const fit = HAT_FIT.ramhood;
  assert.ok(fit.r(0, 0) > ANIMAL_HOOD.ramhood.rf, '얼굴 구멍 안 (정면) 은 앞쪽 반지름보다 넓게 → 앞머리 그대로');
  assert.ok(fit.r(6.5, 0) < ANIMAL_HOOD.ramhood.rf, '구멍 위 정수리 앞은 껍질 안으로 누름');
  for (const key of ['ramhood', 'bearfurhood']) { // 앞머리 높이: 구멍 테두리까지 누르지 않음 → 앞머리가 옆까지 일자로 꽉 참
    const x = 3.5, dz = 4.3, d = Math.hypot(x, dz);
    assert.ok(HAT_FIT[key].r(1.5, Math.atan2(x, dz)) - 0.15 > d, key + ': 구멍 가장자리 앞머리 그대로');
    assert.ok(HAT_FIT[key].r(-0.8, Math.atan2(4.2, 3.6)) - 0.15 > Math.hypot(4.2, 3.6), key + ': 버블 양갈래 뱅처럼 눈썹까지 내려오는 일자 앞머리도 옆 끝까지 그대로 (옆 공백 없음)');
    assert.ok(HAT_FIT[key].r(1.5, Math.atan2(7, dz)) - 0.15 < Math.hypot(7, dz), key + ': 구멍 밖 옆머리는 껍질 안으로 누름');
    assert.ok(HAT_FIT[key].r(-2, Math.atan2(4.4, 3.6)) < 3, key + ': 앞머리 아래 얼굴 옆으로 내려오는 옆머리는 머리 속으로 (앞머리만 일자로 보임)');
    assert.ok(HAT_FIT[key].r(-2, 0) > 5.5, key + ': 얼굴 가운데는 열림');
  }
});

test('양 뿔 · 양 귀는 후드에 붙어 있음 (떠 있지 않음): 뿔 · 귀 상자가 후드 껍질 상자와 맞닿음 · 귀 뿌리는 껍질 옆면 안', () => {
  const av = new Avatar(look({ hat: 'hood_ram_white' })), hat = av.meshes.filter((m) => m.userData.part === 'hat');
  av.root.updateMatrixWorld(true);
  const shellMesh = hat.find((m) => m.geometry.type === 'BufferGeometry' && m.geometry.attributes.position.count > 6000 && m.material.side !== THREE.BackSide);
  const shell = new THREE.Box3().setFromObject(shellMesh), touch = (b) => b.intersectsBox(shell);
  const horns = hat.filter((m) => m.geometry.type === 'BufferGeometry' && m.material.map && m.geometry.attributes.position.count < 6000);
  for (const hm of horns) {
    const b = new THREE.Box3().setFromObject(hm);
    assert.ok(touch(b), '뿔이 껍질에 닿음');
    const inner = b.min.x > 0 ? b.min.x : -b.max.x, edge = b.min.x > 0 ? shell.max.x : -shell.min.x;
    assert.ok(inner < edge, '정면에서 뿔 안쪽 끝이 머리 윤곽 안으로 겹침 (떠 보이지 않음)');
  }
  const ears = hat.filter((m) => m.parent !== av.hatRoot && m.parent?.parent === av.hatRoot && m.geometry.type === 'SphereGeometry');
  assert.ok(ears.length >= 6, '귀 2개 (양털 · 분홍 안쪽 · 그늘)');
  for (const g of new Set(ears.map((m) => m.parent))) {
    const root = g.getWorldPosition(new THREE.Vector3());
    assert.ok(shell.containsPoint(root), '귀 뿌리는 껍질 상자 안');
    assert.ok(Math.abs(root.x) > (shell.max.x - shell.min.x) * 0.3, '귀는 얼굴 테두리가 아니라 후드 옆면에서 나옴');
  }
});
