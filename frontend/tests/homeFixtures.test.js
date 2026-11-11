// 집 붙박이: 옷장 · 기본 나무 계단 · 계단 구멍 난간 · 집 기본 벽은 걸레받이(초록 띠) 없음
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('집 기본 벽: 걸레받이 없음 (무늬 벽지 띠 · 가게 대표색 띠는 그대로)', () => {
  const src = read('../src/game/interior.js');
  assert.match(src, /this\.baseboard = this\.decor\.wallpaper\?\.baseboard \? decorMat\(null, \{ color: this\.decor\.wallpaper\.baseboard \}\) : kind === 'home' \? null : this\.info\.accent;/);
  assert.match(src, /if \(accent\) \{ \/\/ 걸레받이/);
  assert.match(src, /if \(this\.baseboard\) box\(hx \* 2 \+ 0\.6, 0\.25, 0\.32, this\.baseboard/);
  assert.match(read('../src/game/interiorEntrance.js'), /if \(accent\) for \(const \[a, b\] of hasDoor/);
});

test('집 문 앞 초록 발판 없음 (나가기 지점은 그대로 · 가게는 발판)', () => {
  const src = read('../src/game/interior.js');
  assert.match(src, /this\.exitMat = null;\s*if \(this\.kind !== 'home'\) \{/);
  assert.match(src, /this\.spots\.push\(\{ kind: 'exit', x: 0, z: this\.halfZ - 0\.2/);
  assert.match(read('../src/game/residenceInterior.js'), /if \(this\.exitMat\) this\.exitMat\.visible = false;/);
});

test('옷장 · 계단 · 난간은 homeFixtures 로 (걷기 막는 칸 · E 지점은 그대로)', () => {
  const src = read('../src/game/interior.js');
  assert.match(src, /homeCloset\(S, cx, cz\);/);
  assert.match(src, /this\.rect\(cx - 0\.75, cx \+ 0\.75, -this\.halfZ, cz \+ 0\.4\);/);
  assert.match(src, /woodStairs\(S, st, \{ steps, wallH: WALL_H, rail \}\);/);
  assert.match(src, /railing\(S, cx \+ st\.x0 \+ 1\.0, st\.z1, cx \+ st\.x1, st\.z1, \{ rail \}\);/, '앞 난간 왼쪽 1m 는 내려가는 입구');
  const fx = read('../src/game/homeFixtures.js');
  assert.match(fx, /export function homeCloset/);
  assert.match(fx, /new THREE\.ExtrudeGeometry\(tri/, '열린 쪽 삼각 옆판');
  assert.match(fx, /H \+ 0\.25/, '위 상자는 천장(3.4) 아래');
});
