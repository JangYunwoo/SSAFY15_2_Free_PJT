// ============================================================
//  그린 탈것 브라우저 E2E (Chrome DevTools Protocol · 추가 의존성 없음 · kart-browser.mjs 와 같은 방식)
//
//  준비: 개발 서버  npx vite --port 5173  (백엔드 없이도 됨: 손님으로 섬에 들어간다)
//  실행: node scripts/e2e-drawn-vehicle.mjs [--url http://localhost:5173/] [--headless] [--shots <폴더>]
//   1) 판에 마우스로 직접 그림 → "3D 탈것 만들기" → 진행 단계 → 3D 미리보기 (폴백 아님)
//      → 꾸미기 자동 이동: 3D 몸통 눌러 영역 고르기 · 영역 색 · 무늬 · 스티커 · 재질 · 되돌리기/다시/처음 모양으로 · 완료
//      → 390px 모바일 폭에서 한 칸·넘침 없음
//      → 섬에서 타기: 차고 닫힘 · 옆에 소환 · E 타기 · W 달리기 · A/D 조향(돌 자리가 있는 쪽) · E 내리기 · V 다시 부르기
//   (--member) 새 회원으로 입장 → 성능 상점: 목록·다음 목표 · 못 사는 모델 잠김 · 구매(서버 원장 1건) · 같은 키 재전송 1번 차감
//      · 산 성능을 그린 탈것에 입힘 · 남의 차 적용 404
//      → 저장: 그리기 · 꾸미기 · 저장(원본 그림 보관) · 타기(서버 소환 선택) · 새로고침 후 자동 복원 · V 소환 · 목록에서 지우기
//      준비: 백엔드 + BACKEND_PORT 로 띄운 vite, E2E 전용 DB(--db)
//        - 백엔드(local 프로필): DB_URL=…/seoulisland_drawn_e2e · APP_WORKER_AUTOSTART=false(GPU 워커 없이) ·
//          STORAGE_ACCESS_KEY / STORAGE_SECRET_KEY 아무 값(s3mock 이 받음, 비우면 그림 올리기 서명이 실패)
//        - 그림 저장소 버킷: 컨테이너를 새로 켰으면 `docker start -a seoulisland-objectstorage-init` (없으면 올리기 404)
//        - vite 는 5173 으로 (백엔드 CORS 기본 허용 주소)
//      회원은 "💾 저장하고 섬에서 타기" 로 탈 때마다 저장한다 (앞모습 · 앞+옆 탈것도 저장 · 옆 원본까지)
//   2) 그림 파일 올리기 (피카츄 · 공 · 변기 모양 PNG) → 각각 3D 미리보기
//   3) 빈 판 → 기본 3D 실루엣 폴백 + 안내 (오류 화면 아님)
//   4) 확장자만 .png 인 SVG 파일 → 업로드 거절 안내 (그림으로 쓰지 않음)
//   5) 앞모습(2판): 앞모습 고르기 → 피카츄 올리기 → 부풀린 몸(받침 · 바퀴 없음) 미리보기 → 모양(통통함) → 섬에서 타기 · 달리기
//      (--front-image <png>: 그 그림으로 — 윤곽선만 그린 그림 확인용)
//   6) 앞+옆(2판): 앞+옆 고르기 → 앞모습 판에 공 · 옆모습 판에 피카츄 올리기 → 합친 입체 미리보기 → 섬에서 타기 · 달리기
//  결과는 JSON 한 줄씩 stdout. 실패하면 종료 코드 1
// ============================================================
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { encodePng } from '../src/vehicle/png.js';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const URL_ = opt('url', 'http://localhost:5173/');
const HEADLESS = args.includes('--headless');
const SHOTS = opt('shots', null);
// --member: 백엔드(vite BACKEND_PORT)가 떠 있을 때 회원 흐름(성능 상점 구매 · 그 성능으로 타기)까지.
//  E2E 전용 DB 이름(--db)에만 벨을 직접 넣는다 (API 로 줄 수 없는 준비 데이터). 기본 DB 는 건드리지 않는다
const MEMBER = args.includes('--member');
const DB = opt('db', 'seoulisland_drawn_e2e');
const PG = opt('pg-container', 'seoulisland-postgres');
const psql = (sql) => execFileSync('docker', ['exec', PG, 'psql', '-U', 'seoulisland', '-d', DB, '-tAc', sql], { encoding: 'utf8' }).trim();
const PORT = 9234 + Math.floor(Math.random() * 500); // 실행마다 다른 포트: 이전 실행의 Chrome 과 겹치지 않게
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = (o) => console.log(JSON.stringify(o));

