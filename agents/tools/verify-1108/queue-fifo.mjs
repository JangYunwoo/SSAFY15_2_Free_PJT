// 실서버 줄서기 FIFO 검증: verifyq1..4 (로컬 전용 계정)
import { randomUUID } from 'node:crypto';
const BASE=process.env.AGENT_BASE||'http://localhost:8080', PW=process.env.VERIFY_PASSWORD||'queuetest1108';
class S{constructor(id){this.id=id;this.jar=new Map();this.csrf=null;}
 async http(method,path,body){const h={'content-type':'application/json'};if(this.jar.size)h.cookie=[...this.jar].map(([k,v])=>`${k}=${v}`).join('; ');if(method!=='GET'&&this.csrf)h[this.csrf.headerName]=this.csrf.token;
  const r=await fetch(BASE+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});for(const c of r.headers.getSetCookie?.()??[]){const[kv]=c.split(';');const i=kv.indexOf('=');this.jar.set(kv.slice(0,i),kv.slice(i+1));}
  const t=await r.text();let j=null;try{j=JSON.parse(t)}catch{};return{status:r.status,json:j};}
 async login(){this.csrf=(await this.http('GET','/api/v1/auth/csrf')).json;let l=await this.http('POST','/api/v1/auth/login',{loginId:this.id,password:PW});
  if(l.status>=400){const s=await this.http('POST','/api/v1/auth/signup',{loginId:this.id,password:PW,nickname:'줄시험'+this.id.slice(-1)});l=await this.http('POST','/api/v1/auth/login',{loginId:this.id,password:PW});}
  this.csrf=(await this.http('GET','/api/v1/auth/csrf')).json;if(l.status>=400)throw new Error(this.id+' login '+l.status);}
 reserve(place,activity){return this.http('POST','/api/v1/agent/spots/reserve',{activity,place,near:{x:0,z:0},correlationId:randomUUID(),leaseSeconds:60,queue:true});}
 release(spot){return this.http('DELETE',`/api/v1/agent/spots/${encodeURIComponent(spot)}`);}
 leave(place,activity){return this.http('DELETE',`/api/v1/agent/spots/queue?place=${encodeURIComponent(place)}&activity=${activity}`);}}
const [a,b,c,d]=await Promise.all(['verifyq1','verifyq2','verifyq3','verifyq4'].map(async id=>{const s=new S(id);await s.login();return s;}));
const out=[]; const ok=(name,cond,info)=>{out.push({name,pass:!!cond,info});};
async function scenario(place,activity,spots){
 // 자리 수만큼 먼저 다 채우고 나머지는 줄
 const all=[a,b,c,d]; for(const s of all){await s.leave(place,activity);} 
 const holders=[]; const r0=[];
 for(const s of all){const r=await s.reserve(place,activity); r0.push(r.json); if(r.json?.reserved) holders.push({s,spot:r.json.spotId});}
 const queued=all.filter(s=>!holders.find(h=>h.s===s));
 ok(`${activity}: 자리 ${spots}개 → ${spots}명 차지`, holders.length===Math.min(spots,4), r0.map(x=>x?.reserved?'자리':`줄${x?.position}`).join(','));
 if(!queued.length) return;
 const pos=[]; for(const s of queued){pos.push((await s.reserve(place,activity)).json?.position);} 
 ok(`${activity}: 줄 순서 = 들어온 순서`, JSON.stringify(pos)===JSON.stringify(pos.map((_,i)=>i+1)), JSON.stringify(pos));
 // 앞사람 나감 → 맨 뒤가 먼저 물어도 못 받음 (새치기 없음)
 const h0=holders[0]; await h0.s.release(h0.spot);
 if(queued.length>1){const last=queued[queued.length-1]; const r=(await last.reserve(place,activity)).json; ok(`${activity}: 자리가 나도 뒷사람 새치기 없음`, !r?.reserved, JSON.stringify({reserved:r?.reserved,position:r?.position}));}
 const t0=Date.now(); const r1=(await queued[0].reserve(place,activity)).json; ok(`${activity}: 맨 앞 사람이 다음으로 이용`, r1?.reserved===true, `${r1?.spotId} ${Date.now()-t0}ms`);
 if(queued.length>1){const r2=(await queued[1].reserve(place,activity)).json; ok(`${activity}: 남은 줄 한 칸씩 앞으로`, r2?.position===1, JSON.stringify(r2?.position));}
 // 정리
 for(const s of all){await s.leave(place,activity);} 
 for(const h of holders) await h.s.release(h.spot); if(r1?.spotId) await queued[0].release(r1.spotId);
 const left=await fetch(BASE+'/actuator/health').then(r=>r.status).catch(()=>0);
}
await scenario('shop:furniture','shop_counter',1);
await scenario('shop:casino','casino_slot',3);
for(const o of out) console.log(o.pass?'PASS':'FAIL', o.name, '|', o.info);
console.log(`${out.filter(o=>o.pass).length}/${out.length} 통과`);
