import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ARENA_SITE,ARENA_ENTRY,insideArenaFlowerClearance} from '../src/game/coopSiteLayout.js';

test('공사장 바닥·칸막이와 남쪽·서쪽 보행로에 겹치는 꽃은 제외한다',()=>{
  for(const [x,z] of [[0,0],[6.85,5.85],[-6.85,-5.85],[0,-6],[ARENA_ENTRY.x,ARENA_ENTRY.z],[-7.55,0],[-7.55,6.35],[-8.4,6.6]])
    assert.equal(insideArenaFlowerClearance(ARENA_SITE.x+x,ARENA_SITE.z+z),true,`${x},${z}`);
  for(const [x,z] of [[-10,0],[10,0],[0,-8],[0,9],[-20,20]])
    assert.equal(insideArenaFlowerClearance(ARENA_SITE.x+x,ARENA_SITE.z+z),false,`${x},${z}`);
});
test('실제 꽃 인스턴스와 점검용 위치 목록 모두 공사장을 제외하고 난수 인덱스는 유지한다',async()=>{
  const source=await readFile(new URL('../src/game/world.js',import.meta.url),'utf8');
  const flowers=source.slice(source.indexOf('buildFlowers() {'),source.indexOf('// ---------- 동물'));
  assert.match(flowers,/this\.flowerSpots = fpos\.filter\(\(\[x,z\]\)=>!insideArenaFlowerClearance\(x,z\)\)/);
  assert.match(flowers,/fpick\.push\(r\(\)\)/); // 꽃마다 자기 시도 난수에서 종류·색을 뽑음 (spotRng)
  assert.match(flowers,/pick = fpick/);
  assert.match(flowers,/fpos\.forEach\(\(p, i\) => \{\s*\/\/[^\n]+\n\s*if\(insideArenaFlowerClearance\(p\[0\],p\[1\]\)\)return;/);
  assert.match(flowers,/cells\.get\(key\)\.push\(i\)/);
});
