import test from 'node:test';
import assert from 'node:assert/strict';
import { railHits, prepareRailSegments } from '../src/game/roadSource.js';

test('crossings retain road distance order and rail direction with distant edges present',()=>{
  const loop=[[0,-1],[0,1],[2,1],[2,-1],[100,100],[101,100]];
  const hits=railHits([[-2,0],[-1,0],[3,0]],loop);
  assert.deepEqual(hits.map(h=>({s:h.s,p:h.p,rail:h.rail,dir:h.dir})),[
    {s:2,p:[0,0],rail:[0,2],dir:[1,0]},
    {s:4,p:[2,0],rail:[0,-2],dir:[1,0]},
  ]);
});

test('touching rail endpoints are included while long gaps and parallel edges are excluded',()=>{
  const hits=railHits([[-1,0],[3,0]],[[0,0],[0,2],[2,2],[2,0]]);
  assert.deepEqual(hits.map(h=>h.p),[[0,0],[2,0]]);
  assert.deepEqual(railHits([[-1,0],[1,0]],[[0,-2],[0,2]]),[]);
  assert.deepEqual(railHits([[-1,0],[3,0]],[[0,1],[2,1]]),[]);
});

test('closed-loop final edge and shared road vertices preserve both crossing observations',()=>{
  const loop=[[0,0],[2,0],[2,2],[0,2]];
  const hits=railHits([[-1,1],[0,1],[1,1]],loop);
  assert.deepEqual(hits.map(h=>({s:h.s,p:h.p,rail:h.rail})),[
    {s:1,p:[0,1],rail:[0,-2]},
    {s:1,p:[0,1],rail:[0,-2]},
  ]);
});

test('prepared rail edges can be reused across roads without mixing their crossings',()=>{
  const loop=[[0,-1],[0,1],[2,1],[2,-1]],segments=prepareRailSegments(loop);
  const horizontal=[[-1,0],[3,0]],vertical=[[1,-2],[1,2]];
  assert.deepEqual(railHits(horizontal,loop,segments).map(h=>h.p),[[0,0],[2,0]]);
  assert.deepEqual(railHits(vertical,loop,segments).map(h=>h.p),[[1,-1],[1,1]]);
  assert.deepEqual(railHits(horizontal,loop,segments).map(h=>h.p),[[0,0],[2,0]]);
  assert.equal(segments.length,4);
});
