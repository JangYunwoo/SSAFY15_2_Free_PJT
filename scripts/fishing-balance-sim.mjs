#!/usr/bin/env node
// 7번 작업 2단계 — 낚시 가격 · 확률 밸런스 시뮬레이션 (DB · 서버 없이 돈다)
//
//   node scripts/fishing-balance-sim.mjs            # 표를 마크다운으로 출력
//   node scripts/fishing-balance-sim.mjs --check    # 기준을 벗어나면 exit 1 (CI · 구현 단계용)
//
// 입력: backend/src/main/resources/fishing/fish-catalog.v2.json (서버 시드와 같은 원본, 초안은 docs/fishing/fish-catalog.draft.json) (어종 · 등급 · 구역 · 기준가 · 크기 배율)
// 같은 시드라 몇 번을 돌려도 같은 결과가 나온다 (mulberry32).
// 판매가 = max(1, round(기준가 × 크기 배율)) — 잡을 때 서버가 정해 저장한다 (설계안 v2).
// 시간 모델은 frontend/src/game/worldSeaFishing.js 의 실제 단계 시간 + 설계안의 서버 입질 대기를 쓴다.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(readFileSync(join(ROOT, 'backend/src/main/resources/fishing/fish-catalog.v2.json'), 'utf8'));
const SEED = 20261031;
const DRAWS = 10_000;
const DAILY_CAP = 1_500; // DailyFishSaleCap 기본값
const TARGET_LAND_HOURLY = 9000; // IncomeSource.FISHING.hourlyIncome

// ---- 한 번 던지기 시간 모델 (초) ----
// 힘 모으기 · 날아감 · 입질 대기 · 반응 · 릴 감기 · 끌어올림 · 회수 · 결과 표시
const CYCLE = {
  charge: [0.5, 1.2],          // 꾹 눌렀다 떼기 (사람)
  fly: 0.6,                    // worldSeaFishing fly 0.6s
  // 설계안: 입질 시각을 서버가 정한다 (지금은 클라이언트 1.3~4.3s). 접근 방식별 대기.
  wait: { SHORE: [4, 10], COASTAL_BOAT: [3.5, 9], OFFSHORE_BOAT: [3.5, 9] },
  react: [0.3, 0.7],           // 입질 → 누르기 반응 시간 (사람)
  // 입질 창 = 0.85 - 0.3 × difficulty (worldSeaFishing bite)
  reelStart: 0.3, reelGain: 0.3 / 1.5, reelLoss: 0.22 / 1.5, // REEL_PROGRESS_*
  inBar: [0.45, 0.85],         // 물고기가 막대 안에 있는 시간 비율 (중간 숙련), 난이도만큼 깎인다
  inBarDifficultyPenalty: 0.25,
  claim: 0.3,                  // 서버 claim 왕복
  retrieve: 0.45,              // 찌 회수
  caughtShow: 1.8,             // 결과 표시 caughtT
  failShow: 0.6,               // 놓친 뒤 다시 준비
  think: 0.5,                  // 방향 바꾸기 · 잠깐 멈춤
};
// 판매 · 이동 · 배 출항 등 낚시 밖 시간 (한 시간 중 비율)
const OVERHEAD = { SHORE: 0.10, COASTAL_BOAT: 0.15, OFFSHORE_BOAT: 0.20 };
// 배 이용료 + 미끼 (냥/시간) — 4장 배 운영안
const BOAT_COST = { SHORE: 0, COASTAL_BOAT: 0, OFFSHORE_BOAT: 0 }; // 출항권을 없애 배 비용 0 (FishingBalanceSimulationTest 와 같음)

const SCENARIOS = [
  { id: 'HAN_SHORE', zone: 'HAN_RIVER', access: 'SHORE', label: '한강 물가 (민물)' },
  { id: 'SOUTH_SHORE', zone: 'SOUTH_COAST', access: 'SHORE', label: '남해 연안 물가 (지금 바다 낚시 자리 기본 구역)' },
  { id: 'WEST_SHORE', zone: 'WEST_TIDAL', access: 'SHORE', label: '서해 갯벌 · 하구 물가' },
  { id: 'EAST_SHORE', zone: 'EAST_COAST', access: 'SHORE', label: '동해 연안 물가' },
  { id: 'SOUTH_BOAT', zone: 'SOUTH_COAST', access: 'COASTAL_BOAT', label: '남해 연안 낚싯배' },
  { id: 'WEST_BOAT', zone: 'WEST_TIDAL', access: 'COASTAL_BOAT', label: '서해 연안 낚싯배' },
  { id: 'JEJU_OFFSHORE', zone: 'JEJU_REEF', access: 'OFFSHORE_BOAT', label: '제주 암초 먼바다 낚싯배' },
  { id: 'FAR_OFFSHORE', zone: 'OFFSHORE', access: 'OFFSHORE_BOAT', label: '먼바다 (동해 · 남해 외해)' },
];
const GRADES = ['S+', 'S', 'A', 'B', 'C'];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const uni = (rnd, [lo, hi]) => lo + (hi - lo) * rnd();
const pickWeighted = (rnd, items, w) => {
  let roll = rnd() * items.reduce((s, x) => s + w(x), 0);
  for (const x of items) if ((roll -= w(x)) < 0) return x;
  return items.at(-1);
};

