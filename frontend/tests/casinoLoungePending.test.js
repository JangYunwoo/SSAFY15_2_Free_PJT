import assert from 'node:assert/strict';
import test from 'node:test';
import { pendingStorageKey, requireSamePlayer, loadOwnedPending } from '../src/components/casinoLounge/pending.js';
test('another authenticated player never loads a pending command from a prior owner or guest',()=>{
 const saved=new Map([[pendingStorageKey('server','alice'),JSON.stringify({method:'start',key:'original'})],['casino-lounge-pending:server:guest',JSON.stringify({method:'start',key:'unsafe-legacy'})]]);
 const storage={getItem:key=>saved.get(key)};
 assert.equal(loadOwnedPending(storage,'server','bob'),null);
 assert.equal(loadOwnedPending(storage,'server','alice').key,'original');
 assert.throws(()=>loadOwnedPending(storage,'server',null));
});
test('an account switch blocks a retry while the same account preserves it',()=>{
 assert.equal(requireSamePlayer('alice','alice'),'alice');
 assert.throws(()=>requireSamePlayer('alice','bob'),{code:'SESSION_CHANGED'});
 assert.throws(()=>requireSamePlayer('alice',null),{code:'SESSION_CHANGED'});
 assert.notEqual(pendingStorageKey('practice'),pendingStorageKey('server','alice'));
});
