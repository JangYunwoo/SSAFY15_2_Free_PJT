import test from 'node:test';
import assert from 'node:assert/strict';
import { renderBattleMap, updateBattleHud } from '../src/game/fps/battle-hud.js';
import { getFpsMap } from '../src/game/fps/maps.js';
import { selectPracticeSlot } from '../src/game/fps/practice-weapons.js';

test('practice keeps two firearm slots and one separate melee slot', () => {
  let slots=selectPracticeSlot(['rifle'],null,'rifle','smg');
  assert.deepEqual(slots,{guns:['rifle','smg'],melee:null});
  slots=selectPracticeSlot(slots.guns,slots.melee,'smg','bat');
  assert.deepEqual(slots,{guns:['rifle','smg'],melee:'bat'});
  slots=selectPracticeSlot(slots.guns,slots.melee,'smg','pistol');
  assert.deepEqual(slots,{guns:['rifle','pistol'],melee:'bat'});
  assert.deepEqual(selectPracticeSlot(slots.guns,slots.melee,'bat','rifle'),slots);
  assert.deepEqual(selectPracticeSlot(slots.guns,slots.melee,'bat','whip'),{guns:['rifle','pistol'],melee:'whip'});
});

test('battle HUD reflects health, equipment and map position in practice and matches', () => {
  const nodes=new Map();
  const root={querySelector(selector){if(!nodes.has(selector))nodes.set(selector,{style:{},attrs:{},setAttribute(key,value){this.attrs[key]=value;}});return nodes.get(selector);}};
  updateBattleHud(root,{hp:72,heals:1,weaponIds:['rifle','bat'],active:'bat',pose:{x:4,z:8,yaw:0},wallKits:2});
  assert.equal(nodes.get('[data-battle-hp]').textContent,'72 / 100');
  assert.equal(nodes.get('[data-battle-heals]').textContent,'1');
  assert.equal(nodes.get('.fps-battle-heals').attrs['aria-label'],'구급상자 1개 · H 키로 회복');
  assert.equal(nodes.get('[data-battle-supplies]').textContent,'');
  assert.equal(nodes.get('[data-battle-supplies]').hidden,true);
  assert.equal(nodes.get('.fps-battle-health-track i').style.width,'72%');
  assert.match(nodes.get('[data-battle-slots]').innerHTML,/aria-label="1번 라이플"/);
  assert.match(nodes.get('[data-battle-slots]').innerHTML,/data-active="true" aria-label="3번 방망이"/);
  assert.match(nodes.get('[data-battle-slots]').innerHTML,/aria-label="4번 베리어 2"/);
  assert.match(nodes.get('[data-battle-slots]').innerHTML,/data-model-preview="rifle"/);
  assert.match(nodes.get('[data-battle-slots]').innerHTML,/data-model-preview="bat"/);
  assert.match(nodes.get('[data-battle-slots]').innerHTML,/data-model-preview="cover-kit"/);
  assert.equal(nodes.get('.fps-battle-marker').attrs.transform,'translate(4 8) rotate(0)');
  updateBattleHud(root,{hp:100,weaponIds:[],pose:{x:0,z:0,yaw:0}});
  assert.match(nodes.get('[data-battle-slots]').innerHTML,/aria-label="1번 빈 슬롯"/);
  assert.match(nodes.get('[data-battle-slots]').innerHTML,/aria-label="4번 베리어 0"/);
  for (let seconds=5;seconds>=1;seconds--) {
    updateBattleHud(root,{hp:100,wallKits:4,wallCooldown:seconds-.8,kitHeld:true});
    const html=nodes.get('[data-battle-slots]').innerHTML;
    assert.equal(nodes.get('[data-ammo]').textContent,'4');
    assert.doesNotMatch(html,/fps-battle-slot-count/);
    assert.match(html,/<span>베리어<\/span>/);
    assert.match(html,new RegExp(`data-active="true" aria-label="4번 베리어 4, 재사용 ${seconds}초"`));
    assert.match(html,new RegExp(`class="fps-battle-cooldown" aria-hidden="true">${seconds}<`));
  }
  updateBattleHud(root,{hp:100,wallKits:4,wallCooldown:0});
  assert.doesNotMatch(nodes.get('[data-battle-slots]').innerHTML,/fps-battle-cooldown/);
  updateBattleHud(root,{hp:100,wallKits:0,kitHeld:true});
  assert.equal(nodes.get('[data-battle-heals]').textContent,'0');
  updateBattleHud(root,{hp:100,heals:2,healIn:1.2,kitHeld:true});
  assert.equal(nodes.get('[data-battle-supplies]').textContent,'회복 중 2초');
  assert.equal(nodes.get('[data-battle-supplies]').hidden,false);
  assert.equal(nodes.get('[data-battle-heals]').textContent,'2');
  assert.equal(nodes.get('[data-ammo]').textContent,'0');
  assert.equal(nodes.get('[data-weapon-name]').textContent,'베리어');
  assert.equal(nodes.get('[data-reserve]').textContent,'');
  assert.equal(nodes.get('[data-capacity]').hidden,true);
  assert.equal(nodes.get('.fps-ammo-divider').hidden,true);
});

test('minimaps draw each arena’s paths, landmarks and water using its own bounds', t => {
  const previous=globalThis.document;
  globalThis.document={createElementNS(_ns,tag){return {tag,attributes:{},setAttribute(name,value){this.attributes[name]=String(value);}};}};
  t.after(()=>{globalThis.document=previous;});
  const terrain={children:[],replaceChildren(){this.children=[];},append(node){this.children.push(node);}};
  const map={dataset:{},attributes:{},setAttribute(name,value){this.attributes[name]=String(value);},querySelector(){return terrain;}};
  for(const id of ['garden','aurora','classic','garden-small','aurora-small']){
    const arena=getFpsMap(id);renderBattleMap(map,arena);
    assert.equal(map.attributes.viewBox,[arena.bounds.minX,arena.bounds.minZ,arena.bounds.maxX-arena.bounds.minX,arena.bounds.maxZ-arena.bounds.minZ].join(' '));
    assert.ok(terrain.children.some(node=>node.attributes['data-map-kind']==='landmark'),id);
    if(id!=='classic')for(const kind of ['path','water','tree'])assert.ok(terrain.children.some(node=>node.attributes['data-map-kind']===kind),`${id} ${kind}`);
    if(id.startsWith('aurora'))assert.ok(terrain.children.some(node=>node.attributes['data-map-kind']==='ring'),id);
  }
});

test('practice HUD keeps holes in the loadout and marks the selected empty slot',()=>{
  const nodes=new Map(),root={querySelector(selector){if(!nodes.has(selector))nodes.set(selector,{textContent:'',innerHTML:'',style:{},attrs:{},setAttribute(key,value){this.attrs[key]=value;}});return nodes.get(selector);}};
  updateBattleHud(root,{hp:100,slotIds:[null,'bow',null],selectedSlot:0,active:'bow'});
  const html=nodes.get('[data-battle-slots]').innerHTML;
  assert.match(html,/data-active="true" aria-label="1번 빈 슬롯"/);
  assert.match(html,/data-active="false" aria-label="2번 느티나무 활"/);
  assert.doesNotMatch(html,/data-model-preview="(?:undefined|null)"/);
  assert.match(html,/선택 장비 빈 슬롯/);
  assert.equal(nodes.get('[data-weapon-state]').textContent,'상자 가까이에서 [F] 무기 획득');
});
