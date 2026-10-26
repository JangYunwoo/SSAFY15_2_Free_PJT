// ============================================================
//  서버 AI 기록의 기준 랩 (레이싱 경험 7단계): 맵마다 화면 없이 그 클래스 차 AI 한 대가 페이스 1 로 2랩
//   → 날아가는 랩(2랩째) = lap, 출발 손실 = 1랩째 - 2랩째 = start. 서버 AI 기록 = lap × 랩 × 사다리 + start 라서
//   화면 속 AI(시간표를 따라가는 RacingSession.followSchedule)가 실제로 낼 수 있는 시간이 된다.
//   (refs.json 의 refLap 은 레이싱 라인 이론 랩이라 AI 가 낼 수 없는 기록 → 화면 2등이 서버 4등이 되던 원인)
//  시드 맵(랜덤 서킷)은 맵마다 잴 수 없어 클래스 중앙값 비율(lap / refLap) · 출발 손실을 쓴다.
//  실행: node scripts/racing-ai-laps.mjs [--tiers silver,gold] [--write]
// ============================================================
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const TIERS = opt('tiers', 'silver,gold,platinum,diamond').split(',');
const WRITE = args.includes('--write');
// 클래스 표준 차 (racing-validate-tracks 와 같은 차)
const CAR = { silver: 'kart-red', gold: 'gt4-strada-red', platinum: 'gt3-corsa-red', diamond: 'f1-haas' };
const refs = JSON.parse(readFileSync(join(root, '../shared/racing-tracks/refs.json'), 'utf8')).tiers;
const file = join(root, '../shared/racing-tracks/ailaps.json');
let prev = { tiers: {}, factor: {} };
try { prev = JSON.parse(readFileSync(file, 'utf8')); } catch { /* 처음 */ }
const out = {
  _doc: '서버 AI 기록 기준 (scripts/racing-ai-laps.mjs): 맵마다 클래스 차 AI 한 대 · 페이스 1 · 2랩 → lap = 2랩째(날아가는 랩) s, start = 1랩째 - 2랩째 (출발 손실) s. factor = 클래스 중앙값 (lap / refs.json refLap, start) — 시드 맵에 씀',
  pace: 1, tiers: { ...prev.tiers }, factor: { ...prev.factor },
};
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const r2 = (x) => Math.round(x * 100) / 100;
let failed = 0;
for (const tier of TIERS) {
  const rows = {};
  for (const [id, ref] of Object.entries(refs[tier] ?? {})) {
    const t0 = Date.now();
    let r = null;
    try {
      const line = execFileSync(process.execPath, [join(root, 'scripts/racing-smoke.mjs')], { cwd: root, env: { ...process.env, TRACK: id, CAR: CAR[tier], LAPS: '2', CARS: '1', PACE: '1', TIER: tier }, timeout: 15 * 60_000 })
        .toString().trim().split('\n').filter((l) => l.startsWith('{')).pop() ?? '';
      r = JSON.parse(line);
    } catch { /* 완주 못 함 */ }
    const ok = r?.lapTimes?.length === 2;
    if (ok) rows[id] = { lap: r2(r.lapTimes[1]), start: r2(Math.max(0, r.lapTimes[0] - r.lapTimes[1])) };
    else failed++;
    console.log(JSON.stringify({ tier, track: id, ok, refLap: ref.refLap, ...(ok ? rows[id] : {}), ratio: ok ? r2(rows[id].lap / ref.refLap) : null, s: Math.round((Date.now() - t0) / 1000) }));
  }
  out.tiers[tier] = rows;
  const ids = Object.keys(rows);
  out.factor[tier] = { lap: Math.round(median(ids.map((id) => rows[id].lap / refs[tier][id].refLap)) * 1000) / 1000, start: r2(median(ids.map((id) => rows[id].start))) };
  console.log(JSON.stringify({ tier, factor: out.factor[tier], maps: ids.length }));
}
if (WRITE) writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
console.log(JSON.stringify({ summary: { failed, written: WRITE } }));
