import test from 'node:test';
import assert from 'node:assert/strict';
import {getFpsMap} from '../src/game/fps/maps.js';
import {createFpsWorld} from '../src/game/fps/core.js';
import field from '../../shared/battle-terrain.json' with { type:'json' };
import {battleHeightAt} from '../src/game/minigames/battleTerrain.js';

test('FPS feet follow the original yard terrain; the depot doorway admits players but the adjacent wall stops them',async()=>{
  const arena=getFpsMap('classic'),world=await createFpsWorld(arena);
  try {
    for(const p of arena.spawns){
      const ground=world.lootGround(p.x,p.z);
      assert.ok(ground && Math.abs(ground.y-battleHeightAt(field,p.x,p.z))<.002);
    }
    for(const [id,x] of [['door',-25],['wall',-30.4]]){
      world.addPlayer(id,{...world.lootGround(x,-73),yaw:Math.PI});
      for(let i=0;i<120;i++)world.step({[id]:{moveZ:1,yaw:Math.PI}},{snapshot:false});
    }
    assert.ok(world.feet('door').z>-70);
    assert.ok(world.feet('wall').z<-71);
  } finally {world.dispose();}
});
