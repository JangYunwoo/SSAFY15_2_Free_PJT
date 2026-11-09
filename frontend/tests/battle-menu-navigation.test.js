import test from 'node:test';
import assert from 'node:assert/strict';
import {battleMenuNavigation,leaveBattleToWorld,resumeBattleWorld} from '../src/game/minigames/battleMenuNavigation.js';

test('navigation marks the current page and routes each destination', t=>{
  const previous=globalThis.document, calls=[];
  const make=tag=>({tag,attrs:{},children:[],dataset:{},setAttribute(k,v){this.attrs[k]=v;},append(...nodes){this.children.push(...nodes);}});
  globalThis.document={createElement:make,createElementNS:(_,tag)=>make(tag),createTextNode:text=>({text})};
  t.after(()=>{globalThis.document=previous;});
  const game={openMultiplayer:()=>calls.push('play'),openWeaponCatalog:()=>calls.push('catalog'),paintWorkshop:tab=>calls.push(tab),showHistory:()=>calls.push('history')};
  const nav=battleMenuNavigation(game,'practice');
  assert.equal(nav.attrs['aria-label'],'게임 화면');
  assert.equal(nav.children[2].attrs['aria-current'],'page');
  for(const child of nav.children)child.onclick();
  assert.deepEqual(calls,['play','catalog','practice','history']);
  const guarded=battleMenuNavigation(game,'catalog',()=>false);guarded.children[0].onclick();
  assert.deepEqual(calls,['play','catalog','practice','history']);
});

test('returning from the island uses its existing game exit while standalone requests a world resume',async()=>{
  const calls=[];
  leaveBattleToWorld({ctx:{returnToWorld:()=>calls.push('island')}},url=>calls.push(url));
  leaveBattleToWorld({ctx:{}},url=>calls.push(url));
  assert.deepEqual(calls,['island','/?returnFrom=battle']);
  const history={replaceState(_state,_title,url){calls.push(url.pathname+url.search);}};
  const engine={saved:()=>({name:'주민'}),async continueGame(){calls.push('continue');}};
  assert.equal(await resumeBattleWorld(engine,new URL('https://example.test/?returnFrom=battle&keep=1'),history),true);
  assert.deepEqual(calls.slice(-2),['/?keep=1','continue']);
  assert.equal(await resumeBattleWorld(engine,new URL('https://example.test/'),history),false);
  assert.equal(await resumeBattleWorld({...engine,saved:()=>null},new URL('https://example.test/?returnFrom=battle'),history),false);
  assert.equal(calls.filter(value=>value==='continue').length,1);
});
