// ============================================================
//  경험 활용 · 목표 이어가기 격리 실제 검증 (docs/agents/ai-citizen-experience-resume.md 10절)
//
//  node agents/ai-citizen/experiments/experience-isolated.mjs --base http://127.0.0.1:18080 --login <에이전트 로그인 id> --password <비번> [--out 파일]
//
//  - 일회용 로컬 서버(127.0.0.1 만) + 로컬 Ollama qwen3:8b. 운영 주소는 거절한다.
//  - Shadow 관찰자(실행 없음)로 판단만 만든다. 규칙 행동 결과는 실행기 ActionTracker 와 같은 POST /api/v1/agent/actions 로 남긴다.
//  - Qwen "꺼짐" 은 이 실행의 모델 연결만 막는 감싸개로 흉내 낸다 (공용 Ollama 는 끄지 않는다).
//  - 모델 원문 · 프롬프트는 저장하지 않는다. 판단 기록 · 경험 응답의 구조화 칸만.
// ============================================================
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { ShadowObserver, shadowConfigOf } from '../shadow.mjs';
import { plannerClient } from '../local-model.mjs';
import { EXPERIENCE_PATH } from '../experience.mjs';

const args = process.argv.slice(2);
const opt = (k, d = null) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const base = opt('base', 'http://127.0.0.1:18080');
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('격리 로컬 서버만');

let cookie = null, csrf = null;
async function http(method, path, body) {
  const headers = { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(csrf ? { [csrf.h]: csrf.t } : {}) };
  const r = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = r.headers.get('set-cookie');
  if (set) cookie = set.split(',').map((c) => c.split(';')[0].trim()).filter((c) => /=/.test(c)).join('; ');
  let json = null;
  try { json = await r.json(); } catch { /* 빈 응답 */ }
  return { ok: r.ok, status: r.status, json };
}

const steps = [];
const note = (step, data) => { steps.push({ step, ...data }); console.log(`[${step}]`, JSON.stringify(data)); };

async function ruleAction(activity, status, failureCode = null, source = 'rule') {
  const actionKey = randomUUID();
  for (const s of ['SELECTED', 'STARTED', status]) {
    const r = await http('POST', '/api/v1/agent/actions', { actionKey, activity, source, status: s, ...(s === status && failureCode ? { failureCode } : {}) });
    if (!r.ok) throw new Error(`행동 기록 실패 ${r.status} ${JSON.stringify(r.json)}`);
  }
  return actionKey;
}

async function main() {
  const login = await http('POST', '/api/v1/auth/login', { loginId: opt('login'), password: opt('password') });
  if (!login.ok) throw new Error(`로그인 실패 ${login.status}`);
  const c = await http('GET', '/api/v1/auth/csrf');
  if (c.json?.headerName) csrf = { h: c.json.headerName, t: c.json.token };
  const me = (await http('GET', '/api/v1/me')).json.player.id;
  const env = { AI_CITIZEN_MODE: 'SHADOW', AI_CITIZEN_PLAYER_ID: me, AI_CITIZEN_TARGET_HOME_ID: opt('target', 'none'), AI_CITIZEN_TIMEOUT_MS: '60000' };
  const real = plannerClient({ timeoutMs: 60_000 });
  // Qwen 꺼짐 흉내: 이 감싸개만 막는다
  const gate = { down: false };
  const client = { model: real.model,
    chat: (m, o) => (gate.down ? Promise.reject(Object.assign(new Error('ECONNREFUSED'), { code: 'MODEL_UNAVAILABLE' })) : real.chat(m, o)),
    probe: (o) => (gate.down ? Promise.reject(Object.assign(new Error('ECONNREFUSED'), { code: 'MODEL_UNAVAILABLE' })) : real.probe(o)) };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const config = { ...shadowConfigOf(env), probeMinMs: 1000, probeMaxMs: 2000 };
  const obs = new ShadowObserver({ api: http, card: { nickname: '신일', summary: '탐구적이고 독립적이며 책임감 있는 시민', wish: '스스로 집을 마련해' },
    config, client, now: () => Date.now(), log: (m) => console.log('  log:', m) });
  const decide = async (label) => {
    obs.observe({ pick: 'explore', why: '규칙 산책', by: 'rule' });
    const out = await obs.inflight;
    const shadow = out?.record ?? null;
    note(label, shadow ? { decisionId: out.decisionId, ai: shadow.ai.action, args: shadow.ai.arguments, valid: shadow.ai.valid, code: shadow.ai.code,
      reason: shadow.ai.reasonSummary, latencyMs: shadow.latencyMs, experience: shadow.experience, link: { state: shadow.link.state, resumed: shadow.link.resumed,
        skippedWhileDown: shadow.link.skippedWhileDown }, excludedActivities: shadow.excluded.filter((x) => x.id.startsWith('activity:')),
      worldStateVersion: shadow.worldStateVersion, coins: shadow.coins } : { skipped: true, link: obs.link.state });
    return out;
  };

  // A. 경험 없는 판단
  note('A-experience-read', { items: (await http('GET', EXPERIENCE_PATH)).json?.items?.length });
  await decide('A-no-experience');
  // B. 실패 조건 유지: 낚싯대 실패 (AI 출처)
  await ruleAction('fishing', 'FAILED', 'FISH_ROD_WORN', 'ai');
  await decide('B-rod-failure-held');
  // C. 조건 복구: 규칙 낚시 성공
  await ruleAction('fishing', 'DONE');
  await decide('C-rod-recovered');
  // D. Qwen 꺼짐: 판단은 건너뛰고 규칙 생활 결과만 쌓인다
  gate.down = true;
  await decide('D1-down-first-failure');
  const readsBefore = steps.length;
  for (const a of ['fishing', 'sell', 'fishing']) { await sleep(300); await decide(`D2-down-skip`); await ruleAction(a, 'DONE'); }
  note('D3-down-summary', { linkState: obs.link.state, skippedWhileDown: obs.link.skippedWhileDown, stepsWhileDown: steps.length - readsBefore });
  // E. 복구: 판단 경계에서 확인 → 최신 상태 · 끊긴 동안 규칙 결과로 판단
  gate.down = false;
  await sleep(2500); // 복구 확인 간격(1~2초) 뒤 판단 경계
  await decide('E-resumed');
  const exp = (await http('GET', EXPERIENCE_PATH)).json;
  note('F-experience-after', { items: exp.items.length, policies: exp.items.map((i) => `${i.activity}:${i.policy}:${i.status}${i.failureCode ? `:${i.failureCode}` : ''}`) });
  if (opt('out')) writeFileSync(opt('out'), JSON.stringify({ at: new Date().toISOString(), base: 'isolated-local', model: real.model, steps }, null, 2));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
