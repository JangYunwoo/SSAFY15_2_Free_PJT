import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';

const output = resolve(process.argv[2] || 'docs/evidence/casino-friends-release'); mkdirSync(output, { recursive: true });
const base = process.argv[3] || 'http://127.0.0.1:5189';
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9474', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'poker-friends-ui-'))}`, '--no-first-run', '--no-default-browser-check', 'about:blank'], { windowsHide: true, stdio: 'ignore' });
const pending = new Map(), errors = []; let socket, id = 0, session;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  let endpoint; for (let n = 0; n < 80; n++) { try { endpoint = await (await fetch('http://127.0.0.1:9474/json/version')).json(); break; } catch { await pause(150); } } assert.ok(endpoint, 'Chrome starts');
  socket = new WebSocket(endpoint.webSocketDebuggerUrl); await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = ({ data }) => { const message = JSON.parse(data); if (message.id) { const call = pending.get(message.id); if (call) { pending.delete(message.id); clearTimeout(call.timer); message.error ? call.reject(new Error(JSON.stringify(message.error))) : call.resolve(message.result); } } else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text); };
  const send = (method, params = {}, target = session) => new Promise((resolve, reject) => { const key = ++id, timer = setTimeout(() => reject(new Error('CDP timeout ' + method)), 20000); pending.set(key, { resolve, reject, timer }); socket.send(JSON.stringify({ id: key, method, params, ...(target ? { sessionId: target } : {}) })); });
  const evaluate = async expression => { const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails)); return result.result.value; };
  const waitFor = async (expression, label) => { for (let n = 0; n < 80; n++) { if (await evaluate(expression)) return; await pause(100); } throw new Error('Timed out: ' + label); };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }); session = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId; await send('Page.enable'); await send('Runtime.enable');
  const report = { kind: 'Production components with fixed API responses; no live backend or real six-client session', screens: [], checks: [] };
  const capture = async name => { const result = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(output, name + '.png'), Buffer.from(result.data, 'base64')); };
  const setInput = (selector, value) => evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const load = async (width, height, view = '') => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await send('Page.navigate', { url: base + '/tests/fixtures/poker-friends.html' + (view ? '?view=' + view : '') }); await waitFor('!!window.pokerFixture && !!document.querySelector(".poker-friends")', 'fixture load'); await evaluate('document.fonts.ready.then(()=>true)'); };
  const inspect = () => evaluate(`(()=>{const nodes=[...document.querySelectorAll('.poker-seat,.poker-board,.poker-my-cards,.poker-my-info,.poker-turn,.poker-actions,.poker-raise-control,.poker-next-actions,.poker-room-chat,.poker-winner-flash')].filter(n=>{const r=n.getBoundingClientRect();return r.height>0&&r.width>0&&getComputedStyle(n).visibility!=='hidden'});const overlaps=[];for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){const a=nodes[i].getBoundingClientRect(),b=nodes[j].getBoundingClientRect();if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)overlaps.push([nodes[i].className,nodes[j].className])}const panel=document.querySelector('.poker-friends').getBoundingClientRect();return{seats:document.querySelectorAll('.poker-seat').length+1,overlaps,overflow:document.documentElement.scrollWidth>innerWidth,ownCards:document.querySelectorAll('.poker-my-cards [data-hidden="false"]').length,opponentCards:document.querySelectorAll('.poker-seat [data-hidden="false"]').length,rankSize:parseFloat(getComputedStyle(document.querySelector('.poker-my-cards .oa-index b')).fontSize),outside:nodes.filter(n=>{const r=n.getBoundingClientRect();return r.left<panel.left-1||r.right>panel.right+1||r.top<panel.top-1||r.bottom>panel.bottom+1}).map(n=>n.className),chatControlsOutside:[...document.querySelectorAll('.poker-room-chat[data-open] input,.poker-room-chat[data-open] form button')].filter(n=>{const a=document.querySelector('.poker-room-chat').getBoundingClientRect(),b=n.getBoundingClientRect();return b.top<a.top-1||b.bottom>a.bottom+1||b.right>a.right+1||b.left<a.left-1}).map(n=>n.tagName)}})()`);
  const checkLayout = check => { assert.equal(check.seats, 6); assert.deepEqual(check.overlaps, []); assert.deepEqual(check.outside, []); assert.deepEqual(check.chatControlsOutside, []); assert.equal(check.overflow, false); assert.equal(check.ownCards, 2); assert.ok(check.rankSize >= 24); };

  for(const [width,height,dpr,scale] of [[1920,990,1,1.5],[1280,650,2,1.5],[960,480,2,1.1],[960,540,2,2],[1280,720,2,1.1],[1440,1040,1,1],[390,844,3,1]]){
    await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:dpr,mobile:false});
    await send('Page.navigate',{url:base+'/tests/fixtures/poker-friends.html?hudScale='+scale});
    await waitFor('!!window.pokerFixture&&!!document.querySelector(".poker-my-cards")','scaled game');await pause(1000);
    for(const state of ['playing','showdown']){
      if(state==='showdown'){await evaluate("window.pokerFixture.nextHand('showdown')");await pause(500);}
      const metrics=await inspect();assert.deepEqual(metrics.overlaps,[],JSON.stringify({width,height,dpr,scale,state,overlaps:metrics.overlaps}));assert.equal(metrics.overflow,false);
      for(const selector of ['.poker-my-cards','.poker-actions button','.poker-friends-footer button']){
        if(state==='showdown'&&selector.includes('poker-actions'))continue;
        assert.ok(await evaluate('(()=>{const e=document.querySelector('+JSON.stringify(selector)+');e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect(),p=document.querySelector(".poker-friends").getBoundingClientRect();return r.top>=p.top&&r.bottom<=p.bottom&&r.left>=p.left&&r.right<=p.right})()'),'control reachable '+selector);
      }
      report.screens.push({width,height,dpr,hudScale:scale,state,overlaps:metrics.overlaps,overflow:metrics.overflow});
      await evaluate('document.querySelector(".poker-friends").scrollTop=0');await capture(width+'x'+height+'-dpr'+dpr+'-hud'+scale+'-'+state);
    }
  }
  report.errors=errors;assert.deepEqual(errors,[]);writeFileSync(join(output,'ui-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(failure){writeFileSync(join(output,'failure.json'),JSON.stringify({message:failure.message,errors},null,2));throw failure;}
finally{if(socket?.readyState===1){socket.send(JSON.stringify({id:++id,method:'Browser.close'}));await pause(150);}socket?.close();chrome.kill();}
