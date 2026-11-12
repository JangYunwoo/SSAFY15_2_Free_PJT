// 위치 묶음 재현 벤치 — 서버가 실행기 접속에 위치 state 를 매 tick(0.1초) 보낼 때와 2 tick(0.2초)마다 묶어 보낼 때.
//   node agents/tools/bench-state-batch.mjs [반복=5] [모의초=10]
// 서버 쪽: 받는 사람마다 '실제로 보낸 값' 기준 v2 프레임 만들기(브라우저 netWire.encodeState 와 같은 규칙) + 접속마다 문맥 유지 deflate.
// 실행기 쪽: permessage-deflate 풀기(undici 와 같은 모양) + StateTable.decode + Social 반영 (실제 실행기 코드).
// 입력: 운영 100명 측정(ai-perf-20261112h) 기준 한 프레임에 주민 약 11.6명. 조용함(주민 10% 가 tick 마다 움직임) · 이동 많음(70%).
// 정확성: 묶음 차례마다 실행기가 읽은 상대 자세 = 서버 실제 자세(0.02m 단위) 인지, 최대 전달 지연(tick)을 같이 낸다.
import zlib from 'node:zlib';
import { Social } from '../social.mjs';
import { StateTable } from '../core/island-wire.mjs';
import { encodeState } from '../../frontend/src/game/netWire.js';

const TAIL = Buffer.from([0x00, 0x00, 0xff, 0xff]);
const NEIGHBOURS = 12;

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const sameQ = (a, b) => Math.round(a / 0.02) === Math.round(b / 0.02);

/** 한 접속이 seconds 동안 받는 v2 프레임 목록 + 정확성 · 지연 (every: 1 이면 매 tick, 2 면 묶음) */
function framesFor(conn, seconds, moveShare, every, seed) {
  const rng = seeded(seed);
  const n = NEIGHBOURS;
  const pose = Array.from({ length: n }, () => ({ x: rng() * 100 - 50, y: 0, z: rng() * 100 - 50, yaw: 0, a: 'walk', aw: false, car: null }));
  const changedTick = new Array(n).fill(0), sentTick = new Array(n).fill(-1), known = new Array(n).fill(null);
  const truthAt = [];
  const frames = [];
  let maxDelay = 0;
  for (let tick = 1; tick <= seconds * 10; tick++) {
    for (let i = 0; i < n; i++) if (rng() < moveShare) { pose[i] = { ...pose[i], x: pose[i].x + rng() - 0.5, z: pose[i].z + rng() - 0.5, yaw: rng() * 6 - 3 }; changedTick[i] = tick; }
    if ((tick + conn) % every !== 0) continue; // 차례가 아님: 만들지 않는다 (보낸 값 · 보낸 tick 그대로)
    const rows = [];
    for (let i = 0; i < n; i++) {
      if (sentTick[i] < 0 || changedTick[i] > sentTick[i]) {
        if (sentTick[i] >= 0) maxDelay = Math.max(maxDelay, tick - changedTick[i]);
        rows.push({ s: i + 1, p: pose[i], known: known[i] });
        known[i] = pose[i]; sentTick[i] = tick;
      }
    }
    if (rows.length) { frames.push(encodeState(rows)); truthAt.push(pose.map((p) => ({ x: p.x, z: p.z }))); }
  }
  return { frames, truthAt, maxDelay };
}

async function deflate(frames) {
  const d = zlib.createDeflateRaw({ windowBits: 15 }); let buf = []; const out = [];
  d.on('data', (c) => buf.push(c));
  for (const f of frames) {
    buf = []; d.write(Buffer.from(f.buffer, f.byteOffset, f.length));
    await new Promise((r) => d.flush(zlib.constants.Z_SYNC_FLUSH, r));
    const c = Buffer.concat(buf); out.push(c.subarray(0, c.length - 4));
  }
  d.close();
  return out;
}

