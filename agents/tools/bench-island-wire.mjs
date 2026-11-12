// 섬 메시지 받기 재현 벤치 — 위치 state 를 JSON(v1)로 받을 때와 바이너리(v2)로 받을 때, roster 를 받을 때와 건너뛸 때.
//   node agents/tools/bench-island-wire.mjs [반복=5] [모의초=4]
// 입력 규모 = 운영 압축 on 본 측정(ai-perf-20261112e)의 실행기 한 접속 기준:
//   50명: state 6.3개/초 · 한 개에 주민 약 5명, 100명: state 5.8개/초 · 주민 약 9명. roster 0.17개/초(100명 약 2,700자).
//   열차 자리 3.1개/초는 전에는 모든 접속, 후에는 기다리거나 탄 시민(RIDING_SHARE 가정)만. 그 밖의 메시지는 양쪽 같음.
//   낚시 중계는 !2115 로 이미 빠졌으므로 넣지 않는다.
// 잰 것: (1) 전체 = permessage-deflate 풀기(undici 와 같은 모양) + 해석 + Social 반영, (2) 해석 · 반영만 = JSON.parse 또는 StateTable.decode + Social.onMessage (실제 실행기 코드).
// 전 · 후를 번갈아 재고 중앙값과 범위를 낸다. Windows 의 process.cpuUsage 는 15.6ms 단위라 모의초를 늘려 오차를 줄인다.
import zlib from 'node:zlib';
import { Social } from '../social.mjs';
import { StateTable } from '../core/island-wire.mjs';
import { encodeState } from '../../frontend/src/game/netWire.js';

const SCALES = { 50: { conns: 50, statePerSec: 6.3, perState: 5, rosterChars: 1400 }, 100: { conns: 100, statePerSec: 5.8, perState: 9, rosterChars: 2700 } };
const TRAM = { perSec: 3.1, chars: 39 };
const RIDING_SHARE = 0.05; // 열차를 기다리거나 탄 시민 비율 가정 (운영 값은 재지 않았다)
const OTHER = [{ t: 'other', perSec: 1.0, chars: 353 }, { t: 'npc', perSec: 0.1, chars: 87 }];
const TAIL = Buffer.from([0x00, 0x00, 0xff, 0xff]);

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const r2 = (v) => Math.round(v * 100) / 100;

/** 한 접속이 모의 seconds 동안 받는 메시지 (JSON 문자열 또는 바이너리). wire: 'json' | 'v2', roster: 받나 */
function stream(scale, seconds, wire, roster, seed, tramShare = 1) {
  const rng = seeded(seed);
  const people = Array.from({ length: 110 }, (_, i) => ({ id: `0000${i}`.slice(-4) + '-5e1f-4c2a-9a7b-1d2e3f4a5b6c'.padStart(32, 'a'), s: i + 1,
    p: { x: rng() * 300 - 150, y: 0, z: rng() * 300 - 150, yaw: rng() * 6 - 3, a: 'walk', aw: false, car: null } }));
  const welcome = { t: 'welcome', you: 'me', v: wire === 'v2' ? 2 : undefined,
    players: people.map((w, i) => ({ id: w.id, s: w.s, name: i % 4 ? `시민${i}` : `사람${i}`, ...w.p, pl: 'world' })) };
  const known = new Map();
  const out = [JSON.stringify(welcome)];
  const events = [];
  for (let k = 0; k < scale.statePerSec * seconds; k++) events.push({ at: rng(), kind: 'state' });
  if (roster) for (let k = 0; k < Math.max(1, Math.round(0.17 * seconds)); k++) events.push({ at: rng(), kind: 'roster' });
  for (const o of OTHER) for (let k = 0; k < Math.round(o.perSec * seconds); k++) events.push({ at: rng(), kind: o.t, chars: o.chars });
  if (rng() < tramShare) for (let k = 0; k < Math.round(TRAM.perSec * seconds); k++) events.push({ at: rng(), kind: 'tram', chars: TRAM.chars });
  events.sort((a, b) => a.at - b.at);
  let near = people.slice(0, scale.perState);
  for (const e of events) {
    if (e.kind === 'state') {
      if (rng() < 0.1) near = people.slice(0).sort(() => rng() - 0.5).slice(0, scale.perState); // 가끔 범위 안 사람이 바뀜
      for (const w of near) { w.p = { ...w.p, x: w.p.x + rng() - 0.5, z: w.p.z + rng() - 0.5, yaw: w.p.yaw + (rng() - 0.5) * 0.2 }; }
      if (wire === 'json') {
        out.push(JSON.stringify({ t: 'state', ps: near.map((w) => ({ id: w.id, x: r2(w.p.x), y: 0, z: r2(w.p.z), yaw: r2(w.p.yaw), a: w.p.a, pl: 'world', car: null, on: null })) }));
      } else {
        out.push(encodeState(near.map((w) => ({ s: w.s, p: w.p, known: known.get(w.id) }))));
        for (const w of near) known.set(w.id, w.p);
      }
    } else if (e.kind === 'roster') {
      const ps = []; let s = '';
      for (let i = 0; s.length < scale.rosterChars; i++) { const w = people[i % 110]; ps.push({ id: w.id, x: Math.round(w.p.x), z: Math.round(w.p.z), pl: 'world' }); s = JSON.stringify({ t: 'roster', ps }); }
      out.push(s);
    } else {
      const base = JSON.stringify({ t: e.kind, id: people[0].id });
      out.push(base.slice(0, -1) + ',"p":"' + 'x'.repeat(Math.max(0, e.chars - base.length - 7)) + '"}');
    }
  }
  return out;
}

