import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FishShowcase, showcaseFishLength, fishShowPlace } from '../src/game/fishShowcase.js';
import { buildCaughtFish, disposeCaughtFish } from '../src/game/caughtFishMesh.js';
import { fishingApi } from '../src/api/fishingApi.js';
import { invalidateSession } from '../src/api/v1.js';
import { readFileSync } from 'node:fs';
const small={speciesCode:'MINNOW',name:'피라미',shape:'stream',color:'#829987',lengthCm:15};

test('showcase keeps individual lengths, species shapes and cleans replaced/expired meshes',()=>{
  const scene=new THREE.Scene(),show=new FishShowcase(scene);
  assert.equal(show.show(small),true);const first=show.fish;
  assert.equal(first.userData.inner.position.y,0);
  const a=new THREE.Box3().setFromObject(first).getSize(new THREE.Vector3());
  show.show({...small,lengthCm:60});const b=new THREE.Box3().setFromObject(show.fish).getSize(new THREE.Vector3());
  assert.ok(b.x>a.x*3.8);assert.equal(first.userData.disposed,true);
  const eel=buildCaughtFish({...small,shape:'eel'}),flat=buildCaughtFish({...small,shape:'flat'});
  assert.notEqual(eel.userData.shape,flat.userData.shape);disposeCaughtFish(eel);disposeCaughtFish(flat);
  assert.ok(showcaseFishLength(300)>showcaseFishLength(180));
  assert.equal(showcaseFishLength(900),showcaseFishLength(400));
  const avatar={root:new THREE.Group(),joints:{head:new THREE.Object3D(),armL:new THREE.Object3D(),armR:new THREE.Object3D()}};
  avatar.root.add(avatar.joints.head);avatar.root.rotation.y=1.2;avatar.joints.head.position.y=1.4;
  show.update(avatar,.1,2,true);assert.equal(show.fish.rotation.y,1.2+Math.PI);assert.equal(avatar.joints.armL.rotation.x,-1.25);
  show.update(avatar,.1,2,false);assert.equal(show.fish.visible,false);
  show.update(avatar,8,3);assert.equal(show.fish,null);assert.equal(scene.children.length,0);
  assert.equal(show.show({...small,lengthCm:-1}),false);
  show.show(small);show.update(avatar,0,0,true,true);assert.equal(show.fish,null);
});
test('caught fish follows the midpoint of both posed hands for every viewer',()=>{
  const root=new THREE.Group(), armL=new THREE.Group(), armR=new THREE.Group();
  const handL=new THREE.Object3D(), handR=new THREE.Object3D();
  armL.position.set(-.3,1.2,0);armR.position.set(.3,1.2,0);
  handL.position.y=handR.position.y=-.4;
  armL.add(handL);armR.add(handR);root.add(armL,armR);
  const avatar={root,joints:{armL,armR,handL,handR}};
  const scene=new THREE.Scene(),show=new FishShowcase(scene);show.show(small);
  show.update(avatar,.1,0,true);
  root.updateMatrixWorld(true);
  const a=handL.getWorldPosition(new THREE.Vector3()),b=handR.getWorldPosition(new THREE.Vector3());
  const middle=a.add(b).multiplyScalar(.5);
  assert.ok(Math.abs(show.fish.position.x-middle.x)<.01);
  assert.ok(Math.abs(show.fish.position.y-middle.y-.08)<.01);
  assert.ok(Math.abs(show.fish.position.z-middle.z-.08)<.01);
  assert.equal(armR.rotation.x,-1.25);
  assert.equal(armL.rotation.z,.28);
  assert.equal(armR.rotation.z,-.28);
  show.clear();
});
test('showcase API sends only the owned catch identifier with session CSRF',async()=>{
  const old=globalThis.fetch,calls=[];invalidateSession();
  globalThis.fetch=async(url,options)=>{calls.push({url,...options});return {ok:true,status:200,text:async()=>JSON.stringify(url.endsWith('/csrf')?{headerName:'X-CSRF-TOKEN',token:'test-csrf'}:small)};};
  try {await fishingApi.showcase('owned-id');const request=calls.at(-1);assert.equal(request.method,'POST');assert.ok(request.url.endsWith('/fishing/catches/owned-id/showcase'));assert.equal(request.headers['X-CSRF-TOKEN'],'test-csrf');assert.equal(request.credentials,'include');assert.ok(!request.body);await fishingApi.showcase('owned-id',true);assert.ok(calls.at(-1).url.endsWith('/fishing/catches/owned-id/showcase?auto=true'),'낚은 직후 자동 보여 주기는 auto 표시');}
  finally{globalThis.fetch=old;invalidateSession();}
});
// @covers ../src/game/engine.js
// @covers ../src/game/net.js
// @covers ../src/game/others.js
// @covers ../src/components/BagPanel.jsx

