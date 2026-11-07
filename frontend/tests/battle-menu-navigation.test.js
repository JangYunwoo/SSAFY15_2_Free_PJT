import test from 'node:test';
import assert from 'node:assert/strict';
import {battleMenuNavigation} from '../src/game/minigames/battleMenuNavigation.js';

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
