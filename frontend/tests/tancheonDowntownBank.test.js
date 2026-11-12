import test from 'node:test';
import assert from 'node:assert/strict';
import { SeoulMap, NX, HX, HZ } from '../src/game/seoulMap.js';
import { TANCHEON_POINTS, westOfTancheon } from '../src/data/tancheon.js';
import { downtownLots } from '../src/game/gangnamCity.js';
import { groundFields } from '../src/game/groundKinds.js';
import { sample } from '../src/game/terrainSurface.js';

test('the existing Tancheon bends define the west-bank boundary',()=>{
  for(const [x,z]of TANCHEON_POINTS){assert(westOfTancheon(x-.1,z));assert(!westOfTancheon(x+.1,z));}
  assert(westOfTancheon(80,82));assert(!westOfTancheon(90,82));assert(westOfTancheon(0,200));
});
test('COEX stays paved while the opposite Tancheon bank stays free of downtown paving and buildings',()=>{
  const map=new SeoulMap(),{F}=groundFields(map);let east=0,west=0;
  for(let k=0;k<map.tile.length;k++){
    const x=k%NX+.5-HX,z=Math.floor(k/NX)+.5-HZ;
    if(z<74||z>99||x<80||x>=100)continue;
    if(!westOfTancheon(x,z)){
      east++;assert.equal(map.downtown[k],0);assert.equal(map.downtownFloor[k],0);
      if(!westOfTancheon(x-1,z))assert(sample(F.city,x+HX,z+HZ)<=.5,'smoothed city paving stays off the far bank');
    }else if(map.downtown[k]||map.downtownFloor[k])west++;
  }
  assert(east>0&&west>0);
  const site=map.i(...map.t(70,91.5));assert(map.downtownFloor[site]);
  for(const lot of downtownLots(map))assert(westOfTancheon(lot.x,lot.z));
});
