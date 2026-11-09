#!/usr/bin/env node
// ============================================================
//  150명 측정 · 서버 안정성 실험 (문종빈/1108/4) — 새 부하 발생기가 아니다.
//  부하는 기존 loadtest.mjs --scenario (realtime.mjs) 가 만들고, 여기서는
//    1) 중단 기준 판정 (realtime.mjs --guard 가 5초 표본마다 부름)
//    2) 판 결과 JSON → 핵심 숫자 한 줄 (row)
//    3) 같은 조건 3회 → 중앙값 · 최소~최대 (summary.csv · summary.md)
//    4) 비밀 없는 실험 고정 설정 (config.json)
//  만 한다.
//
//  CLI:
//    node tools/perf/agent-society.mjs check <run.json>            중단 기준에 걸렸으면 이유를 찍고 종료 코드 3
//    node tools/perf/agent-society.mjs summarize <결과 디렉터리>    runs/*.json → summary.csv · summary.md
//    node tools/perf/agent-society.mjs config <결과 디렉터리> [k=v ...]  config.json (commit · 장비 · 설정)
// ============================================================
import { readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { cpus, totalmem, platform, release } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';

/** 실험 즉시 중단 기준 (문서 "실험 중 즉시 중단 조건"). 낮춰서 성공 처리하지 않는다. */
export const STOP_LIMITS = Object.freeze({
  errorRatePct: 5, // 2개 구간 연속
  apiP95Ms: 5000, // 2개 구간 연속
  cpu: 0.95, // 5분 지속
  cpuSustainMs: 5 * 60_000,
  consecutiveWindows: 2,
  unreachableSamples: 3, // 지표를 3번 연속 못 읽으면 서버가 죽은 것으로 본다
  heapRatio: 0.98, // heap 사용 / 최대 (OOM 직전)
});

/**
 * 5초 표본 이력으로 중단 이유를 고른다. 없으면 null.
 * history: [{ at, cpu, heap, heapMax, hikariTimeout, uptime, unreachable, win: { n, fail, p95 } }]
 * base: 시작 전 누적값 { hikariTimeout }
 */
export function stopReason(history, base = {}, limits = STOP_LIMITS) {
  if (!history.length) return null;
  const last = history[history.length - 1];
  const tail = (k) => history.slice(-k);
  if (tail(limits.unreachableSamples).length === limits.unreachableSamples
    && tail(limits.unreachableSamples).every((s) => s.unreachable)) return 'SERVER_UNREACHABLE';
  if (last.hikariTimeout != null && last.hikariTimeout > (base.hikariTimeout ?? 0)) return 'DB_POOL_TIMEOUT';
  for (let i = 1; i < history.length; i++) {
    const a = history[i - 1].uptime, b = history[i].uptime;
    if (a != null && b != null && b + 1 < a) return 'SERVER_RESTARTED';
  }
  if (last.heap != null && last.heapMax > 0 && last.heap / last.heapMax >= limits.heapRatio) return 'HEAP_NEAR_OOM';
  const w = tail(limits.consecutiveWindows).map((s) => s.win).filter(Boolean);
  if (w.length === limits.consecutiveWindows) {
    if (w.every((x) => x.n >= 20 && (x.fail / x.n) * 100 >= limits.errorRatePct)) return 'ERROR_RATE_5PCT';
    if (w.every((x) => x.n >= 5 && x.p95 != null && x.p95 > limits.apiP95Ms)) return 'API_P95_5S';
  }
  // CPU 95% 이상이 5분 넘게 끊김 없이
  let since = null;
  for (const s of history) {
    if (s.cpu != null && s.cpu >= limits.cpu) { since ??= s.at; } else since = null;
  }
  if (since != null && last.at - since >= limits.cpuSustainMs) return 'CPU_95_5MIN';
  return null;
}

/** 한 판 결과(realtime.mjs summary) → 핵심 숫자. 없는 값은 null (0 으로 채우지 않는다) */
export function runRow(s, file = '') {
  const api = s.api?.['(전체)'] ?? {};
  const apiFail = api.fail ?? 0;
  const hk = s.server?.hikari ?? {};
  const closed = Object.values(s.server?.serverClosed ?? {}).reduce((a, b) => a + b, 0);
  return {
    run: s.label ?? basename(file, '.json'),
    scenario: s.scenario ?? null,
    seed: s.seed ?? null,
    users: s.users ?? null,
    loggedIn: s.loggedIn ?? null,
    durationS: s.durationS ?? null,
    elapsedS: s.elapsedS ?? null,
    aborted: s.abort?.reason ?? null,
    apiRequests: api.n ?? 0,
    errorRatePct: api.n ? +((apiFail / api.n) * 100).toFixed(3) : null,
    signupFail: s.clients?.signupFail ?? null,
    wsFailed: s.clients?.wsFailed ?? null,
    apiP50: api.p50 ?? null, apiP95: api.p95 ?? null, apiP99: api.p99 ?? null, apiMax: api.max ?? null,
    wsClosedByServer: s.clients?.closedByServer ?? null,
    wsServerClosedTotal: closed,
    wsReconnects: s.clients?.reconnects ?? null,
    statePerBotAvg: s.clients?.statePerBotPerSecAvg ?? null,
    statePerBotMin: s.clients?.statePerBotPerSecMin ?? null,
    tickLagP99MaxMs: s.tick?.island?.lagP99MaxMs ?? null,
    cpuAvgPct: s.server?.cpuAvgPct ?? null,
    cpuMaxPct: s.server?.cpuMaxPct ?? null,
    cpuPeakAllPct: s.server?.cpuPeakAllPct ?? null,
    heapMaxMB: s.server?.heapMaxMB ?? null,
    gcPauseMaxMs: s.server?.gcPauseMaxMs ?? null,
    hikariActiveMax: hk.activeMax ?? null,
    hikariPendingMax: hk.pendingMax ?? null,
    hikariTimeouts: hk.timeouts ?? null,
    restarts: s.server?.restarts ?? null,
    onlineAllMs: s.burst?.onlineAllMs ?? null,
    onlineCount: s.burst?.entered ?? null,
    enterP95Ms: s.burst?.enterMs?.p95 ?? null,
    recoveryMs: s.burst?.recoveryMs ?? null,
    burstS: s.burst?.burstS ?? null,
  };
}

export function median(values) {
  const a = values.filter((v) => v != null && Number.isFinite(v)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : +((a[m - 1] + a[m]) / 2).toFixed(3);
}

/** 같은 조건 판들(row 목록) → 지표별 { median, min, max, n } */
export function aggregate(rows, keys) {
  const out = {};
  for (const k of keys) {
    const v = rows.map((r) => r[k]).filter((x) => x != null && Number.isFinite(x));
    out[k] = { median: median(v), min: v.length ? Math.min(...v) : null, max: v.length ? Math.max(...v) : null, n: v.length };
  }
  return out;
}

/** run 이름 s4-150-r2 · burst-150-r1 → 조건 이름 s4-150 · burst-150 */
export const conditionOf = (run) => String(run).replace(/-r\d+$/, '');

export const SUMMARY_KEYS = ['errorRatePct', 'apiP50', 'apiP95', 'apiP99', 'apiMax', 'wsClosedByServer', 'hikariActiveMax', 'hikariPendingMax',
  'hikariTimeouts', 'cpuAvgPct', 'cpuMaxPct', 'heapMaxMB', 'statePerBotAvg', 'tickLagP99MaxMs', 'onlineAllMs', 'enterP95Ms', 'recoveryMs'];

export function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n') + '\n';
}

const fmt = (a) => (a.median == null ? '-' : a.n > 1 ? `${a.median} (${a.min}~${a.max})` : String(a.median));

export function toMarkdown(rows) {
  const groups = new Map();
  for (const r of rows) {
    const k = conditionOf(r.run);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const lines = ['| 조건 | 완료/시도 | 중단 | ' + SUMMARY_KEYS.join(' | ') + ' |', '|---|---|---|' + SUMMARY_KEYS.map(() => '---:').join('|') + '|'];
  for (const [k, rs] of groups) {
    const done = rs.filter((r) => !r.aborted);
    const agg = aggregate(done, SUMMARY_KEYS);
    const aborted = rs.filter((r) => r.aborted).map((r) => `${r.run}:${r.aborted}`).join(' ') || '-';
    lines.push(`| ${k} | ${done.length}/${rs.length} | ${aborted} | ${SUMMARY_KEYS.map((x) => fmt(agg[x])).join(' | ')} |`);
  }
  return lines.join('\n') + '\n\n값 = 3회 중앙값 (최소~최대). 중단된 판은 집계에서 빼고 "중단" 칸에 이유를 남긴다.\n';
}

export function summarize(dir) {
  const runsDir = join(dir, 'runs');
  const files = existsSync(runsDir) ? readdirSync(runsDir).filter((f) => /^[a-z0-9-]+-r\d+\.json$/.test(f)).sort() : [];
  const rows = files.map((f) => runRow(JSON.parse(readFileSync(join(runsDir, f), 'utf8')), f));
  writeFileSync(join(dir, 'summary.csv'), toCsv(rows));
  writeFileSync(join(dir, 'summary-table.md'), toMarkdown(rows));
  return rows;
}

function sh(cmd, args) {
  try { return execFileSync(cmd, args, { encoding: 'utf8', timeout: 15_000, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}

/** 비밀 없는 고정 설정. 비밀번호 · 키 · 쿠키는 넣지 않는다 */
export function buildConfig(extra = {}) {
  return {
    createdAt: new Date().toISOString(),
    git: { commit: sh('git', ['rev-parse', 'HEAD']), branch: sh('git', ['rev-parse', '--abbrev-ref', 'HEAD']), dirty: !!sh('git', ['status', '--porcelain']) },
    machine: { platform: platform(), release: release(), cpu: cpus()[0]?.model, cores: cpus().length, ramGB: +(totalmem() / 1073741824).toFixed(1) },
    // java -version 은 stderr 로 찍는다
    runtime: { node: process.version, java: (spawnSync('java', ['-version'], { encoding: 'utf8', timeout: 15_000 }).stderr ?? '').split('\n')[0].trim() || null },
    ...extra,
  };
}

const isMain = process.argv[1] && import.meta.url.endsWith(basename(process.argv[1]));
if (isMain) {
  const [cmd, a, ...rest] = process.argv.slice(2);
  if (cmd === 'check') {
    const s = JSON.parse(readFileSync(a, 'utf8'));
    const r = runRow(s, a);
    const why = r.aborted
      ?? (r.errorRatePct != null && r.errorRatePct >= STOP_LIMITS.errorRatePct ? 'ERROR_RATE_5PCT' : null)
      ?? (r.hikariTimeouts > 0 ? 'DB_POOL_TIMEOUT' : null)
      ?? (r.restarts > 0 ? 'SERVER_RESTARTED' : null);
    console.log(JSON.stringify({ run: r.run, stop: why, errorRatePct: r.errorRatePct, apiP95: r.apiP95, hikariTimeouts: r.hikariTimeouts, cpuMaxPct: r.cpuMaxPct }));
    process.exit(why ? 3 : 0);
  } else if (cmd === 'summarize') {
    const rows = summarize(a);
    console.log(`${rows.length}판 → ${join(a, 'summary.csv')} · summary-table.md`);
  } else if (cmd === 'config') {
    mkdirSync(a, { recursive: true });
    const extra = Object.fromEntries(rest.map((kv) => kv.split('=')).map(([k, ...v]) => [k, v.join('=')]));
    writeFileSync(join(a, 'config.json'), JSON.stringify(buildConfig({ settings: extra }), null, 2) + '\n');
    console.log(join(a, 'config.json'));
  } else {
    console.error('사용법: agent-society.mjs check <run.json> | summarize <dir> | config <dir> [k=v ...]');
    process.exit(2);
  }
}
