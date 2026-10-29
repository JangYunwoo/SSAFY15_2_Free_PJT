import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// 나무 · 덤불 · 꽃 · 가로등 구역은 finishTrees(engine 이 World 를 만든 뒤 부름)에서 생긴다.
// 생성자 안 cullTreeCells 만 있으면 이 구역들이 frustumCulled=false 로 남아 화면 · 그림자 상자 밖까지 매 프레임 그림 (끊김)
// World 는 vite 전용 import(roads.json)라 node 에서 못 불러서 코드로 확인
test('finishTrees 가 만든 나무 구역도 카메라 컬링을 켬', () => {
  const src = readFileSync(new URL('../src/game/world.js', import.meta.url), 'utf8');
  const finish = src.slice(src.indexOf('finishTrees() {'), src.indexOf('addMarker(x, y, z) {'));
  const cull = finish.indexOf('this.cullTreeCells()');
  assert.ok(cull > 0, 'finishTrees 에서 cullTreeCells 를 불러야 함');
  for (const build of ['buildTrees(this', 'buildProps(this)', 'this.buildFlowers()', 'this.buildLampMap()']) {
    assert.ok(finish.indexOf(build) >= 0 && finish.indexOf(build) < cull, `${build} 뒤에 cullTreeCells`);
  }
  // 두 번 불러도 같은 구역을 chunks 에 또 넣지 않음 (bendChunks 가 매 프레임 도는 목록)
  const body = src.slice(src.indexOf('  cullTreeCells() {'), src.indexOf('  splitBigMeshes() {'));
  assert.match(body, /if \(!im\.isInstancedMesh \|\| im\.userData\.sphere\) continue;/);
});
