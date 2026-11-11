// @covers frontend/src/game/worldSeaFishing.js
// @covers frontend/src/game/engine.js
// @covers frontend/src/api/fishingApi.js
// @covers frontend/src/styles/style.css
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FishingRodCare } from '../src/game/fishingRodCare.js';
import { WorldSeaFishing } from '../src/game/worldSeaFishing.js';

const full = { durability: 60, maxDurability: 60, repairing: false, remainingMs: 0 };
const tick = () => new Promise(resolve => setImmediate(resolve));
function setup(api = null) {
  let time = 0;
  const fishing = { phase: 'ready' }, view = {
    box: { classList: { toggle() {} } }, label: {},
    progress: { setAttribute() {} }, repair: { blur() {} },
  };
  const care = new FishingRodCare(fishing, () => api, { now: () => time, view });
  return { care, fishing, view, setTime: value => { time = value; } };
}

test('guest rod loses two only for a catch and repairs for free after two seconds', async () => {
  const h = setup(); h.care.open(); await tick();
  assert.equal(h.care.canCast(), true);
  h.care.caught({}); assert.equal(h.care.state.durability, 58);
  await h.care.repair();
  assert.equal(h.care.canCast(), false);
  h.setTime(1999); h.care.update(); await tick();
  assert.equal(h.care.state.repairing, true);
  h.setTime(2000); h.care.update(); await tick();
  assert.equal(h.care.state.durability, 60);
  assert.equal(h.care.canCast(), true);
});

test('a full rod allows exactly thirty successful catches', async () => {
  const h = setup(); h.care.open(); await tick();
  assert.equal(h.care.state.maxDurability, 60);
  for (let i = 0; i < 30; i++) {
    assert.equal(h.care.canCast(), true);
    h.care.caught({});
  }
  assert.equal(h.care.state.durability, 0);
  assert.equal(h.care.canCast(), false);
  assert.equal(h.view.progress.max, 60);
});

test('server state controls exhaustion and repair; repeated clicks cannot start another repair', async () => {
  let starts = 0, finishes = 0, resolveStart;
  const api = {
    rod: async () => ({ ...full, durability: 0 }),
    repairRod: () => { starts++; return new Promise(resolve => { resolveStart = resolve; }); },
    finishRodRepair: async id => { assert.equal(id, 'repair'); finishes++; return full; },
  };
  const h = setup(api); h.care.open(); await tick();
  assert.equal(h.care.canCast(), false);
  assert.match(h.view.label.textContent, /수리 필요/);
  const pending = h.care.repair(); await h.care.repair();
  assert.equal(starts, 1);
  resolveStart({ durability: 0, repairing: true, repairId: 'repair', remainingMs: 2000 }); await pending;
  h.setTime(1000); h.care.update();
  assert.equal(h.view.progress.value, 50);
  assert.equal(finishes, 0);
  h.setTime(2000); h.care.update(); h.care.update(); await tick();
  assert.equal(finishes, 1);
  assert.equal(h.care.canCast(), true);
});

test('pending casts block repair, full rods do nothing, and low durability is shown', async () => {
  const h = setup(); h.care.open(); await tick(); await h.care.repair();
  assert.equal(h.care.state.repairing, false);
  h.care.sync({ ...full, durability: 20 });
  assert.match(h.view.label.textContent, /내구도 부족/);
  for (const phase of ['charge', 'fly', 'wait', 'bite', 'claim', 'retrieve', 'caught']) {
    h.fishing.phase = phase; await h.care.repair(); h.care.update();
    assert.equal(h.care.state.repairing, false);
    assert.equal(h.view.repair.disabled, true);
  }
});

test('reopening restores an unfinished server repair and finishes it only once ready', async () => {
  let finishes = 0;
  const h = setup({ rod: async () => ({ durability: 12, repairing: true, repairId: 'restored', remainingMs: 400 }),
    finishRodRepair: async id => { assert.equal(id, 'restored'); finishes++; return full; } });
  h.care.open(); await tick(); assert.equal(h.care.canCast(), false);
  h.setTime(399); h.care.update(); assert.equal(finishes, 0);
  h.setTime(400); h.care.update(); await tick(); assert.equal(finishes, 1);
});

test('failed status and repair requests offer a retry and never silently refill the rod', async () => {
  let fail = true;
  const h = setup({ rod: async () => { if (fail) throw new Error('연결 실패'); return { ...full, durability: 10 }; },
    repairRod: async () => { throw new Error('수리 연결 실패'); } });
  h.care.open(); await tick();
  assert.equal(h.care.canCast(), false); assert.equal(h.view.repair.textContent, '다시 확인');
  fail = false; await h.care.repair(); assert.equal(h.care.state.durability, 10);
  await h.care.repair(); assert.equal(h.care.state.durability, 10);
  assert.equal(h.care.canCast(), false);
});

test('responses from a closed fishing session cannot overwrite a new account state', async () => {
  let resolve;
  const api = { rod: () => new Promise(done => { resolve = done; }) };
  const h = setup(api); h.care.open(); const old = resolve;
  h.care.close(); h.care.open(); resolve(full); await tick();
  old({ ...full, durability: 0 }); await tick();
  assert.equal(h.care.state.durability, 60);
});

