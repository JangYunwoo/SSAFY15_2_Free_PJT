#!/usr/bin/env node
// ============================================================
//  NPC 행동 품질 측정 (문종빈/1108/4 중단계 4-2) — 서버 부하와 따로 잰다.
//  새 에이전트를 만들지 않는다: 관리자 "에이전트 수 채우기"(population-fill) 로 카드를 만들고 실제 실행기 agents/runner.mjs 를 돌린 뒤
//  기존 평가 API(eval-v2 · failure-v1, docs/agents/metrics-contract.md) 스냅샷 전후 + 같은 창의 기준선 SQL(B1~B7) 을 남긴다.
//
//  측정 DB 전용: 관리자 승격 · 기준선 SQL 을 docker psql 로 seoulisland_perf 에 직접 실행한다. 운영 서버에 쓰지 않는다.
//  사용: node tools/perf/npc-quality.mjs --base http://localhost:18080 --agents 30 --warmup 300 --duration 900 --out <dir>/npc-30-r1.json
//  옵션: --pg-container seoulisland-postgres · --pg-db seoulisland_perf · --runner-log <파일>
// ============================================================
import { spawn, execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync, openSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 평가 API totals · ai · SQL 결과 → NPC 품질 핵심 숫자 (없는 값은 null) */
export function npcQuality(evaluation, sql = {}) {
  const t = evaluation?.totals ?? {};
  const ai = t.ai ?? evaluation?.ai ?? {};
  const b1 = sql.b1 ?? {};
  const rate = (a, b) => (b > 0 ? +(a / b).toFixed(4) : null);
  return {
    selected: b1.selected ?? t.selected ?? null,
    started: b1.started ?? null,
    done: b1.done ?? t.done ?? null,
    verifiedDone: b1.verified_done ?? t.verifiedDone ?? null,
    failed: b1.failed ?? t.failed ?? null,
    cancelled: b1.cancelled ?? t.cancelled ?? null,
    successRate: t.successRate ?? rate(b1.done, (b1.done ?? 0) + (b1.failed ?? 0)),
    verifiedSuccessRate: t.verifiedSuccessRate ?? rate(b1.verified_done, (b1.done ?? 0) + (b1.failed ?? 0)),
    startLagOver30sRate: rate(b1.not_started_30s, b1.start_eligible),
    stuckHeartbeatRate: rate(sql.stuck?.stuck, sql.stuck?.beats),
    stalls: t.stalls ?? null,
    loops: t.loops ?? null,
    agentsWithRepeatedFailures: t.agentsWithRepeatedFailures ?? null,
    agentsNeedingAttention: t.agentsNeedingAttention ?? null,
    recoveryRate: rate(sql.recovery?.recovered, sql.recovery?.failures),
    goalSuccessRate: rate(sql.b2?.done, (sql.b2?.done ?? 0) + (sql.b2?.abandoned ?? 0)),
    goalStagnation: Array.isArray(sql.b3) ? sql.b3 : null,
    chatLines: sql.b4?.lines ?? null,
    chatRepetitionRate: rate(sql.b4?.repeated, sql.b4?.lines),
    duplicateRate: t.duplicateRate ?? null,
    aiCalls: ai.calls ?? null,
    aiFailureRate: ai.failureRate ?? null,
    aiAvgLatencyMs: ai.avgLatencyMs ?? null,
    aiP95LatencyMs: ai.p95LatencyMs ?? null,
    aiPromptChars: (sql.b5 ?? []).reduce((n, r) => n + Number(r.chars ?? 0), 0) || null,
    appointments: sql.b6 ? {
      plans: sql.b6.plans ?? null,
      invited: sql.b6.invited ?? null,
      accepted: sql.b6.accepted ?? null,
      arrived: sql.b6.arrived ?? null,
      done: sql.b6.done ?? null,
      finished: sql.b6.finished ?? null,
      acceptanceRate: rate(sql.b6.accepted, sql.b6.invited),
      arrivalRate: rate(sql.b6.arrived, sql.b6.accepted_all),
      completionRate: rate(sql.b6.done, sql.b6.finished),
    } : null,
    autonomousMinutes: t.autonomousMinutes ?? null,
  };
}

/** 같은 창(:from ~ :to) 기준선 SQL. metrics-contract.md B1~B7 + 실패 뒤 복구 · stuck 하트비트 */
export function baselineSql(from, to) {
  const f = `'${from}'::timestamptz`, t = `'${to}'::timestamptz`;
  return {
    b1: `SELECT count(*) AS selected, count(*) FILTER (WHERE started_at IS NOT NULL) AS started, count(*) FILTER (WHERE status='DONE') AS done,
         count(*) FILTER (WHERE status='DONE' AND evidence_level='both') AS verified_done, count(*) FILTER (WHERE status='FAILED') AS failed,
         count(*) FILTER (WHERE status='CANCELLED') AS cancelled,
         count(*) FILTER (WHERE selected_at <= ${t} - interval '30 seconds' AND (started_at IS NULL OR started_at - selected_at > interval '30 seconds')) AS not_started_30s,
         count(*) FILTER (WHERE selected_at <= ${t} - interval '30 seconds') AS start_eligible
         FROM agent_action_runs WHERE selected_at >= ${f} AND selected_at < ${t}`,
    b2: `SELECT count(*) FILTER (WHERE status='DONE') AS done, count(*) FILTER (WHERE status='ABANDONED') AS abandoned FROM agent_goals WHERE finished_at >= ${f} AND finished_at < ${t}`,
    b3: `SELECT kind, count(*) AS goals, avg(extract(epoch FROM (${t} - updated_at)) / 60) AS avg_stuck_min
         FROM agent_goals WHERE status IN ('ACTIVE','BLOCKED') GROUP BY kind ORDER BY avg_stuck_min DESC`,
    b4: `WITH a AS (SELECT p.id FROM players p JOIN auth_identities ai ON ai.account_id=p.account_id JOIN agent_cards c ON c.login_id=ai.provider_subject WHERE ai.provider='LOCAL'),
         c AS (SELECT h.player_id, h.text FROM island_chat_history h JOIN a ON a.id=h.player_id WHERE h.at >= ${f} AND h.at < ${t})
         SELECT count(*) AS lines, count(*) - count(DISTINCT (player_id, text)) AS repeated FROM c`,
    b5: `SELECT purpose, count(*) AS calls, count(*) FILTER (WHERE ok) AS ok, count(*) FILTER (WHERE skipped) AS skipped, round(avg(latency_ms)) AS avg_ms,
         percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms) AS p95_ms, sum(prompt_chars) AS chars FROM agent_ai_calls WHERE created_at >= ${f} AND created_at < ${t} GROUP BY purpose`,
    b6: `SELECT count(DISTINCT p.id) AS plans,
         count(*) FILTER (WHERE m.role='guest') AS invited,
         count(*) FILTER (WHERE m.role='guest' AND m.response='ACCEPTED') AS accepted,
         count(*) FILTER (WHERE m.response='ACCEPTED' AND m.arrived_at IS NOT NULL) AS arrived,
         count(*) FILTER (WHERE m.response='ACCEPTED') AS accepted_all,
         count(DISTINCT p.id) FILTER (WHERE p.status='DONE') AS done,
         count(DISTINCT p.id) FILTER (WHERE p.status IN ('DONE','FAILED','CANCELLED','DECLINED')) AS finished
         FROM agent_social_plans p JOIN agent_social_plan_members m ON m.plan_id=p.id
         WHERE p.created_at >= ${f} AND p.created_at < ${t}`,
    b7: `SELECT coalesce(failure_class, 'UNCLASSIFIED(legacy:' || coalesce(failure_code,'-') || ')') AS cls, count(*) AS n FROM agent_action_runs
         WHERE status='FAILED' AND selected_at >= ${f} AND selected_at < ${t} GROUP BY 1 ORDER BY 2 DESC`,
    recovery: `WITH f AS (SELECT player_id, selected_at FROM agent_action_runs WHERE status='FAILED' AND selected_at >= ${f} AND selected_at < ${t})
         SELECT count(*) AS failures, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM agent_action_runs n WHERE n.player_id=f.player_id
           AND n.selected_at > f.selected_at AND n.selected_at < ${t} AND n.status='DONE')) AS recovered FROM f`,
    stuck: `SELECT count(*) AS beats, count(*) FILTER (WHERE stuck_reason IS NOT NULL) AS stuck FROM agent_heartbeats WHERE at >= ${f} AND at < ${t}`,
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) await main();

async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? 'true' : all[i + 1]]);
    return acc;
  }, []));
  const BASE = (args.base ?? 'http://localhost:18080').replace(/\/$/, '');
  if (!/^http:\/\/(localhost|127\.0\.0\.1):/.test(BASE)) throw new Error('측정 서버(localhost) 전용입니다. 운영 서버에는 쓰지 않습니다');
  const AGENTS = Number(args.agents ?? 10);
  const SEED = Number(args.seed ?? 20261109);
  const WARMUP_S = Number(args.warmup ?? 300);
  const DURATION_S = Number(args.duration ?? 600);
  const OUT = args.out;
  const PG = args['pg-container'] ?? 'seoulisland-postgres';
  const PG_DB = args['pg-db'] ?? 'seoulisland_perf';
  const RUNNER_LOG = args['runner-log'] ?? (OUT ? OUT.replace(/\.json$/, '.runner.log') : null);

  const psql = (sql) => new Promise((resolve, reject) => execFile('docker', ['exec', PG, 'psql', '-q', '-U', 'seoulisland', '-d', PG_DB, '-At', '-F', '\t', '-c', sql],
    { timeout: 30_000 }, (err, out) => (err ? reject(err) : resolve(out.trim()))));
  const psqlRows = async (sql) => {
    const json = await psql(`SELECT coalesce(json_agg(x), '[]') FROM (${sql}) x`);
    return JSON.parse(json || '[]');
  };

  // ---------- 관리자 세션 (쿠키 + CSRF) ----------
  const jar = new Map();
  const keep = (res) => { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar.set(kv.slice(0, i), kv.slice(i + 1)); } };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  let csrf = null;
  async function api(method, path, body) {
    const headers = { Cookie: cookie(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) };
    if (method !== 'GET' && csrf) headers[csrf.headerName] = csrf.token;
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
    keep(res);
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* JSON 아님 */ }
    return { status: res.status, ok: res.ok, json, text: text.slice(0, 300) };
  }
  const adminId = `socadm${Date.now().toString(36)}`.slice(0, 20);
  const adminPw = randomBytes(12).toString('hex');
  await api('POST', '/api/v1/auth/signup', { loginId: adminId, password: adminPw, nickname: '측정관리' });
  await psql(`UPDATE accounts SET role='ADMIN' WHERE id=(SELECT account_id FROM auth_identities WHERE provider_subject='${adminId}')`);
  const login = await api('POST', '/api/v1/auth/login', { loginId: adminId, password: adminPw });
  if (!login.ok) throw new Error(`관리자 로그인 실패 ${login.status}`);
  const c = await api('GET', '/api/v1/auth/csrf');
  csrf = c.json?.headerName ? c.json : null;

  // ---------- 에이전트 카드 채우기 (관리자 기능 그대로, 한 번에 최대 25명) ----------
  const reason = `용량 측정 실험 NPC ${AGENTS}명 seed=${SEED}`;
  const wf = await api('PUT', '/api/v1/admin/agents/workforce', { mode: 'all_in', populationTarget: AGENTS, reason });
  if (!wf.ok) throw new Error(`workforce 설정 실패 ${wf.status} ${wf.text}`);
  const fills = [];
  for (let k = 0; k < 12; k++) {
    const st = await api('GET', '/api/v1/admin/agents/population-status');
    if ((st.json?.cards ?? 0) >= AGENTS) break;
    const r = await api('POST', '/api/v1/admin/agents/population-fill', { reason, seed: SEED + k });
    fills.push({ status: r.status, created: r.json?.created, failed: r.json?.failed, lastFailure: r.json?.lastFailure });
    if (!r.ok || !r.json?.created) break;
  }
  const population = (await api('GET', '/api/v1/admin/agents/population-status')).json;

  // ---------- 실행기 ----------
  const begin = Date.now();
  const logFd = RUNNER_LOG ? (mkdirSync(dirname(RUNNER_LOG), { recursive: true }), openSync(RUNNER_LOG, 'w')) : 'ignore';
  const runner = spawn(process.execPath, [join(HERE, '../../agents/runner.mjs')], {
    env: { ...process.env, AGENT_BASE: BASE, AGENT_PASSWORD: randomBytes(12).toString('hex'), AGENT_MAX: String(AGENTS), AGENT_SEED: String(SEED) },
    stdio: ['ignore', logFd, logFd],
  });
  let runnerExit = null;
  runner.on('exit', (code, sig) => { runnerExit = { code, sig, atMs: Date.now() - begin }; });

  const online = [];
  const watch = async (until) => {
    while (Date.now() < until && !runnerExit) {
      const st = await api('GET', '/api/v1/admin/agents/population-status').catch(() => null);
      online.push({ atS: Math.round((Date.now() - begin) / 1000), online: st?.json?.online ?? null, cards: st?.json?.cards ?? null });
      await sleep(15_000);
    }
  };
  console.log(`[npc-${AGENTS}] 카드 ${population?.cards} · 워밍업 ${WARMUP_S}s · 측정 ${DURATION_S}s`);
  await watch(begin + WARMUP_S * 1000);
  const fromIso = new Date().toISOString();
  const snapBefore = await api('POST', '/api/v1/admin/agents/evaluation/snapshots', { label: `society-npc${AGENTS}-before`, hours: 1, reason });
  await watch(Date.now() + DURATION_S * 1000);
  const toIso = new Date().toISOString();
  const hours = Math.max(1, Math.ceil((Date.now() - Date.parse(fromIso)) / 3_600_000));
  const snapAfter = await api('POST', '/api/v1/admin/agents/evaluation/snapshots', { label: `society-npc${AGENTS}-after`, hours, reason });
  const evaluation = (await api('GET', `/api/v1/admin/agents/evaluation?hours=${hours}`)).json;
  const aiUsage = (await api('GET', `/api/v1/admin/agents/ai-usage?hours=${hours}`)).json;
  const compare = snapBefore.json?.id && snapAfter.json?.id
    ? (await api('GET', `/api/v1/admin/agents/evaluation/compare?from=${snapBefore.json.id}&to=${snapAfter.json.id}`)).json : null;
  runner.kill('SIGTERM');
  await sleep(1500);
  if (!runnerExit) runner.kill('SIGKILL');

  const q = baselineSql(fromIso, toIso);
  const sql = {};
  for (const [k, s] of Object.entries(q)) {
    try { const rows = await psqlRows(s); sql[k] = ['b3', 'b5', 'b7'].includes(k) ? rows : rows[0] ?? {}; } catch (e) { sql[k] = { error: String(e.message).slice(0, 200) }; }
  }
  const lastOnline = online.filter((o) => o.online != null).at(-1)?.online ?? null;
  const result = {
    label: `npc-${AGENTS}`, agents: AGENTS, seed: SEED, warmupS: WARMUP_S, durationS: DURATION_S, window: { from: fromIso, to: toIso, evaluationHours: hours },
    population, fills, onlineEnd: lastOnline, onlineMax: Math.max(0, ...online.map((o) => o.online ?? 0)), online,
    runnerExit, quality: npcQuality(evaluation, sql), sql,
    evaluationTotals: evaluation?.totals ?? null, aiUsageTotals: aiUsage?.totals ?? aiUsage?.summary ?? null,
    snapshots: { before: snapBefore.json?.id ?? snapBefore.status, after: snapAfter.json?.id ?? snapAfter.status }, compareTotals: compare?.totals ?? null,
  };
  console.log(JSON.stringify(result.quality, null, 2));
  if (OUT) { mkdirSync(dirname(OUT), { recursive: true }); writeFileSync(OUT, JSON.stringify(result, null, 2)); }
  process.exit(0);
}
