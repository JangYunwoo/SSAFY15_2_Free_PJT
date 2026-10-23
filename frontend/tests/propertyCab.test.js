import test from 'node:test';
import assert from 'node:assert/strict';
import { propertyCabPlaces, cabPlacesForProperties } from '../src/game/cabDestinations.js';

test('only active owned homes and apartment units get free property destinations',()=>{
  const result=propertyCabPlaces([
    {parcelId:'mine',parcelCode:'JONGNO-301',name:'301호',status:'ACTIVE',propertyClass:'APARTMENT'},
    {parcelId:'pending',parcelCode:'NEW-HOME',name:'새 주택',status:'ACTIVE',propertyClass:'HOME'},
    {parcelId:'shop',status:'ACTIVE',propertyClass:'SHOP'},
    {parcelId:'farm',parcelCode:'FARMISLAND',name:'농장섬',status:'ACTIVE',propertyClass:'FARM'},
    {parcelId:'office',parcelCode:'GANGNAM-OFFICE-601',name:'내 오피스텔',status:'ACTIVE',propertyClass:'OFFICETEL'},
    {parcelId:'suspended',status:'SUSPENDED',propertyClass:'SHOP'},
    {parcelId:'garage',status:'ACTIVE',propertyClass:'SMALL_GARAGE'},
  ]);
  assert.equal(result.length,4);
  assert.equal(result[0].free,true);
  assert.equal(result[0].parcelId,'mine');
  assert.equal(result[0].unplaced,false);
  assert.ok(Number.isFinite(result[0].x)&&Number.isFinite(result[0].z));
  assert.equal(result[1].free,true);
  assert.equal(result[1].unplaced,true);
  assert.equal(result[1].x,null,'unplaced listings must not invent a world entrance');
  assert.equal(result[2].free,true);
  assert.equal(result[2].unplaced,false);
  assert.ok(Number.isFinite(result[2].x)&&Number.isFinite(result[2].z),'owned island uses its existing pier landing');
  assert.equal(result[3].free,true);
  assert.equal(result[3].unplaced,true);
});

test('an owned farm tower lot rides free to the tower door',()=>{
  const [lot]=propertyCabPlaces([{parcelId:'lot',parcelCode:'FARMTOWER-0007',name:'농장 빌딩 1층 7번 텃밭',status:'ACTIVE',propertyClass:'FARM'}]);
  assert.equal(lot.free,true);
  assert.equal(lot.unplaced,false);
  assert.ok(Number.isFinite(lot.x)&&Number.isFinite(lot.z));
});

test('retired individual plots and farmland cannot be free owner destinations',()=>{
  assert.deepEqual(propertyCabPlaces([
    {propertyClass:'FARMLAND',parcelCode:'NODEUL-FARM',status:'ACTIVE'},
    {propertyClass:'FARM',parcelCode:'FARMISLAND-F01',status:'ACTIVE'},
    {propertyClass:'FARM',parcelCode:'FARMISLAND',status:'SUSPENDED'},
  ]),[]);
});

test('a purchased building is never duplicated as a paid landmark destination',()=>{
  const world={landmarkPins:[{id:'property-JONGNO-301',name:'옛 이름',x:19,z:-10},{name:'남산',x:0,z:0}],interactables:[]};
  const mine=[{parcelId:'owned',parcelCode:'JONGNO-301',name:'종로 하늘아파트 301호',status:'ACTIVE',propertyClass:'APARTMENT'}];
  const result=cabPlacesForProperties(world,{mine});
  assert.equal(result.filter(d=>d.parcelCode==='JONGNO-301').length,1);
  assert.equal(result.find(d=>d.parcelCode==='JONGNO-301').free,true);
  assert.equal(result.find(d=>d.name==='남산').free,undefined);
});
