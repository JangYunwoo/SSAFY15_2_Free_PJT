import test from 'node:test';
import assert from 'node:assert/strict';
import {FpsDuelClient} from '../src/game/fps/duel-client.js';

for(const failure of [false,true])test(`finished battle keeps its result after ${failure?'a transport error':'normal stream closure'}`,async()=>{
  const saved=globalThis.fetch,statuses=[],errors=[];let requests=0;
  const client=new FpsDuelClient({onStatus:s=>statuses.push(s),onError:e=>errors.push(e)});
  client.session={roomCode:'ROOM',resumeToken:'test'};client.state={mode:'battle',phase:'finished'};
  globalThis.fetch=async()=>{requests++;if(failure)throw Error('stream ended');return new Response(new ReadableStream({start(c){c.close()}}));};
  try{await client.connect(client.generation);assert.equal(requests,1);assert.deepEqual(errors,[]);assert.ok(!statuses.includes('reconnecting'));assert.equal(client.state.phase,'finished');}
  finally{globalThis.fetch=saved;client.close();}
});

test('finished duel still reconnects so rematch votes can arrive',async()=>{
  const saved=globalThis.fetch,statuses=[];let requests=0;
  const client=new FpsDuelClient({onStatus:s=>statuses.push(s)});
  client.session={roomCode:'ROOM',resumeToken:'test'};client.state={mode:'duel',phase:'finished'};
  globalThis.fetch=async()=>{if(++requests===2)client.close();return new Response(new ReadableStream({start(c){c.close()}}));};
  try{await client.connect(client.generation);assert.equal(requests,2);assert.ok(statuses.includes('reconnecting'));}
  finally{globalThis.fetch=saved;client.close();}
});
