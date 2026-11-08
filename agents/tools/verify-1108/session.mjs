import { randomUUID } from 'node:crypto';
export const BASE=process.env.AGENT_BASE||'http://localhost:8080';
export class Session{constructor(id,pw){this.id=id;this.pw=pw;this.jar=new Map();this.csrf=null;}
 async http(method,path,body,opts={}){const h={'content-type':'application/json'};if(this.jar.size)h.cookie=[...this.jar].map(([k,v])=>`${k}=${v}`).join('; ');if(method!=='GET'&&this.csrf)h[this.csrf.headerName]=this.csrf.token;if(opts.idem)h['Idempotency-Key']=opts.key??randomUUID();
  const r=await fetch(BASE+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});for(const c of r.headers.getSetCookie?.()??[]){const[kv]=c.split(';');const i=kv.indexOf('=');this.jar.set(kv.slice(0,i),kv.slice(i+1));}
  const t=await r.text();let j=null;try{j=JSON.parse(t)}catch{};return{ok:r.ok,status:r.status,json:j};}
 async raw(method,path,body,headers={}){const h={'content-type':'application/json',...headers};if(this.jar.size)h.cookie=[...this.jar].map(([k,v])=>`${k}=${v}`).join('; ');if(method!=='GET'&&this.csrf)h[this.csrf.headerName]=this.csrf.token;const r=await fetch(BASE+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});const x=await r.text();let j=null;try{j=JSON.parse(x)}catch{};return{ok:r.ok,status:r.status,json:j};}
 async login(nick){this.jar.clear();this.csrf=(await this.http('GET','/api/v1/auth/csrf')).json;let l=await this.http('POST','/api/v1/auth/login',{loginId:this.id,password:this.pw});
  if(l.status>=400){await this.http('POST','/api/v1/auth/signup',{loginId:this.id,password:this.pw,nickname:nick??this.id.slice(0,8)});l=await this.http('POST','/api/v1/auth/login',{loginId:this.id,password:this.pw});}
  this.csrf=(await this.http('GET','/api/v1/auth/csrf')).json;if(l.status>=400)throw new Error(this.id+' login '+l.status+JSON.stringify(l.json));return this;}}
