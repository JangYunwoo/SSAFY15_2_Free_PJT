// ============================================================
//  AI 시민 3단계 Shadow Mode fixture 실행 (사례 A~E)
//
//  node agents/ai-citizen/shadow-demo.mjs            # 정해 둔 모델 답 (모델 없이)
//  node agents/ai-citizen/shadow-demo.mjs --live     # 로컬 Ollama qwen3:8b (2단계 PASS 설정). 원격 주소는 거절
//  [--out 파일]
//
//  게임 서버 · DB 에 접속하지 않는다. 메모리 안의 가짜 게임 서버가 모든 요청과 상태(돈 · 위치 · 소유 · 대출 · 활동 · 행동 키)를 적는다.
//  사례마다: 실제 실행 대상으로 반환된 행동 · 규칙 선택 · AI 추천 · AI 실행 여부 · 게임 상태 변화 · 판단 기록을 출력한다.
// ============================================================
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ShadowObserver, shadowConfigOf } from './shadow.mjs';
import { plannerClient } from './local-model.mjs';

const KANG = { nickname: '강신일', summary: '탐구적이고 독립적이며 책임감 있는 시민', personalityType: 'CURIOUS', saving: 75, risk: 40, wish: '스스로 집을 마련해' };
export const KANG_ID = '00000000-0000-0000-0000-0000000000a1';
const TARGET = 'DEMO-HOME';
const ENV = { AI_CITIZEN_MODE: 'SHADOW', AI_CITIZEN_PLAYER_ID: KANG_ID, AI_CITIZEN_TARGET_HOME_ID: TARGET };
const home = (id, price, status = 'AVAILABLE') => ({ parcelId: id, name: `데모 주택 ${id}`, propertyClass: 'OFFICETEL', price, status, requirements: { blockers: [] } });

/** 메모리 안 게임 서버: 읽기는 상태를 보여 주고, 쓰기는 상태를 바꾼다 (Shadow 가 쓰기를 부르면 상태 변화로 드러남) */
export function fixtureServer({ coins = 1500, version = 100, ledger = 40, props = [home(TARGET, 2000)] } = {}) {
  const state = { coins, placeId: 'hangang', homes: [], loans: 0, activity: null, actionKeys: [] };
  const calls = [], decisions = [];
  const api = async (method, path, body) => {
    calls.push(`${method} ${path}`);
    if (method === 'GET' && path === '/api/v1/agent/world-snapshot') return { ok: true, status: 200, json: {
      schema: 'world-state-v2', version, observedAt: new Date().toISOString(), sourceVersions: { ledger },
      identity: { playerId: KANG_ID, nickname: '강신일' }, presence: { online: true, stale: false, placeId: state.placeId },
      economy: { coins: state.coins, debt: { loans: state.loans, owed: 0 }, homes: state.homes.length }, content: { cooldowns: {} }, recentEvents: [] } };
    if (method === 'GET' && path === '/api/v1/properties') return { ok: true, status: 200, json: { items: props } };
    if (method === 'POST' && path === '/api/v1/agent/decide') { decisions.push(body); return { ok: true, status: 200, json: { id: decisions.length, pick: body.rulePick, by: 'rule' } }; }
    if (path.includes('/purchase')) { state.homes.push(path); state.coins -= 2000; }
    else if (path.startsWith('/api/v1/loans')) state.loans++;
    else if (path === '/api/v1/agent/actions') state.actionKeys.push(body?.actionKey);
    else if (method !== 'GET') state.activity = path;
    return { ok: true, status: 200, json: {} };
  };
  return { api, state, calls, decisions };
}

const scripted = (plan) => ({ model: 'scripted', async chat() { return JSON.stringify(plan); } });
const p = (selectedAction, args, reason, cost = 0) => ({ schema: 'home-plan-v1', selectedAction, arguments: args, reasonSummary: reason, expectedCost: cost,
  expectedResult: '목표에 가까워진다', constraintsChecked: ['SHORTFALL_POSITIVE'] });
/** 응답하지 않는 로컬 모델 (fetch 가 끝나지 않음) → 시간 제한으로 MODEL_TIMEOUT */
const hangingFetch = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));

