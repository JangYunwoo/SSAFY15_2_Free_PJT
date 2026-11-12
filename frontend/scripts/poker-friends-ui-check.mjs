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
  const waitFor = async (expression, label) => { for (let n = 0; n < 120; n++) { if (await evaluate(expression)) return; await pause(100); } throw new Error('Timed out: ' + label + (errors.length ? ' · ' + errors.join('; ') : '')); };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }); session = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId; await send('Page.enable'); await send('Runtime.enable');
  const report = { kind: 'Production components with fixed API responses; no live backend or real six-client session', screens: [], checks: [] };
  const capture = async name => { const result = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(output, name + '.png'), Buffer.from(result.data, 'base64')); };
  const setInput = (selector, value) => evaluate(`(()=>{const input=document.querySelector(${JSON.stringify(selector)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  const load = async (width, height, view = '') => { await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }); await send('Page.navigate', { url: base + '/tests/fixtures/poker-friends.html' + (view ? '?view=' + view : '') }); await waitFor('!!window.pokerFixture && !!document.querySelector(".poker-friends")', 'fixture load'); await evaluate('document.fonts.ready.then(()=>true)'); };
  const inspect = () => evaluate(`(()=>{const nodes=[...document.querySelectorAll('.poker-seat,.poker-board,.poker-my-cards,.poker-my-info,.poker-turn,.poker-actions,.poker-raise-control,.poker-next-actions,.poker-room-chat,.poker-winner-flash')].filter(n=>{const r=n.getBoundingClientRect();return r.height>0&&r.width>0&&getComputedStyle(n).visibility!=='hidden'});const overlaps=[];for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){const a=nodes[i].getBoundingClientRect(),b=nodes[j].getBoundingClientRect();if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)overlaps.push([nodes[i].className,nodes[j].className])}const panel=document.querySelector('.poker-friends').getBoundingClientRect();return{seats:document.querySelectorAll('.poker-seat').length+1,overlaps,overflow:document.documentElement.scrollWidth>innerWidth,ownCards:document.querySelectorAll('.poker-my-cards [data-hidden="false"]').length,opponentCards:document.querySelectorAll('.poker-seat [data-hidden="false"]').length,rankSize:parseFloat(getComputedStyle(document.querySelector('.poker-my-cards .oa-index b')).fontSize),outside:nodes.filter(n=>{const r=n.getBoundingClientRect();return r.left<panel.left-1||r.right>panel.right+1||r.top<panel.top-1||r.bottom>panel.bottom+1}).map(n=>n.className),chatControlsOutside:[...document.querySelectorAll('.poker-room-chat[data-open] input,.poker-room-chat[data-open] form button')].filter(n=>{const a=document.querySelector('.poker-room-chat').getBoundingClientRect(),b=n.getBoundingClientRect();return b.top<a.top-1||b.bottom>a.bottom+1||b.right>a.right+1||b.left<a.left-1}).map(n=>n.tagName)}})()`);
  const checkLayout = check => { assert.equal(check.seats, 6); assert.deepEqual(check.overlaps, []); assert.deepEqual(check.outside, []); assert.deepEqual(check.chatControlsOutside, []); assert.equal(check.overflow, false); assert.equal(check.ownCards, 2); assert.ok(check.rankSize >= 24); };
  for (const [width, height] of [[1440, 1040], [1280, 800], [1024, 768], [768, 1024], [390, 844], [360, 800]]) {
    await load(width, height); await waitFor('!!document.querySelector(".poker-my-cards")', 'game view'); await pause(900);
    const wasOpen=await evaluate('document.querySelector(".poker-chat-toggle").getAttribute("aria-expanded")==="true"');
    if(!wasOpen)await evaluate('document.querySelector(".poker-chat-toggle").click()');
    await pause(100);
    if(width<=1150)assert.ok(await evaluate('getComputedStyle(document.querySelector(".poker-chat-toggle span"),"::after").content.includes("접기")'),'open chat offers collapse');
    await evaluate('window.pokerFixture.setChat(0)'); await waitFor('document.querySelectorAll(".poker-chat-line").length===0','empty chat');
    const composer=()=>evaluate('(()=>{const input=document.querySelector(".poker-room-chat input"),r=input.getBoundingClientRect(),chat=document.querySelector(".poker-room-chat").getBoundingClientRect(),leave=document.querySelector(".poker-friends-footer button").getBoundingClientRect();return {top:r.top,bottom:r.bottom,chatBottom:chat.bottom,leaveTop:leave.top,value:input.value}})()');
    const before=await composer();
    await setInput('.poker-room-chat input','입력 중인 메시지');
    for(const count of [1,30]){
      await evaluate(`window.pokerFixture.setChat(${count})`); await waitFor(`document.querySelectorAll(".poker-chat-line").length===${count}`,'chat history');
      const after=await composer();
      assert.ok(Math.abs(after.top-before.top)<1,`chat input moved at ${width}px: ${before.top} → ${after.top}`);
      assert.equal(after.value,'입력 중인 메시지');
      assert.ok(after.leaveTop-after.bottom>=0&&after.leaveTop-after.bottom<36,'composer stays directly above leave');
      assert.ok(after.chatBottom-after.bottom>=0&&after.chatBottom-after.bottom<16,'composer stays at chat bottom');
      checkLayout(await inspect());
    }
    assert.ok(await evaluate('(()=>{const log=document.querySelector(".poker-chat-log");return log.scrollHeight>log.clientHeight&&log.scrollTop+log.clientHeight>=log.scrollHeight-2})()'),'only the chat history scrolls and follows new messages');
    await evaluate('window.pokerFixture.failChat=true;document.querySelector(".poker-room-chat form").requestSubmit()');
    await waitFor('!!document.querySelector(".poker-chat-error")','chat send error');
    assert.ok(Math.abs((await composer()).top-before.top)<1,'send failure keeps composer fixed');
    assert.equal((await composer()).value,'입력 중인 메시지');
    await evaluate('window.pokerFixture.failChat=false;document.querySelector(".poker-room-chat form").requestSubmit()');
    await waitFor('!document.querySelector(".poker-chat-error")&&document.querySelector(".poker-room-chat input").value===""','chat retry');
    assert.ok(Math.abs((await composer()).top-before.top)<1,'send success keeps composer fixed');
    await capture(`${width}x${height}-chat-anchor`);
    if(!wasOpen){await evaluate('document.querySelector(".poker-chat-toggle").click()');assert.ok(await evaluate('document.querySelector(".poker-chat-toggle").getAttribute("aria-expanded")==="false"&&getComputedStyle(document.querySelector(".poker-chat-toggle span"),"::after").content.includes("펼치기")'),'closed chat offers expand');}
    let check = await inspect(); checkLayout(check); assert.equal(check.opponentCards, 0); await capture(`${width}x${height}-playing`); report.screens.push({ width, height, state: 'playing', ...check });
    await evaluate(`document.querySelector('.poker-settings-trigger').click()`);
    await waitFor('document.querySelector("#pokerSettingsTitle")?.closest("dialog")?.open','settings popup');
    assert.ok(await evaluate(`(()=>{const r=document.querySelector('#pokerSettingsTitle').closest('dialog').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()`),'settings dialog fits viewport');
    await setInput('.poker-create-dialog input','새로운 방');
    await evaluate(`Array.from(document.querySelectorAll('.poker-create-dialog fieldset:nth-of-type(2) button')).find(b=>b.textContent==='5').click()`);
    await evaluate(`Array.from(document.querySelectorAll('.poker-create-dialog fieldset:nth-of-type(3) button')).find(b=>b.textContent==='500').click()`);
    await evaluate(`Array.from(document.querySelectorAll('.poker-create-dialog fieldset:nth-of-type(1) button')).find(b=>b.textContent==='칩').click()`); await capture(`${width}x${height}-settings`);await evaluate(`document.querySelector('.poker-create-dialog form').requestSubmit()`);
    await waitFor(`document.querySelector('.poker-settings-pending')?.textContent.includes('새로운 방')`,'pending settings visible');
    assert.ok(await evaluate("document.querySelector('.poker-settings-pending').textContent.includes('500칩')")); checkLayout(await inspect());
    await evaluate("window.pokerFixture.setCurrency('LOUNGE_CHIP')"); await waitFor("!!document.querySelector('.poker-pot img[src*=casino-chip]')", 'chip pot'); checkLayout(await inspect());
    await evaluate("window.pokerFixture.nextHand('showdown')"); await waitFor('!!document.querySelector(".poker-winner-flash")', 'winner appears'); await pause(450);
    assert.equal(await evaluate("getComputedStyle(document.querySelector('.poker-winner-flash')).visibility"), 'visible'); assert.equal(await evaluate("getComputedStyle(document.querySelector('.poker-winner-flash')).pointerEvents"), 'none');
    check = await inspect(); checkLayout(check); assert.equal(check.opponentCards, 8); await capture(`${width}x${height}-showdown`); report.screens.push({ width, height, state: 'showdown-winner', ...check });
    await waitFor('!document.querySelector(".poker-winner-flash")', 'winner disappears');
  }
  report.checks.push('six screen sizes show all six seats without overlap, including the central winner');
  report.checks.push('settings popup fits and pending settings preserve six-player layout');
  report.checks.push('at six sizes, empty/one/30-message chat, send failure and retry preserve the composer above leave and keep drafts');
  await evaluate("window.pokerFixture.nextHand('won')"); await waitFor('!!document.querySelector(".poker-winner-flash")', 'own win'); await pause(400); checkLayout(await inspect()); await capture('mobile-own-win'); assert.ok(await evaluate("document.querySelector('.poker-own-win').textContent.includes('120냥')"));
  await waitFor('!document.querySelector(".poker-winner-flash")', 'own win expires'); await evaluate("window.pokerFixture.setState('won')"); await pause(1000); assert.equal(await evaluate('!!document.querySelector(".poker-winner-flash")'), false); report.checks.push('2200 ms announcement does not replay when the same hand is polled again');
  await evaluate("window.pokerFixture.nextHand('split')"); await waitFor('!!document.querySelector(".poker-winner-flash")', 'split pots'); assert.ok(await evaluate("document.querySelector('.poker-winner-flash').textContent.includes('총 120냥')")); assert.ok(await evaluate("document.querySelector('.poker-winner-name').title.includes('오현민')")); report.checks.push('multiple server winners retain their names and use the total awarded amount');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }); await evaluate("window.pokerFixture.nextHand('showdown')"); await waitFor('document.querySelector(".poker-winner-flash")?.textContent.includes("WINNER")', 'reduced winner'); assert.equal(await evaluate("getComputedStyle(document.querySelector('.poker-winner-flash')).transform"), 'none'); report.checks.push('reduced motion removes winner scaling and translation'); await send('Emulation.setEmulatedMedia', { features: [] });
  await evaluate("window.pokerFixture.nextHand('playing')"); await waitFor('!!document.querySelector(".poker-actions")', 'playing again'); await evaluate("document.querySelector('.poker-chat-toggle[aria-expanded=\"false\"]')?.click()"); await pause(900); checkLayout(await inspect()); await capture('mobile-chat-open');
  await setInput('.poker-room-chat input', '친구들 안녕'); await pause(60); await evaluate("document.querySelector('.poker-room-chat form').requestSubmit()"); await waitFor("document.querySelector('.poker-chat-log').textContent.includes('친구들 안녕')", 'chat sends'); report.checks.push('production room chat sends and stays inside its row');
  await evaluate("document.querySelector('.casino-quick-exchange-trigger').focus();document.querySelector('.casino-quick-exchange-trigger').click()"); await waitFor('document.querySelector(".casino-quick-exchange")?.open', 'exchange'); await capture('mobile-exchange');
  await waitFor('!!document.querySelector(".casino-exchange-row .casino-exchange-button:not(:disabled)")', 'exchange ready');
  await evaluate('document.querySelector(".casino-exchange-row .casino-exchange-button").click()');
  await waitFor('document.querySelector(".poker-chip-wallet")?.textContent.includes("2,401")', 'chip wallet refresh');
  const key = async (name, shift = false) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key: name, code: name, windowsVirtualKeyCode: name === 'Escape' ? 27 : name === 'Tab' ? 9 : 0, modifiers: shift ? 8 : 0 }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code: name, windowsVirtualKeyCode: name === 'Escape' ? 27 : name === 'Tab' ? 9 : 0, modifiers: shift ? 8 : 0 }); };
  await key('Escape'); assert.equal(await evaluate('!!document.querySelector(".casino-quick-exchange")'), false); assert.ok(await evaluate("document.activeElement.classList.contains('casino-quick-exchange-trigger')")); assert.ok(await evaluate('!!document.querySelector(".poker-my-dock")')); report.checks.push('chip exchange closes with Escape and restores focus while retaining the table');
  await evaluate("document.querySelector('.poker-friends-footer button').focus()"); await key('Tab'); assert.ok(await evaluate("document.activeElement.classList.contains('casino-quick-exchange-trigger')")); report.checks.push('keyboard focus wraps inside the game');
  await evaluate('window.pokerFixture.chatDelay=800'); await setInput('.poker-room-chat input', '늦게 도착하는 채팅'); await pause(60); await evaluate("document.querySelector('.poker-room-chat form').requestSubmit()"); await pause(80); await evaluate("document.querySelector('.poker-friends-footer button').click()"); await waitFor('!!document.querySelector(".poker-friends-lobby")', 'leave'); await pause(1000); assert.equal(await evaluate('!!document.querySelector(".poker-my-dock")'), false); report.checks.push('late chat cannot restore a departed room');
  await load(1440, 900, 'lobby'); await waitFor('document.querySelectorAll(".poker-lobby-room").length===5', 'five rooms'); await capture('lobby-desktop'); assert.equal(await evaluate("document.querySelector('.poker-friends-lobby').textContent.includes('AI')"), false);
  assert.ok(await evaluate("(()=>{const button=document.querySelector('.poker-room-filters header button'),style=getComputedStyle(button);return style.borderTopWidth==='0px'&&style.boxShadow==='none'&&getComputedStyle(button,'::before').display==='none'})()"), 'filter reset has no decorative box'); report.checks.push('filter reset remains a plain text button without the enamel inner border');
  const filter = (nth, label) => evaluate(`Array.from(document.querySelectorAll('.poker-room-filters fieldset:nth-of-type(${nth}) button')).find(button=>button.textContent===${JSON.stringify(label)}).click()`);
  await filter(1, '200'); await filter(2, '3'); assert.equal(await evaluate('document.querySelectorAll(".poker-lobby-room").length'), 2);
  await evaluate("document.querySelector('.poker-create-trigger').click()"); await waitFor('document.querySelector(".poker-create-dialog")?.open', 'create popup'); assert.ok(await evaluate("document.activeElement.matches('.poker-create-dialog input')"));
  await setInput('.poker-create-dialog input', '친구와 반복 플레이'); await evaluate("Array.from(document.querySelectorAll('.poker-create-dialog fieldset:nth-of-type(2) button')).find(b=>b.textContent==='500').click();Array.from(document.querySelectorAll('.poker-create-dialog fieldset:last-of-type button')).find(b=>b.textContent==='5 라운드').click()"); await pause(60); await capture('create-popup'); await key('Escape'); await waitFor('!document.querySelector(".poker-create-dialog" )', 'popup closes'); assert.ok(await evaluate("document.activeElement.matches('.poker-create-trigger')")); assert.equal(await evaluate('document.querySelectorAll(".poker-lobby-room").length'), 2);
  await filter(1, '100'); await filter(2, '5'); assert.ok(await evaluate("document.querySelector('.poker-lobby-empty').textContent.includes('조건에 맞는 방이 없어요')")); await evaluate("document.querySelector('.poker-room-filters header button').click()"); assert.equal(await evaluate('document.querySelectorAll(".poker-lobby-room").length'), 5); report.checks.push('chip and round filters combine, reset and remain independent from creation settings');
  await evaluate("document.querySelector('.poker-create-trigger').click();window.pokerFixture.failCreate=true"); await waitFor('document.querySelector(".poker-create-dialog")?.open', 'retry popup'); await evaluate("document.querySelector('.poker-create-dialog form').requestSubmit()"); await waitFor("document.querySelector('.poker-create-dialog [role=alert]')?.textContent.includes('지갑이 부족')", 'create error'); assert.ok(await evaluate('document.querySelector(".poker-create-dialog").open')); await evaluate("window.pokerFixture.failCreate=false;document.querySelector('.poker-create-dialog form').requestSubmit()"); await waitFor('!!document.querySelector(".poker-my-dock")', 'successful create'); assert.deepEqual(await evaluate('window.pokerFixture.lastCreate'), { name: '친구와 반복 플레이', rounds: 5, buyIn: 500, currency: 'COIN' }); report.checks.push('failed creation preserves popup and settings; retry creates the configured room without AI');
  await load(390, 844, 'lobby'); await waitFor('document.querySelectorAll(".poker-lobby-room").length===5', 'mobile rooms'); await capture('lobby-mobile'); await evaluate("document.querySelector('.poker-create-trigger').click()"); await waitFor('document.querySelector(".poker-create-dialog")?.open', 'mobile create'); await capture('create-popup-mobile'); assert.ok(await evaluate("(()=>{const r=document.querySelector('.poker-create-dialog').getBoundingClientRect();return r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight})()")); report.checks.push('mobile popup fits the viewport');
  assert.deepEqual(await evaluate('window.pokerFixture.blocked'), []);
  for (const [width,height] of [[1440,1040],[1024,768],[390,844],[960,480]]) {
    await load(width,height); await evaluate("window.pokerFixture.setState('spectating')");
    await waitFor('!!document.querySelector(".poker-friends[data-spectating]")','spectator view');await pause(900);
    if(!await evaluate('document.querySelector(".poker-chat-toggle").getAttribute("aria-expanded")==="true"'))await evaluate("document.querySelector('.poker-chat-toggle').click()");
    await waitFor('!!document.querySelector(".poker-room-chat[data-open] input")','spectator chat open');
    const layout=await evaluate(`(()=>{const nodes=[...document.querySelectorAll('.poker-seat,.poker-board,.poker-street,.poker-pot,.poker-spectator-dock,.poker-room-chat')].filter(n=>{const r=n.getBoundingClientRect();return r.width>0&&r.height>0});const overlaps=[];for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){const a=nodes[i].getBoundingClientRect(),b=nodes[j].getBoundingClientRect();if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>1&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>1)overlaps.push([nodes[i].className,nodes[j].className])}return{seats:document.querySelectorAll('.poker-seat').length,overlaps,overflow:document.documentElement.scrollWidth>innerWidth,disabled:document.querySelector('.poker-spectator-dock button').disabled,cards:document.querySelectorAll('.poker-seat [data-hidden="false"]').length}})()`);
    assert.equal(layout.seats,6);assert.deepEqual(layout.overlaps,[]);assert.equal(layout.overflow,false);assert.equal(layout.disabled,true);assert.equal(layout.cards,0);
    await evaluate("document.querySelector('.poker-spectator-dock button').scrollIntoView({block:'nearest'})");await capture(`spectating-${width}x${height}`);
    await evaluate("document.querySelector('.poker-room-chat input').scrollIntoView({block:'nearest'})");await setInput('.poker-room-chat input','관전 중 인사');
    await evaluate("document.querySelector('.poker-room-chat form').requestSubmit()");await waitFor("document.querySelector('.poker-chat-log').textContent.includes('관전 중 인사')",'spectator chat sends');
    for(const selector of ['.poker-room-chat input','.poker-friends-footer button']){
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest'})`);
      assert.ok(await evaluate(`(()=>{const element=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(),panel=document.querySelector('.poker-friends').getBoundingClientRect();return element.top>=panel.top-1&&element.bottom<=panel.bottom+1})()`),'spectator controls remain reachable');
    }
    await evaluate("window.pokerFixture.setState('spectating-showdown')");await waitFor('document.querySelector(".poker-spectator-dock button")?.disabled===false','spectator can join after round');
    await evaluate("document.querySelector('.poker-spectator-dock button').click()");await waitFor('!!document.querySelector(".poker-my-dock")','spectator joined');
  }
  report.checks.push('six occupied seats remain visible to spectators without overlap; joining is enabled only after the round');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1040, deviceScaleFactor: 1, mobile: false });
  for (const game of ['sicbo', 'roulette', 'baccarat', 'blackjack']) {
    await send('Page.navigate', { url: base + '/tests/fixtures/casino-panels-live.html?panel=lounge&lowBalance&exchangeTest' });
    const selector = `[data-testid="game-${game}"]`;
    await waitFor(`document.querySelector(${JSON.stringify(selector)})?.getAttribute('aria-disabled')==='false'`, 'lounge ready');
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await waitFor('!!document.querySelector(".cl-controls")', 'game controls');
    assert.ok(await evaluate("(()=>{const buttons=document.querySelectorAll('.casino-quick-exchange-trigger');return buttons.length===1&&buttons[0].matches('button.cl-wallet')&&!!buttons[0].querySelector('canvas')&&!!buttons[0].getAttribute('aria-label')})()"), 'wallet is the only exchange button');
    if(game==='sicbo') await capture('wallet-sicbo');
    await evaluate("document.querySelector('.cl-wallet').focus()");
    await evaluate("document.querySelector('.casino-quick-exchange-trigger').click()");
    await waitFor(`!!document.querySelector('[aria-label="카지노 칩 교환 수량"]')`, 'buy input');
    await setInput('[aria-label="카지노 칩 교환 수량"]', '100'); await pause(60);
    await evaluate("document.querySelector('.casino-exchange-row:first-child .casino-exchange-button').click()");
    await waitFor(`document.querySelector('[aria-label="칩 교환 닫기"]')?.disabled`, 'exchange busy');
    await key('Escape'); assert.ok(await evaluate('document.querySelector(".casino-quick-exchange").open')); await evaluate('window.casinoFixture.releaseExchange()');
    await waitFor('document.querySelector(".cl-wallet strong").textContent==="150"', 'bought chips visible');
    await key('Escape'); await pause(80); assert.equal(await evaluate('!!document.querySelector(".casino-quick-exchange")'), false); assert.ok(await evaluate("document.activeElement.matches('.cl-wallet')"));
    await evaluate("document.querySelector('[data-testid=\"chip-100\"]').click()"); await pause(60);
    await evaluate("document.querySelector('.cl-bet:not(:disabled)').click()");
    assert.equal(await evaluate("document.querySelector('.cl-draft strong').textContent"), '100');
    await evaluate("document.querySelector('[data-testid=chip-10]').click()");
    await waitFor("document.querySelector('[data-testid=chip-10]').getAttribute('aria-pressed')==='true'", 'chip selection');
    assert.equal(await evaluate("document.querySelector('.cl-bet:not(:disabled)').dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}))"), false);
    await waitFor("document.querySelector('.cl-draft strong').textContent==='90'", 'right click decreases bet');
    await evaluate("document.querySelector('.cl-bet:not(:disabled)').click()");
    await waitFor("document.querySelector('.cl-draft strong').textContent==='100'", 'left click restores bet');
    await evaluate("document.querySelector('.casino-quick-exchange-trigger').click()");
    await waitFor(`!!document.querySelector('[aria-label="냥 교환 수량"]')`, 'sell input');
    await setInput('[aria-label="냥 교환 수량"]', '100'); await pause(60);
    await evaluate("document.querySelector('.casino-exchange-row:last-child .casino-exchange-button').click()");
    await waitFor(`document.querySelector('[aria-label="칩 교환 닫기"]')?.disabled`, 'sell busy'); await evaluate('window.casinoFixture.releaseExchange()');
    await waitFor('document.querySelector(".cl-wallet strong").textContent==="50"', 'sold chips visible');
    await key('Escape'); await pause(80);
    assert.equal(await evaluate("document.querySelector('.cl-draft strong').textContent"), '100');
    assert.ok(await evaluate(`document.querySelector('[data-testid="bet-start"]').disabled`));
    await evaluate("document.querySelector('[data-testid=chip-100]').click()");
    await waitFor("document.querySelector('[data-testid=chip-100]').getAttribute('aria-pressed')==='true'", 'chip selection');
    await evaluate("document.querySelector('.cl-bet:not(:disabled)').dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true}))");
    await waitFor("document.querySelector('.cl-draft strong').textContent==='0'", 'right click works with insufficient balance');
    assert.deepEqual(await evaluate('window.casinoFixture.blocked'), []);
  }
  report.checks.push('four lounge games use the animated wallet as the only exchange button, restore focus and refresh balances without clearing drafts');

  for (const [width, height] of [[1440,1040],[1280,800],[1024,768],[768,1024],[390,844],[360,800]]) {
    await load(width,height);
    await evaluate("import('/src/i18n.js').then(({i18n})=>i18n.set('en'))");
    await pause(900); let check=await inspect(); checkLayout(check);
    report.screens.push({width,height,state:'playing-en',...check});
    await evaluate("window.pokerFixture.nextHand('showdown')");
    await waitFor('!!document.querySelector(".poker-winner-flash")','English winner');
    await pause(450); check=await inspect(); checkLayout(check);
    report.screens.push({width,height,state:'showdown-en',...check});
  }
  report.checks.push('English also keeps all six seats, cards, controls and chat separate at all six sizes');

  assert.deepEqual(errors, []); report.errors = errors; writeFileSync(join(output, 'ui-report.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ screens: report.screens.length, checks: report.checks, errors, output }));
} catch (failure) { writeFileSync(join(output, 'failure.json'), JSON.stringify({ message: failure.message, errors }, null, 2)); throw failure; }
finally { if (socket?.readyState === 1) { socket.send(JSON.stringify({ id: ++id, method: 'Browser.close' })); await pause(150); } socket?.close(); chrome.kill(); }
