import assert from 'node:assert/strict';
import test from 'node:test';
import { stallWares, WARE_STALLS } from '../src/game/gyeongdongWares.js';
import { checkStall } from '../src/game/wareChecks.js';
import { WARE_SIZE as Z } from '../src/game/gyeongdongWareSizes.js';
import { WARE_TYPES, wareGeometry } from '../src/game/gyeongdongWareModels.js';
import { GYEONGDONG_MARKET_PLAN as P } from '../src/game/gyeongdongMarketPlan.js';

const clone = (w) => ({ ...w, items: structuredClone(w.items) });

test('농부의마켓 진열품: 모든 노점에 뜬 물건 · 파고든 물건 · 끈 없이 매달린 물건 · 그릇 밖 물건이 없음', () => {
  assert.deepEqual(WARE_STALLS.sort(), P.stalls.map((s) => s.id).sort(), '노점마다 진열 목록');
  for (const id of WARE_STALLS) assert.deepEqual(checkStall(stallWares(id)), [], id);
});

test('검사는 일부러 만든 문제를 찾아냄 (뜸 · 파고듦 · 매달림 · 줄기 · 그릇 밖)', () => {
  const fruit = clone(stallWares('fruit'));
  const top = fruit.items.filter((it) => it.type === 'apple' && it.on.length && fruit.items.find((o) => o.id === it.on[0])?.type === 'crate')[0];
  top.shape.c[1] += 0.02; // 상자 바닥에서 2 cm 띄움
  assert.ok(checkStall(fruit).some((p) => p.kind === 'float' && p.id === top.id), '뜬 사과');

  const veg = clone(stallWares('vegetable'));
  const [a, b] = veg.items.filter((it) => it.type === 'cabbage');
  a.shape.c[0] = b.shape.c[0] - 0.05; a.shape.c[2] = b.shape.c[2]; // 배추 둘을 겹침
  assert.ok(checkStall(veg).some((p) => p.kind === 'penetrate' && [p.id, p.with].includes(a.id)), '겹친 배추');

  const dry = clone(stallWares('dry'));
  const fish = dry.items.find((it) => it.type === 'pollack');
  fish.hang = { by: 'none' }; // 끈 없이
  assert.ok(checkStall(dry).some((p) => p.kind === 'hang' && p.id === fish.id), '끈 없는 북어');
  const rope = dry.items.find((it) => it.type === 'rope');
  rope.shape.a[1] += 0.05; rope.shape.b[1] += 0.05; // 막대에서 떨어진 끈
  assert.ok(checkStall(dry).some((p) => p.kind === 'hang' && p.id === rope.id), '막대에 안 걸린 끈');

  const flower = clone(stallWares('flower'));
  const stem = flower.items.find((it) => it.type === 'stem');
  stem.stem.a = [stem.stem.a[0] + 0.3, stem.stem.a[1], stem.stem.a[2]]; // 줄기 끝을 그릇 밖으로
  assert.ok(checkStall(flower).some((p) => p.kind === 'stem' && p.id === stem.id), '그릇 밖 줄기');

  const cake = clone(stallWares('ricecake'));
  const kk = cake.items.find((it) => it.type === 'kkul' && cake.items.find((o) => o.id === it.in)?.type === 'tray');
  kk.shape.c[0] += 0.5; // 쟁반 밖으로
  assert.ok(checkStall(cake).some((p) => p.kind === 'outside' && p.id === kk.id), '쟁반 밖 꿀떡');
});

test('진열 규칙: 쌓은 과일은 아래 홈에 · 큰 바구니가 아래 · 매달린 것은 모두 끈 · 고리 · 노점마다 가격표', () => {
  for (const id of WARE_STALLS) {
    const { items } = stallWares(id), by = new Map(items.map((it) => [it.id, it]));
    assert.ok(items.some((it) => it.type === 'card'), `${id} 가격표`);
    for (const it of items) {
      if (it.hang && !it.hang.bar) assert.ok(['rope', 'hook'].includes(by.get(it.hang.by)?.type), `${it.id} 끈 · 고리`);
      // 공 모양 물건을 공 위에 쌓으면 받침 공들 사이 (홈) 에 · 받침보다 크지 않게
      const sups = it.on?.map((s) => by.get(s)).filter((s) => s?.shape?.t === 'sphere') ?? [];
      if (it.shape?.t === 'sphere' && sups.length) {
        assert.ok(sups.length >= 2, `${it.id} 홈에 얹힘 (받침 ${sups.length})`);
        assert.ok(sups.every((s) => s.shape.r >= it.shape.r - 0.004), `${it.id} 작은 것이 위`);
      }
      if (it.type === 'basket' && it.in) assert.ok(it.shape.r < by.get(it.in).shape.r, `${it.id} 작은 바구니가 위`);
    }
  }
});