/** 구역 · 접근 방식의 추첨 풀: 그 접근 방식 전용 어종만 (물가 · 연안 배 · 먼바다 배가 겹치지 않는다). 등급 확률(어종이 없는 등급은 빼고 다시 100%) × 등급 안 어종 가중치 */
// 서버 FishingRules.pool 과 같은 규칙: 물가 · 배 구분 없이 그 구역(강 · 바다) 어종 모두.
// 고급(S+ · S · A) · 저급(B · C) 등급대 합은 그대로, 등급대 안에서는 등급 비율대로 — 그 물에 없는 등급 몫은 같은 등급대가 나눠 가진다.
const TIERS = [['S+', 'S', 'A'], ['B', 'C']];
export function pool(zone, access) {
  const species = catalog.species.filter((s) => s.zones.includes(zone) && s.visible !== false && s.weight > 0);
  const mix = catalog.accessGradeMix[access];
  const parts = [];
  for (const tier of TIERS) {
    const tierPct = tier.reduce((sum, g) => sum + (mix[g] || 0), 0);
    const present = tier.filter((g) => species.some((s) => s.grade === g));
    const presentPct = present.reduce((sum, g) => sum + (mix[g] || 0), 0);
    for (const g of present) {
      const pct = presentPct > 0 ? (tierPct * (mix[g] || 0)) / presentPct : 0;
      if (pct > 0) parts.push({ pct, members: species.filter((s) => s.grade === g) });
    }
  }
  const total = parts.reduce((sum, x) => sum + x.pct, 0);
  const entries = [];
  for (const { pct, members } of parts) {
    const wTotal = members.reduce((sum, x) => sum + x.weight, 0);
    for (const s of members) entries.push({ ...s, p: (pct / total) * (s.weight / wTotal) });
  }
  return entries;
}

const price = (s, size) => Math.max(1, Math.round(s.basePrice * size.mult));

/** 이론 기대값 (추첨 없이 계산) — 낚아 올린 물고기 1마리 기준이 아니라 "던진 1번" 기준 */
function expected(entries, access) {
  const sizeEv = (s) => catalog.sizeClasses.reduce((sum, c) => sum + (c.share / 100) * price(s, c), 0);
  let evPerCast = 0, timePerCast = 0;
  for (const s of entries) {
    const { pLand, tLand, tFail } = attemptModel(s, access);
    evPerCast += s.p * pLand * sizeEv(s);
    timePerCast += s.p * (pLand * tLand + (1 - pLand) * tFail);
  }
  const castsPerHour = (3600 * (1 - OVERHEAD[access])) / timePerCast;
  return { evPerCast, timePerCast, castsPerHour, hourly: evPerCast * castsPerHour };
}