test('world fishing checks rod readiness before charging and cancels abandoned casts', async () => {
  const fishing = Object.create(WorldSeaFishing.prototype);
  Object.assign(fishing, { phase: 'ready', held: false, rodCare: { canCast: () => false } });
  let attempts = 0; fishing.rodCare.attemptCast = () => { attempts++; };
  fishing.press(); fishing.press(); assert.equal(fishing.phase, 'ready'); assert.equal(fishing.held, true);
  assert.equal(attempts,1,'길게 누른 입력은 새 시도가 아니다');
  fishing.release(); fishing.press(); assert.equal(attempts,2);
  let cancelled;
  fishing.onCancel = fish => { cancelled = fish.castId; };
  fishing.cancelCast({ castId: 'abandoned' }); await tick();
  assert.equal(cancelled, 'abandoned');
  const engine = readFileSync(new URL('../src/game/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /new FishingRodCare/);
  assert.doesNotMatch(engine, /caught\.pace\?\.message/);
});


test('depleted attempt shows a warning and active restriction blocks casting while allowing repair', async () => {
  let attempts = 0, repairs = 0, finishes = 0;
  const api = {
    rod: async () => ({ ...full, durability: 0 }),
    rodAttempt: async () => { attempts++; return { ...full, durability: 0, restrictionLevel: 1, restrictionRemainingMs: 30000 }; },
    repairRod: async () => { repairs++; return { ...full, durability: 0, repairing: true, repairId: 'repair', remainingMs: 2000, restrictionRemainingMs: 30000 }; },
    finishRodRepair: async () => { finishes++; return { ...full, restrictionRemainingMs: 28000 }; },
  };
  const h=setup(api); let message=''; h.fishing.message=text=>{message=text;};
  h.care.open(); await tick(); await h.care.attemptCast();
  assert.equal(attempts,1); assert.match(message,/낚시 제한/); assert.match(h.view.label.textContent,/30초/);
  await h.care.attemptCast(); assert.equal(attempts,1,'제한 중 클릭은 추가 단속을 하지 않는다');
  assert.equal(h.care.canCast(),false); assert.equal(h.view.repair.disabled,false);
  await h.care.repair(); assert.equal(repairs,1);
  h.setTime(2000); h.care.update(); await tick(); assert.equal(finishes,1);
  assert.equal(h.care.state.durability,60); assert.equal(h.care.canCast(),false,'수리해도 제한은 유지');
  h.setTime(30000); h.care.update(); assert.equal(h.care.canCast(),true);
});

test('depleted warning reports one fresh request and an old session cannot receive its result', async () => {
  let resolve;
  const h=setup({rod:async()=>({...full,durability:0}),rodAttempt:()=>new Promise(done=>{resolve=done;})});
  let message=''; h.fishing.message=text=>{message=text;}; h.care.open(); await tick();
  const sent=h.care.attemptCast(); h.care.close(); resolve({...full,durability:0,restrictionRemainingMs:30000}); await sent;
  assert.equal(message,'');
});

test('a normal depleted warning does not disable free repair', async () => {
  const h=setup({rod:async()=>({...full,durability:0}),rodAttempt:async()=>({...full,durability:0,depletedAttempts:0})});
  let message='';h.fishing.message=text=>{message=text;};h.care.open();await tick();await h.care.attemptCast();
  assert.match(message,/내구도가 없어요/);assert.match(message,/5회/);assert.equal(h.view.repair.disabled,false);
});

test('depleted cast highlights repair immediately and clears the prompt when repair starts or the session closes', async () => {
  let resolveAttempt;
  const h=setup({rod:async()=>({...full,durability:0}),rodAttempt:()=>new Promise(resolve=>{resolveAttempt=resolve;}),repairRod:async()=>({...full,durability:0,repairing:true,remainingMs:2000})});
  const classes=new Set();h.view.box.classList.toggle=(name,on)=>on?classes.add(name):classes.delete(name);
  h.care.open();await tick();assert.equal(classes.has('repair-required'),false);
  const pending=h.care.attemptCast();
  assert.equal(classes.has('repair-required'),true);
  assert.match(h.view.label.textContent,/수리 버튼을 눌러 주세요/);
  assert.match(h.view.repair.textContent,/🔧 무료 수리 · 2초/);
  resolveAttempt({...full,durability:0});await pending;
  assert.equal(h.view.repair.disabled,false);
  await h.care.repair();assert.equal(classes.has('repair-required'),false);
  h.care.sync({...full,durability:0});const next=h.care.attemptCast();resolveAttempt({...full,durability:0});await next;
  assert.equal(classes.has('repair-required'),true);
  h.care.close();assert.equal(classes.has('repair-required'),false);
});

test('healthy and already-repairing rods never show the exhausted-cast highlight', async () => {
  const h=setup();const classes=new Set();h.view.box.classList.toggle=(name,on)=>on?classes.add(name):classes.delete(name);
  h.care.open();await tick();await h.care.attemptCast();assert.equal(classes.has('repair-required'),false);
  h.care.sync({...full,durability:0,repairing:true,remainingMs:2000});await h.care.attemptCast();assert.equal(classes.has('repair-required'),false);
});

test('repair replaces the exhausted warning with progress and completion, preserving active restrictions', async () => {
  const h=setup();const messages=[];h.fishing.message=text=>messages.push(text);
  h.care.guest={...full,durability:0};h.care.open();await tick();await h.care.attemptCast();
  await h.care.repair();assert.match(messages.at(-1),/수리하고 있어요/);
  h.setTime(2000);h.care.update();await tick();assert.match(messages.at(-1),/수리가 완료/);
  const locked=setup({rod:async()=>({...full,durability:0,restrictionRemainingMs:30000}),repairRod:async()=>({...full,durability:0,repairing:true,remainingMs:2000,restrictionRemainingMs:30000}),finishRodRepair:async()=>({...full,restrictionRemainingMs:28000})});
  locked.fishing.message=text=>messages.push(text);locked.care.open();await tick();await locked.care.repair();locked.setTime(2000);locked.care.update();await tick();
  assert.match(messages.at(-1),/낚시 제한/);assert.doesNotMatch(messages.at(-1),/다시 낚시할 수/);
});