async function compress(msgs) {
  const d = zlib.createDeflateRaw({ windowBits: 15 }); let buf = []; const frames = [];
  d.on('data', (c) => buf.push(c));
  for (const m of msgs) {
    buf = []; d.write(typeof m === 'string' ? m : Buffer.from(m.buffer, m.byteOffset, m.length));
    await new Promise((r) => d.flush(zlib.constants.Z_SYNC_FLUSH, r));
    const f = Buffer.concat(buf); frames.push({ f: f.subarray(0, f.length - 4), text: typeof m === 'string' });
  }
  d.close();
  return frames;
}

/** 실행기 한 접속: 풀기 → (text) JSON.parse · 번호표 · Social / (binary) decode · Social */
async function receive(frames) {
  const inf = zlib.createInflateRaw({ windowBits: 15 }); let chunks = [];
  inf.on('data', (c) => chunks.push(c));
  const table = new StateTable();
  const social = new Social({ card: { nickname: '나', speech: '반말', habits: {} }, agentNames: [], send: () => {}, rng: () => 0.5, now: () => 0 });
  const pose = { x: 0, z: 0 };
  for (const { f, text } of frames) {
    chunks = []; inf.write(f); inf.write(TAIL);
    await new Promise((r) => inf.flush(r));
    const data = Buffer.concat(chunks);
    if (text) {
      const m = JSON.parse(data.toString('utf8'));
      table.onMessage(m);
      social.onMessage(m, pose);
    } else {
      const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.length);
      const ps = table.decode(ab);
      if (ps.length) social.onMessage({ t: 'state', ps }, pose);
    }
  }
  inf.close();
  return social.others.size;
}

/** 풀린 내용만 (압축 해제 없이): JSON.parse · decode · Social 반영 — 이번 변경이 직접 바꾸는 부분 */
function decodeOnly(payloads) {
  const table = new StateTable();
  const social = new Social({ card: { nickname: '나', speech: '반말', habits: {} }, agentNames: [], send: () => {}, rng: () => 0.5, now: () => 0 });
  const pose = { x: 0, z: 0 };
  for (const m of payloads) {
    if (typeof m === 'string') { const j = JSON.parse(m); table.onMessage(j); social.onMessage(j, pose); }
    else { const ps = table.decode(m.buffer.slice(m.byteOffset, m.byteOffset + m.length)); if (ps.length) social.onMessage({ t: 'state', ps }, pose); }
  }
  return social.others.size;
}

async function cpuMs(fn) { const c0 = process.cpuUsage(); await fn(); const c = process.cpuUsage(c0); return (c.user + c.system) / 1000; }

const runs = Number(process.argv[2] || 5), seconds = Number(process.argv[3] || 4);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const CASES = [['before (JSON state · roster · 열차 자리 늘)', 'json', true, 1], ['after (v2 state · roster 건너뜀 · 열차 자리는 기다리거나 탈 때만)', 'v2', false, RIDING_SHARE]];
const report = { node: process.version, runs, simulatedSecondsPerConnection: seconds };
for (const n of [50, 100]) {
  const scale = SCALES[n];
  const cases = [];
  for (const [name, wire, roster, tramShare] of CASES) {
    // 접속마다 다른 시드 · 같은 시드끼리 전후 비교
    const conns = [];
    const raw = [];
    for (let c = 0; c < scale.conns; c++) { const msgs = stream(scale, seconds, wire, roster, 1000 + c, tramShare); raw.push(msgs); conns.push(await compress(msgs)); }
    await receive(conns[0]); // 예열
    cases.push({ name, conns, raw, cpu: [], dec: [], msgs: conns.reduce((a, f) => a + f.length, 0), bytes: conns.reduce((a, fs) => a + fs.reduce((b, x) => b + x.f.length, 0), 0) });
  }
  for (let r = 0; r < runs; r++) for (const c of cases) {
    c.cpu.push(await cpuMs(async () => { for (const frames of c.conns) await receive(frames); }) / seconds);
    c.dec.push(await cpuMs(async () => { for (let k = 0; k < 5; k++) for (const msgs of c.raw) decodeOnly(msgs); }) / seconds / 5);
  }
  report[`${n}명`] = Object.fromEntries(cases.map((c) => [c.name, {
    messagesPerSec: Math.round(c.msgs / seconds), wireKBPerSec: Math.round(c.bytes / seconds / 1024),
    cpuMsPerSecMedian: +median(c.cpu).toFixed(1), cpuMsPerSecRange: [+Math.min(...c.cpu).toFixed(1), +Math.max(...c.cpu).toFixed(1)],
    parseApplyCpuMsPerSecMedian: +median(c.dec).toFixed(1), parseApplyRange: [+Math.min(...c.dec).toFixed(1), +Math.max(...c.dec).toFixed(1)] }]));
  const [a, b] = cases;
  report[`${n}명`].change = { cpu: `${(100 * (median(b.cpu) - median(a.cpu)) / median(a.cpu)).toFixed(0)}%`, parseApply: `${(100 * (median(b.dec) - median(a.dec)) / median(a.dec)).toFixed(0)}%`, wireBytes: `${(100 * (b.bytes - a.bytes) / a.bytes).toFixed(0)}%`,
    messages: `${(100 * (b.msgs - a.msgs) / a.msgs).toFixed(0)}%` };
}
console.log(JSON.stringify(report, null, 1));