/** 어종 난이도별 성공 확률 · 걸리는 시간 (수치 적분 대신 촘촘한 격자 평균) */
function attemptModel(s, access) {
  const N = 40;
  let pLand = 0, tLand = 0, tFail = 0, nFail = 0;
  const base = (CYCLE.charge[0] + CYCLE.charge[1]) / 2 + CYCLE.fly + avg(CYCLE.wait[access]) + CYCLE.retrieve + CYCLE.think;
  const window = 0.85 - 0.3 * s.difficulty;
  const pBite = clamp01((window - CYCLE.react[0]) / (CYCLE.react[1] - CYCLE.react[0]));
  for (let i = 0; i < N; i++) {
    const f = CYCLE.inBar[0] + (CYCLE.inBar[1] - CYCLE.inBar[0]) * (i + 0.5) / N - CYCLE.inBarDifficultyPenalty * s.difficulty;
    const r = reel(f);
    if (r.ok) { pLand += 1; tLand += r.t; } else { tFail += r.t; nFail += 1; }
  }
  const pReel = pLand / N;
  const landT = base + avg(CYCLE.react) + (pLand ? tLand / pLand : 0) + CYCLE.claim + CYCLE.caughtShow;
  const reelFailT = nFail ? tFail / nFail : 0;
  const failT = base + CYCLE.failShow + (1 - pBite) * window
    + pBite * (avg(CYCLE.react) + reelFailT);
  const p = pBite * pReel;
  // 실패 시간은 입질 놓침 · 릴 실패를 섞은 평균
  const failMix = (1 - p) > 0 ? ((1 - pBite) * (base + CYCLE.failShow + window)
    + pBite * (1 - pReel) * (base + CYCLE.failShow + avg(CYCLE.react) + reelFailT)) / (1 - p) : failT;
  return { pLand: p, tLand: landT, tFail: failMix };
}
function reel(f) {
  const net = f * CYCLE.reelGain - (1 - f) * CYCLE.reelLoss;
  if (net > 0.004) return { ok: true, t: Math.min(30, (1 - CYCLE.reelStart) / net) };
  // 진행도가 0 으로 떨어져 도망 (같은 비율로 깎인다고 보고, 최대 15초 버티다 놓친다)
  return { ok: false, t: net < 0 ? Math.min(15, CYCLE.reelStart / -net) : 15 };
}
const avg = ([a, b]) => (a + b) / 2;
const clamp01 = (x) => Math.max(0, Math.min(1, x));

/** 1만 회 추첨: 서버 추첨(어종 · 크기) + 사람 조작(입질 · 릴) 을 같이 돌린다 */
function simulate(entries, access, seed) {
  const rnd = mulberry32(seed);
  const byCode = new Map(entries.map((s) => [s.code, { drawn: 0, landed: 0, coins: 0 }]));
  const bySize = new Map(catalog.sizeClasses.map((c) => [c.code, 0]));
  let seconds = 0, coins = 0, landed = 0, maxPrice = 0;
  for (let i = 0; i < DRAWS; i++) {
    const s = pickWeighted(rnd, entries, (x) => x.p);
    const size = pickWeighted(rnd, catalog.sizeClasses, (c) => c.share);
    const band = size.band;
    const lengthCm = Math.round(s.cm[0] + (s.cm[1] - s.cm[0]) * uni(rnd, band));
    const row = byCode.get(s.code); row.drawn++;
    bySize.set(size.code, bySize.get(size.code) + 1);
    seconds += uni(rnd, CYCLE.charge) + CYCLE.fly + uni(rnd, CYCLE.wait[access]) + CYCLE.retrieve + CYCLE.think;
    const window = 0.85 - 0.3 * s.difficulty;
    const react = uni(rnd, CYCLE.react);
    if (react > window) { seconds += window + CYCLE.failShow; continue; }
    seconds += react;
    const f = uni(rnd, CYCLE.inBar) - CYCLE.inBarDifficultyPenalty * s.difficulty;
    const r = reel(f);
    seconds += r.t;
    if (!r.ok) { seconds += CYCLE.failShow; continue; }
    seconds += CYCLE.claim + CYCLE.caughtShow;
    const p = price(s, size);
    row.landed++; row.coins += p; coins += p; landed++; maxPrice = Math.max(maxPrice, p);
    if (lengthCm <= 0) throw new Error('길이 계산 오류');
  }
  const activeHours = seconds / 3600;
  const hours = activeHours / (1 - OVERHEAD[access]);
  return { byCode, bySize, coins, landed, hours, hourlyGross: coins / hours, maxPrice };
}

function checkCatalog() {
  const errors = [];
  const sp = catalog.species;
  if (sp.length !== 200) errors.push(`어종 수 ${sp.length} ≠ 200`);
  const codes = new Set(sp.map((s) => s.code));
  if (codes.size !== sp.length) errors.push('code 중복');
  for (const c of ['MINNOW', 'ANCHOVY', 'JACK_MACKEREL', 'MACKEREL', 'ROCKFISH', 'SEA_BREAM'])
    if (!codes.has(c)) errors.push(`기존 code 없음: ${c}`);
  const sorted = [...sp].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < sorted.length; i++) {
    const [hi, lo] = [sorted[i - 1], sorted[i]];
    if (GRADES.indexOf(hi.grade) > GRADES.indexOf(lo.grade)) errors.push(`등급 순서: ${hi.name} < ${lo.name}`);
    if (!(hi.basePrice >= lo.basePrice)) errors.push(`비싼 순서: ${hi.name} ${hi.basePrice} < ${lo.name} ${lo.basePrice}`);
  }
  for (const [access, mix] of Object.entries(catalog.accessGradeMix)) {
    const sum = Object.values(mix).reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 100) > 1e-9) errors.push(`${access} 등급 확률 합 ${sum}`);
  }
  const share = catalog.sizeClasses.reduce((a, c) => a + c.share, 0);
  if (Math.abs(share - 100) > 1e-9) errors.push(`크기 비율 합 ${share}`);
  return errors;
}

