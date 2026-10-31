import test from 'node:test';
import assert from 'node:assert/strict';
import {BattleClient} from '../src/game/minigames/battleClient.js';
test('old servers never enable speculative cosmetics and capability is reset on entering another room',()=>{
 const client=new BattleClient({epoch:()=>0,request:async()=>({}),url:()=>'',Socket:class{}}),room=id=>({id,you:'a',players:[{id:'a',ack:0}],rosterVersion:1});
 client.accept({t:'welcome',room:room('old')});assert.equal(client.shotInputSequences,false);
 client.accept({t:'welcome',shotInputSequences:true,room:room('new')});assert.equal(client.shotInputSequences,true);
 client.accept({t:'state',room:room('new')});assert.equal(client.shotInputSequences,true);
 client.accept({t:'welcome',room:room('new')});assert.equal(client.shotInputSequences,false);
 client.accept({t:'welcome',room:room('other')});assert.equal(client.shotInputSequences,false);
});
test('only a strict true capability in a welcome enables shot input sequences',()=>{
 const client=new BattleClient({epoch:()=>0,request:async()=>({}),url:()=>'',Socket:class{}}),room={id:'room',you:'a',players:[{id:'a',ack:0}],rosterVersion:1};
 assert.equal(client.shotInputSequences,false);
 client.accept({t:'state',shotInputSequences:true,room});assert.equal(client.shotInputSequences,false);
 for(const capability of [true,false,'true',1,null]){
  client.accept({t:'welcome',shotInputSequences:capability,room});assert.equal(client.shotInputSequences,capability===true);
 }
});
