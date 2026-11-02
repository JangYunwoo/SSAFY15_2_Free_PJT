import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, Quaternion } from 'three';
import { DIE_NORMALS, dicePose, wheelPose, cardPose } from '../src/components/casinoLounge/motion.js';
import { WHEEL_ORDER } from '../src/game/casinoLounge/rules.js';

test('all 216 dice combinations end with their actual result face up and stay above the floor',()=>{
  for(let a=1;a<=6;a++)for(let b=1;b<=6;b++)for(let c=1;c<=6;c++){
    [a,b,c].forEach((value,index)=>{
      const final=dicePose(value,index,1,'round');
      const normal=new Vector3(...DIE_NORMALS[value]).applyQuaternion(new Quaternion(...final.quaternion));
      assert.ok(normal.distanceTo(new Vector3(0,1,0))<1e-10);
      for(const progress of [0,.1,.3,.55,.7,.9,1]){
        const pose=dicePose(value,index,progress,'round');
        const q=new Quaternion(...pose.quaternion);
        const up=new Vector3(0,1,0).applyQuaternion(q.clone().invert());
        const extent=.5*(Math.abs(up.x)+Math.abs(up.y)+Math.abs(up.z));
        assert.ok(pose.position[1]>=extent);
      }
      assert.deepEqual(final,dicePose(value,index,2,'round'));
    });
  }
});
test('dice trajectories rotate multiple faces then settle continuously without final correction',()=>{
  const a=dicePose(6,0,.2,'one'),b=dicePose(6,0,.3,'one');
  assert.notDeepEqual(a.quaternion,b.quaternion);
  const near=dicePose(6,0,.99999,'one'),final=dicePose(6,0,1,'one');
  assert.ok(new Vector3(...near.position).distanceTo(new Vector3(...final.position))<.001);
  assert.ok(new Quaternion(...near.quaternion).angleTo(new Quaternion(...final.quaternion))<.001);
  assert.notDeepEqual(dicePose(6,0,.2,'one'),dicePose(6,0,.2,'another'));
});
test('all 37 wheel results land in their exact moving pocket after normal playback or skip',()=>{
  for(const number of WHEEL_ORDER)for(const id of ['one','two']){
    const final=wheelPose(number,1,id);
    const relative=((final.ballAngle-final.wheelAngle+90)%360+360)%360;
    const expected=WHEEL_ORDER.indexOf(number)*360/37;
    assert.ok(Math.min(Math.abs(relative-expected),360-Math.abs(relative-expected))<1e-9);
    assert.equal(final.radius,116);
    assert.equal(final.height,0);
    assert.deepEqual(final,wheelPose(number,5,id));
    const near=wheelPose(number,.84-1e-8,id),after=wheelPose(number,.84+1e-8,id);
    assert.ok(Math.abs(near.ballAngle-after.ballAngle)<.001);
  }
  assert.ok(wheelPose(17,.2,'one').ballAngle<wheelPose(17,.1,'one').ballAngle);
  assert.ok(wheelPose(17,.75,'one').radius<wheelPose(17,.2,'one').radius);
  assert.notEqual(wheelPose(17,.2,'one').wheelAngle,wheelPose(17,.2,'two').wheelAngle);
});
test('card reveal is sequenced and previous blackjack cards stay face up on every action',()=>{
  assert.equal(cardPose(0,0,4).flip,0);
  assert.equal(cardPose(.2,3,4).visible,false);
  assert.equal(cardPose(1,3,4).flip,1);
  for(const progress of [0,.2,.5,1]){
    assert.deepEqual(cardPose(progress,0,3,{alreadyVisible:true}),{deal:1,flip:1,visible:true});
    assert.equal(cardPose(progress,0,3,{hidden:true}).visible,false);
  }
  const halfway=cardPose(.2,0,4);
  assert.ok(halfway.flip>0&&halfway.flip<1);
});
test('completed or restored blackjack rounds reveal cards beyond the interleaved timeline',()=>{
  for(const progress of [1,2])for(const order of [5,7,11]){
    assert.deepEqual(cardPose(progress,order,6),{deal:1,flip:1,visible:true});
    assert.deepEqual(cardPose(progress,order,6,{hidden:true}),{deal:1,flip:0,visible:false});
  }
});