const fmt = (n, d = 0) => n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (n, d = 2) => `${(n * 100).toFixed(d)}%`;

const out = [];
const errors = checkCatalog();
const results = [];
SCENARIOS.forEach((sc, idx) => {
  const entries = pool(sc.zone, sc.access);
  const ev = expected(entries, sc.access);
  const sim = simulate(entries, sc.access, SEED + idx);
  const cost = BOAT_COST[sc.access];
  results.push({ sc, entries, ev, sim, cost, net: sim.hourlyGross - cost });
});

out.push(`시드 ${SEED} · 시나리오마다 ${fmt(DRAWS)}회 던지기 · 판매가 = max(1, round(기준가 × 크기 배율))`);
out.push('');
out.push('| 시나리오 | 어종 수 | 시간당 던지기 | 낚은 비율 | 1마리 평균가 | 시간당 판매액 (이론) | 시간당 판매액 (1만 회) | 배 · 미끼 | 시간당 순수입 | 1,500냥까지 | 한 마리 최고가 |');
out.push('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const r of results) {
  const { sc, entries, ev, sim, cost, net } = r;
  out.push(`| ${sc.label} | ${entries.length} | ${fmt(3600 * (1 - OVERHEAD[sc.access]) / (sim.hours * 3600 * (1 - OVERHEAD[sc.access]) / DRAWS))} | ${pct(sim.landed / DRAWS, 1)} | ${fmt(sim.coins / sim.landed, 1)} | ${fmt(ev.hourly)} | ${fmt(sim.hourlyGross)} | ${cost} | **${fmt(net)}** | ${fmt(DAILY_CAP / Math.max(1, sim.hourlyGross) * 60)}분 | ${fmt(sim.maxPrice)} |`);
}
out.push('');

const land = results.filter((r) => r.sc.access === 'SHORE');
const landAvg = land.reduce((s, r) => s + r.net, 0) / land.length;
const coastal = results.filter((r) => r.sc.access === 'COASTAL_BOAT');
const offshore = results.filter((r) => r.sc.access === 'OFFSHORE_BOAT');
const avgNet = (rs) => rs.reduce((s, r) => s + r.net, 0) / rs.length;
out.push(`- 육지 평균 시간당 순수입: **${fmt(landAvg)}냥** (목표 ${TARGET_LAND_HOURLY}냥 ±10%)`);
out.push(`- 연안 배 평균 순수입: **${fmt(avgNet(coastal))}냥**, 먼바다 배 평균 순수입: **${fmt(avgNet(offshore))}냥** (육지보다 높아야 함)`);
out.push('');

// 등급 분포: 설정 vs 1만 회 추첨
out.push('#### 등급 분포 — 서버 추첨(설정) vs 1만 회 추첨 vs 실제로 낚아 올린 비율');
out.push('');
out.push('| 시나리오 | 등급 | 설정 | 추첨 1만 회 | 차이 | 낚아 올린 것 중 |');
out.push('|---|---|---:|---:|---:|---:|');
let worstGap = 0;
for (const r of results) {
  for (const g of GRADES) {
    const inG = r.entries.filter((s) => s.grade === g);
    if (!inG.length) continue;
    const cfg = inG.reduce((s, x) => s + x.p, 0);
    const drawn = inG.reduce((s, x) => s + r.sim.byCode.get(x.code).drawn, 0) / DRAWS;
    const landedG = inG.reduce((s, x) => s + r.sim.byCode.get(x.code).landed, 0) / r.sim.landed;
    // 허용 오차: 이항분포 4σ
    const sigma = Math.sqrt(cfg * (1 - cfg) / DRAWS);
    const gap = Math.abs(drawn - cfg);
    if (gap > 4 * sigma + 1e-12) errors.push(`${r.sc.id} ${g} 추첨 ${drawn} vs 설정 ${cfg} (4σ 초과)`);
    worstGap = Math.max(worstGap, sigma ? gap / sigma : 0);
    out.push(`| ${r.sc.label} | ${g} | ${pct(cfg)} | ${pct(drawn)} | ${(gap * 100).toFixed(2)}%p | ${pct(landedG)} |`);
  }
}
out.push('');
out.push(`- 가장 큰 차이 = ${worstGap.toFixed(2)}σ (기준: 4σ 이내)`);
out.push('');

