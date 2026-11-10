import test from 'node:test';
import assert from 'node:assert/strict';
import {filterBattleRooms,MULTIPLAYER_COPY} from '../src/game/minigames/battleMultiplayerModel.js';
const rooms=[
 {id:'a',name:'정원 Alpha',count:2,capacity:8,gameMode:'team',combatEngine:'fps',mapId:'garden'},
 {id:'b',name:'연구 Beta',count:8,capacity:8,gameMode:'solo',combatEngine:'fps',mapId:'aurora'},
 {id:'c',name:'비밀',visibility:'private'},
 {id:'d',name:'시작한 방',phase:'playing'},
 {id:'e',name:'옛 경기장',count:1,capacity:8},
];
test('room browser excludes private and started rooms and keeps full rooms visible by default',()=>{
 assert.deepEqual(filterBattleRooms(rooms).map(r=>r.id),['a','b','e']);
 assert.deepEqual(filterBattleRooms(rooms,{vacancies:true}).map(r=>r.id),['a','e']);
 assert.deepEqual(filterBattleRooms([]),[]);assert.equal(MULTIPLAYER_COPY.quick,'매칭 찾기');
});
test('name, map, mode and vacancies filters combine and handle no matches',()=>{
 assert.deepEqual(filterBattleRooms(rooms,{name:' ALPHA ',mapId:'garden',gameMode:'team',vacancies:true}).map(r=>r.id),['a']);
 assert.deepEqual(filterBattleRooms(rooms,{mapId:'classic'}).map(r=>r.id),['e']);
 for(const filter of [{name:'없는 방'},{mapId:'aurora',vacancies:true},{gameMode:'solo',mapId:'garden'}])assert.deepEqual(filterBattleRooms(rooms,filter),[]);
 assert.equal(filterBattleRooms(rooms,{mapId:'aurora'})[0].mapId,'aurora');
});