// ---------- 시험 그림 (PNG 파일) ----------
const work = mkdtempSync(join(tmpdir(), 'drawn-e2e-'));
function picture(w, h, paint, bg = [255, 255, 255, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set(paint(x, y) ?? bg, (y * w + x) * 4);
  return { width: w, height: h, data };
}
const inE = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const FIXTURES = {
  // 피카츄 옆모습: 노란 몸통 + 귀(검은 끝) + 빨간 볼 + 검은 눈 · 검은 테두리
  pikachu: picture(640, 420, (x, y) => {
    const body = inE(x, y, 320, 260, 190, 120), ear = inE(x, y, 190, 110, 30, 80) || inE(x, y, 270, 100, 30, 80);
    if (inE(x, y, 175, 240, 14, 16)) return [20, 20, 20, 255];
    if (inE(x, y, 175, 290, 26, 20)) return [235, 70, 60, 255];
    if (ear && y < 60) return [20, 20, 20, 255];
    if (body || ear) return [250, 215, 45, 255];
    if (inE(x, y, 320, 260, 196, 126)) return [30, 30, 30, 255];
    return null;
  }),
  ball: picture(400, 400, (x, y) => (inE(x, y, 200, 200, 150, 150) ? (Math.floor((x + y) / 50) % 2 ? [240, 240, 240, 255] : [230, 60, 60, 255]) : null)),
  // 변기: 키 큰 물통 + 둥근 변기통 + 받침
  toilet: picture(360, 520, (x, y) => {
    if (x > 200 && x < 320 && y > 40 && y < 300) return [235, 240, 248, 255];
    if (inE(x, y, 180, 330, 150, 70)) return [245, 245, 250, 255];
    if (x > 120 && x < 230 && y > 330 && y < 480) return [225, 230, 240, 255];
    return null;
  }, [255, 255, 255, 255]),
};
const files = {};
for (const [name, img] of Object.entries(FIXTURES)) { files[name] = join(work, `${name}.png`); writeFileSync(files[name], await encodePng(img)); }
files.fakePng = join(work, 'not-really.png');
writeFileSync(files.fakePng, '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>');

// ---------- Chrome + CDP ----------
const profile = mkdtempSync(join(tmpdir(), 'drawn-chrome-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions',
  '--window-size=1400,1000', '--force-device-scale-factor=1', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  '--disable-dev-shm-usage', '--renderer-process-limit=2', '--disable-features=Translate,OptimizationHints,MediaRouter',
  ...(HEADLESS ? ['--headless=new', '--enable-unsafe-swiftshader'] : []), 'about:blank',
], { stdio: 'ignore' });
let ws, seq = 0;
const pending = new Map();
async function connect() {
  for (let i = 0; i < 300; i++) { // 메모리가 빠듯한 PC 에서는 Chrome 이 뜨는 데 오래 걸린다 (최대 60초)
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); break; }
    } catch { /* 아직 안 떴음 */ }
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
const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
const buttonByText = (text) => `[...document.querySelectorAll('#garage button')].find((b) => b.textContent.trim() === ${JSON.stringify(text)})`;
// 버튼이 생기고 눌릴 수 있게(disabled 아님) 될 때까지 기다렸다가 누른다 (목록을 받아 오는 동안 잠긴 버튼 등)
// 섬에서 타기: 손님은 "🚗 섬에서 타기", 아직 저장 안 한 회원은 "💾 저장하고 섬에서 타기" (저장부터 하고 탐)
//  저장이 실패하면 "그래도 탈까요?" 확인 창이 떠서 페이지가 멈춘다 → 확인 창은 가로채 '아니요' 로 답하고 저장 오류를 결과로 남긴다
async function clickRide(label = 'ride') {
  const a = buttonByText('🚗 섬에서 타기'), b = buttonByText('💾 저장하고 섬에서 타기');
  await waitFor(`(${a} && !${a}.disabled) || (${b} && !${b}.disabled)`, 15000);
  await evaluate(`window.__confirms = []; window.confirm = (m) => { window.__confirms.push(m); return false; }`);
  const saving = await evaluate(`!!${b}`);
  await evaluate(`(${a} ?? ${b}).click()`);
  if (!saving) return;
  await waitFor(`!document.querySelector('#garage') || window.__confirms.length > 0`, 30000).catch(() => {});
  const r = await evaluate(`({ closed: !document.querySelector('#garage'), confirms: window.__confirms, note: ${q('#garage .drawn-save-note')}?.textContent ?? null })`);
  check(`member ${label}: saved, then rides`, r.closed && !r.confirms.length, r);
}
async function click(text) { await waitFor(`${buttonByText(text)} && !${buttonByText(text)}.disabled`, 15000); await evaluate(`${buttonByText(text)}.click()`); }
async function shot(name) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
}
// 실제 마우스 입력으로 판에 획 긋기 (화면 좌표)
async function stroke(points) {
  const box = await evaluate(`(() => { const b = ${q('.draw-board')}; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  const at = ([u, v]) => ({ x: box.x + u * box.w, y: box.y + v * box.h });
  const p0 = at(points[0]);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p0.x, y: p0.y, button: 'left', buttons: 1, clickCount: 1 });
  for (const p of points.slice(1)) { const a = at(p); await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: a.x, y: a.y, button: 'left', buttons: 1 }); }
  const pe = at(points[points.length - 1]);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pe.x, y: pe.y, button: 'left', buttons: 0, clickCount: 1 });
}
const previewState = () => evaluate(`(() => {
  const p = ${q('[data-testid="drawn-preview"] canvas')};
  const note = ${q('.drawn-notice')}?.textContent ?? null;
  const size = ${q('.drawn-done .garage-size')}?.textContent ?? '';
  if (!p) return { ok: false };
  // 미리보기 캔버스에 실제로 무언가 그려졌는지: 가운데 줄 픽셀 중 투명하지 않은 칸 수
  const c = document.createElement('canvas'); c.width = p.width; c.height = p.height;
  const g = c.getContext('2d'); g.drawImage(p, 0, 0);
  const row = g.getImageData(0, Math.floor(p.height * 0.55), p.width, 1).data;
  let lit = 0; for (let i = 3; i < row.length; i += 4) if (row[i] > 0) lit++;
  return { ok: true, note, size, litPixels: lit };
})()`);

// 미리보기 가운데 영역 평균 색 (꾸미기가 실제로 3D 에 입혀졌는지)
const previewColor = () => evaluate(`(() => {
  const p = ${q('[data-testid="drawn-preview"] canvas')};
  const c = document.createElement('canvas'); c.width = p.width; c.height = p.height;
  const g = c.getContext('2d'); g.drawImage(p, 0, 0);
  const d = g.getImageData(Math.floor(p.width * 0.3), Math.floor(p.height * 0.25), Math.floor(p.width * 0.4), Math.floor(p.height * 0.5)).data;
  let r = 0, gg = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
  return n ? [r / n, gg / n, b / n].map(Math.round) : [0, 0, 0];
})()`);
const colorDiff = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
// 실제 마우스로 미리보기의 한 점 누르기 (fx, fy = 0~1)
async function tapPreview(fx = 0.5, fy = 0.5) {
  const r = await evaluate(`(() => { const c = ${q('[data-testid="drawn-preview"] canvas')}; c.scrollIntoView({ block: 'center' }); const b = c.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()`);
  const x = r.x + r.w * fx, y = r.y + r.h * fy;
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
}
// 실제 키보드 입력 (엔진은 window 의 keydown/keyup 을 듣는다)
const KEY = { KeyE: ['e', 69], KeyW: ['w', 87], KeyD: ['d', 68], KeyA: ['a', 65], KeyV: ['v', 86], KeyS: ['s', 83], Escape: ['Escape', 27] };
async function keyDown(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyDown', code, key, windowsVirtualKeyCode: vk, ...(key.length === 1 ? { text: key } : {}) }); }
async function keyUp(code) { const [key, vk] = KEY[code]; await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk }); }
async function press(code) { await keyDown(code); await sleep(60); await keyUp(code); }
async function hold(codes, ms) { for (const c of codes) await keyDown(c); await sleep(ms); for (const c of codes) await keyUp(c); }
const carState = () => evaluate(`(() => { const c = __game.car; return { body: c.body.name, chassis: c.tpl.code, visible: c.root.visible, parked: c.parked, driving: c.driving, x: c.pos.x, z: c.pos.z, heading: c.heading, wheels: c.wheels.filter((w) => w.visible).length, seatY: c.tpl.attachment.seat[1], garage: !!document.querySelector('#garage') }; })()`);

const pressSel = (sel) => evaluate(`${q(sel)}.click()`);
const isChecked = (label) => evaluate(`[...document.querySelectorAll('#garage [role=radio]')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})?.getAttribute('aria-checked') === 'true'`);

const results = [];
const check = (name, cond, extra = {}) => { results.push({ name, pass: !!cond, ...extra }); out({ name, pass: !!cond, ...extra }); };

async function openGarage() {
  await evaluate(`__game.api.openGarage('draw', 'dealer')`);
  await waitFor(q('#garage .draw-board'), 15000);
}
async function backToBoard() { await click('다시 그리기'); await waitFor(`!${q('[data-testid="drawn-preview"]')}`, 10000); }

try {
  await connect();
  await send('Page.enable');
  await send('Page.navigate', { url: URL_ });
  await waitFor('window.__game && window.__game.api', 60000, 250);
  // 손님(백엔드 없어도 됨) 또는 --member 면 새 회원으로 섬에 들어감
  let loginId = null, player = null;
  if (MEMBER) {
    loginId = 'dv' + Date.now().toString(36);
    const me = await evaluate(`(async () => {
      const post = (p, b) => fetch('/api/v1' + p, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
      const s = await post('/auth/signup', { loginId: '${loginId}', password: 'e2e-pass-1234', nickname: '그림${loginId.slice(-4)}' });
      const l = await post('/auth/login', { loginId: '${loginId}', password: 'e2e-pass-1234' });
      return { signup: s.status, login: l.status, me: await l.json() };
    })()`);
    check('member signup + login', me.signup === 201 && me.login === 200, { signup: me.signup, login: me.login });
    player = me.me?.player?.id;
    await evaluate(`__game.api.adoptAccount(${JSON.stringify(me.me)})`);
  }
  await evaluate(`(async () => { const { defaultLook } = await import('/src/game/character.js'); await __game.api.enterWorld('그림탈것', defaultLook()); })()`);
  await waitFor(`document.querySelector('#view') && !document.querySelector('#makeScreen')`, 30000, 250);
  await sleep(1500);

  // 1) 직접 그리기 → 3D (옆모습 캐릭터 · 물건 = 부풀린 몸)
  await openGarage();
  await click('➡️ 옆모습');
  const car = [[0.18, 0.7], [0.2, 0.45], [0.35, 0.4], [0.45, 0.25], [0.65, 0.25], [0.75, 0.42], [0.85, 0.45], [0.86, 0.7], [0.18, 0.7]];
  await stroke(car);
  for (const cx of [0.32, 0.7]) await stroke(Array.from({ length: 13 }, (_, i) => [cx + 0.05 * Math.cos(i / 12 * Math.PI * 2), 0.72 + 0.075 * Math.sin(i / 12 * Math.PI * 2)]));
  await shot('1-drawn-board');
  await click('3D 탈것 만들기');
  const sawSteps = await waitFor(q('.drawn-steps'), 5000, 20).catch(() => false);
  await waitFor(q('[data-testid="drawn-preview"] canvas'), 20000);
  await sleep(800);
  let s = await previewState();
  check('draw→3D preview', s.ok && s.litPixels > 20 && !s.note, { ...s, sawSteps });
  await shot('1-drawn-preview');

  // 1-b) 만들어지면 꾸미기로 자동 이동 → 색칠·무늬·스티커·재질 → 되돌리기·다시·초기화 → 완료
  check('customizer opens right after generation', await evaluate(`!!${q('.drawn-custom')} && ${buttonByText('↶ 되돌리기')}?.disabled === true`));
  await tapPreview(0.5, 0.5);                       // 몸통을 눌러 영역 고르기 (자동 회전도 멈춤)
  await sleep(1200);
  const c0 = await previewColor();
  const picked = await evaluate(`${q('#garage .drawn-region.sel')}?.textContent ?? null`);
  check('tapping the 3D body picks a paint region', !!picked, { picked });
  await click('영역 1');                            // 가장 넓은 영역
  await pressSel('[aria-label="색 #5F27CD"]');      // 게임 팔레트 보라
  await sleep(400);
  const c1 = await previewColor();
  check('region colour changes the 3D body', colorDiff(c0, c1) > 20, { c0, c1 });
  await click('무늬'); await click('물방울'); await sleep(300);
  const c2 = await previewColor();
  check('pattern changes the 3D body', colorDiff(c1, c2) > 3, { c1, c2 });
  await click('스티커');
  await waitFor(`[...document.querySelectorAll('#garage .vc-stock-item')].every((b) => b.querySelector('img').complete)`, 10000);
  await pressSel('#garage .vc-stock-item[title="별"]');
  const stickerCount = await evaluate(`${q('#garage .vc-section h3 small')}.textContent`);
  check('sticker added', stickerCount === '1/12', { stickerCount });
  await click('재질'); await click('메탈릭');
  check('finish selected', await isChecked('메탈릭'));
  await shot('4-customized');
  await click('↶ 되돌리기');
  check('undo restores the previous finish', await isChecked('무광'));
  await click('↷ 다시');
  check('redo re-applies it', await isChecked('메탈릭'));
  await click('처음 모양으로'); await sleep(400);
  const c3 = await previewColor();
  check('reset returns to the generated look (and can be undone)', colorDiff(c0, c3) < 12 && await evaluate(`${buttonByText('↶ 되돌리기')}.disabled === false`), { c0, c3 });
  await click('↶ 되돌리기'); await sleep(300);
  await click('꾸미기 완료');
  await waitFor(buttonByText('다시 꾸미기'), 5000);
  check('done shows the finished vehicle with a way back to customizing', true);
  await shot('5-done');

  // 1-c) 모바일 폭: 가로 넘침 없이 한 칸 배치
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await click('다시 꾸미기');
  await waitFor(q('.drawn-custom'), 5000); await sleep(500);
  // 넘침 = 차고 창 안의 어떤 요소든 화면 오른쪽 밖으로 나간 픽셀 수
  const mobile = await evaluate(`(() => {
    const g = getComputedStyle(${q('.drawn-custom .vc-main')}).gridTemplateColumns.split(' ').length;
    const right = Math.max(...[...document.querySelectorAll('#garage .panel.garage *')].map((e) => e.getBoundingClientRect().right));
    return { cols: g, vw: innerWidth, panel: Math.round(${q('.panel.garage')}.getBoundingClientRect().width), overflow: Math.round(right - innerWidth) };
  })()`);
  check('mobile layout is one column without horizontal overflow', mobile.cols === 1 && mobile.overflow <= 0, mobile);
  await shot('6-mobile');
  await send('Emulation.clearDeviceMetricsOverride');
  await sleep(300);

  // 1-d) 섬에서 타기: 차고가 닫히고 내 옆에 그린 탈것 → E 타기 → W 달리기 → D 조향 → E 내리기 → V 다시 부르기
  await click('꾸미기 완료');
  await clickRide();
  await sleep(600);
  let cs = await carState();
  check('ride: garage closes and the drawn vehicle is summoned beside me on the shared chassis', !cs.garage && cs.visible && cs.parked && cs.body === 'drawn-vehicle-body' && cs.chassis === 'drawn-silhouette' && cs.wheels === 4, cs);
  await shot('7-summoned');
  await press('KeyE'); await sleep(300);
  cs = await carState();
  check('E boards the drawn vehicle', cs.driving, cs);
  const p0 = cs;
  await hold(['KeyW'], 1500);
  cs = await carState();
  const moved = Math.hypot(cs.x - p0.x, cs.z - p0.z);
  // 핸들은 돌 자리가 있는 쪽으로: 옆에 벽 · 기찻길이 붙어 있으면 그쪽으로는 차 상자가 걸려 일부러 안 돈다 (car.js fits)
  const turnFits = await evaluate(`(() => { const c = __game.car, h = c.heading, r = []; for (const d of [-0.05, 0.05]) { c.heading = h + d; r.push(c.fits(c.pos.x, c.pos.z)); } c.heading = h; return r; })()`);
  const turnKey = turnFits[0] || !turnFits[1] ? 'KeyD' : 'KeyA';
  await hold(['KeyW', turnKey], 900);
  const cs2 = await carState();
  check('W drives and A/D steers with the common driving system', moved > 0.5 && cs2.heading !== cs.heading, { moved, h0: cs.heading, h1: cs2.heading, turnKey, turnFits });
  await shot('8-driving');
  await sleep(1200); // 멈출 때까지
  await press('KeyE'); await sleep(400);
  cs = await carState();
  check('E gets off and the vehicle stays parked', !cs.driving && cs.parked, cs);
  // 걸어서 떨어진 뒤 V 로 다시 부르기
  await hold(['KeyS'], 1200);
  const before = await carState();
  await press('KeyV'); await sleep(400);
  cs = await carState();
  check('V summons the same drawn vehicle again', cs.body === 'drawn-vehicle-body' && (cs.x !== before.x || cs.z !== before.z) && cs.parked, { before: [before.x, before.z], after: [cs.x, cs.z] });
  await openGarage();

  // 1-e) (회원) 성능 상점: 목록 · 다음 목표 → 구매(차감 · 원장 1건) → 그 성능을 지금 탄 그린 탈것에 입힘 → 멱등 재시도
  if (MEMBER) {
    // 상점은 기본 카트(open-common, 처음부터 보유) + 슈퍼카(super-italia 6,400벨) 두 대
    psql(`UPDATE players SET coin_balance = 2000 WHERE id = '${player}'`);
    await click('성능 상점');
    await waitFor(q('#garage .vm-card'), 15000);
    const shop = await evaluate(`({ cards: document.querySelectorAll('#garage .vm-card').length, goal: ${q('#garage .vm-goal b')}?.textContent ?? null, using: ${q('#garage .vm-card.using')}?.dataset.model ?? null })`);
    check('store lists the kart and the supercar with a next-goal card', shop.cards === 2 && shop.goal === '이탈리아 V8' && shop.using === 'open-common', shop);
    const superCard = await evaluate(`(() => { const c = ${q('#garage .vm-card[data-model="super-italia"]')}; return { status: c.querySelector('.vm-status').textContent, disabled: c.querySelector('button').disabled }; })()`);
    check('a model the player cannot afford shows the shortfall and cannot be bought', /부족/.test(superCard.status) && superCard.disabled, superCard);
    // 같은 키로 두 번 사도 한 번만 빠진다 (앱 API 모듈 그대로 · CSRF 포함)
    psql(`UPDATE players SET coin_balance = 7000 WHERE id = '${player}'`);
    const replay = await evaluate(`(async () => { const { purchaseVehicleModel } = await import('/src/api/vehicleModelApi.js'); const k = crypto.randomUUID();
      const a = await purchaseVehicleModel('super-italia', k); const b = await purchaseVehicleModel('super-italia', k);
      // 저장해 둔 응답은 jsonb 라 키 순서가 바뀔 수 있다 → 키 정렬 후 비교
      const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k2) => [k2, x[k2]])) : x));
      return { same: canon(a) === canon(b), op: a.operationId === b.operationId, bal: b.coinBalance }; })()`);
    const ledger = psql(`SELECT count(*) || ',' || coalesce(sum(amount),0) FROM coin_transactions WHERE player_id = '${player}' AND reason_type = 'VEHICLE_MODEL_PURCHASE'`);
    check('same idempotency key → same response, charged once on the server ledger', replay.same && replay.op && replay.bal === 600 && ledger === '1,-6400', { ...replay, ledger });
    // 산 성능을 지금 탄 그린 탈것에 입힘 (상점을 다시 열면 보유로 보임)
    await click('그리기'); await click('성능 상점');
    await waitFor(`/보유/.test(${q('#garage .vm-card[data-model="super-italia"] .vm-status')}?.textContent ?? '')`, 15000);
    await shot('9-store');
    await evaluate(`${q('#garage .vm-card[data-model="super-italia"] button')}.click()`);
    await waitFor(`${q('#garage .vm-card[data-model="super-italia"]')}.classList.contains('using')`, 10000);
    cs = await carState();
    const phys = await evaluate(`({ max: __game.car.tpl.physics.maxSpeed, dur: __game.car.tpl.physics.durability })`);
    check('the bought supercar performance now drives the same drawn body', cs.body === 'drawn-vehicle-body' && phys.max > 13 && phys.dur === 90, { ...phys, body: cs.body });
    // 안 가진 모델은 서버가 막는다 (클라이언트 값 불신)
    const forged = await evaluate(`(async () => { const { applyVehicleModel } = await import('/src/api/vehicleModelApi.js');
      try { await applyVehicleModel(crypto.randomUUID(), 'sports-elite'); return 'ok'; } catch (e) { return e.status + ':' + e.code; } })()`);
    check('server rejects applying to a vehicle that is not mine', forged === '404:VEHICLE_NOT_FOUND', { forged });

    // 1-f) 저장: 그리기 → 꾸미기 → 저장(원본 그림 업로드 · 서버 검증) → 타기 → 새로고침 → 자동으로 되살아남 → V 소환 → 목록에서 지우기
    await click('그리기');
    await waitFor(q('#garage .draw-board'), 10000);
    await stroke(car);   // 상점 탭에 다녀오면 판이 새로 열린다 → 다시 그림
    await click('3D 탈것 만들기');
    await waitFor(q('.drawn-custom'), 20000);
    await click('꾸미기 완료');
    await waitFor(q('#garage input[aria-label="탈것 이름"]'), 15000);
    await evaluate(`(() => { const i = ${q('#garage input[aria-label="탈것 이름"]')}; const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(i, 'E2E 탈것'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    // 결과를 모르는 실패(느린 서버 · 끊긴 연결)면 사용자처럼 다시 누른다: 같은 키 · 같은 원본 그림으로 이어 저장 → 1대만
    let saveTries = 0, saveNote = '';
    for (; saveTries < 4; saveTries++) {
      await click('💾 저장');
      await waitFor(`!/저장하는 중/.test(${q('#garage .drawn-perf ~ button.btn')}?.textContent ?? '') && !!${q('#garage .drawn-save-note')}`, 60000, 200);
      saveNote = await evaluate(`${q('#garage .drawn-save-note')}?.textContent ?? ''`);
      if (/저장했어요/.test(saveNote)) break;
      if (!/연결이 끊겼어요/.test(saveNote)) break;
    }
    check('save completes (retrying after an unknown failure resumes the same save)', /저장했어요/.test(saveNote), { saveTries, saveNote });
    // (회원은 1-d 에서 탄 탈것도 이미 저장돼 있다 → 이 탈것만 이름으로)
    const row = psql(`SELECT d.name || ',' || d.model_code || ',' || (u.expires_at IS NULL) FROM drawn_vehicles d JOIN uploaded_files u ON u.id = d.source_file_id WHERE d.owner_player_id = '${player}' AND d.deleted_at IS NULL AND d.name = 'E2E 탈것'`);
    check('save stores exactly one vehicle with its original drawing kept on the server', row === 'E2E 탈것,open-common,true', { row });
    await shot('10-saved');
    await clickRide();
    await sleep(800);
    const selected = psql(`SELECT count(*) FROM player_drawn_vehicle_selections WHERE player_id = '${player}'`);
    check('riding a saved vehicle remembers it on the server', selected === '1', { selected });

    // 새로고침 → 같은 세션으로 다시 입장 → 저장한 그린 탈것이 내 차로 되살아남
    await send('Page.navigate', { url: URL_ });
    await waitFor('window.__game && window.__game.api', 60000, 250);
    await evaluate(`(async () => { const me = await (await fetch('/api/v1/me', { credentials: 'include' })).json(); await __game.api.adoptAccount(me); await __game.api.continueGame(); })()`);
    await waitFor(`__game.car && __game.car.body.name === 'drawn-vehicle-body'`, 40000, 250);
    await sleep(1500);
    await press('KeyV'); await sleep(500);
    cs = await carState();
    check('after reload the saved drawn vehicle is restored and can be summoned', cs.body === 'drawn-vehicle-body' && cs.visible && cs.parked, cs);
    await shot('11-restored');

    // 내 차 탭 목록 → 지우기 (확인 창은 수락)
    await evaluate(`window.confirm = () => true`);
    await evaluate(`__game.api.openGarage('mine')`);
    await waitFor(q('#garage .drawn-item'), 15000);
    const listed = await evaluate(`({ n: document.querySelectorAll('#garage .drawn-item').length, active: !!${q('#garage .drawn-item.active')} })`);
    check('the saved vehicles are listed and the ridden one is marked', listed.n === 2 && listed.active, listed);
    await shot('12-list');
    await evaluate(`[...${q('#garage .drawn-item.active')}.querySelectorAll('button')].find((b) => b.textContent === '지우기').click()`);
    await waitFor(`document.querySelectorAll('#garage .drawn-item').length === 1`, 15000);
    const gone = psql(`SELECT (SELECT count(*) FROM drawn_vehicles WHERE owner_player_id = '${player}' AND deleted_at IS NULL AND name = 'E2E 탈것') || ',' || (SELECT count(*) FROM player_drawn_vehicle_selections WHERE player_id = '${player}') || ',' || (SELECT count(*) FROM uploaded_files u JOIN drawn_vehicles d ON d.source_file_id = u.id WHERE d.owner_player_id = '${player}' AND d.name = 'E2E 탈것' AND u.expires_at IS NOT NULL)`);
    cs = await carState();
    check('delete removes it, clears the selection, schedules the drawing for cleanup and puts the old car back', gone === '0,0,1' && cs.body !== 'drawn-vehicle-body', { gone, body: cs.body });
    await click('그리기');
  }

  // 2) 그림 올리기: 피카츄 · 공 · 변기
  for (const name of ['pikachu', 'ball', 'toilet']) {
    const { root } = await send('DOM.getDocument');
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#garage input[type=file]' });
    await send('DOM.setFileInputFiles', { nodeId, files: [resolve(files[name])] });
    await waitFor(q('.drawn-upload img'), 10000);
    await click('3D 탈것 만들기');
    await waitFor(q('[data-testid="drawn-preview"] canvas'), 20000);
    await sleep(800);
    s = await previewState();
    check(`upload ${name}→3D preview`, s.ok && s.litPixels > 20 && !s.note, s);
    await shot(`2-upload-${name}`);
    await backToBoard();
    await click('올린 그림 빼고 판에 그리기');
  }

  // 3) 빈 판 → 안내 후 멈춤 / 지운 판으로 만들면 기본 실루엣 폴백
  await click('전부 지우기').catch(() => {});
  await click('3D 탈것 만들기');
  const hint = await evaluate(`${q('#garage .garage-note')}?.textContent ?? ''`);
  check('empty board asks to draw first', /그리거나 그림을 올려/.test(hint), { hint });
  // 흰 선만 그은 판 = 획은 있지만 그림은 비어 있음 → 폴백
  await evaluate(`[...document.querySelectorAll('.draw-swatch')].find((b) => b.title === '흰색').click()`);
  await stroke([[0.3, 0.5], [0.7, 0.5]]);
  await click('3D 탈것 만들기');
  await waitFor(q('[data-testid="drawn-preview"] canvas'), 20000);
  await sleep(600);
  s = await previewState();
  check('blank drawing falls back to default 3D silhouette', s.ok && s.litPixels > 20 && /기본 3D 실루엣/.test(s.note ?? ''), s);
  await shot('3-fallback');
  await backToBoard();

  // 5) 앞모습: 부풀린 몸 + 카트 받침 → 통통함 바꾸기 → 섬에서 타기
  {
    await click('😀 앞모습');
    const guide = await evaluate(`${q('[data-testid="draw-guide"] .draw-guide-text')}?.textContent ?? ''`);
    check('front view guide', /정면/.test(guide) && !(await evaluate(`!!${buttonByText('AI로 정교하게 만들기')}`)), { guide });
    const { root } = await send('DOM.getDocument');
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#garage input[type=file]' });
    await send('DOM.setFileInputFiles', { nodeId, files: [resolve(opt('front-image', files.pikachu))] });
    await waitFor(q('.drawn-upload img'), 10000);
    await click('3D 탈것 만들기');
    await waitFor(q('[data-testid="drawn-preview"] canvas'), 20000);
    await sleep(800);
    s = await previewState();
    check('front pikachu→inflated 3D preview', s.ok && s.litPixels > 20 && !s.note, s);
    // 칠할 곳: 고른 영역이 그림의 어디인지 작은 그림으로
    const map = await evaluate(`(() => { const c = ${q('#garage [data-testid="drawn-region-map"]')}; return c ? { w: c.width, h: c.height, shown: c.getBoundingClientRect().width > 40 } : null; })()`);
    check('region map shows where the chosen region is', !!map && map.w > 8 && map.shown, { map });
    await shot('5-front-preview');
    await click('모양'); await click('통통'); await sleep(400);
    check('puff can be changed', await isChecked('통통'));
    await shot('5-front-round');
    await click('꾸미기 완료');
    // 시작 광장 지킴이가 따라와 E 가 말 걸기가 되지 않게 몇 걸음 떨어진 곳에서 소환
    await evaluate(`__game.warp(__game.player.position.x - 8, __game.player.position.z - 6)`);
    await clickRide();
    await sleep(600);
    let fc = await carState();
    const parts = await evaluate(`__game.car.body.children.map((c) => c.userData.meshTag)`);
    check('front ride: the drawn body itself, no base, no visible wheels', !fc.garage && fc.parked && fc.body === 'drawn-vehicle-body' && fc.wheels === 0 && parts.join() === 'body', { ...fc, parts });
    // 주민이 옆으로 걸어오면 E 가 말 걸기가 된다 → 대화를 닫고 차를 다시 불러 타기 (최대 4번)
    await press('KeyE'); await sleep(300);
    for (let t = 0; t < 4 && !(await carState()).driving; t++) {
      await press('Escape'); await sleep(300); await press('KeyV'); await sleep(400); await press('KeyE'); await sleep(400);
    }
    const f0 = await carState();
    await hold(['KeyW'], 1500);
    fc = await carState();
    check('front vehicle drives', f0.driving && Math.hypot(fc.x - f0.x, fc.z - f0.z) > 0.5, { moved: Math.hypot(fc.x - f0.x, fc.z - f0.z) });
    await shot('5-front-driving');
    await sleep(1200);
    await press('KeyE'); await sleep(300);
    await openGarage();
    await backToBoard().catch(() => {});
    await click('올린 그림 빼고 판에 그리기').catch(() => {});
    await click('➡️ 옆모습');
  }

  // 6) 앞+옆: 두 장을 합친 입체
  {
    await click('🔄 앞+옆');
    const put = async (file) => {
      const { root } = await send('DOM.getDocument');
      const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#garage input[type=file]' });
      await send('DOM.setFileInputFiles', { nodeId, files: [resolve(file)] });
      await waitFor(q('.drawn-upload img'), 10000);
    };
    await click('앞모습 판'); await put(opt('front-image', files.ball));
    await click('3D 탈것 만들기');
    const asked = await evaluate(`${q('#garage .garage-note')}?.textContent ?? ''`);
    check('two views: asks for the side drawing too', /둘 다/.test(asked), { asked });
    await click('옆모습 판'); await put(opt('side-image', files.pikachu));
    await click('3D 탈것 만들기');
    await waitFor(q('[data-testid="drawn-preview"] canvas'), 20000);
    await sleep(800);
    s = await previewState();
    check('two views → one 3D body', s.ok && s.litPixels > 20 && !s.note, s);
    await shot('6-two-view-preview');
    await click('꾸미기 완료');
    await evaluate(`__game.warp(__game.player.position.x + 6, __game.player.position.z + 6)`);
    await clickRide();
    await sleep(600);
    const tc = await carState();
    check('two views: rides as the body itself (no wheels shown)', !tc.garage && tc.parked && tc.body === 'drawn-vehicle-body' && tc.wheels === 0, tc);
    await shot('6-two-view-island');
    await openGarage();
    await backToBoard().catch(() => {});
    await click('➡️ 옆모습');
    await click('올린 그림 빼고 판에 그리기').catch(() => {});
  }

  // 4) 가짜 PNG(SVG) → 거절
  {
    const { root } = await send('DOM.getDocument');
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#garage input[type=file]' });
    await send('DOM.setFileInputFiles', { nodeId, files: [resolve(files.fakePng)] });
    await waitFor(`/PNG · JPG · WebP/.test(${q('#garage .garage-note')}?.textContent ?? '')`, 5000);
    const shown = await evaluate(`!!${q('.drawn-upload img')}`);
    check('svg disguised as png is rejected', !shown);
  }
} catch (e) {
  check('e2e run', false, { error: String(e?.stack || e) });
} finally {
  try { ws?.close(); } catch { /* 이미 닫힘 */ }
  chrome.kill();
  // Windows 는 부모만 죽이면 Chrome 자식이 남아 디버깅 포트를 잡는다 → 트리째 정리
  if (process.platform === 'win32') { try { execFileSync('taskkill', ['/PID', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* 이미 끝남 */ } }
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); rmSync(work, { recursive: true, force: true }); } catch { /* 크롬이 아직 잡고 있을 수 있음 */ }
  const failed = results.filter((r) => !r.pass);
  out({ summary: true, total: results.length, failed: failed.length });
  process.exit(failed.length ? 1 : 0);
}