// 크기 분포 (전체 합)
const sizeTotal = new Map(catalog.sizeClasses.map((c) => [c.code, 0]));
for (const r of results) for (const [k, v] of r.sim.bySize) sizeTotal.set(k, sizeTotal.get(k) + v);
const allDraws = DRAWS * results.length;
out.push('#### 크기 분포 (8개 시나리오 합계 ' + fmt(allDraws) + '회)');
out.push('');
out.push('| 크기 | 설정 | 추첨 | 판매가 배율 |');
out.push('|---|---:|---:|---:|');
for (const c of catalog.sizeClasses) out.push(`| ${c.label} | ${c.share}% | ${pct(sizeTotal.get(c.code) / allDraws)} | ${c.mult}배 |`);
out.push('');

// 최고 어종 획득 시간
out.push('#### 최고 어종을 처음 낚기까지 (기대값, 중간 숙련)');
out.push('');
out.push('| 어종 | 가장 잘 나오는 곳 | 던지기당 낚을 확률 | 기대 시간 |');
out.push('|---|---|---:|---:|');
for (const code of ['LONGTOOTH_GROUPER', 'BLUEFIN_TUNA', 'RED_SPOTTED_GROUPER', 'SEA_BREAM', 'MANDARIN_FISH']) {
  let best = null;
  for (const r of results) {
    const s = r.entries.find((x) => x.code === code);
    if (!s) continue;
    const m = attemptModel(s, r.sc.access);
    const pPerCast = s.p * m.pLand;
    const perHour = pPerCast * r.ev.castsPerHour;
    if (!best || perHour > best.perHour) best = { r, s, pPerCast, perHour };
  }
  if (best) out.push(`| ${best.s.name} | ${best.r.sc.label} | 1/${fmt(1 / best.pPerCast)} | ${fmt(1 / best.perHour, 1)}시간 |`);
}
out.push('');

// 봇 상한 (서버 최소 간격만 지키는 자동 입력)
const botCastsPerHour = 3600 / 4.3; // claim 은 cast 뒤 4초 이후 + 왕복
const southShore = results.find((r) => r.sc.id === 'SOUTH_SHORE');
const botHourly = southShore.ev.evPerCast / Math.max(1e-9, southShore.entries.reduce((s, x) => s + x.p * attemptModel(x, 'SHORE').pLand, 0)) * botCastsPerHour;
out.push(`- 봇 상한(서버 최소 4초 간격만 지키고 전부 낚는다고 가정, 남해 물가): 시간당 약 ${fmt(botHourly)}냥 → 하루 한도 1,500냥에 ${fmt(DAILY_CAP / botHourly * 60)}분. **하루 한도가 최종 상한**이고, 서버 입질 시각(설계안)이 들어가면 봇도 사람 대기 시간을 따라야 한다.`);
out.push('');

// 어종별 기준가 · 판매가 범위
out.push('#### 어종별 기준가와 판매가 범위');
out.push('');
out.push('| 순위 | 등급 | code | 어종 | 기준가 | 소형 | 보통 | 대형 | 특대 | 기록급 |');
out.push('|---:|---|---|---|---:|---:|---:|---:|---:|---:|');
for (const s of [...catalog.species].sort((a, b) => a.rank - b.rank))
  out.push(`| ${s.rank} | ${s.grade} | \`${s.code}\` | ${s.name} | ${s.basePrice} | ${catalog.sizeClasses.map((c) => price(s, c)).join(' | ')} |`);
out.push('');

if (landAvg < TARGET_LAND_HOURLY * 0.9 || landAvg > TARGET_LAND_HOURLY * 1.1) errors.push(`육지 평균 ${fmt(landAvg)} 이 ${TARGET_LAND_HOURLY}±10% 밖`);
// 배도 물가와 같은 어종 · 같은 등급표라 더 벌지 않는다. 그래도 비용을 빼고 남아야 한다
if (!(avgNet(coastal) > TARGET_LAND_HOURLY * 0.5 && avgNet(offshore) > TARGET_LAND_HOURLY * 0.5)) errors.push('배 순수입이 목표의 절반도 안 됨');

console.log(out.join('\n'));
if (errors.length) {
  console.error('\n검사 실패:\n- ' + errors.join('\n- '));
  if (process.argv.includes('--check')) process.exit(1);
} else {
  console.error('\n검사 통과');
}
