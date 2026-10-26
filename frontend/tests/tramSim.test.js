// 2호선 트램: 탈 사람 · 내릴 사람이 있는 역에만 섬 · 앞 열차에 붙지 않음 · 서버와 같은 노선 파일
import test from 'node:test';
import assert from 'node:assert/strict';
import { TramSim } from '../src/game/tramSim.js';
import { tramLine } from '../src/game/tramLine.js';
import { SeoulMap } from '../src/game/seoulMap.js';
import shared from '../../shared/tram-line.json' with { type: 'json' };

const DT = 0.1;
const stops = (sim, secs) => { const seen = []; const was = sim.trains.map(() => null); for (let t = 0; t < secs; t += DT) { sim.tick(DT); sim.trains.forEach((tr, k) => { const at = tr.dwell > 0 ? tr.at : null; if (at && at !== was[k]) seen.push(at); was[k] = at; }); } return seen; };

test('shared/tram-line.json = 지금 지도 · 규칙 (다르면 node scripts/export-tram-line.mjs)', () => {
  assert.deepEqual(shared, JSON.parse(JSON.stringify(tramLine(new SeoulMap()))));
});

test('아무도 안 타면 어느 역에도 서지 않고 계속 돈다', () => {
  const sim = new TramSim(shared);
  assert.deepEqual(stops(sim, 300), []);
  assert.ok(sim.trains.every((t) => t.v === shared.speed));
});

test('기다리는 역에 서서 태우고, 지나는 역은 그냥 지나, 목적지에 서서 내려 준다', () => {
  const sim = new TramSim(shared);
  sim.wait('me', 'cityhall', 'gangnam');
  const ev = [], seen = [], was = sim.trains.map(() => null);
  for (let t = 0; t < 200 && !ev.some((e) => e.type === 'alight'); t += DT) {
    ev.push(...sim.tick(DT));
    sim.trains.forEach((tr, k) => { const at = tr.dwell > 0 ? tr.at : null; if (at && at !== was[k]) seen.push(at); was[k] = at; });
  }
  const board = ev.find((e) => e.type === 'board'), alight = ev.find((e) => e.type === 'alight');
  assert.ok(board && alight, '탔다가 내림');
  assert.equal(board.who, 'me'); assert.equal(alight.train, board.train, '탄 열차에서 내림');
  assert.deepEqual(seen, ['cityhall', 'gangnam'], '신도림 · 사당은 안 섬');
});

test('기다리기를 그만두면 그 역에 서지 않음', () => {
  const sim = new TramSim(shared);
  sim.wait('me', 'sadang', 'jamsil');
  sim.cancel('me');
  assert.deepEqual(stops(sim, 200), []);
});

test('여럿이 아무 때나 타고 내려도 열차끼리 minGap 안으로 붙지 않고, 모두 목적지에 내린다', () => {
  const sim = new TramSim(shared), ids = shared.stations.map((s) => s.id);
  let seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const asked = new Set(), done = new Set();
  for (let t = 0; t < 1200; t += DT) {
    if (t < 900 && rnd() < 0.02) { const a = ids[Math.floor(rnd() * ids.length)], b = ids[Math.floor(rnd() * ids.length)], who = `p${asked.size}`; if (sim.wait(who, a, b)) asked.add(who); }
    for (const e of sim.tick(DT)) if (e.type === 'alight') done.add(e.who);
    sim.trains.forEach((tr, k) => assert.ok(sim.gapAhead(k) >= shared.minGap - 0.05, `열차 ${k} 가 붙음 (${sim.gapAhead(k)})`));
  }
  assert.ok(asked.size > 100);
  assert.equal(done.size, asked.size, '아무도 안 남음');
});
