import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCoopDome, DOME_BOUNDS } from '../src/game/coopDome.js';
import { constructionView } from '../src/game/coopRules.js';
import { SeoulMap, LANDMARKS, T } from '../src/game/seoulMap.js';
import { readFileSync } from 'node:fs';
import { buildJamsilBallpark } from '../src/game/jamsilBallpark.js';

test('한 판의 진행도만 외형에 쓰고 완공 감상 후 초기화한다',()=>{
  const state={status:'PLAYING',assembled:6,goal:12,slots:[{by:'a'},{by:null}]};
  assert.deepEqual(constructionView(state,100),{progress:.5,stage:2,complete:false,working:[true,false]});
  const end={...state,status:'FINISHED',assembled:12,resetAt:7000};
  assert.equal(constructionView(end,6999).complete,true);
  assert.equal(constructionView(end,7000).progress,0);
  assert.equal(constructionView({...end,resetAt:0},100).progress,0);
  const dome=buildCoopDome();const count=dome.root.children.length;
  dome.update(1,[],1,true);assert.ok(dome.pieces.every(p=>p.object.visible));
  dome.update(0,[],8);assert.ok(dome.pieces.every(p=>!p.object.visible));
  for(let i=0;i<100;i++)dome.update(i/100,[true,false],i/10);
  assert.equal(dome.root.children.length,count,'모션 중 메시를 계속 생성하지 않는다');
});

test('기존 잠실 구장의 내야 흙은 베이스 바깥까지 넓다',()=>{
  let bounds;
  buildJamsilBallpark({col(){},M:{box(){},cyl(){},geom(g,color){if(color==='#c38d62'){g.computeBoundingBox();bounds=g.boundingBox.clone();}}}});
  assert.ok(bounds.min.x<-.72&&bounds.max.x>.72,'1·3루 바깥에도 흙이 남는다');
  assert.ok(bounds.max.z>.29&&bounds.min.z<=-1.15+1e-6,'홈부터 2루 뒤까지 흙이 이어진다');
});

test('서울아레나 한 현장의 남쪽 출입구가 도로와 이어지고 서버 위치와 일치한다',()=>{
  const map=new SeoulMap(),site=LANDMARKS.find(l=>l.id==='coopsite'),old=LANDMARKS.find(l=>l.id==='ballpark');
  assert.deepEqual([site.x,site.z],[83,-111]);assert.equal(site.gu,'노원구');
  assert.equal(LANDMARKS.filter(l=>l.id==='coopsite').length,1);
  assert.equal(site.door[0],0);assert.ok(Math.abs(site.door[1]-6.2)<1e-6);
  for(const [x,z] of [[83,-104.8],[79,-104.65],[75.85,-104.65],[75.85,-108],[75.8,-111]]) {
    assert.notEqual(map.tileAt(x,z),T.WATER,'도로부터 남쪽 입구까지 물길을 건너지 않는다');
  }
  const yml=readFileSync(new URL('../../backend/src/main/resources/application.yml',import.meta.url),'utf8');
  const [,x,z]=yml.match(/id: gwanghwa-site[\s\S]*?x: (-?[\d.]+)\s+z: (-?[\d.]+)/);
  assert.deepEqual([+x,+z],[site.x,site.z]);
  for(const l of LANDMARKS)if(l!==site)assert.ok(Math.abs(l.x-site.x)>=l.hw+site.hw||Math.abs(l.z-site.z)>=l.hd+site.hd,l.id);
  map.each(site.x-site.hw,site.x+site.hw-.01,site.z-site.hd,site.z+site.hd-.01,k=>{
    assert.notEqual(map.tile[k],T.WATER);assert.equal(map.railReserve[k],0);
  });
  for(const [x,z] of [[0,2],[-2,2.25],[2,2.25],[-3.6,1.2],[3.6,1.2],[-3.6,-.6],[3.6,-.6],[-3.6,-2.3],[3.6,-2.3],[-3.6,-2.4],[3.6,-2.4],[-3.6,2.4],[3.6,2.4]]) {
    const b=DOME_BOUNDS;
    assert.ok(Math.hypot(Math.max(b.x0-x,0,x-b.x1),Math.max(b.z0-z,0,z-b.z1))>=.3,'작업 지점에 캐릭터가 설 공간');

  }
  const spawns=yml.split('spawns:')[1].split('\n\n')[0];
  for(const m of spawns.matchAll(/x: ([-\d.]+), z: ([-\d.]+)/g)) {
    const x=+m[1],z=+m[2],b=DOME_BOUNDS;
    assert.ok(Math.hypot(Math.max(b.x0-x,0,x-b.x1),Math.max(b.z0-z,0,z-b.z1))>=.3,'자재는 커진 건물 바깥에 배치');
  }
});
