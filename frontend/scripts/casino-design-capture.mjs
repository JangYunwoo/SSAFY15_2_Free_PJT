import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? fallback : args[index + 1];
};
const base = option('url', 'http://127.0.0.1:5173/casino-design.html');
const output = resolve(option('output', '../docs/evidence/casino-interior'));
const gameOnly = args.includes('--game-only');
const reportFile = gameOnly ? 'main-app-probe.json' : 'browser-report.json';
const port = Number(option('port', '9357'));
const chromePath = process.env.CHROME || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
].find(existsSync);
assert.ok(chromePath, 'Chrome executable exists');
mkdirSync(output, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'casino-design-chrome-'));
const chrome = spawn(chromePath, [
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
  '--headless=new', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check',
  '--disable-extensions', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-backgrounding-occluded-windows', '--window-size=1600,1000', '--force-device-scale-factor=1',
  'about:blank',
], { stdio: 'ignore', windowsHide: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pending = new Map();
const errors = [];
let socket, sequence = 0, sessionId;
const report = { capturedAt: new Date().toISOString(), base, viewport: [1600, 1000], designs: [], responsive: [], limitation: 'Scene movement and prompt reachability only. Betting, exchange transactions, authentication and backend APIs are not exercised.' };

async function connect() {
  for (let retry = 0; retry < 60; retry++) {
    try {
      const info = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
      socket = new WebSocket(info.webSocketDebuggerUrl);
      await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
      break;
    } catch { await sleep(200); }
  }
  assert.ok(socket, 'Chrome debug endpoint starts');
  socket.onmessage = ({ data }) => {
    const packet = JSON.parse(data);
    if (packet.id) {
      const item = pending.get(packet.id);
      if (!item) return;
      pending.delete(packet.id); clearTimeout(item.timer);
      if (packet.error) item.reject(new Error(packet.error.message));
      else item.resolve(packet.result);
    } else if (packet.sessionId === sessionId) {
      if (packet.method === 'Runtime.exceptionThrown') errors.push(packet.params.exceptionDetails.exception?.description ?? packet.params.exceptionDetails.text);
      if (packet.method === 'Runtime.consoleAPICalled' && packet.params.type === 'error') errors.push(packet.params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
  };
}

function send(method, params = {}, target = sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout ${method}`)); }, 45000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params, ...(target ? { sessionId: target } : {}) }));
  });
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

async function waitFor(expression, timeout = 60000) {
  const started = Date.now();
  while (Date.now() - started < timeout) {
    if (await evaluate(`(() => { try { return !!(${expression}); } catch { return false; } })()`)) return;
    if (errors.length) throw new Error(errors.join('\n'));
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${expression}`);
}

async function viewport(width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
}

async function screenshot(name) {
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(output, name), Buffer.from(data, 'base64'));
}

async function fittedRoomCorners(label) {
  const corners = await evaluate(`(() => {
    const room = window.__casinoPreview.room;
    room.camera.updateMatrixWorld(true);
    const projected = [];
    for (const x of [-22.5, 22.5]) for (const y of [0, 7.3]) for (const z of [-16.5, 16.5]) {
      const p = room.player.position.clone().set(x,y,z).project(room.camera);
      projected.push({world:[x,y,z],x:p.x,y:p.y,z:p.z});
    }
    return projected;
  })()`);
  assert.ok(corners.every((p) => Math.abs(p.x) <= 0.94 && Math.abs(p.y) <= 0.94 && p.z >= -1 && p.z <= 1),
    `${label} complete room fits camera frustum ${JSON.stringify(corners)}`);
  return corners;
}

async function reachability() {
  return evaluate(`(async () => {
    const { casinoSpotDistance } = await import('/src/game/casinoInterior.js');
    const room = window.__casinoPreview.room;
    const step = 0.3, startX = -21.3, startZ = -15.3, nx = 143, nz = 104;
    const visited = new Uint8Array(nx * nz), walkable = new Uint8Array(nx * nz), queue = [];
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      walkable[iz * nx + ix] = room.canWalk(startX + ix * step, startZ + iz * step) ? 1 : 0;
    }
    const sx = Math.round((room.player.position.x - startX) / step), sz = Math.round((room.player.position.z - startZ) / step);
    const seed = sz * nx + sx;
    if (!walkable[seed]) throw new Error('Spawn grid cell is blocked');
    queue.push(seed); visited[seed] = 1;
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head], ix = current % nx, iz = Math.floor(current / nx);
      for (const [dx, dz] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        const x = ix + dx, z = iz + dz, next = z * nx + x;
        if (x < 0 || z < 0 || x >= nx || z >= nz || visited[next] || !walkable[next]) continue;
        if (!room.canWalk(startX + (ix + dx * 0.5) * step, startZ + (iz + dz * 0.5) * step)) continue;
        visited[next] = 1; queue.push(next);
      }
    }
    const inspection = room.scene.getObjectByName('casino-complete-floor') ? [[8,-9],[15.5,-9],[11,0],[14.5,10.5],[6.3,11.2],[13,14]].map(([x,z],i)=>({x,z,r:.7,label:'가구 접근 '+i})) : [];
    const spots = [...room.spots, ...inspection].map(spot => {
      let nearest = Infinity, point = null;
      for (const cell of queue) {
        const x = startX + (cell % nx) * step, z = startZ + Math.floor(cell / nx) * step;
        const distance = casinoSpotDistance(spot, x, z);
        if (distance < nearest) { nearest = distance; point = [x,z]; }
      }
      return { kind: spot.kind, label: spot.label, reachable: nearest < spot.r, nearest, radius: spot.r, point };
    });
    return { visitedCells: queue.length, spots, blockedPartition: room.canWalk(-6.5, 0), colliders: room.colliders.length };
  })()`);
}

try {
  await connect();
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, null);
  ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }, null));
  await send('Page.enable'); await send('Runtime.enable');
  await viewport(1600, 1000);
  for (const design of gameOnly ? [] : ['original', 'palace', 'salon', 'deco']) {
    errors.length = 0;
    const designUrl = new URL(base);
    designUrl.searchParams.set('design', design);
    await send('Page.navigate', { url: designUrl.href });
    await waitFor('window.__casinoPreview?.ready');
    const assets = await evaluate('window.__casinoPreview.room.assetErrors.map(({asset}) => asset)');
    assert.deepEqual(assets, [], `${design} loads all original game assets`);
    await sleep(800);
    const routes = await reachability();
    assert.ok(routes.spots.every((spot) => spot.reachable), `${design} reachable spots ${JSON.stringify(routes.spots.filter((spot) => !spot.reachable))}`);
    if (design === 'deco' && new URL(base).searchParams.get('shell') === '1') {
      const overlaps = await evaluate(`(() => {
        const colliders=window.__casinoPreview.room.scene.getObjectByName('casino-complete-floor').userData.floorColliders;
        const boxes=colliders.map(c=>c.shape==='circle'?{x0:c.x-c.radius,x1:c.x+c.radius,z0:c.z-c.radius,z1:c.z+c.radius}:c);
        const overlaps=[];boxes.forEach((a,i)=>boxes.slice(i+1).forEach((b,j)=>{if(Math.min(a.x1,b.x1)>Math.max(a.x0,b.x0)&&Math.min(a.z1,b.z1)>Math.max(a.z0,b.z0))overlaps.push([i,i+j+1]);}));return overlaps;
      })()`);
      assert.deepEqual(overlaps,[], 'new furniture footprints do not overlap');
    }
    let roomCorners;
    for (const view of ['overview', 'entrance', 'cashier', 'lounge', ...(design === 'deco' && new URL(base).searchParams.get('shell') === '1' ? ['roulette', 'station', 'floor'] : [])]) {
      await evaluate(`document.querySelector('[data-view="${view}"]').click()`);
      await sleep(600);
      assert.equal(await evaluate('window.__casinoPreview.view'), view);
      if (view === 'overview') roomCorners = await fittedRoomCorners(`${design} desktop`);
      await screenshot(`${design}-${view}.png`);
      console.log(JSON.stringify({ design, captured: view }));
    }
    await evaluate('document.querySelector(\'[data-view="walk"]\').click()');
    await sleep(500);
    const before = await evaluate('window.__casinoPreview.room.player.position.toArray()');
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
    await sleep(1000);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
    const after = await evaluate('window.__casinoPreview.room.player.position.toArray()');
    const moved = Math.hypot(after[0] - before[0], after[2] - before[2]);
    assert.ok(moved > 0.01, `${design} real keyboard input moves player`);
    assert.deepEqual(errors, [], `${design} has no browser exceptions`);
    report.designs.push({ design, assets, routes, roomCorners, keyboard: { before, after, moved }, errors: [...errors] });
    writeFileSync(join(output, reportFile), JSON.stringify(report, null, 2));
  }
  for (const [width, height] of gameOnly ? [] : [[900, 800], [390, 844]]) {
    await viewport(width, height);
    await evaluate('window.__casinoPreview.selectView("overview")');
    await sleep(500);
    const dimensions = await evaluate(`({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
      canvas: (() => { const r = document.querySelector('canvas').getBoundingClientRect(); return {width:r.width,height:r.height}; })(),
      controls: [...document.querySelectorAll('nav a, [data-view]')].map(el => { const r=el.getBoundingClientRect();return {label:el.textContent,x:r.x,right:r.right,y:r.y,bottom:r.bottom}; }) })`);
    assert.ok(dimensions.scrollWidth <= width, `no horizontal overflow at ${width}`);
    assert.ok(dimensions.canvas.height > 0 && dimensions.canvas.width > 0);
    assert.ok(dimensions.controls.every((r) => r.x >= 0 && r.right <= width && r.y >= 0 && r.bottom <= height), `all controls visible at ${width}`);
    const roomCorners = await fittedRoomCorners(`responsive ${width}`);
    await screenshot(`deco-responsive-${width}.png`);
    report.responsive.push({ width, height, ...dimensions, roomCorners });
  }
  if (!gameOnly && new URL(base).searchParams.get('shell') === '1') {
    await viewport(1600, 1000);
    report.assetStudies = [];
    for (const asset of ['roulette', 'slots', 'holdem', 'blackjack']) {
      errors.length = 0;
      const url = new URL(base); url.searchParams.set('design', 'deco'); url.searchParams.set('asset', asset);
      await send('Page.navigate', {url: url.href});
      await waitFor('window.__casinoPreview?.ready'); await sleep(600);
      const result = await evaluate(`({view:window.__casinoPreview.view, errors:window.__casinoPreview.room.assetErrors.map(e=>e.asset), visualOnly:window.__casinoPreview.room.scene.getObjectByName('casino-asset-study-${asset}').userData.visualOnly})`);
      assert.equal(result.view, 'asset'); assert.equal(result.visualOnly,true); assert.deepEqual(result.errors,[]); assert.deepEqual(errors,[]);
      await screenshot(`asset-${asset}.png`); report.assetStudies.push({asset,...result});
      if (asset === 'roulette') {
        const pose = () => evaluate(`({wheel:window.__casinoPreview.room.scene.getObjectByName('casino-asset-study-roulette').getObjectByName('RouletteWheel').rotation.z,pointer:window.__casinoPreview.room.scene.getObjectByName('casino-asset-study-roulette').getObjectByName('FixedPointer').rotation.z})`);
        const before = await pose();
        await evaluate(`document.querySelector('#roulette-motion').click()`); await sleep(500);
        const during = await pose(); assert.notEqual(during.wheel,before.wheel);assert.equal(during.pointer,before.pointer);
        await screenshot('roulette-spinning.png');
        await sleep(5000); const stopped=await pose(); await sleep(300);const after=await pose();
        assert.equal(stopped.wheel,after.wheel);
        report.rouletteMotion={before,during,stopped,ok:true};
      }
    }
  }
  if (gameOnly) {
    const gameUrl = new URL('/?casinoDesign=palace', base).href;
    await send('Page.navigate', { url: gameUrl });
    const started = Date.now();
    while (Date.now() - started < 70000) {
      if (await evaluate('!!document.querySelector("#titleScreen") || document.querySelector("#loading")?.textContent.includes("못했")')) break;
      await sleep(500);
    }
    report.mainApp = await evaluate(`({ url: location.href, engineAvailable: !!window.__game,
      body: document.body.innerText.slice(0,6000),
      buttons: [...document.querySelectorAll('button')].map(b=>b.textContent),
      state: window.__game?.state ?? null })`);
    report.mainApp.errors = [...errors];
    report.mainApp.guestEntryAvailable = report.mainApp.buttons.some((text) => /게스트|손님|체험/.test(text));
    if (!report.mainApp.engineAvailable) report.mainApp.block = 'Main app did not expose the engine within 70 seconds in the fresh browser profile. No account created or transaction attempted.';
    else if (!report.mainApp.guestEntryAvailable) report.mainApp.block = 'No guest entry visible in fresh browser profile. No account created or authentication bypass attempted.';
    await screenshot('main-app-entry.png');
  }
  report.ok = true;
  console.log(JSON.stringify({ ok: true, output }));
} catch (error) {
  report.ok = false; report.error = error.stack; report.errors = [...errors];
  console.error(error.stack); process.exitCode = 1;
} finally {
  writeFileSync(join(output, reportFile), JSON.stringify(report, null, 2));
  if (socket?.readyState === WebSocket.OPEN) {
    await send('Browser.close', {}, null).catch(() => {});
    socket.close();
  }
  chrome.kill();
}