async function receive(compressed, truthAt, check) {
  const inf = zlib.createInflateRaw({ windowBits: 15 }); let chunks = [];
  inf.on('data', (c) => chunks.push(c));
  const table = new StateTable();
  table.onMessage({ t: 'welcome', players: Array.from({ length: NEIGHBOURS }, (_, i) => ({ id: `p${i}`, s: i + 1, x: 0, z: 0, pl: 'world' })) });
  const social = new Social({ card: { nickname: '나', speech: '반말', habits: {} }, agentNames: [], send: () => {}, rng: () => 0.5, now: () => 0 });
  social.onMessage({ t: 'welcome', you: 'me', players: Array.from({ length: NEIGHBOURS }, (_, i) => ({ id: `p${i}`, name: `p${i}`, x: 0, z: 0, pl: 'world' })) }, { x: 0, z: 0 });
  let wrong = 0;
  for (let k = 0; k < compressed.length; k++) {
    chunks = []; inf.write(compressed[k]); inf.write(TAIL);
    await new Promise((r) => inf.flush(r));
    const data = Buffer.concat(chunks);
    const ps = table.decode(data.buffer.slice(data.byteOffset, data.byteOffset + data.length));
    if (ps.length) social.onMessage({ t: 'state', ps }, { x: 0, z: 0 });
    if (check) for (let i = 0; i < NEIGHBOURS; i++) {
      const o = social.others.get(`p${i}`), t = truthAt[k][i];
      if (!sameQ(o.x, t.x) || !sameQ(o.z, t.z)) wrong++;
    }
  }
  inf.close();
  return wrong;
}

async function cpu(fn) { const c0 = process.cpuUsage(); const t0 = process.hrtime.bigint(); const r = await fn(); const c = process.cpuUsage(c0);
  return { ms: (c.user + c.system) / 1000, wallMs: Number(process.hrtime.bigint() - t0) / 1e6, r }; }

const runs = Number(process.argv[2] || 5), seconds = Number(process.argv[3] || 10);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const report = { node: process.version, runs, simulatedSeconds: seconds, neighboursPerFrame: NEIGHBOURS };
for (const conns of [50, 100]) {
  for (const [label, share] of [['조용함', 0.1], ['이동많음', 0.7]]) {
    const cases = {};
    for (const [name, every] of [['before', 1], ['after', 2]]) {
      const per = Array.from({ length: conns }, (_, c) => framesFor(c, seconds, share, every, 7000 + c));
      const compressed = [];
      for (const p of per) compressed.push(await deflate(p.frames));
      let wrong = 0;
      for (let c = 0; c < conns; c++) wrong += await receive(compressed[c], per[c].truthAt, true);
      cases[name] = { every, per, compressed, wrong, server: [], runner: [],
        frames: per.reduce((a, p) => a + p.frames.length, 0), rawBytes: per.reduce((a, p) => a + p.frames.reduce((b, f) => b + f.length, 0), 0),
        wireBytes: compressed.reduce((a, cs) => a + cs.reduce((b, f) => b + f.length, 0), 0), maxDelayTicks: Math.max(...per.map((p) => p.maxDelay)) };
    }
    for (let r = 0; r < runs; r++) for (const name of ['before', 'after']) {
      const c = cases[name];
      c.server.push((await cpu(async () => { for (const p of c.per) await deflate(p.frames); })).ms / seconds);
      c.runner.push((await cpu(async () => { for (let k = 0; k < conns; k++) await receive(c.compressed[k], null, false); })).ms / seconds);
    }
    const view = (c) => ({ framesPerSec: Math.round(c.frames / seconds), rawKBPerSec: +(c.rawBytes / seconds / 1024).toFixed(1), wireKBPerSec: +(c.wireBytes / seconds / 1024).toFixed(1),
      compression: +(c.wireBytes / c.rawBytes).toFixed(3), serverDeflateMsPerSec: { median: +median(c.server).toFixed(1), range: [+Math.min(...c.server).toFixed(1), +Math.max(...c.server).toFixed(1)] },
      runnerInflateDecodeApplyMsPerSec: { median: +median(c.runner).toFixed(1), range: [+Math.min(...c.runner).toFixed(1), +Math.max(...c.runner).toFixed(1)] },
      maxDelayMs: c.maxDelayTicks * 100, wrongStates: c.wrong });
    report[`${conns}명 ${label}`] = { before: view(cases.before), after: view(cases.after) };
  }
}
console.log(JSON.stringify(report, null, 1));
