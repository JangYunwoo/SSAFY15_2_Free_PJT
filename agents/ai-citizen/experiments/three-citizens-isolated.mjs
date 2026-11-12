// ============================================================
//  세 시민 판단 차례 격리 확인 (docs/agents/ai-citizen-three-citizens-operations.md 9절)
//
//  node agents/ai-citizen/experiments/three-citizens-isolated.mjs --base http://127.0.0.1:18084 --password <비번> \
//       --ollama http://127.0.0.1:11500 --env <AI_CITIZEN_* 를 담은 JSON 파일> --logins a,b,c [--rounds 2] [--out 파일] [--hook 파일.mjs]
//
//  --hook: 라운드마다 시작 전에 부를 before(round) 를 내보내는 모듈 (예: relay 끊기 · 느리게 · 되살리기). 같은 프로세스라 연결 상태가 이어진다.
//  relay 경로: --env 에 AI_CITIZEN_MODEL_TRANSPORT=relay 를 넣으면 로그인 세션으로 서버 Planner 를 부른다 (서버 관문 · plan 전용 relay 를 거침).
//
//  - 일회용 로컬 서버(127.0.0.1)만. 실제 로그인 세션 · 실제 ShadowObserver · 실제 로컬 qwen3:8b · 공용 판단 차례(PlanScheduler) 하나.
//  - 세 시민의 판단을 같은 순간에 시작해, 모델 호출이 하나씩(동시 1) · 공정하게 · 차례 때 최신 스냅샷으로 도는지 본다. 실행은 없다 (Shadow).
// ============================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { ShadowObserver, shadowConfigOf } from '../shadow.mjs';
import { PlanScheduler, PLAN_DEFAULTS } from '../plan-scheduler.mjs';

const args = process.argv.slice(2);
const opt = (k, d = null) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const base = opt('base', 'http://127.0.0.1:18084');
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('격리 로컬 서버만');

function session() {
  let cookie = null, csrf = null;
  const http = async (method, path, body, headers = {}) => {
    const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(csrf ? { [csrf.h]: csrf.t } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(',').map((c) => c.split(';')[0].trim()).filter((c) => /=/.test(c)).join('; ');
    let json = null; try { json = await r.json(); } catch { /* 빈 응답 */ }
    return { ok: r.ok, status: r.status, json };
  };
  return { http, async login(loginId, password) {
    if (!(await http('POST', '/api/v1/auth/login', { loginId, password })).ok) throw new Error(`로그인 실패 ${loginId}`);
    const c = await http('GET', '/api/v1/auth/csrf');
    if (c.json?.headerName) csrf = { h: c.json.headerName, t: c.json.token };
    return (await http('GET', '/api/v1/me')).json.player;
  } };
}

async function main() {
  const env = { ...JSON.parse(readFileSync(opt('env'), 'utf8')), AI_CITIZEN_OLLAMA_BASE: opt('ollama', 'http://127.0.0.1:11434') };
  const scheduler = new PlanScheduler({ ...PLAN_DEFAULTS, minIntervalMs: 1 });
  const logs = [];
  const citizens = [];
  for (const login of opt('logins').split(',')) {
    const s = session();
    const me = await s.login(login, opt('password'));
    const obs = new ShadowObserver({ api: s.http, card: { nickname: me.nickname, loginId: login }, config: shadowConfigOf(env), scheduler,
      log: (m) => logs.push(`${new Date().toISOString()} [${me.nickname}] ${m}`) });
    obs.identify(me.id);
    citizens.push({ name: me.nickname, obs });
  }
  const hook = opt('hook') ? await import(pathToFileURL(opt('hook')).href) : null;
  const rounds = [];
  for (let r = 0; r < Number(opt('rounds', 2)); r++) {
    const label = hook?.before ? await hook.before(r + 1) : null;
    const t0 = Date.now();
    const runs = citizens.map(({ name, obs }) => {
      obs.observe({ pick: 'fishing', why: '규칙', by: 'rule' });
      return (obs.inflight ?? Promise.resolve(null)).then((out) => ({ name, at: Date.now() - t0, decisionId: out?.decisionId ?? null,
        ai: out?.record?.ai?.action ?? null, valid: out?.record?.ai?.valid ?? null, coins: out?.record?.coins ?? null,
        code: out?.record?.ai?.code ?? null, link: out?.record?.link?.state ?? obs.link?.state ?? null, resumed: out?.record?.link?.resumed ?? null,
        experienceKeys: out?.record?.experience?.actionKeys ?? null, skipped: out ? null : (obs.lastSlotCode ?? (obs.goalDoneAt ? 'GOAL_DONE' : 'NONE')) }));
    });
    rounds.push({ round: r + 1, label, results: await Promise.all(runs), scheduler: scheduler.snapshot() });
    console.log(JSON.stringify(rounds.at(-1)));
  }
  if (opt('out')) writeFileSync(opt('out'), JSON.stringify({ at: new Date().toISOString(), base: 'isolated-local', transport: env.AI_CITIZEN_MODEL_TRANSPORT ?? 'direct', rounds, logs: logs.filter((l) => /판단 차례|Shadow:/.test(l)) }, null, 2));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
