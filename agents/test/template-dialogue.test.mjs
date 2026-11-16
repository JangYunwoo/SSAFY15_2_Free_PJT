import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Dialogues} from '../dialogue.mjs';
import {Chat} from '../chat.mjs';

const script=[{who:'self',text:'밥 먹었어?'},{who:'partner',text:'응, 비빔밥 먹었어!'},{who:'self',text:'다음엔 같이 먹자.'}];
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function boardFixture({sleep=async()=>{},api=null}={}){
  let now=1000;const sent=[],calls=[];
  const board=new Dialogues({templateMode:true,rng:()=>0,now:()=>now,sleep});board.nextAt=0;
  for(let i=0;i<4;i++){
    const name=String.fromCharCode(65+i);
    board.register(name,{card:{nickname:name},available:()=>true,position:()=>({x:i===3?200:i*3,z:0,place:'world'}),
      api:api??(async(method,path,body)=>{calls.push({name,path,body});return {ok:true,json:{enabled:true,script}};}),
      send:text=>sent.push({name,text}),remember:()=>{},claimOpener:async()=>true,compose:()=>{throw new Error('LLM must not run');}});
  }
  return {board,sent,calls,setNow:value=>{now=value;}};
}
test('many simultaneous ticks produce one nearby exchange and a quiet interval',async()=>{
  const f=boardFixture();await Promise.all(['A','B','C','D'].map(name=>f.board.tick(name)));
  assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,'/api/v1/agent/dialogue/demo-script');
  assert.deepEqual(f.sent.map(line=>line.name),['A','B','A']);assert.equal(f.board.nextAt,36_000);
  assert.equal(await f.board.tick('A'),false);
  f.setNow(37_000);assert.equal(await f.board.tick('A'),false);assert.equal(await f.board.tick('B'),true);
  assert.equal(f.calls[1].name,'B','the first registered agent does not monopolize openers');
});
test('a human interrupts remaining lines and a duplicate broadcast cannot reset the clock again',async()=>{
  let f,sleeps=0;f=boardFixture({sleep:async()=>{if(++sleeps===2)f.board.interrupt('human-message');}});
  assert.equal(await f.board.tick('A'),false);assert.equal(f.sent.length,1);
  const next=f.board.nextAt,epoch=f.board.epoch;f.board.interrupt('human-message');assert.equal(f.board.epoch,epoch);assert.equal(f.board.nextAt,next);
});
test('a departing or user-called participant stops the whole exchange',async()=>{
  let f,sleeps=0;f=boardFixture({sleep:async()=>{if(++sleeps===2)f.board.members.get('B').available=()=>false;}});
  assert.equal(await f.board.tick('A'),false);assert.equal(f.sent.length,1);
});
test('template outage or an empty script never falls back to the model',async()=>{
  for(const response of [null,{ok:false},{ok:true,json:{enabled:true,script:[]}}]){
    const f=boardFixture({api:async()=>response});assert.equal(await f.board.tick('A'),false);assert.deepEqual(f.sent,[]);
  }
});
test('the template server budget replaces the legacy per-agent one-hour opener limit',async()=>{
  const f=boardFixture();f.board.members.get('A').claimOpener=()=>{throw new Error('Legacy hour-long budget must not suppress the demo');};
  assert.equal(await f.board.tick('A'),true);assert.equal(f.sent.length,3);
});
test('presentation chat is silent for unknown public and private words without an LLM call',async()=>{
  const paths=[],sent=[];
  const chat=new Chat({demoMode:true,card:{nickname:'예지'},api:async(method,path)=>{
    paths.push(path);return {ok:true,json:path.endsWith('/claim')?{granted:true}:{intent:'UNKNOWN',reply:null,needsAi:false}};
  },send:message=>sent.push(message)});
  assert.equal(await chat.reply('알 수 없는 말','유저',false,'m1'),null);
  assert.equal(await chat.answerFor('알 수 없는 말','유저'),null);
  assert.equal(await chat.generate({opener:true}),null);
  assert.ok(!paths.includes('/api/v1/agent/chat-reply'));assert.deepEqual(sent,[]);
});
test('focused user chat interrupts the shared script but agent answers do not',async()=>{
  const interrupted=[];const chat=new Chat({card:{},api:async()=>{},send:()=>{},dialogues:{interrupt:id=>interrupted.push(id)}});
  chat.onMessage({t:'agent-chat',messageId:'user-line',text:'예지야 밥먹었어?'});
  chat.onMessage({t:'agent-chat',messageId:'agent-line',replyTo:'user-line',text:'응!'});
  await flush();assert.deepEqual(interrupted,['user-line']);
});
