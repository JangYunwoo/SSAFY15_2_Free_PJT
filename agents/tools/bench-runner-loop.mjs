// 0.1초 시민 루프 재현 벤치 — 감정표현 검사(Social.tick) · 동승 검사(Rides.tick) · 이웃 목록(walk neighbours) · 이동 전송 비교.
//   git archive <기준커밋> agents | tar -x -C <임시폴더>   (기준 코드 복사)
//   node agents/tools/bench-runner-loop.mjs <임시폴더>/agents [반복=7] [모의초=60]
// 같은 입력(시드)으로 기준 코드와 이 코드를 번갈아 재고 중앙값 · 범위를 낸다. 시민 50명 · 100명 규모.
// 입력 가정: 섬 주민 110명(시민 N + 사람 10) 중 이 시민이 아는 주민 전원 · 시민 10% 운전 중 · 자세의 60% 는 지난번과 같음.
import { pathToFileURL } from 'node:url';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [baseDir, runsArg, secondsArg] = process.argv.slice(2);
if (!baseDir) { console.error('usage: node bench-runner-loop.mjs <기준 agents 폴더> [반복] [모의초]'); process.exit(2); }
const runs = Number(runsArg || 7), seconds = Number(secondsArg || 60);

async function load(dir) {
  const m = async (f) => import(pathToFileURL(join(dir, f)).href);
  const [{ Social }, { Rides }, walk, { loadCards }] = await Promise.all([m('social.mjs'), m('ride.mjs'), m('walk.mjs'), m('card.mjs')]);
  let moves = null;
  try { moves = await m('core/move-pose.mjs'); } catch { /* 기준 코드에는 없음 → JSON 비교 */ }
  return { Social, Rides, Wanderer: walk.Wanderer, grid: walk.WalkGrid.load(join(dir, 'data', 'walkgrid.json')), card: loadCards(join(dir, 'cards'))[0], moves };
}

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** 시민 n 명의 1초(=10 tick) 분량을 seconds 초 돌린다 */
function simulate(lib, n, seconds, seed) {
  const rng = seeded(seed);
  const names = Array.from({ length: n }, (_, i) => `시민${i}`);
  const people = Array.from({ length: 10 }, (_, i) => `사람${i}`);
  const all = [...names, ...people];
  const pos = new Map(all.map((nm) => [nm, { x: rng() * 200 - 100, z: rng() * 200 - 100 }]));
  const rides = new lib.Rides({ rng, now: () => 0 });
  const agents = names.map((nm, i) => {
    const social = new lib.Social({ card: { nickname: nm, speech: '반말', habits: {} }, agentNames: names, send: () => {}, rng, now: () => 0 });
    social.onMessage({ t: 'welcome', you: `id-${nm}`, players: all.filter((o) => o !== nm).map((o) => ({ id: `id-${o}`, name: o, ...pos.get(o), pl: 'world' })) }, { x: 0, z: 0 });
    const wander = new lib.Wanderer(lib.grid, lib.card, { rng });
    Object.assign(wander, pos.get(nm));
    const agentNames = new Set(names);
    wander.bodies = () => [...social.others.values()].filter((o) => o.pl === 'world').map((o) => ({ x: o.x, z: o.z, name: o.name, agent: agentNames.has(o.name) }));
    if (lib.moves) wander.bodiesNear = (x, z, r) => { const out = []; for (const o of social.others.values()) if (o.pl === 'world' && Math.hypot(o.x - x, o.z - z) < r) out.push({ x: o.x, z: o.z, name: o.name, agent: agentNames.has(o.name) }); return out; };
    const driving = i % 10 === 0;
    const state = { free: false };
    rides.register(nm, { driving: () => driving, free: () => !driving && state.free, pos: () => pos.get(nm), residentId: () => null, ask: () => {} });
    return { state, nm, social, wander, last: lib.moves ? null : '', lastAt: 0, pose: { x: 0, y: 0, z: 0, yaw: 0, a: 'idle' } };
  });
  let sent = 0;
  for (let tick = 0; tick < seconds * 10; tick++) {
    for (const a of agents) a.state.free = rng() < 0.5; // 한 tick 안에서는 같은 값 (실행기처럼)
    for (const a of agents) {
      const p = pos.get(a.nm);
      if (rng() < 0.4) { p.x += rng() - 0.5; p.z += rng() - 0.5; }
      a.pose = rng() < 0.6 ? a.pose : { x: +p.x.toFixed(2), y: 0, z: +p.z.toFixed(2), yaw: +(rng() * 6).toFixed(2), a: 'walk' };
      a.social.tick({ ...a.pose, pl: 'world' }, { busy: false, away: false });
      rides.tick(a.nm);
      if (tick % 2 === 0) { a.wander.x = p.x; a.wander.z = p.z; a.wander.bodyCheckIn = 0; a.wander.neighbours(0.1); }
      const now = tick * 100;
      if (lib.moves) {
        if (lib.moves.sameMove(a.last, a.pose, 'world') && now - a.lastAt < 2000) continue;
        JSON.stringify({ t: 'move', ...a.pose, pl: 'world' }); a.last = lib.moves.snapshot(a.pose, 'world'); a.lastAt = now; sent++;
      } else {
        const msg = JSON.stringify({ t: 'move', ...a.pose, pl: 'world' });
        if (msg === a.last && now - a.lastAt < 2000) continue;
        a.last = msg; a.lastAt = now; sent++;
      }
    }
  }
  return sent;
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const libs = { before: await load(resolve(baseDir)), after: await load(HERE) };
const report = { node: process.version, runs, simulatedSeconds: seconds, baseline: resolve(baseDir) };
for (const n of [50, 100]) {
  const cpu = { before: [], after: [] }, sent = {};
  for (const k of ['before', 'after']) sent[k] = simulate(libs[k], n, 1, 99); // 예열
  for (let r = 0; r < runs; r++) for (const k of ['before', 'after']) {
    const t0 = process.hrtime.bigint(); // 동기 코드라 실제 시간 ≈ CPU (process.cpuUsage 는 Windows 에서 15.6ms 단위)
    sent[k] = simulate(libs[k], n, seconds, 1000 + r);
    cpu[k].push(Number(process.hrtime.bigint() - t0) / 1e6 / seconds);
  }
  report[`${n}명`] = Object.fromEntries(['before', 'after'].map((k) => [k, { msPerSimSecMedian: +median(cpu[k]).toFixed(1),
    range: [+Math.min(...cpu[k]).toFixed(1), +Math.max(...cpu[k]).toFixed(1)], movesSentLastRun: sent[k] }]));
  report[`${n}명`].change = `${(100 * (median(cpu.after) - median(cpu.before)) / median(cpu.before)).toFixed(0)}%`;
}
console.log(JSON.stringify(report, null, 1));
