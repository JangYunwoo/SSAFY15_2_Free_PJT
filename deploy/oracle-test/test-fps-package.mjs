import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import http from 'node:http';
import assert from 'node:assert/strict';
const directory = resolve(process.argv[2]);
const {startFpsServer} = await import(pathToFileURL(resolve(directory, 'frontend/server/fps-server.mjs')));
const worker = await startFpsServer({port:0,internalPort:0,bridgeSecret:'package-test-secret'});
const request=(headers={})=>new Promise((resolveRequest,reject)=>{
  const req=http.request({host:'127.0.0.1',port:worker.internalAddress.port,path:'/rooms/00000000-0000-4000-8000-000000000000',method:'POST',headers:{'Content-Type':'application/json',...headers}},r=>{r.resume();r.on('end',()=>resolveRequest(r.statusCode))});
  req.on('error',reject);req.end('{}');
});
try {
  const response=await fetch(worker.url+'/health');assert.equal(response.status,200);assert.equal((await response.json()).ok,true);
  assert.equal(await request(),403);
  assert.equal(await request({Authorization:'Bearer package-test-secret','X-Fps-Room-Key':'00000000-0000-4000-8000-000000000001'}),400);
  console.log('FPS package starts; health and private bridge authorization pass.');
} finally { await worker.close(); }

const temp=mkdtempSync(resolve(tmpdir(),'fps-cli-'));
symlinkSync(directory,resolve(temp,'current'));
const child=spawn(resolve(directory,'runtime/node'),[realpathSync(resolve(temp,'current/frontend/server/fps-server.mjs'))],{
  env:{...process.env,FPS_PORT:'0',FPS_INTERNAL_PORT:'0',FPS_HOST:'127.0.0.1',FPS_INTERNAL_HOST:'127.0.0.1',FPS_BRIDGE_SECRET:'package-test-secret'},
  stdio:['ignore','pipe','pipe'],
});
try {
  const url=await new Promise((resolveUrl,reject)=>{
    const timer=setTimeout(()=>reject(new Error('FPS CLI startup timeout')),15000);
    child.once('error',reject);child.once('exit',code=>reject(new Error('FPS CLI exited '+code)));
    child.stdout.on('data',chunk=>{const match=String(chunk).match(/FPS server listening at (http:\/\/\S+)/);if(match){clearTimeout(timer);resolveUrl(match[1]);}});
  });
  const response=await fetch(url+'/health');assert.equal(response.status,200);assert.equal((await response.json()).ok,true);
  console.log('FPS CLI starts from resolved release path.');
} finally {if(child.exitCode===null && child.signalCode===null){child.kill();await new Promise(resolveExit=>child.once('exit',resolveExit));}rmSync(temp,{recursive:true,force:true});}