test('catch, bag action and remote event use the same showcase path and dispose on departure',()=>{
  const read=p=>readFileSync(new URL(p,import.meta.url),'utf8');
  const engine=read('../src/game/engine.js'),others=read('../src/game/others.js');
  assert.match(engine,/seaFishing\.onShowcase = caught =>/);
  assert.match(engine,/fishingApi\.showcase\(caught\.id, true\)/);
  assert.match(engine,/async showFish\(id\)/);
  assert.match(engine,/request !== fishShowRequest \|\| save\.playerId !== owner/);
  assert.match(read('../src/game/net.js'),/case 'fish-showcase': this\.on\.fishShowcase\?\.\(m\)/);
  assert.match(others,/r\.showcase\?\.clear\(\)/);
  assert.match(others,/r\.showcase\.show\(message\.fish\)/);
  assert.match(read('../src/components/BagPanel.jsx'),/onShow && <button[\s\S]*?bagShowOff/);
});

test('fish bag offers a showcase button per owned individual and disables it during a pending request',async()=>{
  const {createServer}=await import('vite');const React=await import('react');const {renderToStaticMarkup}=await import('react-dom/server');
  const server=await createServer({root:new URL('..',import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'),server:{middlewareMode:true},appType:'custom'});
  try {
    const {FishItems}=await server.ssrLoadModule('/src/components/BagPanel.jsx');
    const render=(state,showing)=>renderToStaticMarkup(React.createElement(FishItems,{fish:state,t:key=>key,onShow(){},showing}));
    const markup=render({state:'ok',list:[{...small,id:'catch-a',salePrice:100},{...small,id:'catch-b',lengthCm:24,salePrice:120}]});
    assert.equal((markup.match(/bagShowOff/g)||[]).length,2);
    assert.match(render({state:'ok',list:[{...small,id:'catch-a',salePrice:100}]},'catch-a'),/disabled=""/);
    assert.doesNotMatch(render({state:'guest',list:[]}),/bagShowOff/);
  } finally {await server.close();}
});


test('showcase follows a walking player without cancelling, but still stops on an incompatible action', () => {
  const root = new THREE.Group(), armL = new THREE.Group(), armR = new THREE.Group(), head = new THREE.Group();
  root.add(armL, armR, head);
  const avatar = { root, joints: { armL, armR, head } };
  const show = new FishShowcase(new THREE.Scene()); show.show(small);
  show.update(avatar, .1, 0); const start = show.fish.position.clone();
  root.position.set(3, 0, 4); show.update(avatar, .1, .1);
  assert.equal(show.fish.position.x - start.x, 3);
  assert.equal(show.fish.position.z - start.z, 4);
  const source = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  const cancel = source.match(/fishShowcase\.update\(avatar[^;]+;/)[0];
  assert.doesNotMatch(cancel, /moving/);
  assert.match(cancel, /airborne.*inCar.*seaFishing.active/);
  show.update(avatar, .1, .2, true, true); assert.equal(show.fish, null);
});
test('showcase works on the island and inside homes, and the fish follows the avatar into the room scene',()=>{
  assert.equal(fishShowPlace('world'),'outdoor');assert.equal(fishShowPlace('boat'),'outdoor');
  assert.equal(fishShowPlace('shop:home'),'shop:home');
  assert.equal(fishShowPlace('space:3f1c2b4a-0000-4000-8000-000000000000'),'space:3f1c2b4a-0000-4000-8000-000000000000');
  for (const place of ['shop:cafe','shop:casino','mini:race','train',undefined,null]) assert.equal(fishShowPlace(place),null);
  const island=new THREE.Scene(),room=new THREE.Scene(),show=new FishShowcase(island);
  const avatar={root:new THREE.Group(),joints:{head:new THREE.Object3D(),armL:new THREE.Object3D(),armR:new THREE.Object3D()}};
  avatar.root.add(avatar.joints.head);room.add(avatar.root);
  show.show(small);assert.equal(show.fish.parent,island);
  show.update(avatar,.1,0,true);assert.equal(show.fish.parent,room);assert.equal(island.children.length,0);
  show.clear();assert.equal(room.children.length,1);
});
test('engine lets members show fish inside their home and drops it when moving between island and home',()=>{
  const engine=readFileSync(new URL('../src/game/engine.js',import.meta.url),'utf8');
  assert.match(engine,/function fishShowAt\(\)/);
  assert.match(engine,/interior\?\.kind !== 'home'/);
  assert.match(engine,/const canShow = \(\) => !!fishShowAt\(\)/);
  assert.match(engine,/fishShowcase\.update\(interior\.avatar/);
  assert.match(engine,/fishShowAt\(\) !== fishShownAt\) fishShowcase\.clear\(\)/);
});
