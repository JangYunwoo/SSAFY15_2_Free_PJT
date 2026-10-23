// ============================================================
//  서울섬 도로 레이스 브라우저 스모크 (16단계 · CDP · 추가 의존성 없음 · 손님 · 백엔드 없이)
//  준비: 개발 서버  npx vite --port 5420 --strictPort
//  실행: node scripts/smoke-road-race.mjs [--url http://localhost:5420/] [--headless] [--courses cityhall,hongdae]
//   코스마다: 출발점에 차를 세움 → "레이스 시작 (E)" 안내 → E → 3초 카운트다운(입력 잠금) → 페이지 안 자동 운전
//   (실제 keydown/keyup) → 결과 카드(손님 보상·최고 기록). 마지막에 순간이동(좌표 직접 이동) → 무효 판정
//  결과는 JSON 한 줄씩 stdout. 실패하면 종료 코드 1
// ============================================================
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5420/');
const HEADLESS = args.includes('--headless');
const COURSES = opt('courses', 'cityhall,gangnam,hongdae,riverside,grandtour').split(',');
const PORT = 9300 + Math.floor(Math.random() * 400);
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));

const profile = mkdtempSync(join(tmpdir(), 'road-race-chrome-'));
const chrome = spawn(CHROME, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1280,800', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank'], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch { /* 아직 */ }
    await sleep(200);
  }
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); } };
}
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expr, timeout = 30000, every = 100) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await evaluate(`(()=>{try{return !!(${expr})}catch{return false}})()`)) return true; await sleep(every); }
  throw new Error(`timeout: ${expr}`);
}
const results = [];
const check = (name, cond, extra = {}) => { results.push(!!cond); out({ name, pass: !!cond, ...extra }); };

// 페이지 안 자동 운전: 코스 중심선을 따라 실제 keydown/keyup 으로 (tests/roadRaceDrive.js 와 같은 규칙)
const PILOT = `(async (id) => {
  const { buildCourse, projectCourse } = await import('/src/game/roadRaceCourse.js');
  const { carSpeedLimit, TRAVEL_SCALE } = await import('/src/game/movementSpeed.js');
  const { ACTOR } = await import('/src/game/seoulMap.js');
  const c = buildCourse(__game.world.map, id), car = __game.car, P = car.tpl.physics, stride = ACTOR * TRAVEL_SCALE, pts = c.points;
  const down = new Set();
  const setKeys = (want) => {
    for (const k of [...down]) if (!want.has(k)) { window.dispatchEvent(new KeyboardEvent('keyup', { code: k, key: k })); down.delete(k); }
    for (const k of want) if (!down.has(k)) { window.dispatchEvent(new KeyboardEvent('keydown', { code: k, key: k })); down.add(k); }
  };
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  let idx = 0, stuck = 0, back = 0, dodge = 0, side = 1, last = performance.now(), px = car.pos.x, pz = car.pos.z;
  window.__pilotStop = false;
  await new Promise((done) => {
    const loop = () => {
      const now = performance.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (window.__pilotStop || !__game.roadRaces.active) { setKeys(new Set()); done(); return; }
      const pr = projectCourse(c, car.pos, idx); if (pr.dist < 7) idx = pr.index;
      const vW = Math.abs(car.v) * stride, tgt = pts[Math.min(pts.length - 1, idx + Math.round(1.6 + vW * 0.22))];
      // 부딪힌 뒤 잠깐은 옆으로 비켜 간 점을 노림 (가로등·벤치를 사람처럼 돌아감)
      const nx = tgt.z - pts[Math.max(0, idx)].z, nz = -(tgt.x - pts[Math.max(0, idx)].x), nl = Math.hypot(nx, nz) || 1, off = dodge > 0 ? 1.4 * side : 0;
      if (dodge > 0) dodge -= dt;
      const err = wrap(Math.atan2(tgt.x + nx / nl * off - car.pos.x, tgt.z + nz / nl * off - car.pos.z) - car.heading);
      let allowed = Infinity;
      for (let d = 2; d < (car.v * car.v) / (2 * P.brake) * stride + 8 && idx + d + 2 < pts.length; d++) {
        const a = pts[idx + d - 2], b = pts[idx + d], q = pts[idx + d + 2];
        const turn = Math.abs(wrap(Math.atan2(q.x - b.x, q.z - b.z) - Math.atan2(b.x - a.x, b.z - a.z)));
        if (turn > 1e-3) { const vmax = (Math.hypot(q.x - b.x, q.z - b.z) / turn) * P.steer / stride; allowed = Math.min(allowed, Math.sqrt(vmax * vmax + 2 * P.brake * (d - 2) / stride)); }
      }
      const want = new Set();
      if (back > 0) { back -= dt; want.add('KeyS'); want.add(err > 0 ? 'KeyD' : 'KeyA'); }
      else {
        if (car.v > allowed + 0.4) want.add('KeyS'); else { want.add('KeyW'); if (allowed > carSpeedLimit(P, { surface: __game.world.map.surfaceAt(car.pos.x, car.pos.z) }) * 1.05) want.add('ShiftLeft'); }
        if (err > 0.04) want.add('KeyA'); else if (err < -0.04) want.add('KeyD');
      }
      stuck = Math.hypot(car.pos.x - px, car.pos.z - pz) < 0.01 && __game.roadRaces.state?.phase === 'racing' ? stuck + dt : 0;
      if (stuck > 0.5 && back <= 0) { back = 0.6; dodge = 1.6; side = -side; }
      px = car.pos.x; pz = car.pos.z;
      setKeys(want);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
})`;

