// ============================================================
//  운영 구매 검증에서 발견한 세 문제의 격리 재현 (docs/agents/ai-citizen-runtime-consistency.md 6절)
//
//  node agents/ai-citizen/experiments/runtime-consistency-isolated.mjs --base http://127.0.0.1:18082 --agent <로그인> --buyer <로그인> --password <비번> [--out 파일]
//
//  - 일회용 로컬 서버(127.0.0.1)만. 운영 주소 거절. 실제 Life · 지갑 보류 · 서버 API · (C) 로컬 qwen3:8b 한 번.
//  A. AI 실험 중 대기열 규칙 지출(스토리 준비 작물 기르기)이 보류되는가 · 직접 지출 요청은 서버로 안 나가는가 · AI 범위 지출은 되는가
//  B. 다른 주민이 산 집이 목록 · precheck · Planner 후보에서 어떻게 보이는가
//  C. 경험 조회 통계가 실제 판단 기록(agent_decisions)에 저장되는가
// ============================================================
import { writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { IdempotencyKeys, idempotentApi } from '../../core/idempotency.mjs';
import { WALLET_HELD, runAsAi, walletGuardApi } from '../../core/wallet-guard.mjs';
import { Life } from '../../life.mjs';
import { buildPlannerInput } from '../home-planner.mjs';
import { ShadowObserver, shadowConfigOf } from '../shadow.mjs';

const args = process.argv.slice(2);
const opt = (k, d = null) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const base = opt('base', 'http://127.0.0.1:18082');
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname)) throw new Error('격리 로컬 서버만');

