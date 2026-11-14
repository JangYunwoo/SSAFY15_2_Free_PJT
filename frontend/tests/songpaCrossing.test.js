import test from'node:test';
import assert from'node:assert/strict';
import{SeoulMap,T}from'../src/game/seoulMap.js';
import{footBridges}from'../src/game/footBridges.js';
import{groundMasks,walkableSurface}from'../src/game/terrainSurface.js';
import{RESIDENCES,residenceBounds}from'../src/data/residences.js';
import{isDrivableTile}from'../src/game/roadPlan.js';
import{alignSongpaResidentialRoads}from'../src/game/songpaRoads.js';
import R from'../src/data/roads.json'with{type:'json'};

test('Songpa crossing joins both banks and is continuously walkable without becoming a car road',()=>{
 const map=new SeoulMap(),{land,stream}=groundMasks(map),foot=footBridges(map);
 const f=foot.strips.find(s=>s.ax>110&&s.ax<120&&s.az>119&&s.az<122);assert(f);
 for(let d=0;d<=f.len;d+=.1)assert(walkableSurface(map,land,stream,f.ax+f.ux*d,f.az+f.uz*d));
 for(const d of[0,f.len])assert.notEqual(map.tileAt(f.ax+f.ux*d,f.az+f.uz*d),T.WATER);
 for(const k of f.tiles){assert.equal(map.footOnly[k],1);assert.equal(map.roadClass[k],0);}
});

test('road between the apartment and officetel is straight, drivable and clear of both building lots',()=>{
 const map=new SeoulMap(),r=R.roads.find(r=>r.from==='130.3,120'&&r.to==='130.3,108');assert(r);
 assert.deepEqual(r.points,[[130.3,120],[130.3,108]]);
 for(let z=108;z<=120;z+=.1){
  const k=map.i(...map.t(130.3,z));assert(isDrivableTile(map,map.transport,k),`blocked at ${z}`);
  for(const b of RESIDENCES){const q=residenceBounds(b);if(z>=q.z0&&z<=q.z1)assert(130.3+r.halfWidth<q.x0||130.3-r.halfWidth>q.x1);}
 }
});

test('alignment changes only the connected pair and incomplete inputs stay untouched',()=>{
 const lane={name:'실제 하위 도로',points:[[129.5,120],[129.5,116.5],[130.5,115.5],[132.208,108.528]]};
 const north={name:'석촌호수로',points:[[132.208,108.528],[130.3,108],[130.4,104.5]]};
 for(const roads of[[],[structuredClone(lane)],[structuredClone(north)]]){const before=structuredClone(roads);alignSongpaResidentialRoads(roads);assert.deepEqual(roads,before);}
 const unrelated={name:'다른 길',points:[[0,0],[1,1]]},before=structuredClone(unrelated);
 alignSongpaResidentialRoads([lane,north,unrelated]);
 assert.deepEqual(unrelated,before);assert.deepEqual(lane.points,[[130.3,120],[130.3,108]]);assert.deepEqual(north.points,[[130.3,108],[130.4,104.5]]);
});
