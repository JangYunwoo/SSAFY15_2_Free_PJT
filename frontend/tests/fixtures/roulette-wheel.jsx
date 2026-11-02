import React from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import RouletteFloorPanel from '/src/components/RouletteFloorPanel.jsx';
import { CasinoInterior } from '/src/game/casinoInterior.js';
import { npcLook } from '/src/game/character.js';
import { ui } from '/src/game/ui.js';
import { createRouletteWheelSession } from '/src/game/rouletteWheelSession.js';
import { wheelServerNow, rouletteWheelAngle } from '/src/game/rouletteWheelState.js';
import { U } from '/src/game/toon.js';

const style = document.createElement('style');
style.textContent = `:root{--font:'Jua','Gothic A1',sans-serif}body{margin:0;background:#201823;color:#f9e8c5;font:14px var(--font)}#view{display:block;position:fixed;inset:0;width:100%;height:100%}.playtest-toolbar{position:fixed;z-index:70;top:16px;left:16px;right:16px;display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:12px 16px;background:#201724eb;border:1px solid #bd9656}.playtest-toolbar strong{margin-right:auto}.playtest-toolbar button,.playtest-toolbar select{font:inherit;min-height:38px;background:#512537;color:#f9e8c5;border:1px solid #bd9656;padding:5px 12px}.playtest-prompt{position:fixed;z-index:65;bottom:35px;left:50%;transform:translateX(-50%);background:#201724ed;border:1px solid #bd9656;padding:12px 22px;color:#f9e8c5;font:16px var(--font)}`;
document.head.append(style);
const keys = new Set(), calls = [];
let nearest = null, balance = 5000, mySeatNo = null, wagers = new Map(), lastSettlement = null;
const query = new URLSearchParams(location.search);
let began = Number(query.get('startedAt')) || Date.now();
let forced = null;
const renderer = new THREE.WebGLRenderer({ canvas: document.querySelector('#view'), antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
U.uCurve.value = 0; U.stR.value = 1;
const room = new CasinoInterior({ look: npcLook({ shirt: '#c3a16c', pants: '#312233' }), rouletteFloor: true });
room.view.start(); room.view.overview = true;
const snapshot = () => {
  if (forced) return { ...forced, serverNow: new Date().toISOString(), mySeatNo, chipBalance: balance };
  const elapsed = Math.max(0, Date.now() - began), roundNo = elapsed < 21000 ? 1 : Math.floor((elapsed - 21000) / 15000) + 2;
  const roundStart = began + (roundNo === 1 ? 0 : 21000 + (roundNo - 2) * 15000);
  const close = roundStart + (roundNo === 1 ? 15000 : 9000), result = close + 5200, next = result + 800;
  const phase = Date.now() < close ? 'BETTING' : Date.now() < result ? 'SPINNING' : 'RESULT';
  const wager = wagers.get(roundNo) ?? null;
  if (phase === 'RESULT' && wager && lastSettlement?.roundNo !== roundNo) {
    balance += wager * 5; lastSettlement = { roundNo, wager, payout: wager * 5, multiplier: 5, segment: 7 };
  }
  return { serverNow: new Date().toISOString(), phase, roundNo, roundId: `test-${roundNo}`,
    bettingClosesAt: new Date(close).toISOString(), spinStartedAt: new Date(close).toISOString(), resultAt: new Date(result).toISOString(), nextRoundAt: new Date(next).toISOString(),
    segment: phase === 'BETTING' ? null : 7, multiplier: phase === 'BETTING' ? null : 5, mySeatNo, chipBalance: balance, maxWager: 100000,
    wager, payout: phase === 'RESULT' && wager ? wager * 5 : null, occupantCount: 2,
    members: [{ playerId: 'test-me', nickname: '테스트 주민', seatNo: mySeatNo }, { playerId: 'test-neighbor', nickname: '구경하는 주민', seatNo: 9 }],
    recentResults: roundNo > 1 ? [{ roundNo: roundNo - 1, multiplier: 5, segment: 7 }] : [], lastSettlement };
};
const session = createRouletteWheelSession({
  client: {
    presence: async () => { calls.push({ kind: 'presence' }); return snapshot(); }, state: async () => snapshot(),
    leave: async () => { calls.push({ kind: 'leave' }); mySeatNo = null; },
    seat: async (seatNo) => { calls.push({ kind: 'seat', seatNo }); if (seatNo === 9) throw new Error('다른 주민이 앉아 있는 의자예요.'); mySeatNo = seatNo; return snapshot(); },
    bet: async (roundId, amount, key) => {
      calls.push({ kind: 'bet', roundId, amount, key });
      const state = snapshot();
      if (state.phase !== 'BETTING' || !mySeatNo || !Number.isInteger(amount) || amount < 1 || amount > balance) throw new Error('테스트 베팅 조건을 확인해 주세요.');
      if (!wagers.has(state.roundNo)) { wagers.set(state.roundNo, amount); balance -= amount; }
      return snapshot();
    },
  },
  onState(state) { room.setRouletteState(state); if (ui.get().casino?.floor) ui.set({ casino: { ...state, kind: 'roulette', floor: true } }); },
  onError(error) { console.error(error); },
});
const engine = {
  async sitRoulette(seatNo) {
    document.querySelector('#playtest-error').textContent = '';
    try { const state = await session.command('seat', seatNo); if (!state) return; room.sitRoulette(state.mySeatNo); keys.clear(); ui.set({ casino: { ...state, kind: 'roulette', floor: true } }); }
    catch (error) { document.querySelector('#playtest-error').textContent = error.message; }
  },
  async betRouletteChips(amount) { const state = await session.command('bet', amount); ui.set({ casino: { ...state, kind: 'roulette', floor: true } }); },
  async standRoulette() { await session.command('seat', null); room.standRoulette(); ui.set({ casino: null }); keys.clear(); document.querySelector('#view').focus(); },
};
function App() {
  return <><div className="playtest-toolbar"><strong>테스트 칩 체험 · 실제 지갑과 연결되지 않아요</strong><span>WASD 이동 · C 전체 보기 · E 앉기</span>
    <select id="playtest-seat" aria-label="체험 좌석">{Array.from({ length: 9 }, (_, i) => <option key={i} value={i + 1}>{i + 1}번 좌석</option>)}</select>
    <button id="playtest-sit" onClick={() => engine.sitRoulette(Number(document.querySelector('#playtest-seat').value))}>의자에 앉기</button><span id="playtest-error" role="alert" /></div><RouletteFloorPanel engine={engine} /></>;
}
createRoot(document.querySelector('#root')).render(<App />);
const prompt = document.createElement('button'); prompt.className = 'playtest-prompt'; prompt.hidden = true; prompt.onclick = () => nearest?.kind === 'roulette-seat' && engine.sitRoulette(nearest.seatNo); document.body.append(prompt);
addEventListener('keydown', (event) => {
  if (event.target.closest('input,select,button,[role="dialog"]')) return;
  if (ui.get().casino) return;
  if (event.code === 'KeyC') { room.view.overview = !room.view.overview; event.preventDefault(); }
  if (event.code === 'KeyE' && nearest?.kind === 'roulette-seat') { event.preventDefault(); engine.sitRoulette(nearest.seatNo); }
  keys.add(event.code);
});
addEventListener('keyup', (event) => keys.delete(event.code)); addEventListener('blur', () => keys.clear());
addEventListener('pagehide', () => session.stop());
function resize() { renderer.setSize(innerWidth, innerHeight); room.resize(innerWidth / innerHeight); }
addEventListener('resize', resize); resize();
await room.ready;
if (room.assetErrors.length) throw new Error('카지노 모델을 불러오지 못했어요.');
session.start();
let previous = performance.now();
function render(time) {
  const dt = Math.min((time - previous) / 1000, .05); previous = time;
  nearest = room.update(dt, time / 1000, keys, !!ui.get().casino);
  prompt.hidden = !nearest || !!ui.get().casino;
  prompt.textContent = nearest ? `E · ${nearest.label}` : '';
  renderer.render(room.scene, room.camera); requestAnimationFrame(render);
}
requestAnimationFrame(render);
window.wheelFixture = { room, renderer, engine, session, calls, ui,
  resetClock() { began = Date.now(); forced = null; },
  force(state) { forced = state; room.setRouletteState({ ...snapshot(), receivedAt: Date.now() }); },
  angleAt(time) { return rouletteWheelAngle(room.rouletteSnapshot, time); },
  get state() { return snapshot(); },
  warpSeat(seatNo) { const spot = room.spots.find((s) => s.kind === 'roulette-seat' && s.seatNo === seatNo); room.player.position.set(spot.x + 1.1, 0, spot.z); room.view.overview = false; },
};
