// 노드별 tick p99 · CPU 표본 (1번 작업 EC2 측정). 터널: 1808x → EC2 808x
import fs from 'node:fs';
const BASE = 'https://k15b206.p.ssafy.io';
const OUT = process.argv[2] ?? 'samples.csv';
const MARK = process.argv[3] ?? 'mark.txt';
const NODES = { main1: 18081, main2: 18082, arenaB: 18083, arenaG: 18084, racingB: 18085, racingG: 18086 };
const GAMES = { main: ['island', 'soccer', 'survival', 'kart'], arena: ['soccer', 'survival'], racing: ['kart'] };
const r = await fetch(BASE + '/api/v1/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId: 'ec2kr0', password: 'perf-password-1' }) });
const cookie = (r.headers.getSetCookie?.() ?? []).map((x) => x.split(';')[0]).join('; ');
if (!r.ok) throw new Error('login ' + r.status);
async function metric(port, name, tags = {}) {
  const q = Object.entries(tags).map(([k, v]) => `tag=${encodeURIComponent(`${k}:${v}`)}`).join('&');
  try {
    const res = await fetch(`http://127.0.0.1:${port}/actuator/metrics/${name}${q ? '?' + q : ''}`, { headers: { Cookie: cookie }, signal: AbortSignal.timeout(3000) });
    if (!res.ok) { await res.text(); return null; }
    const j = await res.json();
    return j.measurements?.find((m) => m.statistic === 'VALUE')?.value ?? j.measurements?.[0]?.value ?? null;
  } catch { return null; }
}
if (!fs.existsSync(OUT)) fs.writeFileSync(OUT, 'time,mark,node,game,tickTimeP99ms,tickLagP99ms,procCpu,sysCpu\n');
const f2 = (v, k = 1) => (v == null ? '' : (v * k).toFixed(1));
async function round() {
  const t = new Date().toISOString().slice(11, 19);
  const mark = fs.existsSync(MARK) ? fs.readFileSync(MARK, 'utf8').trim() : '';
  const rows = [];
  await Promise.all(Object.entries(NODES).map(async ([node, port]) => {
    const cpu = await metric(port, 'process.cpu.usage');
    if (cpu == null) return;
    const sys = await metric(port, 'system.cpu.usage');
    const role = node.replace(/[0-9BG]$/, '');
    for (const g of GAMES[role]) {
      const tt = await metric(port, 'tick.time.percentile', { game: g, phi: '0.99' });
      const tl = await metric(port, 'tick.lag.percentile', { game: g, phi: '0.99' });
      rows.push([t, mark, node, g, f2(tt, 1000), f2(tl, 1000), f2(cpu, 100), f2(sys, 100)].join(','));
    }
  }));
  rows.sort();
  fs.appendFileSync(OUT, rows.map((x) => x + '\n').join(''));
  console.log(rows.join(' | '));
}
for (;;) { await round(); await new Promise((s) => setTimeout(s, 15000)); }
