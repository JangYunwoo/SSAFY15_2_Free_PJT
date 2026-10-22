import test from 'node:test';
import assert from 'node:assert/strict';
import {ownedPropertyMapPlaces,mapPlacesWithOwnedHomes,drawOwnedPropertyMapMarkers} from '../src/game/ownedPropertyMap.js';
import {PROPERTY_LOT_BY_CODE,propertyLotDoor} from '../src/data/propertyLots.js';
import {searchMapPlaces} from '../src/game/mapSearch.js';

const apartment={parcelCode:'JONGNO-301',propertyClass:'APARTMENT',status:'MINE',name:'하늘아파트 301호'};
const unplaced={parcelCode:'BUKCHON-HOME',propertyClass:'HOME',status:'MINE',name:'북촌 기와 주택'};
test('only server-confirmed owned homes receive map badges at existing doors',()=>{
  const homes=ownedPropertyMapPlaces([apartment,unplaced,{...apartment,status:'SOLD'},{...apartment,status:'AVAILABLE'},
    {parcelCode:'FARMISLAND',propertyClass:'FARM',status:'MINE',name:'농장섬'},
    {parcelCode:'FARMISLAND-F01',propertyClass:'FARM',status:'MINE',name:'이전 밭'}]);
  assert.equal(homes.length,3);
  assert.deepEqual({x:homes[0].x,z:homes[0].z},propertyLotDoor(PROPERTY_LOT_BY_CODE.get('JONGNO-301')));
  assert.equal(homes[1].placed,false);
  assert.equal(homes[1].x,null);
  assert.equal(homes[1].z,null);
  assert.equal(homes[2].placed,true);
  assert.ok(Number.isFinite(homes[2].x)&&Number.isFinite(homes[2].z));
  assert.deepEqual(ownedPropertyMapPlaces([]),[]);
  assert.deepEqual(ownedPropertyMapPlaces([{...apartment,status:'AVAILABLE'}]),[]);
});
test('owned house replaces its generic pin and is searchable by ownership and unit number',()=>{
  const homes=ownedPropertyMapPlaces([apartment,unplaced]);
  const places=mapPlacesWithOwnedHomes([{id:'old',parcelCode:'JONGNO-301',name:'일반 명소'},{id:'park',name:'공원'}],homes);
  assert.deepEqual(places.map(p=>p.id),['owned-property:JONGNO-301','park']);
  assert.equal(searchMapPlaces(places,'내 집 301')[0].parcelCode,'JONGNO-301');
  assert.deepEqual(mapPlacesWithOwnedHomes([],ownedPropertyMapPlaces([unplaced])),[]);
});
test('small and large maps draw the same owned badge, ignoring unknown and offscreen positions',()=>{
  for(const big of [false,true]) {
    const calls=[],ctx=new Proxy({}, {get:(_,key)=>(...args)=>calls.push([key,...args]),set:()=>true});
    const homes=ownedPropertyMapPlaces([apartment,unplaced]);
    const labels=[];
    drawOwnedPropertyMapMarkers(ctx,homes,{sx:()=>80,sy:()=>80,width:160,height:160,dpr:1,big,label:(...args)=>labels.push(args)});
    assert.equal(calls.filter(c=>c[0]==='arc').length,1);
    assert.equal(labels.length,big?1:0);
    if(big)assert.match(labels[0][0],/내 집.*301/);
    calls.length=0;
    drawOwnedPropertyMapMarkers(ctx,homes,{sx:()=>-100,sy:()=>80,width:160,height:160,dpr:1,big,label:()=>{}});
    assert.equal(calls.length,0);
  }
});
