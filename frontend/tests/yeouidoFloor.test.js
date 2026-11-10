import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { SeoulMap, YEOUIDO_WEST_STREAM_CUT } from '../src/game/seoulMap.js';
import { T, WK } from '../src/game/mapConst.js';
import { inYeouidoOutline, paintYeouidoFloor } from '../src/game/yeouidoFloor.js';

const m = new SeoulMap();
const at = (x, z) => m.i(...m.t(x, z));
const count = (mask) => mask.reduce((n, v) => n + v, 0);

test('여의도 섬 땅 전체가 보도블록 그림 칸 (국회의사당 남쪽 잔디밭 · 63빌딩 옆 · 서쪽 끝)', () => {
  assert.ok(m.plazaFloor, 'SeoulMap 이 plazaFloor 를 만든다');
  for (const [x, z, where] of [[-48.5, 70.5, '국회의사당 남쪽 잔디밭'], [-45.5, 75.5, '샛강 쪽 잔디'], [-33.5, 77.5, '63빌딩 남쪽'], [-60.5, 55.5, '서쪽 끝']]) {
    const k = at(x, z);
    assert.equal(m.tile[k], T.GRASS, `${where}: 칸은 잔디 그대로`);
    assert.equal(m.plazaFloor[k], 1, `${where}: 보도블록으로 그림`);
  }
  assert.ok(count(m.plazaFloor) > 300, '섬 땅 대부분');
});

test('샛강 건너 본토 · 한강 건너 · 다른 섬은 그대로 잔디 그림', () => {
  for (const [x, z, where] of [[-45, 88, '샛강 남쪽 본토'], [-70, 54, '양화대교 남단 본토'], [-40, 10, '한강 북쪽'], [-20, 62, '한강 가운데 섬'], [60, 105, '강남 도심']]) {
    assert.equal(m.plazaFloor[at(x, z)], 0, where);
  }
});

test('원래 포장 칸 · 물 · 다리는 표시하지 않음, 칸 종류는 바꾸지 않음', () => {
  for (let k = 0; k < m.plazaFloor.length; k++) {
    if (!m.plazaFloor[k]) continue;
    assert.notEqual(m.tile[k], T.PLAZA);
    assert.notEqual(m.tile[k], T.WATER);
    assert.notEqual(m.tile[k], T.BRIDGE);
  }
  const before = Uint8Array.from(m.tile);
  paintYeouidoFloor(m);
  assert.deepEqual(m.tile, before, '그림만 바꾸고 칸(집 짓기 · 나무 판정)은 그대로');
});

test('테두리 판정 · 시작점이 물이면 빈 지도', () => {
  assert.equal(inYeouidoOutline(-45, 66), true);
  assert.equal(inYeouidoOutline(-45, 90), false);
  assert.equal(count(paintYeouidoFloor(m, [-40, 30])), 0, '한강 위에서 시작하면 아무것도 칠하지 않음');
});

test('땅 그림 plaza 층 · 미니맵이 plazaFloor 를 씀', () => {
  const src = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  const kinds = readFileSync(new URL('../src/game/groundKinds.js', import.meta.url), 'utf8'); // 땅 그림 바닥 값 (world.buildGround → groundFields)
  assert.match(kinds, /plaza: field\(\(k\) => m\.tile\[k\] === T\.PLAZA \|\| !!m\.plazaFloor\?\.\[k\]\)/);
  assert.match(src, /m\.plazaFloor\?\.\[k\] && t !== T\.ROAD\) cc = col\[T\.PLAZA\]/);
});

test('샛강 서쪽 하구가 한강까지 열려 여의도 서쪽 끝이 본토와 땅으로 이어지지 않음', () => {
  for (const [x, z] of YEOUIDO_WEST_STREAM_CUT) {
    const k = at(x + 0.5, z + 0.5);
    assert.equal(m.tile[k], T.WATER, `[${x}, ${z}] 물`);
    assert.equal(m.wk[k], WK.STREAM, `[${x}, ${z}] 샛강`);
  }
  assert.equal(m.wk[at(-63.5, 52.5)], WK.HAN, '하구 바로 위는 한강');
  assert.equal(m.wk[at(-63.5, 57.5)], WK.STREAM, '하구 바로 아래는 원래 샛강');
  assert.equal(m.plazaFloor[at(-66.5, 53.5)], 0, '하구 서쪽 둑은 본토 (보도블록 아님)');
});

test('여의도 보도블록은 반포한강공원과 같은 밝은 회색 벽돌 · 선로 밑 녹지 띠 없음 · 꽃 · 화분 없음', () => {
  const world = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  const kinds = readFileSync(new URL('../src/game/groundKinds.js', import.meta.url), 'utf8'); // 픽셀 바닥 종류 판정 (빌드 때 구움)
  assert.match(kinds, /if \(kind === 'plaza' && m\.plazaFloor && inYeouidoOutline\(fx - HX, fz - HZ\)\) kind = 'brickGray';/);
  // 녹지 띠는 city · plaza 바닥에만 → 회색 벽돌로 바꾼 여의도엔 안 그림 (판정이 끝난 종류로 띠를 그림)
  assert.ok(world.indexOf('const kind = GROUND_KINDS[code - 1]') > 0);
  assert.ok(world.indexOf('const kind = GROUND_KINDS[code - 1]') < world.indexOf("if ((kind === 'city' || kind === 'plaza') && track.d[i] < 255)"));
  assert.match(world, /bareHanPark\(m, k\) \|\| m\.plazaFloor\?\.\[k\]\) continue; \/\/ 여의도 보도블록 위엔 꽃 없음/);
  const props = readFileSync(new URL('../src/game/props.js', import.meta.url), 'utf8');
  assert.match(props, /r\(\) < 0\.5 && !m\.plazaFloor\?\.\[m\.i\(tx \+ dir\[0\], tz \+ dir\[1\]\)\]\)/, '화분 난수는 그대로 쓰고 여의도만 뺌');
});
