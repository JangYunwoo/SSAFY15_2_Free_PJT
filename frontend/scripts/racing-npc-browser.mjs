// ============================================================
//  레이싱 속 사람 = 서울섬 주민 스모크 (AI 선수 · 관중 · 피트 크루) — Chrome DevTools Protocol · 추가 의존성 없음
//
//  준비: 개발 서버  npx vite --port 5191   (손님으로 충분)
//  실행: node scripts/racing-npc-browser.mjs [--url http://localhost:5191/] [--headless] [--shots <폴더>]
//   1. 카트 AI 레이스: AI 이름이 모두 섬 주민(game/npcs.js HOSTS) · AI 카트마다 주민이 앉아 있음 · 가까이 찍기
//   2. F1 레이스(몬차, 관중석): 관중이 섬 주민 묶음(Crowd0..) · 관중석 가까이 찍기
//   3. F1 GP 페이지(/f1/): 피트 크루 머리가 섬 주민 4가지 · 관중 주민 · 피트 가까이 찍기
//  줄마다 JSON. 실패가 있으면 종료 코드 1.
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5191/');
const HEADLESS = args.includes('--headless');
const SHOTS = opt('shots', null);
const PORT = 9245;
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'racing-npc-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1280,800', '--force-device-scale-factor=1', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--autoplay-policy=no-user-gesture-required',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
const errors = [];
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch { /* 아직 안 떴음 */ }
    await sleep(200);
  }
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); }
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args?.map((a) => a.value ?? a.description).join(' '));
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails?.exception?.description || d.params.exceptionDetails?.text);
  };
}
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
async function evaluate(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitFor(expr, timeout = 30000, every = 150) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { if (await evaluate(`(()=>{try{return !!(${expr})}catch{return false}})()`)) return true; await sleep(every); }
  throw new Error(`timeout: ${expr}`);
}
const click = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) throw new Error('no ' + ${JSON.stringify(sel)}); el.click(); return true; })()`);
const on = (screen, t = 10000) => waitFor(`document.querySelector('.racing-center')?.dataset.screen === ${JSON.stringify(screen)}`, t);
/** 장면을 지정 카메라로 한 번 그려 PNG 로 (게임은 멈춘 채). game = 렌더러 · 장면 · 카메라를 가진 식. */
async function closeup(file, game, cameraExpr, pickExpr) {
  const data = await evaluate(`(() => {
    const g = ${game}; const cam = (${cameraExpr}).clone();
    const pick = (${pickExpr}); if (!pick) return null;
    cam.position.copy(pick.from); cam.lookAt(pick.at); cam.aspect = g.renderer.domElement.width / g.renderer.domElement.height; cam.fov = 40; cam.near = 0.05; cam.updateProjectionMatrix();
    g.renderer.render(g.scene, cam);
    return g.renderer.domElement.toDataURL('image/png');
  })()`);
  if (data && SHOTS) writeFileSync(join(SHOTS, file), Buffer.from(data.split(',')[1], 'base64'));
  return !!data;
}
/** 인스턴스 메시 i 번 자리 → { at, from } (앞 -Z 쪽 dist m, 위 up m). */
const instanceView = (meshExpr, i, dist, up) => `(() => { const m = ${meshExpr}; if (!m) return null; const M = m.matrixWorld.clone().multiply((() => { const x = m.matrixWorld.clone(); m.getMatrixAt(${i}, x); return x; })());
  const at = m.position.clone().setFromMatrixPosition(M); const fwd = m.position.clone().set(0, 0, -1).transformDirection(M);
  return { at: at.clone().setY(at.y + 0.8), from: at.clone().addScaledVector(fwd, ${dist}).setY(at.y + ${up}) }; })()`;

let failed = false;
const check = (ok, what, extra = {}) => { out({ check: what, ok: !!ok, ...extra }); if (!ok) failed = true; };
try {
  await connect();
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 120000, 250);
  await evaluate(`localStorage.setItem('seoulisland.racing.flow', 'unified')`);
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('관중', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  const hosts = await evaluate(`import('/src/game/npcs.js').then((m) => Object.values(m.HOSTS).map((h) => h.name))`);
  await sleep(1500);

  // 1. 카트 AI 레이스
  await evaluate('__game.enterRacing()');
  await on('home', 30000);
  for (const [sel, scr] of [['go-mode', 'mode'], ['mode:practice', 'mode'], ['next:class', 'class'], ['tier:silver', 'class'], ['next:car', 'car'], ['next:design', 'design'], ['next:map', 'map']]) { await click(`[data-act="${sel}"]`); await on(scr); }
  await click('[data-act="ai:5"]'); await click('[data-act="laps:1"]'); await click('[data-act="start"]');
  await on('race', 90000);
  await sleep(1200);
  const kart = await evaluate(`(() => { const s = __game.racing.session; const rs = s.race.racers.filter((r) => !r.isPlayer);
    const seated = rs.filter((r) => { let n = 0; r.vehicle.object3D.traverse((o) => { if (o.userData?.head) n++; }); return n > 0; }).length;
    return { names: rs.map((r) => r.name), seated, total: rs.length }; })()`);
  out({ step: 'kart-ai', ...kart });
  check(kart.total === 5 && kart.names.every((n) => hosts.includes(n)), 'AI racers are island residents (names)', { names: kart.names });
  check(kart.seated === kart.total, 'every AI kart has its resident seated', { seated: kart.seated });
  await evaluate('__game.racing.session.setPaused(true)');
  check(await closeup('1-kart-ai.png', '__game.racing.session', '__game.racing.session.followCamera.camera',
    `(() => { const r = __game.racing.session.race.racers.find((x) => !x.isPlayer); const p = r.vehicle.object3D.position.clone(); const q = r.vehicle.object3D.quaternion;
      const fwd = p.clone().set(0, 0, -1).applyQuaternion(q); const side = p.clone().set(1, 0, 0).applyQuaternion(q);
      return { at: p.clone().setY(p.y + 0.55), from: p.clone().addScaledVector(fwd, 2.2).addScaledVector(side, 1.1).setY(p.y + 1.2) }; })()`), 'kart AI close-up rendered');
  await evaluate('__game.racing.session.setPaused(false)');
  await evaluate(`for (let i = 0; i < 2; i++) if (i === 0 || document.querySelector('.rs-exit-confirm')) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }))`);
  await on('home', 10000);

  // 2. F1 몬차 관중
  for (const [sel, scr] of [['go-mode', 'mode'], ['mode:practice', 'mode'], ['next:class', 'class'], ['tier:diamond', 'class'], ['next:car', 'car'], ['next:design', 'design'], ['next:map', 'map']]) { await click(`[data-act="${sel}"]`); await on(scr); }
  await click('[data-act="track:monza"]').catch(async () => { const first = await evaluate(`document.querySelector('[data-act^="track:"]').dataset.act`); await click(`[data-act="${first}"]`); });
  await click('[data-act="ai:3"]'); await click('[data-act="laps:1"]'); await click('[data-act="quality:mid"]'); await click('[data-act="start"]');
  await on('race', 120000);
  await sleep(1500);
  const crowd = await evaluate(`(() => { const c = __game.racing.session.scene.getObjectByName('Crowd'); return { kinds: c ? c.children.length : 0, names: c ? c.children.map((x) => x.name) : [], track: __game.racing.session.track?.name }; })()`);
  out({ step: 'f1-crowd', ...crowd });
  check(crowd.kinds >= 3, 'spectators are island resident variants', crowd);
  await evaluate('__game.racing.session.setPaused(true)');
  const meshExpr = `(() => { let m = null; __game.racing.session.scene.getObjectByName('Crowd').traverse((o) => { if (!m && o.isInstancedMesh && o.count > 0) m = o; }); return m; })()`;
  check(await closeup('2-f1-crowd.png', '__game.racing.session', '__game.racing.session.followCamera.camera', instanceView(meshExpr, 0, 4.5, 2.2)), 'crowd close-up rendered');
  await evaluate('__game.racing.session.setPaused(false)');
  await evaluate(`for (let i = 0; i < 2; i++) if (i === 0 || document.querySelector('.rs-exit-confirm')) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }))`);
  await sleep(800);

  // 3. F1 GP 페이지: 피트 크루 · 관중
  await send('Page.navigate', { url: new URL('f1/?car=f1-ferrari&track=monza&ai=3&laps=1&sound=0', URL_).href });
  await waitFor('window.__f1', 120000, 300);
  await sleep(2500);
  const pit = await evaluate(`(() => { const g = window.__f1; const pc = g.pitCrew; const c = g.scene.getObjectByName('Crowd');
    return { heads: pc?.heads ?? 0, crewMeshes: pc?.crew?.length ?? 0, crowdKinds: c ? c.children.length : 0 }; })()`);
  out({ step: 'f1gp', ...pit });
  check(pit.heads === 4 && pit.crewMeshes === 5, 'pit crew heads are 4 island residents', pit);
  check(pit.crowdKinds >= 3, 'F1 GP spectators are island residents', pit);
  const cams = `(() => { const g = window.__f1; return g.followCamera?.camera ?? g.camera ?? (() => { let c = null; g.scene.traverse((o) => { if (!c && o.isPerspectiveCamera) c = o; }); return c; })(); })()`;
  check(await closeup('3-f1gp-pit.png', 'window.__f1', cams, instanceView('window.__f1.pitCrew.crew[0]', 0, 3.2, 1.7)), 'pit crew close-up rendered');
  out({ summary: { errors } });
  if (errors.length) failed = true;
} catch (e) {
  failed = true; out({ error: String(e?.stack || e), errors });
} finally {
  try { chrome.kill(); } catch { /* 이미 꺼짐 */ }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* 크롬이 잡고 있음 */ }
  process.exit(failed ? 1 : 0);
}