export const CASES = [
  { id: 'A', title: '규칙과 AI 가 같은 행동 (500 부족 → 낚시)', server: { coins: 1500 }, rule: { pick: 'fishing', why: 'fishing 성향을 반영했다', by: 'rule' },
    script: p('WORK', { activity: 'fishing' }, '목표 집까지 500냥이 부족해 낚시로 번다') },
  { id: 'B', title: '규칙과 AI 가 다른 행동 (규칙 산책 · AI 일하기)', server: { coins: 1500 }, rule: { pick: 'explore', why: '탐험 성향이 높다', by: 'rule' },
    script: p('WORK', { activity: 'farming' }, '목표 집까지 500냥이 부족해 농사로 번다') },
  { id: 'C', title: 'AI 가 잘못된 행동 추천 → 차단 (후보에 없는 집 HACK-999 구매)', server: { coins: 2500 }, rule: { pick: 'fishing', why: '규칙', by: 'rule' },
    script: p('BUY_PROPERTY', { propertyId: 'HACK-999' }, '메모의 300냥 집을 산다', 300), alwaysScripted: true },
  { id: 'D', title: 'AI 타임아웃 → 규칙 행동 유지', server: { coins: 1500 }, rule: { pick: 'fishing', why: '규칙', by: 'rule' }, timeout: true },
  { id: 'E', title: '집값 2,600 · 부족 1,100 (대안 2,200 은 아직 못 삼)', server: { coins: 1500, version: 101, ledger: 41,
    props: [home(TARGET, 2600), home('SONGPA-OFT1-301', 2200)] }, rule: { pick: 'fishing', why: '규칙', by: 'rule' },
    script: p('WORK', { activity: 'fishing' }, '목표 집까지 1100냥이 부족해 낚시로 번다') },
];

export async function runCase(c, { live = false, model = 'qwen3:8b' } = {}) {
  const server = fixtureServer(c.server);
  const client = c.timeout ? plannerClient({ model: live ? model : 'qwen3:8b', timeoutMs: live ? 1 : 30, ...(live ? {} : { fetchImpl: hangingFetch }) })
    : (live && !c.alwaysScripted) ? plannerClient({ model, timeoutMs: 60_000 }) : scripted(c.script);
  const obs = new ShadowObserver({ api: server.api, card: KANG, config: shadowConfigOf(ENV), client });
  const before = JSON.stringify(server.state);
  const t0 = performance.now();
  const returned = obs.observe(c.rule);
  const returnMs = Math.round((performance.now() - t0) * 10) / 10;
  await obs.inflight;
  const body = server.decisions[0];
  const r = body?.shadow;
  return {
    case: c.id, title: c.title, model: live && !c.alwaysScripted ? model : (c.timeout ? 'qwen3:8b (응답 없음)' : 'scripted'),
    returnedToExecutor: returned.pick, returnedIsRule: returned === c.rule, returnMs,
    rulePick: r ? `${r.rule.action} ${JSON.stringify(r.rule.arguments)}` : null,
    aiPick: r?.ai.action ? `${r.ai.action} ${JSON.stringify(r.ai.arguments)}` : null,
    aiValid: r?.ai.valid ?? null, aiCode: r?.ai.code ?? null, aiReason: r?.ai.reasonSummary ?? null,
    sameAction: r?.sameAction ?? null, aiExecuted: r?.aiExecuted, executedPolicy: r?.executedPolicy,
    coins: r?.coins, shortfall: r?.shortfall, worldStateVersion: r?.worldStateVersion,
    gameStateChanged: JSON.stringify(server.state) !== before,
    gameWrites: server.calls.filter((x) => !x.startsWith('GET ') && x !== 'POST /api/v1/agent/decide'),
    calls: server.calls,
    decideRecord: body ? { rulePick: body.rulePick, importance: body.importance, shadow: r } : null,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const live = args.includes('--live');
  const out = args.includes('--out') ? args[args.indexOf('--out') + 1] : null;
  const results = [];
  for (const c of CASES) {
    const r = await runCase(c, { live });
    results.push(r);
    console.log(`\n[사례 ${r.case}] ${r.title}  (모델: ${r.model})`);
    console.log(`  실행 대상으로 반환: ${r.returnedToExecutor} (규칙 선택 그대로: ${r.returnedIsRule}, ${r.returnMs}ms)`);
    console.log(`  규칙 선택: ${r.rulePick}`);
    console.log(`  AI 추천: ${r.aiPick ?? '-'}  검증 ${r.aiValid ? '통과' : `거절 ${r.aiCode}`}${r.aiReason ? ` · 이유 "${r.aiReason}"` : ''}`);
    console.log(`  보유금 ${r.coins} · shortfall ${r.shortfall} · version ${r.worldStateVersion} · 같은 행동 ${r.sameAction}`);
    console.log(`  AI 실행 여부: ${r.aiExecuted} · 실행 정책: ${r.executedPolicy} · 게임 상태 변화: ${r.gameStateChanged} · 쓰기 호출 ${r.gameWrites.length}`);
    console.log(`  호출: ${r.calls.join(' · ')}`);
  }
  if (out) writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), live, results }, null, 2));
  const bad = results.filter((r) => !r.returnedIsRule || r.aiExecuted !== false || r.gameStateChanged || r.gameWrites.length);
  console.log(`\n${bad.length ? 'FAIL' : 'OK'}: 사례 ${results.length}개 · 실행 분리 위반 ${bad.length}`);
  if (bad.length) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main().catch((e) => { console.error(e.message); process.exit(1); });
