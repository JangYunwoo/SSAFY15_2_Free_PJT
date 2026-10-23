import test from 'node:test';
import assert from 'node:assert/strict';
import {ownedPropertyMapPlaces,mapPlacesWithOwnedHomes,drawOwnedPropertyMapMarkers} from '../src/game/ownedPropertyMap.js';
import {PROPERTY_LOT_BY_CODE,propertyLotDoor} from '../src/data/propertyLots.js';
import {searchMapPlaces} from '../src/game/mapSearch.js';
import {RESIDENCE_BY_CODE,residenceDoor} from '../src/data/residences.js';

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
test('Songpa units share the actual building door and render one badge with the owned unit count',()=>{
  const homes=ownedPropertyMapPlaces(['SONGPA-APT1-101','SONGPA-APT1-201'].map((parcelCode,i)=>({parcelCode,propertyClass:'APARTMENT',status:'MINE',name:`송파 햇살아파트 ${i+1}01호`})));
  const door=residenceDoor(RESIDENCE_BY_CODE.get('SONGPA-APT1'));
  assert.deepEqual(homes.map(p=>[p.x,p.z,p.placed]),[[door.x,door.z,true],[door.x,door.z,true]]);
  assert.equal(mapPlacesWithOwnedHomes([{buildingCode:'SONGPA-APT1',name:'일반 아파트'}],homes).length,2);
  const calls=[],labels=[],ctx=new Proxy({}, {get:(_,key)=>(...args)=>calls.push([key,...args]),set:()=>true});
  drawOwnedPropertyMapMarkers(ctx,homes,{sx:()=>80,sy:()=>80,width:160,height:160,dpr:1,big:true,label:(...args)=>labels.push(args)});
  assert.equal(calls.filter(c=>c[0]==='arc').length,1);
  assert.match(labels[0][0],/2세대/);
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
