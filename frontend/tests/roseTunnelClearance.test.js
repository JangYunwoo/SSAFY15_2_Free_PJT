import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import roads from '../src/data/roads.json' with {type:'json'};
import {SeoulMap} from '../src/game/seoulMap.js';
import {buildRoseTunnel} from '../src/game/roseGarden.js';
import {smoothRoads,trimTEnds} from '../src/game/roadNetwork.js';
import {segDist} from '../src/game/roadData.js';

// 아치 중심뿐 아니라 실제 인스턴스 잎·꽃·기둥의 도형과 표시용 곡선 도로를 비교한다.
test('rose tunnel foliage leaves a visible grass gap beside the rendered road edge',()=>{
  const map=new SeoulMap(),world={scene:new THREE.Scene(),addCollider(){},treeMeshes:[]};
  buildRoseTunnel(world,map.roseTunnel);
  const segments=trimTEnds(smoothRoads(roads.roads))
    .filter(r=>r.curve.some(([x,z])=>x>75&&x<105&&z>-85&&z<-15))
    .flatMap(r=>r.curve.slice(1).map((b,i)=>({a:r.curve[i],b,half:r.halfWidth})));
  const matrix=new THREE.Matrix4(),point=new THREE.Vector3();let closest=Infinity;
  for(const mesh of world.treeMeshes){
    const positions=mesh.geometry.attributes.position;
    for(let i=0;i<mesh.count;i++){
      mesh.getMatrixAt(i,matrix);
      for(let j=0;j<positions.count;j++){
        point.fromBufferAttribute(positions,j).applyMatrix4(matrix);
        for(const segment of segments)closest=Math.min(closest,segDist(point.x,point.z,...segment.a,...segment.b)-segment.half);
      }
    }
  }
  assert.ok(segments.length>0&&world.treeMeshes.length>0,'실제 도로와 터널 도형을 검사해야 한다');
  assert.ok(closest>=.4,`도로 가장자리와 장미 도형 간격 ${closest.toFixed(3)}칸: 연석 옆에 잔디 여유가 필요하다`);
});
