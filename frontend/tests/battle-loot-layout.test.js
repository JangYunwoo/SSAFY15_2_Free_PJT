import test from 'node:test';
import assert from 'node:assert/strict';
import {createFpsWorld} from '../src/game/fps/core.js';
import {createBattleLootLayout,battleLootGraph} from '../src/game/fps/battle-loot-layout.js';
import {getFpsMap} from '../src/game/fps/maps.js';
import {BATTLE_WEAPON_IDS} from '../src/game/fps/weapons.js';

const meters=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
for(const id of ['classic','garden','aurora','garden-small','aurora-small'])test(`${id}: twenty seeds, every supported roster size, reachable supplies in all regions`,async t=>{
  const arena=getFpsMap(id),world=await createFpsWorld({...arena,targets:[]});t.after(()=>world.dispose());
  // Initialize Rapier's broad phase through the same player setup used by a live match.
  world.addPlayer('audit',arena.spawns[0]);const graph=battleLootGraph(arena,world),b=arena.bounds;
  const positions=new Map(graph.nodes.map(n=>[`${n.x},${n.z}`,n]));
  const cell=p=>Math.min(2,Math.floor((p.x-b.minX)/(b.maxX-b.minX)*3))+3*Math.min(2,Math.floor((p.z-b.minZ)/(b.maxZ-b.minZ)*3));
  for(let seed=0;seed<20;seed++)for(let size=2;size<=8;size++){
    let state=seed+1;const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    const spawns=Array.from({length:size},(_,i)=>arena.spawns[Math.floor(i*arena.spawns.length/size)]);
    const loot=createBattleLootLayout(arena,world,spawns,random);
    assert.equal(loot.some(item=>item.type==='ammo'),false,'all maps omit ammunition pickups');
    for(const p of loot){assert.ok(p.x>b.minX&&p.x<b.maxX&&p.z>b.minZ&&p.z<b.maxZ);assert.ok(world.lootPosition(p.x,p.z));assert.ok(positions.has(`${p.x},${p.z}`));}
    for(let i=0;i<loot.length;i++)for(let j=0;j<i;j++)assert.ok(meters(loot[i],loot[j])>=2);
    for(const region of new Set(graph.nodes.map(n=>n.cell))){assert.ok(loot.filter(p=>p.type==='gun'&&cell(p)===region).length>=2);assert.ok(loot.filter(p=>p.type==='heal'&&cell(p)===region).length>=1);}
    for(const spawn of spawns)for(const type of ['gun','heal'])assert.ok(loot.some(p=>p.type===type&&graph.routes[arena.spawns.indexOf(spawn)].has(positions.get(`${p.x},${p.z}`).index)));
    for(const weapon of BATTLE_WEAPON_IDS)assert.ok(loot.some(p=>p.weaponId===weapon));
  }
});

test('impossible candidate layouts terminate after bounded retries rather than placing unsafe loot',()=>{
  const arena={bounds:{minX:0,maxX:10,minZ:0,maxZ:10},spawns:[{x:1,y:0,z:1}]};
  const world={lootPosition:()=>null,lootGround:()=>null,lootWalkable:()=>false};
  assert.throws(()=>createBattleLootLayout(arena,world,arena.spawns,()=>.5),/보급품을 배치하지 못/);
});

test('safe but undersized candidate regions cannot silently waive spacing or spawn supply requirements',()=>{
  const arena={bounds:{minX:0,maxX:2,minZ:0,maxZ:2},spawns:[{x:1,y:0,z:1}]};
  const world={lootPosition:(x,z)=>({x,y:0,z}),lootGround:(x,z)=>({x,y:0,z}),lootWalkable:()=>true};
  assert.throws(()=>createBattleLootLayout(arena,world,arena.spawns,()=>.5),/보급품을 배치하지 못/);
});
