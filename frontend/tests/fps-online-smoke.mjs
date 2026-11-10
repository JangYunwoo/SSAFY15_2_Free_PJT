import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const output = resolve(process.env.FPS_ONLINE_OUTPUT || '../docs/evidence/fps-arsenal-20261103/online');
await mkdir(output,{recursive:true});
const options = { headless:true, ...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH}:{}) };
const url = (process.env.FPS_ONLINE_URL || 'http://127.0.0.1:5278') + '/fps-online.html';
const report = { passed:false,method:'Two independent Chromium processes, real HTTP/SSE authority, real UI room actions, keyboard input and browser pointer lock. Aim and gameplay mouse buttons use MouseEvent input. The test harness isolates native mousemove events because raw headless pointer lock also receives concurrent host mouse movement. Only reconnect credentials are restored; no position, health, score, clock or combat state is injected.',checks:[],errors:[],milestones:[],fireFrames:[],taps:[] };
const browsers = [];
const check = (name,value) => { assert.ok(value,name); report.checks.push(name); console.log(`PASS ${name}`); };
const snapshot = page => page.evaluate(()=>fpsOnline.snapshot());
const own = page => page.evaluate(()=>fpsOnline.snapshot()?.players.find(player=>player.id===fpsOnline.playerId));
const wait = (page,predicate,arg) => page.waitForFunction(predicate,arg,{timeout:30000,polling:25});
async function open(saved, preparedBrowser) {
  const browser = preparedBrowser || await chromium.launch(options);
  if (!preparedBrowser) browsers.push(browser);
  const context = await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'no-preference'});
  await context.addInitScript(()=>{
    window.mouseTrace=[]; window.isolatedMouseMoves=0;
    addEventListener('mousemove',event=>{
      mouseTrace.push({trusted:event.isTrusted,x:event.movementX,y:event.movementY,time:performance.now()});if(mouseTrace.length>30)mouseTrace.shift();
      if(event.isTrusted){isolatedMouseMoves++;event.stopImmediatePropagation();}
    },true);
  });
  if (saved) await context.addInitScript(saved=>sessionStorage.setItem('dongle-fps-duel-v1',saved),saved);
  const page = await context.newPage();
  page.on('request',request=>{
    if(!request.url().endsWith('/inputs'))return;
    for(const frame of request.postDataJSON()?.frames||[])if(frame.fireHeld){report.fireFrames.push(frame);if(report.fireFrames.length>32)report.fireFrames.shift();}
  });
  page.on('pageerror',error=>report.errors.push(error.message));
  await page.goto(url);
  await wait(page,()=>!!window.fpsOnline);
  await page.evaluate(() => {
    window.deadInputChecks = [];
    new MutationObserver(() => {
      if (fpsOnline.mode !== 'dead') return;
      const player = fpsOnline.snapshot().players.find(p => p.id === fpsOnline.playerId);
      if (deadInputChecks.some(check => check.lifeId === player.lifeId)) return;
      const canvas = document.getElementById('fps-canvas');
      canvas.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }));
      dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', bubbles: true }));
      dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', bubbles: true }));
      dispatchEvent(new MouseEvent('mouseup', { button: 0, bubbles: true }));
      deadInputChecks.push({ lifeId: player.lifeId, hp: player.hp, shots: player.actor.stats.shots });
    }).observe(document.getElementById('fps-ui'), { attributes: true, attributeFilter: ['data-screen'] });
  });
  return {browser,context,page};
}
async function enter(page) {
  await wait(page,()=>fpsOnline.mode==='ready');
  await page.bringToFront();
  await page.getByRole('button',{name:'대전 들어가기',exact:true}).click();
  await wait(page,()=>fpsOnline.locked&&fpsOnline.mode==='playing');
}
async function look(page,yaw,pitch=0,aiming=false) {
  const current=await page.evaluate(()=>fpsOnline.view());
  const delta=Math.atan2(Math.sin(yaw-current.yaw),Math.cos(yaw-current.yaw));
  const gain=aiming?.00115:.002;
  await page.evaluate(({dx,dy,yaw,pitch,current})=>{window.lookTrace={yaw,pitch,current,dx,dy,time:performance.now()};document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,movementX:dx,movementY:dy}));},{dx:-delta/gain,dy:(current.pitch-pitch)/gain,yaw,pitch,current});
  await wait(page,({yaw,pitch})=>{const view=fpsOnline.view();return Math.abs(Math.atan2(Math.sin(view.yaw-yaw),Math.cos(view.yaw-yaw)))<.003&&Math.abs(view.pitch-pitch)<.003;},{yaw,pitch});
}
async function aimAtPeer(page,head=false) {
  const state=await snapshot(page), id=await page.evaluate(()=>fpsOnline.playerId);
  const me=state.players.find(player=>player.id===id).actor.player, peer=state.players.find(player=>player.id!==id).actor.player;
  const dx=peer.x-me.x,dz=peer.z-me.z,dy=peer.y+(head?peer.eyeHeight:peer.eyeHeight*.6)-(me.y+me.eyeHeight);
  await look(page,Math.atan2(-dx,-dz),Math.atan2(dy,Math.hypot(dx,dz)),true);
}
async function button(page,type,right=false) { await page.locator('#fps-canvas').dispatchEvent(type,{button:right?2:0,buttons:type==='mousedown'?(right?2:1):0,bubbles:true}); }
async function tap(page) {
  await page.locator('#fps-canvas').evaluate(canvas=>{
    canvas.dispatchEvent(new MouseEvent('mousedown',{button:0,buttons:1,bubbles:true}));
    canvas.dispatchEvent(new MouseEvent('mouseup',{button:0,buttons:0,bubbles:true}));
  });
  report.taps.push(await page.evaluate(()=>fpsOnline.network()));
}
async function walkTo(page,x,z) {
  for(let attempt=0;attempt<100;attempt++) {
    const p=(await own(page)).actor.player, distance=Math.hypot(x-p.x,z-p.z);
    if(distance<.18)return;
    await look(page,Math.atan2(-(x-p.x),-(z-p.z)));
    await page.keyboard.down('KeyW'); await page.waitForTimeout(Math.min(160,Math.max(35,distance/5*1000*.7))); await page.keyboard.up('KeyW');
    const seq=await page.evaluate(()=>fpsOnline.network().seq);
    await wait(page,seq=>fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId).ack>=seq,seq);
    await page.waitForTimeout(70);
  }
  assert.fail('native movement reached its destination');
}
let a,b;
try {
  a=await open(); b=await open();
  await a.page.locator('[name=name]').fill('골목 파랑');
  await a.page.getByRole('button',{name:'방 만들기',exact:true}).click();
  await wait(a.page,()=>fpsOnline.mode==='waiting');
  const code=(await snapshot(a.page)).roomCode;
  check('first browser creates a real waiting room',/^[A-Z0-9]{6}$/.test(code));
  await a.page.screenshot({path:resolve(output,'01-waiting.png')});
  await b.page.locator('[name=name]').fill('골목 주황'); await b.page.locator('[name=code]').fill(code);
  await b.page.getByRole('button',{name:'참가하기',exact:true}).click();
  await wait(a.page,()=>fpsOnline.snapshot()?.phase==='playing'&&fpsOnline.snapshot().players.length===2);
  await wait(b.page,()=>fpsOnline.snapshot()?.phase==='playing');
  check('two independent browsers share two server players',(await snapshot(b.page)).roomCode===code);
  const idA=await a.page.evaluate(()=>fpsOnline.playerId),idB=await b.page.evaluate(()=>fpsOnline.playerId);
  check('two browsers own distinct seats',idA!==idB);
  await enter(a.page); await enter(b.page);
  const startA=(await own(a.page)).actor.player;
  await a.page.keyboard.down('KeyA'); await a.page.waitForTimeout(300); await a.page.keyboard.up('KeyA');
  await wait(b.page,id=>fpsOnline.snapshot().players.find(player=>player.id===id).actor.player.x<-.7,idA);
  check('opponent observes authoritative movement',(await own(a.page)).actor.player.x<startA.x-.7);
  await a.page.keyboard.press('Space');
  await wait(b.page,id=>fpsOnline.snapshot().players.find(player=>player.id===id).actor.player.y>.3,idA);
  check('opponent observes a 3D jump',true);
  await wait(a.page,()=>fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId).actor.player.grounded);
  await button(a.page,'mousedown',true); await aimAtPeer(a.page); await tap(a.page);
  await wait(b.page,()=>fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId).hp===75);
  await wait(a.page,id=>fpsOnline.snapshot().players.find(player=>player.id===id).hp===75,idB);
  const hitA=(await snapshot(a.page)).events.filter(event=>event.type==='hit'&&event.actorId===idA&&event.targetId===idB).at(-1);
  const hitB=(await snapshot(b.page)).events.filter(event=>event.type==='hit'&&event.actorId===idA&&event.targetId===idB).at(-1);
  check('both browsers receive the same hit ID and 25 damage',hitA?.eventId===hitB?.eventId&&hitA.damage===25);
  await a.page.keyboard.press('KeyR');
  await wait(a.page,()=>fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId).actor.rifle.phase==='reloading');
  check('server owns magazine during reload',(await own(a.page)).actor.rifle.magazine===29);
  await wait(a.page,()=>fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId).actor.rifle.magazine===30);
  check('server completes reload and consumes reserve',(await own(a.page)).actor.rifle.reserve===149);
  await button(a.page,'mouseup',true);
  await walkTo(b.page,4,-4.3);
  await b.page.keyboard.down('KeyC');
  await wait(a.page,id=>fpsOnline.snapshot().players.find(player=>player.id===id).actor.player.stance==='crouched',idB);
  await button(a.page,'mousedown',true); await aimAtPeer(a.page); await tap(a.page); await a.page.waitForTimeout(350);
  check('low cover blocks damage to a crouched opponent',(await own(b.page)).hp===75);
  await b.page.screenshot({path:resolve(output,'02-cover.png')});
  await b.page.keyboard.up('KeyC');
  await wait(b.page,()=>fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId).actor.player.stance==='standing');
  await aimAtPeer(a.page,true); await tap(a.page);
  await wait(b.page,()=>fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId).hp===50);
  check('standing exposes the opponent above the same cover',true);
  await button(a.page,'mouseup',true); await walkTo(b.page,0,-13);
  for(let kill=1;kill<=3;kill++) {
    const life=(await own(b.page)).lifeId;
    await button(a.page,'mousedown',true); await aimAtPeer(a.page);
    report.milestones.push({beforeKill:kill,view:await a.page.evaluate(()=>fpsOnline.view()),state:await snapshot(a.page)});
    await button(a.page,'mousedown');
    await wait(a.page,kills=>fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId).kills===kills,kill);
    await button(a.page,'mouseup'); await button(a.page,'mouseup',true);
    if (kill < 3) await wait(b.page,life=>deadInputChecks.some(check=>check.lifeId===life),life);
    else await wait(b.page,()=>fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId).hp===0);
    const deathA=(await snapshot(a.page)).events.filter(event=>event.type==='death'&&event.targetId===idB).at(-1),deathB=(await snapshot(b.page)).events.filter(event=>event.type==='death'&&event.targetId===idB).at(-1);
    check(`kill ${kill} has one shared death event`,deathA?.eventId===deathB?.eventId);
    report.milestones.push({kill,attacker:await own(a.page),victim:await own(b.page)});
    if(kill<3) {
      const attempt=await b.page.evaluate(life=>deadInputChecks.find(check=>check.lifeId===life),life);
      check(`dead player cannot fire ${kill}`,attempt.hp===0&&attempt.shots===0&&(await own(b.page)).actor.stats.shots===0);
      await b.page.screenshot({path:resolve(output,`03-death-${kill}.png`)});
      await wait(b.page,oldLife=>{const me=fpsOnline.snapshot().players.find(player=>player.id===fpsOnline.playerId);return me.lifeId>oldLife&&me.hp===100;},life);
      check(`respawn ${kill} restores health and rifle`,(await own(b.page)).actor.rifle.magazine===30);
      if(!await b.page.evaluate(()=>fpsOnline.locked))await enter(b.page);
    }
  }
  await wait(a.page,()=>fpsOnline.mode==='result'); await wait(b.page,()=>fpsOnline.mode==='result');
  check('both browsers finish at three kills',(await snapshot(a.page)).winnerId===idA&&(await snapshot(b.page)).winnerId===idA);
  await a.page.screenshot({path:resolve(output,'04-winner.png')}); await b.page.screenshot({path:resolve(output,'05-result-peer.png')});
  const epoch=(await snapshot(a.page)).epoch;
  await a.page.getByRole('button',{name:'재경기 동의',exact:true}).click();
  await wait(a.page,()=>fpsOnline.snapshot().rematchVotes.length===1);
  check('one rematch vote does not restart the round',(await snapshot(a.page)).epoch===epoch);
  await b.page.getByRole('button',{name:'재경기 동의',exact:true}).click();
  await wait(a.page,old=>fpsOnline.snapshot().epoch===old+1,epoch); await wait(b.page,old=>fpsOnline.snapshot().epoch===old+1,epoch);
  check('both votes reset health and scores',(await snapshot(a.page)).players.every(player=>player.hp===100&&player.kills===0));
  await enter(a.page); await enter(b.page);
  await a.page.screenshot({path:resolve(output,'06-rematch.png')});
  const credentials=await b.page.evaluate(()=>sessionStorage.getItem('dongle-fps-duel-v1'));
  const replacementBrowser=await chromium.launch(options); browsers.push(replacementBrowser);
  await b.browser.close();
  await wait(a.page,()=>fpsOnline.snapshot().pausedForReconnect);
  const pausedTime=(await snapshot(a.page)).time; await a.page.waitForTimeout(250);
  check('disconnect freezes combat time',(await snapshot(a.page)).time===pausedTime);
  b=await open(credentials,replacementBrowser);
  await wait(b.page,()=>fpsOnline.snapshot()?.players.some(player=>player.id===fpsOnline.playerId));
  await wait(a.page,()=>!fpsOnline.snapshot().pausedForReconnect);
  check('reconnected browser restores its reserved seat',await b.page.evaluate(()=>fpsOnline.playerId)===idB);
  for(const page of [a.page,b.page])if(await page.evaluate(()=>fpsOnline.mode==='ready'))await enter(page);
  await a.page.keyboard.press('Escape');
  await wait(a.page,()=>fpsOnline.mode==='pause');
  const before=(await snapshot(a.page)).time; await a.page.waitForTimeout(180);
  check('online menu does not pause the server',(await snapshot(a.page)).time>before);
  await a.page.getByRole('button',{name:'계속 대전하기',exact:true}).click(); await wait(a.page,()=>fpsOnline.locked);
  for(const [width,height]of [[1280,720],[2560,1080],[390,844],[844,390]]) {
    await a.page.setViewportSize({width,height}); await a.page.waitForTimeout(100);
    const layout=await a.page.locator('.fps-hud').evaluate(root=>{
      const boxes=['.fps-duel-score','.fps-weapon-slots','.fps-weapon'].map(selector=>root.querySelector(selector).getBoundingClientRect());
      return boxes.every(r=>r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight)&&document.documentElement.scrollWidth<=innerWidth;
    });
    check(`online HUD stays inside ${width}x${height}`,layout);
    await a.page.screenshot({path:resolve(output,`hud-${width}x${height}.png`)});
  }
  check('both browsers have no unhandled page errors',report.errors.length===0);
  report.isolatedHostMouseMoves=await Promise.all([a.page,b.page].map(page=>page.evaluate(()=>isolatedMouseMoves)));
  report.passed=true;
} catch(error) {
  report.failure=error.stack;
  report.failureState={};
  for(const [name,target]of [['a',a],['b',b]])if(target?.page&&!target.page.isClosed()) {
    report.failureState[name]=await target.page.evaluate(()=>({state:fpsOnline.snapshot(),view:fpsOnline.view(),network:fpsOnline.network(),mode:fpsOnline.mode,locked:fpsOnline.locked,mouseTrace,lookTrace:window.lookTrace})).catch(()=>null);
    await target.page.screenshot({path:resolve(output,`failure-${name}.png`)}).catch(()=>{});
  }
  throw error;
} finally {
  await writeFile(resolve(output,'two-browser-check.json'),JSON.stringify(report,null,2));
  for(const browser of browsers)await browser.close().catch(()=>{});
  console.log(JSON.stringify({passed:report.passed,checks:report.checks,errors:report.errors,failure:report.failure},null,2));
}
