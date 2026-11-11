import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createServer } from 'vite';
import { AQUARIUMS, swimPose, fishPose, SAND_M } from '../src/game/aquariumSwim.js';
import { aquariumFishModel } from '../src/game/aquariumFish.js';

test('tank ticks animate both the fish tail and rarity sparkles after the release backmerge', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'silent' });
  try {
    const { AQUARIUM_MODELS } = await vite.ssrLoadModule('/src/game/furnitureModels/aquarium.js');
    const tank = new THREE.Group();
    AQUARIUM_MODELS.aquarium_small(tank, { id: 'aquarium_small' });
    tank.userData.setFish([{ id: 'fish-1', speciesCode: 'MACKEREL', shape: 'tuna', color: '#5588aa', lengthCm: 15, grade: 'S' }]);
    let fish; tank.traverse(node => { if (node.userData.id === 'fish-1') fish = node; });
    assert.equal(typeof fish.userData.animateSwim, 'function');
    assert.ok(fish.userData.aura);
    const sparkle = new THREE.Sprite(new THREE.SpriteMaterial()); sparkle.userData.k = 0;
    fish.userData.aura.userData.sparks.push(sparkle);
    const tail = fish.getObjectByName('tail').parent, before = tail.rotation.y;
    tank.userData.tick(2);
    assert.notEqual(tail.rotation.y, before);
    assert.ok(sparkle.position.length() > 0);
  } finally { await vite.close(); }
});
test('small fish turn smoothly, follow their heading and remain inside every tank', () => {
  for(const {inner} of Object.values(AQUARIUMS)) for(const seed of [0.1,0.35,0.7,0.95]) {
    const length=0.15, height=0.07;
    for(let t=0;t<100;t+=0.1){
      const a=swimPose(seed,t,inner,length,height), b=swimPose(seed,t+0.001,inner,length,height);
      const delta=Math.atan2(Math.sin(b.heading-a.heading),Math.cos(b.heading-a.heading));
      assert.ok(Math.abs(delta)<0.02);
      assert.ok((b.x-a.x)*Math.cos(a.heading)-(b.z-a.z)*Math.sin(a.heading)>0);
      const radius=Math.hypot(length,length*0.5)*0.5;
      assert.ok(Math.abs(a.x)+radius<=inner.w/2);
      assert.ok(Math.abs(a.z)+radius<=inner.d/2);
      assert.ok(a.y-height/2>=inner.y0+SAND_M-1e-8);
      assert.ok(a.y+height/2<=inner.y0+inner.h+1e-8);
    }
  }
});
test('tail animation is independent per fish and bottom dwellers do not flap like swimmers', () => {
  const f={speciesCode:'MACKEREL',shape:'tuna',color:'#5588aa'};
  const a=aquariumFishModel(f), b=aquariumFishModel(f);
  const tailA=a.getObjectByName('tail').parent, tailB=b.getObjectByName('tail').parent;
  const before=tailB.rotation.y;
  a.userData.animateSwim(1,0.2);
  assert.notEqual(tailA.rotation.y,before); assert.equal(tailB.rotation.y,before);
  assert.equal(a.getObjectByName('tail').geometry,b.getObjectByName('tail').geometry);
  const bottom=aquariumFishModel(f,'bottom');
  bottom.userData.animateSwim(1,0.2);
  assert.equal(bottom.getObjectByName('tail').parent.rotation.y,0);
  const inner=AQUARIUMS.aquarium_large.inner;
  const pose=fishPose(0.3,4,inner,{length:0.2,height:0.1,width:0.1},'bottom');
  assert.equal(pose.y,inner.y0+SAND_M+0.05);
});
