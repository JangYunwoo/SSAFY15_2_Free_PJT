#!/usr/bin/env node
// ============================================================
//  부하 상태에서 판단 품질 저하 재기 (로드맵 10단계, docs/designs/agent-scale.md)
//
//  에이전트 계정 여러 개로 같은 순간에 판단(POST /api/v1/agent/decide)을 보내고, 동시 인원을 늘려 가며
//  우선순위(high · normal · low)별로 AI 가 고른 비율 · 지연 p50/p95 · 실패를 비교한다.
//  AI 관문이 붐비면 low 는 바로 규칙으로, normal 은 줄이 차면 규칙으로 떨어진다 — 그 비율이 품질 저하다.
//
//  실행 (운영 서버에 쓰지 말 것 · 시험 서버에서):
//    AGENT_BASE=http://localhost:8080 AGENT_PASSWORD=... AGENT_LOGINS=a1,a2,a3 node agents/tools/load-quality.mjs 1,5,20
// ============================================================

/** 결과 묶음 → 우선순위별 요약 */
export function summarize(results) {
  const out = {};
  for (const importance of ['high', 'normal', 'low']) {
    const rows = results.filter((r) => r.importance === importance);
    if (!rows.length) continue;
    const ms = rows.map((r) => r.ms).sort((a, b) => a - b);
    const pick = (q) => ms[Math.min(ms.length - 1, Math.floor(q * ms.length))];
    out[importance] = {
      requests: rows.length,
      aiShare: +(rows.filter((r) => r.by === 'ai').length / rows.length).toFixed(3),
      errors: rows.filter((r) => !r.ok).length,
      p50Ms: pick(0.5), p95Ms: pick(0.95),
    };
  }
  return out;
}

/** 동시 인원별 요약을 이어 붙여 저하를 본다: 첫 단계 대비 AI 비율이 얼마나 떨어졌는지 */
export function degradation(levels) {
  const base = levels[0]?.summary ?? {};
  return levels.map(({ concurrency, summary }) => ({
    concurrency,
    ...Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, { ...v, aiDrop: +((base[k]?.aiShare ?? v.aiShare) - v.aiShare).toFixed(3) }])),
  }));
}

async function login(base, loginId, password) {
  const r = await fetch(`${base}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ loginId, password }) });
  const cookie = (r.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
  const c = await fetch(`${base}/api/v1/auth/csrf`, { headers: { Cookie: cookie } }).then((x) => x.json()).catch(() => null);
  return { cookie, csrf: c };
}

async function decide(base, session, importance) {
  const headers = { 'Content-Type': 'application/json', Cookie: session.cookie };
  if (session.csrf?.headerName) headers[session.csrf.headerName] = session.csrf.token;
  const t0 = Date.now();
  const r = await fetch(`${base}/api/v1/agent/decide`, { method: 'POST', headers, body: JSON.stringify({
    candidates: [{ id: 'fishing', about: '낚시' }, { id: 'explore', about: '산책' }], rulePick: 'fishing', ruleWhy: '부하 측정', importance,
  }) }).catch(() => null);
  const json = r ? await r.json().catch(() => ({})) : {};
  return { importance, ok: !!r?.ok, by: json.by ?? 'rule', ms: Date.now() - t0 };
}

async function main() {
  const base = (process.env.AGENT_BASE || 'http://localhost:8080').replace(/\/$/, '');
  const logins = (process.env.AGENT_LOGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const levels = (process.argv[2] || '1,5,20').split(',').map(Number).filter((n) => n > 0);
  if (!logins.length || !process.env.AGENT_PASSWORD) throw new Error('AGENT_LOGINS 와 AGENT_PASSWORD 가 필요합니다');
  const sessions = await Promise.all(logins.map((id) => login(base, id, process.env.AGENT_PASSWORD)));
  const mix = ['high', 'normal', 'normal', 'low', 'low'];
  const report = [];
  for (const concurrency of levels) {
    const jobs = Array.from({ length: concurrency * mix.length }, (_, i) => decide(base, sessions[i % sessions.length], mix[i % mix.length]));
    report.push({ concurrency, summary: summarize(await Promise.all(jobs)) });
  }
  console.log(JSON.stringify(degradation(report), null, 2));
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('load-quality.mjs')) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
