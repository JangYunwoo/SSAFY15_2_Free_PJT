// ============================================================
//  맵 노출 검증 (레이싱 경험 5단계): 클래스 맵마다 화면 없이 실제 레이스 — 불러오기 · 출발 자리 · 체크포인트 · 랩 완주.
//  통과한 맵만 맵 고르기에 보인다 (shared/racing-tracks/validated.json → world/tracks tierTracks).
//  실행: node scripts/racing-validate-tracks.mjs [--tiers diamond,platinum] [--laps 1] [--write]
//   맵마다 scripts/racing-smoke.mjs (headlessRace: 그 클래스 첫 차 + AI 3대) 를 돌려 모든 차가 완주했는지 본다.
// ============================================================
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const TIERS = opt('tiers', 'silver,gold,platinum,diamond').split(',');
const LAPS = opt('laps', '1');
const WRITE = args.includes('--write');
const CAR = { silver: 'kart-red', gold: 'gt4-strada-red', platinum: 'gt3-corsa-red', diamond: 'f1-haas' };
const maps = JSON.parse(readFileSync(join(root, '../shared/racing-tracks/maps.json'), 'utf8'));
const file = join(root, '../shared/racing-tracks/validated.json');
let prev = { tiers: {} };
try { prev = JSON.parse(readFileSync(file, 'utf8')); } catch { /* 처음 */ }
const out = { _doc: '맵 고르기에 보이는 맵 = 이 검증(scripts/racing-validate-tracks.mjs)을 통과한 맵: 화면 없이 그 클래스 차 + AI 3대가 불러오기 · 출발 · 체크포인트 · 랩 완주', checkedAt: new Date().toISOString().slice(0, 10), laps: Number(LAPS), tiers: { ...prev.tiers } };
let failed = 0;
for (const tier of TIERS) {
  const pass = [];
  for (const id of maps.tiers[tier] ?? []) {
    const t0 = Date.now();
    let line = '';
    try {
      line = execFileSync(process.execPath, [join(root, 'scripts/racing-smoke.mjs')], { cwd: root, env: { ...process.env, TRACK: id, CAR: CAR[tier], LAPS, TIER: tier }, timeout: 15 * 60_000 })
        .toString().trim().split('\n').filter((l) => l.startsWith('{')).pop() ?? '';
    } catch (e) { line = String(e.stdout ?? '').trim().split('\n').pop() ?? ''; }
    let r = null;
    try { r = JSON.parse(line); } catch { /* 결과 줄 없음 */ }
    const ok = !!r && r.finished === r.cars && r.cars >= 2;
    console.log(JSON.stringify({ tier, track: id, ok, finished: r?.finished, cars: r?.cars, km: r?.km, s: Math.round((Date.now() - t0) / 1000) }));
    if (ok) pass.push(id); else failed++;
  }
  out.tiers[tier] = pass;
}
if (WRITE) writeFileSync(file, `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify({ summary: Object.fromEntries(Object.entries(out.tiers).map(([t, l]) => [t, l.length])), failed }));
process.exit(failed ? 1 : 0);
