import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkFpsMasterPromotion } from './fps-master-guard.mjs';

const target={CI_PIPELINE_SOURCE:'merge_request_event',CI_MERGE_REQUEST_TARGET_BRANCH_NAME:'master'};
function gitState({source=false,master=false,contract=false,fetchFails=false}={}) {
  const calls=[];
  return {calls,git(args){
    calls.push(args);
    if(args[0]==='fetch'){if(fetchFails)throw Error('master fetch failed');return '';}
    if(args[0]==='show'){
      if(args[1].endsWith('seoulisland-deploy.sh'))return 'seoulisland-fps-activate.sh';
      if(args[1].endsWith('seoulisland-fps-activate.sh'))return 'FPS_BRIDGE_SECRET /fps-api/health nginx -t';
      if(args[1].endsWith('seoulisland-fps-nginx.conf'))return 'proxy_buffering off';
    }
    const path=args.at(-1);
    if(path?.endsWith('BattleFpsBridge.java'))return (args[1]==='HEAD'?source:master)?'100644 blob deadbeef\tbridge':'';
    return contract?'100644 blob deadbeef\tcontract':'';
  }};
}

test('develop MRs and non-MR runs are unaffected without reaching git',()=>{
  const state=gitState();
  assert.equal(checkFpsMasterPromotion({env:{...target,CI_MERGE_REQUEST_TARGET_BRANCH_NAME:'develop'},git:state.git}),'not-master-mr');
  assert.equal(checkFpsMasterPromotion({env:{...target,CI_PIPELINE_SOURCE:'push'},git:state.git}),'not-master-mr');
  assert.equal(state.calls.length,0);
});
test('master hotfix without FPS in source passes without network',()=>{
  const state=gitState();
  assert.equal(checkFpsMasterPromotion({env:target,git:state.git}),'no-fps-in-source');
  assert.equal(state.calls.length,1);
});
test('first FPS promotion to master is blocked before production is prepared',()=>{
  const state=gitState({source:true});
  assert.throws(()=>checkFpsMasterPromotion({env:target,git:state.git}),/production deployment is incomplete/);
});
test('first FPS promotion passes with worker, public SSE, bridge secret and health gate',()=>{
  const state=gitState({source:true,contract:true});
  assert.equal(checkFpsMasterPromotion({env:target,git:state.git}),'fps-production-deployment-present');
});
test('later master MRs are unaffected after FPS is already in master',()=>{
  const state=gitState({source:true,master:true});
  assert.equal(checkFpsMasterPromotion({env:target,git:state.git}),'fps-already-in-master');
});
test('unable to verify master fails closed',()=>{
  const state=gitState({source:true,fetchFails:true});
  assert.throws(()=>checkFpsMasterPromotion({env:target,git:state.git}),/master fetch failed/);
});

test('actual master and source Git trees enforce the promotion boundary',t=>{
  const tmp=mkdtempSync(join(tmpdir(),'fps-master-gate-')), repo=join(tmp,'repo'),remote=join(tmp,'origin.git');
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  mkdirSync(repo);
  const git=(...args)=>{const result=spawnSync('git',args,{cwd:repo,encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout;};
  git('init','--bare',remote);git('init','-b','master');git('config','user.email','fixture@example.test');git('config','user.name','Fixture');
  writeFileSync(join(repo,'base'),'base');git('add','base');git('commit','-m','base');git('remote','add','origin',remote);git('push','origin','master');
  const path=join(repo,'backend/src/main/java/com/ssafy/seoulisland/survival');mkdirSync(path,{recursive:true});
  writeFileSync(join(path,'BattleFpsBridge.java'),'class Fixture {}');git('add','.');git('commit','-m','add FPS');
  const script=resolve(fileURLToPath(new URL('./fps-master-guard.mjs',import.meta.url)));
  const run=branch=>spawnSync(process.execPath,[script],{cwd:repo,encoding:'utf8',env:{...process.env,CI_PIPELINE_SOURCE:'merge_request_event',CI_MERGE_REQUEST_TARGET_BRANCH_NAME:branch}});
  assert.equal(run('develop').status,0);
  const blocked=run('master');assert.equal(blocked.status,1);assert.match(blocked.stderr,/production deployment is incomplete/);
  const deploy=join(repo,'deploy/roles/ec2');mkdirSync(deploy,{recursive:true});
  writeFileSync(join(deploy,'seoulisland-deploy.sh'),'seoulisland-fps-activate.sh');
  writeFileSync(join(deploy,'seoulisland-fps-activate.sh'),'FPS_BRIDGE_SECRET /fps-api/health nginx -t');
  writeFileSync(join(deploy,'seoulisland-fps-nginx.conf'),'proxy_buffering off');
  git('add','.');git('commit','-m','add production FPS deployment');
  const prepared=run('master');assert.equal(prepared.status,0,prepared.stderr);assert.match(prepared.stdout,/fps-production-deployment-present/);
  git('push','origin','master');
  const later=run('master');assert.equal(later.status,0);assert.match(later.stdout,/fps-already-in-master/);
});