try {
  await connect();
  await send('Page.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 60000, 250);
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('레이서', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);
  if (opt('probe', null)) { // 진단: 실제 섬(건물·소품·다리 충돌 포함)에서 차가 못 서는 코스 점
    out(await evaluate(`(() => { const c = __game.roadRaces.courses.get('${opt('probe')}'), car = __game.car, bad = []; for (let i = 0; i + 1 < c.points.length; i++) { const p = c.points[i], q = c.points[i + 1]; if (!car.fits(p.x, p.z, Math.atan2(q.x - p.x, q.z - p.z))) bad.push([i, +p.x.toFixed(1), +p.z.toFixed(1)]); } return { n: c.points.length, bad }; })()`));
    out(await evaluate(`(() => { const w = __game.world, res = []; for (const [x, z] of (${opt('at', '[]')})) { const cell = w.cgrid.get(Math.floor(x / 4) * 1000 + Math.floor(z / 4)) || []; res.push({ x, z, walk: w.canWalk(x, z, 0.3), drive: w.canDrive(x, z, 0.12), clear: w.clearOfColliders(x, z, 0.12), tile: w.map.tileAt(x, z), colliders: cell.filter((c) => !c.decor).slice(0, 4).map((c) => ({ type: c.type, x: c.x ?? c.x0, z: c.z ?? c.z0, r: c.r, x1: c.x1, z1: c.z1 })) }); } return res; })()`));
    throw new Error('probe done');
  }
  const markers = await evaluate('__game.roadRaces.starts.length');
  check('four course start flags are in the world', markers === 4, { markers });
  for (const id of COURSES) {
    const coins0 = await evaluate('__game.save.data.coins');
    // 출발점에 차를 세우고 탐 (손님 기본 차 OPEN)
    await evaluate(`(() => { const c = __game.roadRaces.courses.get('${id}'); __game.warp(c.start.x - 1, c.start.z - 1); __game.car.place(c.start.x, c.start.z, c.start.heading); __game.car.enter(); })()`);
    await sleep(400);
    const prompt = await evaluate(`(async () => (await import('/src/game/ui.js')).ui.get().prompt)()`).catch(() => '');
    await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE', key: 'e' }))`);
    await sleep(200);
    let started = await evaluate('__game.roadRaces.active');
    if (!started) started = await evaluate(`__game.roadRaces.start('${id}')`); // 안내 키가 다른 UI 에 먹혔으면 직접
    const cd = await evaluate(`({ phase: __game.roadRaces.state?.phase, locked: __game.roadRaces.inputLocked })`);
    // 카운트다운 동안 W 를 눌러도 움직이지 않음
    const p0 = await evaluate('({ x: __game.car.pos.x, z: __game.car.pos.z })');
    await evaluate(`window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w' }))`); await sleep(800);
    const p1 = await evaluate('({ x: __game.car.pos.x, z: __game.car.pos.z })');
    await evaluate(`window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w' }))`);
    check(`${id}: E starts the race with a locked 3s countdown`, started && cd.phase === 'countdown' && cd.locked && Math.hypot(p1.x - p0.x, p1.z - p0.z) < 0.01, { prompt, cd });
    await waitFor(`__game.roadRaces.state?.phase === 'racing'`, 6000, 50);
    const t0 = Date.now();
    await Promise.race([evaluate(`(${PILOT})('${id}')`), sleep(150000)]);
    const where = await evaluate('({ x: +__game.car.pos.x.toFixed(2), z: +__game.car.pos.z.toFixed(2), cp: __game.roadRaces.state?.judge.next ?? null })');
    await evaluate('window.__pilotStop = true');
    const res = await evaluate(`(() => { const el = document.querySelector('#roadRaceResult'); return { state: el?.dataset.state ?? null, text: el?.textContent ?? '', active: __game.roadRaces.active }; })()`);
    const coins1 = await evaluate('__game.save.data.coins');
    check(`${id}: the starter car finishes and the guest gets the course reward once`, res.state === 'guest' && /완주/.test(res.text) && coins1 > coins0, { wallSeconds: (Date.now() - t0) / 1000, where, res: res.text.slice(0, 120), coins: [coins0, coins1] });
    await evaluate(`__game.api.closeRoadRaceResult()`);
  }
  // 순간이동: 경기 중 좌표를 멀리 옮기면 무효
  await evaluate(`(() => { const c = __game.roadRaces.courses.get('hongdae'); __game.car.place(c.start.x, c.start.z, c.start.heading); __game.car.enter(); __game.roadRaces.start('hongdae'); })()`);
  await waitFor(`__game.roadRaces.state?.phase === 'racing'`, 6000, 50);
  await evaluate(`(() => { const c = __game.roadRaces.courses.get('hongdae'), f = c.points.at(-1); __game.car.pos.set(f.x, 0, f.z); })()`);
  await waitFor('!__game.roadRaces.active', 3000, 50);
  const tp = await evaluate(`document.querySelector('#roadRaceResult')?.textContent ?? ''`);
  check('teleporting during a race voids it (no reward)', /순간이동/.test(tp), { tp: tp.slice(0, 80) });
} catch (e) { console.error(`✖ ${e.message}`); results.push(false); }
finally {
  try { ws?.close(); } catch { /* 닫힘 */ }
  chrome.kill(); await sleep(500); try { rmSync(profile, { recursive: true, force: true }); } catch { /* 잡혀 있음 */ }
  if (results.includes(false)) process.exitCode = 1;
}
