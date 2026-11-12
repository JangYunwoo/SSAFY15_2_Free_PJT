// 낚시 단계 중계 건너뛰기(hello.skip) 효과 재현 벤치 — 운영 서버 없이 압축(on) 메시지 처리 비용만 잰다.
//   node agents/tools/bench-island-skip.mjs [반복=5] [모의초=5]
// 메시지 구성 = 운영 100명 압축 on 본 측정(ai-perf-20261112e)의 실행기 100개 접속 합계 (종류별 초당 개수 · 평균 문자 수).
// 받는 쪽: undici 6 permessage-deflate 와 같은 모양 (메시지마다 inflate.write + 꼬리 + flush) + JSON.parse.
// 보내는 쪽: 서버가 접속마다 하는 문맥 유지 deflate + sync flush (RFC 7692).
// 합성 메시지는 실제보다 잘 압축된다 → 바이트 비례 비용은 과소, 메시지 수 비례 비용 위주로 보인다.
import zlib from 'node:zlib';

const MIX = { state: [583, 945], fishing: [670, 50], tram: [311, 39], other: [102, 353], roster: [17, 2740], npc: [9, 87] };
const TAIL = Buffer.from([0x00, 0x00, 0xff, 0xff]);

function seeded(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rng = seeded(7);
const ids = Array.from({ length: 110 }, () => Array.from({ length: 4 }, () => Math.floor(rng() * 2 ** 32).toString(16).padStart(8, '0')).join('-'));

function make(t, n, i) {
  if (t === 'state') {
    const ps = []; let s = '';
    for (let k = 0; s.length < n; k++) {
      ps.push({ id: ids[(i + k) % 110], x: +(rng() * 160 - 80).toFixed(2), z: +(rng() * 160 - 80).toFixed(2), r: +(rng() * 6.28).toFixed(2), a: k % 3 });
      s = JSON.stringify({ t: 'state', ps });
    }
    return s;
  }
  if (t === 'fishing') return JSON.stringify({ t: 'fishing', id: ids[i % 110], phase: ['wait', 'bite', 'reel', 'ready'][i % 4] });
  if (t === 'tram') return JSON.stringify({ t: 'tram', tr: [[i % 7, +(rng() * 100).toFixed(1)]] });
  const base = JSON.stringify({ t, id: ids[i % 110], v: i });
  return base.slice(0, -1) + ',"p":"' + 'x'.repeat(Math.max(0, n - base.length - 7)) + '"}';
}

/** 모의 1초 분량 (종류를 섞은 같은 순서). skip 에 든 종류만 뺀다 */
function oneSecond(skip) {
  const out = [];
  for (const [t, [count, n]] of Object.entries(MIX)) for (let k = 0; k < count; k++) out.push({ order: rng(), t, n });
  return out.sort((a, b) => a.order - b.order).filter((m) => !skip.has(m.t)).map((m, k) => make(m.t, m.n, k));
}

async function deflateAll(msgs) {
  const d = zlib.createDeflateRaw({ windowBits: 15 }); let buf = []; const frames = [];
  d.on('data', (c) => buf.push(c));
  for (const m of msgs) {
    buf = []; d.write(m);
    await new Promise((r) => d.flush(zlib.constants.Z_SYNC_FLUSH, r));
    const f = Buffer.concat(buf); frames.push(f.subarray(0, f.length - 4));
  }
  d.close();
  return frames;
}

async function inflateAll(frames) {
  const inf = zlib.createInflateRaw({ windowBits: 15 }); let chunks = [];
  inf.on('data', (c) => chunks.push(c));
  for (const f of frames) {
    chunks = []; inf.write(f); inf.write(TAIL);
    await new Promise((r) => inf.flush(r));
    JSON.parse(Buffer.concat(chunks).toString('utf8'));
  }
  inf.close();
}

async function cpuMs(fn) {
  const c0 = process.cpuUsage(); await fn(); const c = process.cpuUsage(c0);
  return (c.user + c.system) / 1000;
}

const runs = Number(process.argv[2] || 5);
const seconds = Number(process.argv[3] || 5);
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const cases = [];
for (const [name, skip] of [['before', new Set()], ['skipFishing', new Set(['fishing'])]]) {
  const msgs = oneSecond(skip);
  const frames = await deflateAll(msgs);
  await inflateAll(frames); // 예열
  cases.push({ name, msgs, frames, recv: [], send: [] });
}
// 전 · 후를 번갈아 잰다 (기계 부하 변동이 한쪽에만 몰리지 않게)
for (let r = 0; r < runs; r++) {
  for (const c of cases) {
    c.recv.push(await cpuMs(async () => { for (let s = 0; s < seconds; s++) await inflateAll(c.frames); }) / seconds);
    c.send.push(await cpuMs(async () => { for (let s = 0; s < seconds; s++) await deflateAll(c.msgs); }) / seconds);
  }
}
const result = {};
for (const c of cases) {
  result[c.name] = { msgsPerSec: c.msgs.length, wireKBPerSec: Math.round(c.frames.reduce((a, f) => a + f.length, 0) / 1024),
    runnerInflateParseCpuMsPerSec: +median(c.recv).toFixed(1), serverDeflateCpuMsPerSec: +median(c.send).toFixed(1),
    runs: { recv: c.recv.map((x) => +x.toFixed(1)), send: c.send.map((x) => +x.toFixed(1)) } };
}
const pct = (a, b) => `${(100 * (b - a) / a).toFixed(0)}%`;
console.log(JSON.stringify({ node: process.version, runs, simulatedSeconds: seconds, ...result,
  change: { messages: pct(result.before.msgsPerSec, result.skipFishing.msgsPerSec),
    runnerInflateParse: pct(result.before.runnerInflateParseCpuMsPerSec, result.skipFishing.runnerInflateParseCpuMsPerSec),
    serverDeflate: pct(result.before.serverDeflateCpuMsPerSec, result.skipFishing.serverDeflateCpuMsPerSec) } }, null, 1));
