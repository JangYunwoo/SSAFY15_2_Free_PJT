import test from 'node:test';
import assert from 'node:assert/strict';
import { Housing } from '../src/game/housing.js';
import { makePropertyExterior } from '../src/game/propertyExteriors.js';

const sources={wallet:async() => ({coinBalance:300}),vehicles:async() => []};
const base={parcels:async() => ({items:[]}),mine:async() => ({items:[]})};

test('uncertain construction retries reuse the same key and refresh server state',async() => {
  const calls=[]; let fail=true;
  const h=new Housing({...base,build:async(id,template,key) => { calls.push({id,template,key}); if(fail) throw new Error('lost response'); return {coinBalance:300}; }},sources);
  assert.equal((await h.build('land','WORKSHOP')).ok,false);
  fail=false;
  const result=await h.build('land','WORKSHOP');
  assert.equal(result.ok,true); assert.equal(result.fresh.coinBalance,300);
  assert.equal(calls[0].key,calls[1].key);
  await h.build('land','WORKSHOP'); assert.notEqual(calls[1].key,calls[2].key);
});

test('visiting loads furniture but cannot save, purchase or queue changes to a friend home',async() => {
  let writes=0;
  const h=new Housing({...base,enter:async() => ({canEdit:false,items:[{itemId:'birch_stump_stool'}],layoutVersion:2}),
    saveLayout:async() => { writes++; },purchaseFurniture:async() => { writes++; }},sources);
  const r=await h.enter('friend',{x:0,z:0,ry:0});
  assert.equal(r.items.length,1); assert.equal(h.canEdit,false);
  assert.equal((await h.saveChecked([])).ok,false);
  assert.equal((await h.save([])).ok,false);
  assert.equal((await h.buyFurniture('birch_stump_stool')).ok,false);
  assert.equal(writes,0); assert.equal(h.queued,null);
});

test('construction responses from an old account never update a new account',async() => {
  let resolve;
  const h=new Housing({...base,build:() => new Promise(r => { resolve=r; })},sources);
  const pending=h.build('land','COTTAGE'); h.reset(); resolve({coinBalance:9999});
  const result=await pending;
  assert.equal(result.ok,false); assert.equal(result.code,'SESSION_CHANGED'); assert.equal(result.coinBalance,undefined);
});

test('failed exits preserve the server space for a safe retry',async() => {
  let fail=true;
  const h=new Housing({...base,enter:async() => ({canEdit:false}),exit:async() => { if(fail) throw new Error('offline'); return {returnPosition:{x:1,z:2}}; }},sources);
  await h.enter('friend',{});
  await assert.rejects(h.exit()); assert.equal(h.active,true);
  fail=false; assert.deepEqual(await h.exit(),{x:1,z:2}); assert.equal(h.active,false);
});

test('all six exterior forms have finite geometry and independent disposable materials',() => {
  const bounds=[];
  for(const style of ['LAND','HANOK','COTTAGE','GARAGE','WORKSHOP','SHOP']) {
    const model=makePropertyExterior(style); model.geometry.computeBoundingBox();
    const box=model.geometry.boundingBox;
    for(const v of [...box.min.toArray(),...box.max.toArray()]) assert.ok(Number.isFinite(v));
    assert.ok(box.max.x>box.min.x); bounds.push(box.max.y);
    model.geometry.dispose(); model.material.dispose();
  }
  assert.ok(bounds[0]<Math.min(...bounds.slice(1)));
});