test('모델은 검사 몸통 안에 들어감 (그린 것과 검사한 것이 같은 크기)', () => {
  const near = (v, lim, what) => assert.ok(v <= lim + 1e-6, `${what}: ${v.toFixed(4)} > ${lim.toFixed(4)}`);
  const ball = { ...Object.fromEntries(Object.entries(Z.fruit).map(([k, v]) => [k, v.r])), ...Object.fromEntries(Object.entries(Z.bloom).map(([k, v]) => [k, v.r])), pumpkin: Z.pumpkin.r, kkul: Z.kkul.r };
  for (const type of WARE_TYPES) {
    const g = wareGeometry(type), p = g.attributes.position;
    const axisY = type === 'onion' ? Z.onion.r : 0; // 눕힌 것(대파 · 가래떡)의 축 높이
    let max = 0, rad = 0, ymin = Infinity, ymax = -Infinity, xmax = 0, zmax = 0, axis = 0;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      max = Math.max(max, Math.hypot(x, y, z)); axis = Math.max(axis, Math.hypot(y - axisY, z)); rad = Math.max(rad, Math.hypot(x, z)); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); xmax = Math.max(xmax, Math.abs(x)); zmax = Math.max(zmax, Math.abs(z));
    }
    if (ball[type]) near(max, ball[type] * (Z.fruit[type] ? 1.06 : 1.02), `${type} 공 반지름`); // 과일은 꼭지 · 잎 조금
    if (['gim', 'squid', 'injeolmi', 'mujigae', 'spoonset'].includes(type)) { const s = Z[type]; near(xmax, (s.w) / 2, `${type} 폭`); near(zmax, (s.d ?? s.w) / 2, `${type} 깊이`); near(ymax, s.h, `${type} 높이`); assert.ok(ymin > -1e-3, `${type} 바닥`); }
    if (['cabbage', 'mat'].includes(type)) { near(rad, Z[type].r + 0.001, `${type} 반지름`); near(ymax, Z[type].h + 0.006, `${type} 높이`); }
    if (type === 'radish') near(rad, Z.radish.r + 0.001, 'radish 몸통 · 잎 반지름');
    if (['onion', 'garae'].includes(type)) { near(axis - 0.001, Z[type].r, `${type} 굵기`); near(xmax, Z[type].len / 2, `${type} 길이`); }
    if (type === 'pepper') { near(Math.max(Math.abs(ymin), ymax, zmax), Z.pepper.r + 0.0005, 'pepper 굵기'); near(xmax, Z.pepper.len / 2, 'pepper 길이'); }
    if (['pollack', 'broom', 'ladle'].includes(type)) { near(Math.max(xmax, zmax), Z[type].r, `${type} 굵기`); near(-ymin, Z[type].len, `${type} 길이`); }
  }
});

test('약재 노점은 없고 북쪽 세 노점은 고른 간격 · 전구줄 기둥이 노점 사이', () => {
  assert.ok(!P.stalls.some((s) => s.id === 'herb'));
  const north = P.stalls.filter((s) => s.z < -P.half + 1.5).map((s) => s.x).sort((a, b) => a - b);
  assert.deepEqual(north, [-3.05, 0, 3.05]);
  for (const [x, z] of P.poles) for (const s of P.stalls) {
    const along = Math.abs(Math.cos(s.rot)) > 0.5, hw = along ? 1.2 : 0.46, hd = along ? 0.46 : 1.2;
    assert.ok(Math.abs(x - s.x) > hw || Math.abs(z - s.z) > hd, `기둥 ${x},${z} 이 ${s.id} 노점과 겹침`);
  }
  assert.equal(P.features.stringBulbs, P.poles.length * 6);
});
