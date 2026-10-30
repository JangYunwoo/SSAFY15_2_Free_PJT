import test from 'node:test';
import assert from 'node:assert/strict';
import {gameApi} from '../src/api/gameApi.js';
import {invalidateSession} from '../src/api/v1.js';

test('맛보기 시작 옵션과 건설 결과 요약을 모두 보존하고 일반 판에는 추가 값을 보내지 않는다',async()=>{
  const requests=[],previous=globalThis.fetch;
  invalidateSession();
  globalThis.fetch=async(url,options)=>{
    requests.push({url,...options});
    return new Response(JSON.stringify(url.endsWith('/auth/csrf')?{headerName:'X-CSRF-TOKEN',token:'merge-test'}:{ok:true}),{status:200});
  };
  try{
    await gameApi.start('soccer','KEYBOARD',true);
    assert.deepEqual(JSON.parse(requests.at(-1).body),{inputMode:'KEYBOARD',taste:true});
    await gameApi.start('fruit');assert.equal(requests.at(-1).body,undefined);
    await gameApi.start('construction','KEYBOARD');
    assert.deepEqual(JSON.parse(requests.at(-1).body),{inputMode:'KEYBOARD'});
    const construction={perfect:10,good:3,misses:0,jobs:3};
    await gameApi.submit('construction','ticket',415,construction);
    assert.deepEqual(JSON.parse(requests.at(-1).body),{ticketId:'ticket',score:415,construction});
    await gameApi.submit('fruit','other',100);
    assert.deepEqual(JSON.parse(requests.at(-1).body),{ticketId:'other',score:100});
  }finally{globalThis.fetch=previous;invalidateSession();}
});
