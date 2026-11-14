import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Home} from '../home.mjs';
import {Life} from '../life.mjs';
test('restart recovery rejects failed presence read and failed or unconfirmed exit',async()=>{
  for(const fail of ['read','exit','confirm']){
    let reads=0;
    const home=new Home({card:{},wander:{},spots:[],api:async(method)=>{
      if(method==='GET'){reads++;if(fail==='read')return {ok:false};return {ok:true,json:{spaceId:reads===1 || fail==='confirm'?'previous-room':null}};}
      return {ok:fail!=='exit'};
    }});
    await assert.rejects(home.recover(),/SPACE_RECOVERY_UNCONFIRMED/);
  }
});
test('life delays its sole body until startup presence cleanup retry succeeds',async()=>{
  const order=[],life=new Life({card:{},wander:{},api:async()=>({ok:true,json:{}}),sleep:async ms=>order.push(`sleep:${ms}`)});
  let calls=0;life.home={recover:async()=>{order.push('recover');if(++calls<3)throw new Error('offline');},refresh:async()=>order.push('refresh')};
  life.loop=async()=>order.push('body');await life.start();
  assert.deepEqual(order,['recover','sleep:1000','recover','sleep:2000','recover','refresh','body']);
});