function session() {
  let cookie = null, csrf = null;
  const http = async (method, path, body, headers = {}) => {
    const h = { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(csrf ? { [csrf.h]: csrf.t } : {}), ...headers };
    const r = await fetch(`${base}${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get('set-cookie');
    if (set) cookie = set.split(',').map((c) => c.split(';')[0].trim()).filter((c) => /=/.test(c)).join('; ');
    let json = null;
    try { json = await r.json(); } catch { /* 빈 응답 */ }
    return { ok: r.ok, status: r.status, json };
  };
  return { http, async login(loginId, password) {
    const r = await http('POST', '/api/v1/auth/login', { loginId, password });
    if (!r.ok) throw new Error(`로그인 실패 ${loginId} ${r.status}`);
    const c = await http('GET', '/api/v1/auth/csrf');
    if (c.json?.headerName) csrf = { h: c.json.headerName, t: c.json.token };
    return (await http('GET', '/api/v1/me')).json.player.id;
  } };
}

const out = {};
const note = (k, v) => { out[k] = v; console.log(`[${k}]`, JSON.stringify(v)); };

async function main() {
  const pw = opt('password');
  const agent = session(), buyer = session();
  const me = await agent.login(opt('agent'), pw);
  await buyer.login(opt('buyer'), pw);

  // ---------- A ----------
  const held = { value: true };
  const keys = new IdempotencyKeys();
  const sent = [];
  const raw = async (m, p, b, h) => { sent.push(`${m} ${p.split('?')[0]}`); return agent.http(m, p, b, h); };
  const api = walletGuardApi(idempotentApi(raw, keys), { held: () => held.value, keys });
  const life = new Life({ wander: { rest: 0 }, card: { nickname: '신일' }, api, sleep: async () => {} });
  life.shadow = { holdsWallet: true, holdsFish: true, active: false };
  let performed = 0;
  const realPerform = life.perform.bind(life);
  life.perform = async (task) => { performed++; return realPerform(task); };
  life.agenda.submit({ kind: 'farming', source: 'story', resources: ['body', 'wallet'], why: '스토리 준비: 작물 기르기', key: `rc-prep-${Date.now()}` });
  await life.execute(life.agenda.take());
  const seeds = await api('POST', '/api/v1/me/farm-shop/seeds', { cropCode: 'TURNIP', quantity: 1 }, { idem: true });
  note('A-queued-held', { performed, queueLeft: life.agenda.size, directSeeds: [seeds.status, seeds.json?.code], sentToServer: sent.filter((s) => /seeds|farm-lots/.test(s)) });
  const parcels = (await agent.http('GET', '/api/v1/properties')).json.items
    .filter((p) => p.status === 'AVAILABLE' && ['HOME', 'APARTMENT', 'OFFICETEL'].includes(p.propertyClass)).sort((a, b) => a.price - b.price);
  const [mine, sold] = parcels;
  const aiBuy = await runAsAi({ decisionId: 0 }, () => api('POST', `/api/v1/property-parcels/${mine.parcelId}/purchase?expectedPrice=${mine.price}`, undefined,
    { idem: true, key: `rc-ai-${randomUUID()}` }));
  note('A-ai-scope-spend', { status: aiBuy.status, held: held.value, parcel: mine.name, price: mine.price });

  // ---------- B ----------
  const before = await agent.http('POST', '/api/v1/agent/actions/precheck', { activity: 'buy_home', propertyId: String(sold.parcelId), cost: sold.price });
  const bought = await buyer.http('POST', `/api/v1/property-parcels/${sold.parcelId}/purchase?expectedPrice=${sold.price}`, undefined, { 'Idempotency-Key': randomUUID() });
  const listing = (await agent.http('GET', '/api/v1/properties')).json.items;
  const row = listing.find((p) => String(p.parcelId) === String(sold.parcelId));
  const after = await agent.http('POST', '/api/v1/agent/actions/precheck', { activity: 'buy_home', propertyId: String(sold.parcelId), cost: sold.price });
  const snap = (await agent.http('GET', '/api/v1/agent/world-snapshot')).json;
  const input = buildPlannerInput({ snapshot: { ...snap, economy: { ...snap.economy, coins: 100000 } }, properties: listing, card: { nickname: '신일' },
    targetHomeId: String(sold.parcelId), now: Date.now() });
  const late = await agent.http('POST', `/api/v1/property-parcels/${sold.parcelId}/purchase?expectedPrice=${sold.price}`, undefined, { 'Idempotency-Key': randomUUID() });
  note('B-sold-home', { parcel: sold.name, precheckBefore: before.json?.verdict, otherBought: bought.status, listingStatus: row?.status,
    precheckAfter: [after.json?.verdict, after.json?.code, after.json?.property?.status, after.json?.property?.saleStatus, after.json?.property?.owner],
    inBuyCandidates: input.buyCandidates.some((h) => h.propertyId === String(sold.parcelId)), targetHomeStatus: input.targetHome?.status, lateBuy: [late.status, late.json?.code] });

  // ---------- C (실제 Qwen 한 번) — 집이 없는 다른 시민 (A 에서 신일이 AI 범위로 집을 사 목표 완료라 판단을 하지 않으므로) ----------
  const cAgent = opt('agentC') ? session() : agent;
  const cId = opt('agentC') ? await cAgent.login(opt('agentC'), pw) : me;
  const obs = new ShadowObserver({ api: cAgent.http, card: { nickname: '신일', wish: '스스로 집을 마련해' },
    config: shadowConfigOf({ AI_CITIZEN_MODE: 'SHADOW', AI_CITIZEN_PLAYER_ID: cId, AI_CITIZEN_TARGET_HOME_ID: String(parcels[2]?.parcelId ?? sold.parcelId) }) });
  obs.observe({ pick: 'fishing', why: '규칙 낚시', by: 'rule' });
  const done = await obs.inflight;
  const exp = (await cAgent.http('GET', '/api/v1/agent/experiences?activities=fishing,sell,ai_buy_home,home_buy&goalKey=long.home')).json;
  note('C-experience', { decisionId: done?.decisionId ?? null, record: done?.record?.experience ?? null, apiStats: exp.stats, ai: done?.record?.ai?.action ?? null });
  if (opt('out')) writeFileSync(opt('out'), JSON.stringify({ at: new Date().toISOString(), base: 'isolated-local', ...out }, null, 2));
}

main().catch((e) => { console.error(e.message); process.exit(1); });
