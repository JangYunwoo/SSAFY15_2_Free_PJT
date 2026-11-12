// ============================================================
//  이유 불일치(REASON_MISMATCH) 재현 · 회귀 (docs/agents/ai-citizen-three-citizens-operations.md 12절)
//
//  잡기 (격리 로컬 서버에서 시민의 실제 Planner 입력을 만든다 — ShadowObserver.runInSlot 과 같은 읽기 · 같은 buildPlannerInput):
//    node agents/ai-citizen/experiments/reason-capture.mjs capture --base http://127.0.0.1:18086 --login <id> --password <비번> \
//         --card agents/prototype/ai-citizen/seyeon.card.json --target <집 id> --out <입력.json> [--name-only]
//  다시 묻기 (저장한 입력 · 카드만 바꿔 같은 입력으로 로컬 qwen3:8b 에 N번):
//    node agents/ai-citizen/experiments/reason-capture.mjs replay --input <입력.json> [--card <카드.json>]... [--times 3] [--ollama http://127.0.0.1:11434] [--out 결과.json]
//
//  - 로컬(127.0.0.1)만. 모델 원문 · 프롬프트는 저장하지 않는다. 남기는 것: 검증 코드 · 고른 행동 · 활동 · 이유 요약(서버 기록에 남는 칸과 같음).
//  - --name-only: 이름 · 로그인 id 만 넘긴 카드 (7-2 · 7-4절 시험 스크립트가 그렇게 했다 — 성격 줄 없음).
// ============================================================
import { readFileSync, writeFileSync } from 'node:fs';
import { buildPlannerInput, traitsOf, WORK_ACTIVITIES } from '../home-planner.mjs';
import { loadExperience } from '../experience.mjs';
import { askPlanner, plannerClient, PROMPT_VERSION } from '../local-model.mjs';

const args = process.argv.slice(2);
const mode = args[0];
const opt = (k, d = null) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const opts = (k) => args.flatMap((a, i) => (a === `--${k}` ? [args[i + 1]] : []));

async function capture() {
  const base = opt('base');
  if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('격리 로컬 서버만');
  let cookie = null;
  const http = async (method, path, body) => {
    const r = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(',').map((c) => c.split(';')[0].trim()).filter((c) => /=/.test(c)).join('; ');
    let json = null; try { json = await r.json(); } catch { /* 빈 응답 */ }
    return { ok: r.ok, status: r.status, json };
  };
  if (!(await http('POST', '/api/v1/auth/login', { loginId: opt('login'), password: opt('password') })).ok) throw new Error('로그인 실패');
  const full = JSON.parse(readFileSync(opt('card'), 'utf8'));
  const card = args.includes('--name-only') ? { nickname: full.nickname, loginId: opt('login') } : full;
  const now = Date.now();
  const snap = await http('GET', '/api/v1/agent/world-snapshot');
  const props = await http('GET', '/api/v1/properties');
  const exp = await loadExperience(http, { playerId: snap.json.identity?.playerId ?? null, activities: WORK_ACTIVITIES, now });
  const input = buildPlannerInput({ snapshot: snap.json, properties: props?.ok ? (props.json?.items ?? []) : [], card, targetHomeId: opt('target'),
    places: [], lastCheck: null, now, experiences: exp.experiences, blockedActivities: exp.blocked });
  writeFileSync(opt('out'), JSON.stringify({ capturedAt: new Date(now).toISOString(), card: args.includes('--name-only') ? 'name-only' : opt('card'), input }, null, 2));
  console.log(JSON.stringify({ coins: input.economy.coins, shortfall: input.shortfall, activities: input.availableActivities, experiences: (input.experiences ?? []).map((e) => e.activity ?? e.kind) }));
}

/** 같은 입력에 카드(성격)만 바꾼다. 카드가 없으면 저장된 그대로 */
export function withCard(input, card) {
  if (!card) return input;
  return { ...input, citizen: { ...input.citizen, name: card.nickname ?? input.citizen?.name, traits: traitsOf(card) } };
}

async function replay() {
  const saved = JSON.parse(readFileSync(opt('input'), 'utf8'));
  const cards = opts('card');
  const times = Number(opt('times', 3));
  const results = [];
  for (const cardPath of cards.length ? cards : [null]) {
    const card = cardPath ? JSON.parse(readFileSync(cardPath, 'utf8')) : null;
    const input = withCard(saved.input, card);
    for (let i = 0; i < times; i++) {
      const raw = plannerClient({ base: opt('ollama', 'http://127.0.0.1:11434') });
      const seen = [];
      // 원문은 메모리에서만 · 고른 칸만 꺼낸다
      const client = { ...raw, chat: async (m, o) => { const t = await raw.chat(m, o); try { const p = JSON.parse(t); seen.push({ action: p.selectedAction, activity: p.arguments?.activity ?? null, reason: p.reasonSummary }); } catch { seen.push({ parse: false }); } return t; } };
      const a = await askPlanner(input, client);
      results.push({ card: card?.nickname ?? saved.card, run: i + 1, code: a.verdict?.code ?? null, attempts: a.attemptCodes, detail: a.verdict?.detail ?? null, seen, latencyMs: Math.round(a.latencyMs) });
      console.log(JSON.stringify(results.at(-1)));
    }
  }
  if (opt('out')) writeFileSync(opt('out'), JSON.stringify({ at: new Date().toISOString(), promptVersion: PROMPT_VERSION, input: opt('input'), results }, null, 2));
}

if (mode === 'capture') capture().catch((e) => { console.error(e.message); process.exit(1); });
else if (mode === 'replay') replay().catch((e) => { console.error(e.message); process.exit(1); });
