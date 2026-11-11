// ============================================================
//  AI 시민 판단 · 행동 타임라인 어댑터 (7단계, docs/agents/ai-citizen-decision-timeline.md)
//
//  서버 GET /admin/agents/{id}/ai-timeline 응답(실제 서버 기록)을 화면 한 모양으로 바꾼다. 화면은 이 모양만 읽는다.
//  원칙:
//    - 판단 당시 값(atDecision)과 지금 값(current)을 섞지 않는다. 없는 값은 0 이 아니라 null → "기록 없음".
//    - SHADOW: AI 추천은 실행하지 않았다 — 추천과 실제 규칙 행동을 따로. AI 구매 추천을 구매 성공처럼 보이지 않는다.
//    - ACTIVE: 실제 AI 행동 · 서버 검증 · 실제 결과. 폴백이면 AI 행동 성공으로 보이지 않는다.
//    - 행동 연결이 없거나(NONE) 여럿(AMBIGUOUS)이면 성공 · 실패를 추측하지 않는다.
//    - 원장 사유는 나눈다: 도감 보상 · 판매 대금 · 집 구매 · 그 밖. 물고기만 잡았으면 판매 수입이라 하지 않는다.
//    - 모든 글은 일반 텍스트 (화면은 React 텍스트로만 그린다, HTML 로 넣지 않는다).
// ============================================================

export const TIMELINE_PATH = (id, q = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== null && v !== '' && v !== 'all') p.set(k, String(v));
  const s = p.toString();
  return `/admin/agents/${id}/ai-timeline${s ? `?${s}` : ''}`;
};

export const NONE = '기록 없음';
const TEXT_MAX = 300;

/** 일반 텍스트로 자름 (줄바꿈 · 공백 정리). 태그 모양도 글자 그대로 둔다 — 화면이 텍스트로만 그린다 */
export const plain = (s, n = TEXT_MAX) => {
  if (s === null || s === undefined) return null;
  const t = String(s).replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return [...t].length > n ? `${[...t].slice(0, n - 1).join('')}…` : t;
};

export const coinText = (n) => (n === null || n === undefined || !Number.isFinite(Number(n)) ? NONE : `${Number(n).toLocaleString('ko-KR')}냥`);
const signed = (n) => `${Number(n) >= 0 ? '+' : ''}${Number(n).toLocaleString('ko-KR')}냥`;

export const ACTION_LABEL = { WORK: '돈 벌기', BUY_PROPERTY: '집 사기', MOVE_TO: '이동', CHECK_WORLD_STATE: '상태 확인', REPORT_RESULT: '결과 보고', OTHER: '기존 생활 활동' };
export const ACTIVITY_LABEL = { fishing: '낚시', sell: '물고기 팔기', farming: '농사', explore: '구경', ai_buy_home: '집 구매', buy_home: '집 구매',
  minigame: '미니게임', battle: '배틀', story: '퀘스트', story_obj: '메인스토리', construction: '공사 일', shopping: '쇼핑', home: '집에 가기', casino: '카지노' };
export const LEDGER_LABEL = { FISH_SALE: '판매 대금', FISH_COLLECTION_REWARD: '도감 보상', PROPERTY_BUY: '집 구매', QUEST_REWARD: '퀘스트 보상' };
export const CODE_TEXT = {
  PRICE_CHANGED: '집값이 판단 때와 달라짐', PROPERTY_UNAVAILABLE: '집을 살 수 없는 상태가 됨', PROPERTY_SOLD: '이미 팔림', PARCEL_SOLD: '이미 팔림',
  PARCEL_NOT_FOR_SALE: '판매 중이 아님', STALE_WORLD_STATE: '판단 뒤 상태가 바뀜', STALE_LEASE: '실행 권한이 넘어감', INSUFFICIENT_FUNDS: '돈이 모자람',
  ACTIVE_PURCHASE_LIMIT: '구매 횟수 한도', ACTIVE_LIMIT_REACHED: 'AI 실행 횟수 한도', ACTIVE_GOAL_DONE: '이미 집이 있음 (목표 완료)', ACTIVE_ACTION_NOT_ALLOWED: '허락되지 않은 행동',
  ACTIVE_NOT_TARGET: 'ACTIVE 대상 계정 아님', SHADOW_EXECUTION_FORBIDDEN: 'ACTIVE 꺼짐', MODEL_ERROR: 'AI 모델 오류', MODEL_TIMEOUT: 'AI 응답 시간 초과',
  INVALID_JSON: 'AI 응답 형식 오류', REASON_PLACEHOLDER: 'AI 이유가 빈 틀', REASON_MISMATCH: 'AI 이유 숫자 불일치', NO_VALID_ACTION: '고를 수 있는 행동 없음',
  CONFLICT: '서버가 거절함 (충돌)', TIMEOUT: '시간 초과', NETWORK: '연결 오류', OWNERSHIP_CONFIRMED: '응답은 끊겼지만 소유 확인됨', OWNERSHIP_MISSING: '성공 응답이지만 소유 없음',
  NOT_ALLOWED: '허락 안 됨', NOT_AVAILABLE: '지금은 안 됨', ALREADY_OWNED: '이미 가진 집', OVER_BUDGET: '예산 초과', COOLDOWN: '쉬는 중',
};
export const codeText = (code) => (code ? `${CODE_TEXT[code] ?? '서버 코드'} (${code})` : null);

const actionText = (action, args) => {
  if (!action) return NONE;
  if (action === 'WORK') return `${ACTION_LABEL.WORK}: ${ACTIVITY_LABEL[args?.activity] ?? args?.activity ?? '?'}`;
  if (action === 'BUY_PROPERTY') return ACTION_LABEL.BUY_PROPERTY;
  if (action === 'OTHER') return `${ACTION_LABEL.OTHER}: ${ACTIVITY_LABEL[args?.activity] ?? args?.activity ?? '?'}`;
  return ACTION_LABEL[action] ?? action;
};

/** 집 이름 찾기: 판단 당시 기록 → 지금 매물 (이름만, 가격은 섞지 않음) */
function nameIndex(data) {
  const names = {};
  const add = (h) => { if (h?.propertyId && h.name) names[h.propertyId] = h.name; };
  for (const c of data?.items ?? []) {
    add(c.atDecision?.home?.target);
    for (const a of c.atDecision?.home?.alternatives ?? []) add(a);
  }
  add(data?.current?.target);
  for (const a of data?.current?.alternatives ?? []) add(a);
  return (id) => (id ? names[id] ?? `집 ${String(id).slice(0, 8)}` : NONE);
}

/** 원장 사유별 → [{ label, amount, text }] (도감 보상과 판매 대금을 따로) */
export function ledgerLines(ledger) {
  if (!ledger || typeof ledger !== 'object') return [];
  return Object.entries(ledger).filter(([, v]) => Number.isFinite(Number(v)) && Number(v) !== 0)
    .map(([k, v]) => ({ code: k, label: LEDGER_LABEL[k] ?? `그 밖 (${k})`, amount: Number(v), text: `${LEDGER_LABEL[k] ?? `그 밖 (${k})`} ${signed(v)}` }));
}

const STATUS = { SELECTED: ['대기', '…'], STARTED: ['실행 중', '▶'], RUNNING: ['실행 중', '▶'], DONE: ['성공', '✔'], FAILED: ['실패', '✖'], CANCELLED: ['취소', '⊘'] };

/** 서버 검증 칸: 실행 가능 / 거절 / 미실행 / 기록 없음 */
export function checkOf(card) {
  const facts = card.result?.facts ?? null;
  const check = facts?.check ?? null;
  if (card.mode !== 'ACTIVE') {
    return { state: 'NOT_APPLICABLE', icon: '—', label: card.mode === 'FALLBACK' ? 'AI 추천을 쓰지 않음 → 서버 AI 실행 검증 없음 (규칙 행동만 실행)'
      : 'AI 추천은 서버 검증 · 실행 대상 아님 (Shadow)', lines: [] };
  }
  const lines = [];
  if (check) {
    if (check.price != null) lines.push(`검증 때 집값 ${coinText(check.price)}${check.priceRevision != null ? ` (가격 버전 ${check.priceRevision})` : ''}`);
    if (check.coins != null) lines.push(`검증 때 잔액 ${coinText(check.coins)}`);
    if (check.saleStatus) lines.push(`판매 상태 ${check.saleStatus}`);
    if (check.ledgerVersion != null) lines.push(`원장 version ${check.ledgerVersion}`);
  }
  const skipped = card.result?.outcome === 'skipped' || (card.actions?.length === 0 && card.result?.facts?.changes);
  if (check?.verdict === 'READY' && skipped && card.replacedBy) {
    const ch = facts?.changes?.[0];
    const cause = codeText(ch?.code ?? card.result?.failureCode) ?? '상태 바뀜';
    if (ch && ch.field === 'price') lines.unshift(`실행 직전 집값 ${coinText(ch.from)} → ${coinText(ch.to)}`);
    return { state: 'INVALIDATED', icon: '↻', label: `실행 직전 다시 확인: ${cause} → 판단 무효`, lines };
  }
  if (check?.verdict === 'READY') return { state: 'READY', icon: '✔', label: '실행 가능 (서버 precheck READY)', lines };
  if (check?.verdict) return { state: 'REJECTED', icon: '✖', label: `거절: ${codeText(check.code) ?? check.verdict}`, lines };
  if (card.result?.outcome === 'skipped') return { state: 'NOT_RUN', icon: '⊘', label: `미실행: ${codeText(card.result.failureCode) ?? '건너뜀'}`, lines };
  const running = card.link === 'LINKED' && ['SELECTED', 'STARTED', 'RUNNING'].includes(card.actions[0]?.status);
  if (running) return { state: 'PENDING', icon: '⏳', label: '검증 사실은 결과와 함께 기록됨 — 아직 결과 없음', lines };
  return { state: 'NO_RECORD', icon: '?', label: `검증 ${NONE}`, lines };
}

/** 실제 실행 결과 칸 (서버 행동 기록 · 원장 · 구매 업무) */
export function executionOf(card, homeName) {
  const facts = card.result?.facts ?? null;
  const ruleRun = card.mode !== 'ACTIVE';   // SHADOW · 폴백: 실제로 실행한 것은 규칙 행동 (AI 추천 결과가 아님)
  const out = { state: 'NO_RECORD', icon: '?', label: '결과 기록 없음 (이 판단과 ID 로 이어진 행동 기록 없음)', lines: [], warnings: [],
    heading: ruleRun ? '실제 실행한 규칙 행동의 결과 (AI 추천 결과 아님)' : 'AI 선택 행동의 실제 결과' };
  if (card.link === 'AMBIGUOUS') {
    out.state = 'AMBIGUOUS'; out.icon = '⚠'; out.label = `연결 확인 필요: 이 판단에 행동 기록 ${card.actions.length}개`;
  } else if (card.link === 'LINKED') {
    const a = card.actions[0];
    const [label, icon] = STATUS[a.status] ?? [a.status, '?'];
    out.state = a.status; out.icon = icon;
    out.label = `${label}: ${ACTIVITY_LABEL[a.activity] ?? a.activity}${a.source === 'ai' ? ' (AI 실행)' : a.source === 'rule' ? ' (규칙 실행)' : ''}`;
    if (card.linkBy === 'CORRELATION') out.lines.push('연결: 같은 실행 묶음(correlationId)의 규칙 행동 기록');
    if (a.failureCode) out.lines.push(`실패 코드 ${codeText(facts?.apiCode) ?? codeText(a.failureCode)}`);
    if (a.recovery) out.lines.push(`복구 ${a.recovery}`);
    if (a.attempts > 1 || a.replays > 0) out.lines.push(`시도 ${a.attempts}번 · 재전송 ${a.replays}번`);
    for (const l of ledgerLines(a.ledger)) out.lines.push(`서버 원장: ${l.text}`);
    // 구매 결제는 행동 기록보다 먼저 남을 수 있어 시간 범위가 아니라 멱등 키(아래 구매 줄)로 본다
    if (a.finishedAt && ledgerLines(a.ledger).length === 0 && !card.purchase?.recorded) out.lines.push('서버 원장: 이 행동 시간 안 변화 없음');
  } else if (card.result?.outcome === 'skipped') {
    out.state = 'NOT_RUN'; out.icon = '⊘'; out.label = '실행하지 않음';
  }
  if (facts) {
    if (facts.caught != null) out.lines.push(`잡은 물고기 ${facts.caught}마리 (판매 아님)`);
    if (facts.sold != null) out.lines.push(`판 물고기 ${facts.sold}마리`);
    if (facts.coinsBefore != null || facts.coinsAfter != null) out.lines.push(`잔액 ${coinText(facts.coinsBefore)} → ${coinText(facts.coinsAfter)}`);
    if (facts.homesBefore != null || facts.homesAfter != null) out.lines.push(`사는 집 ${facts.homesBefore ?? '?'} → ${facts.homesAfter ?? '?'}`);
    if (facts.recovery) out.lines.push(`복구 판단 ${codeText(facts.recovery)}`);
  }
  // 구매 결제 줄은 AI 가 실제로 실행한 구매(ACTIVE)에만 — SHADOW 구매 추천 아래에 규칙 행동 결과를 구매 결과처럼 붙이지 않는다
  const p = ruleRun ? null : card.purchase;
  if (p) {
    if (p.recorded && p.status === 'COMMITTED') {
      out.lines.push(`집 구매 결제 확인: ${homeName(card.ai?.arguments?.propertyId)} · 원장 ${p.ledgerAmount != null ? signed(p.ledgerAmount) : NONE} · 멱등 키 ${p.idempotencyKey}`);
    } else if (p.recorded) out.lines.push(`구매 업무 상태 ${p.status} (응답 ${p.responseStatus ?? '-'})`);
    else out.lines.push('구매 결제 기록 없음 (서버가 결제하지 않음)');
  }
  return out;
}

/** 판단 카드 하나 → 화면 모양 */
export function cardView(card, homeName) {
  const at = card.atDecision ?? {};
  const home = at.home ?? null;
  const rule = card.rule ?? {};
  const ai = card.ai ?? {};
  const fallback = card.fallback?.used ? card.fallback : null;
  const shadow = card.mode !== 'ACTIVE';   // SHADOW · FALLBACK: AI 추천은 실행하지 않음
  const choice = [];
  if (shadow) {
    choice.push({ kind: 'ai-recommend', text: `AI 추천: ${ai.action ? actionText(ai.action, ai.arguments) : NONE}${ai.action === 'BUY_PROPERTY' ? ` (${homeName(ai.arguments?.propertyId)})` : ''} — AI 추천은 실행하지 않음` });
    if (fallback) choice.push({ kind: 'fallback', text: `폴백 원인: ${codeText(fallback.code) ?? '이유 코드 없음'} — AI 행동 성공 아님` });
    choice.push({ kind: 'rule-executed', text: `실제 실행: 규칙 행동 ${plain(rule.pick) ?? NONE}` });
  } else {
    choice.push({ kind: 'ai-executed', text: `AI 선택 (실제 실행): ${actionText(ai.action, ai.arguments)}${ai.action === 'BUY_PROPERTY' ? ` — ${homeName(ai.arguments?.propertyId)}` : ''}` });
  }
  const excludedName = (id) => (String(id).startsWith('home:') ? homeName(String(id).slice(5)) : String(id).startsWith('tool:') ? ACTION_LABEL[String(id).slice(5).toUpperCase()] ?? id
    : String(id).startsWith('activity:') ? ACTIVITY_LABEL[String(id).slice(9)] ?? id : id);
  const excluded = (card.excluded ?? []).map((e) => `${excludedName(e.id)}: ${codeText(e.reason) ?? '이유 코드 없음'}`);
  const allowed = (card.candidates ?? []).filter((c) => c.allowed).map((c) => ACTION_LABEL[c.action] ?? c.action);
  const blocked = (card.candidates ?? []).filter((c) => !c.allowed).map((c) => ACTION_LABEL[c.action] ?? c.action);
  const replan = card.replan ? {
    from: card.replan.fromDecisionId ?? null,
    cause: codeText(card.replan.cause),
    changes: (card.replan.changes ?? []).map((c) => `${homeName(c.propertyId)} ${c.field === 'price' ? '집값' : '판매 상태'} ${c.field === 'price' ? `${coinText(c.from)} → ${coinText(c.to)}` : `${c.from ?? '?'} → ${c.to ?? '?'}`}`),
    shortfall: `부족액 ${coinText(card.replan.before?.shortfall)} → ${coinText(card.replan.after?.shortfall)}`,
    price: `목표 집값 ${coinText(card.replan.before?.targetPrice)} → ${coinText(card.replan.after?.targetPrice)}`,
  } : null;
  const ts = card.targetSwitch ? {
    text: `목표 집 변경: ${homeName(card.targetSwitch.fromPropertyId)} → ${homeName(card.targetSwitch.toPropertyId)}`,
    price: `가격 ${coinText(card.targetSwitch.fromPrice)} → ${coinText(card.targetSwitch.toPrice)} · 부족액 ${coinText(card.targetSwitch.fromShortfall)} → ${coinText(card.targetSwitch.toShortfall)}`,
    reason: plain(card.targetSwitch.reasonSummary) ?? NONE,
  } : null;
  const v = card.versions ?? {};
  return {
    id: card.decisionId,
    at: card.at,
    correlationId: card.correlationId ?? null,
    badge: card.mode === 'FALLBACK' ? { icon: '↩', text: '폴백 · AI 대신 규칙 실행' } : shadow ? { icon: '👁', text: 'SHADOW · AI 추천만 (실행은 규칙)' } : { icon: '🤖', text: 'ACTIVE · AI 실제 실행' },
    mode: card.mode,
    atDecision: {
      coins: coinText(at.coins),
      shortfall: coinText(at.shortfall),
      target: home?.target ? `${home.target.name ?? homeName(home.target.propertyId)} ${coinText(home.target.price)}${home.target.status ? ` (${home.target.status})` : ''}` : NONE,
      alternatives: home ? (home.alternatives ?? []).map((a) => `${a.name ?? homeName(a.propertyId)} ${coinText(a.price)} · 부족 ${coinText(a.shortfall)}`) : null,
      buyable: home ? (home.buyCandidateIds ?? []).map(homeName) : null,
      versions: `world v${v.worldStateVersion ?? '?'} · 원장 v${v.ledgerVersion ?? '?'}`,
    },
    candidates: { allowed, blocked, excluded },
    choice,
    reason: plain(shadow ? ai.reasonSummary : ai.reasonSummary ?? card.reasonSummary) ?? NONE,
    ruleReason: plain(rule.reasonSummary) ?? null,
    model: [v.model, v.promptVersion, v.inputSchema].filter(Boolean).join(' · ') || NONE,
    check: checkOf(card),
    execution: executionOf(card, homeName),
    replan,
    replacedBy: card.replacedBy ?? null,
    targetSwitch: ts,
    resultText: plain(card.result?.text),
  };
}

/** 8단계: 소유자 표시는 그 시민의 실제 이름 (신일 고정 아님) */
const ownerText = (h, name) => (h.owner === 'MINE' ? ` (✔ ${name ?? '이 시민'} 소유)` : h.owner === 'OTHER' ? ' (다른 사람 소유)' : h.status ? ` (${h.status})` : '');

const GOAL_STATUS = { ACTIVE: '진행', BLOCKED: '진행 (막힘)', DONE: '완료', ABANDONED: '중단', FAILED: '중단' };
/** 저장된 목표 상태 ↔ 지금 서버 소유 사실 (서버 goalFact.code) → 안내 */
export const GOAL_FACT_TEXT = {
  OWNERSHIP_UNKNOWN: '현재 집 소유를 확인할 수 없음 (확인 불가)',
  NO_GOAL_RECORD: '목표 기록 없음',
  CONDITION_MET_NO_GOAL_RECORD: '목표 기록은 없지만 지금 사는 집이 있음',
  DONE_AND_OWNED: '목표 완료 · 지금도 사는 집 있음',
  CONDITION_MET_PENDING_UPDATE: '집 소유 조건 충족 · 목표 기록 갱신 대기 (실행기가 목표를 다시 읽으면 완료로 바뀜)',
  DONE_BUT_NOT_OWNED_NOW: '과거에 목표 완료 · 지금은 사는 집 없음 (과거 완료는 그대로 둠)',
  IN_PROGRESS: '진행 중 · 아직 사는 집 없음',
  OTHER: '목표 상태 확인 필요',
};
const homesText = (n) => (n === null || n === undefined ? '확인 불가' : `${n}채`);

/** 응답 → 화면 모양 (요약 + 카드) */
export function fromTimeline(data) {
  if (!data) return null;
  const homeName = nameIndex(data);
  const c = data.current ?? {};
  const m = data.mode ?? {};
  const t = c.target ?? null;
  return {
    playerId: data.playerId,
    name: data.nickname ?? NONE,
    source: data.dataSource === 'SERVER_RECORDS' ? '실제 서버 기록' : '확인 필요',
    summary: {
      goal: '스스로 집 마련',
      goalStatus: c.goal ? (GOAL_STATUS[c.goal.status] ?? c.goal.status) : NONE,
      goalNote: c.goalFact?.code ? (GOAL_FACT_TEXT[c.goalFact.code] ?? c.goalFact.code) : null,
      coins: coinText(c.coins),
      residentialHomes: homesText(c.residentialHomes),
      target: t ? `${t.name ?? homeName(t.propertyId)} ${coinText(t.price)}${ownerText(t, data.nickname)}` : NONE,
      shortfall: c.residentialHomes === null || c.residentialHomes === undefined ? '확인 불가 (집 소유 확인 안 됨)'
        : c.shortfall == null && Number(c.residentialHomes) > 0 ? '해당 없음 (이미 사는 집 있음)' : coinText(c.shortfall),
      alternatives: (c.alternatives ?? []).map((a) => `${a.name ?? homeName(a.propertyId)} ${coinText(a.price)}${ownerText(a, data.nickname)}`),
      observedAt: c.observedAt ?? null,
      lastDecisionAt: c.lastDecisionAt ?? null,
    },
    mode: {
      activeAllowed: m.activeAllowed === true,
      record: m.lastRecord?.recordMode ?? null,
      state: { NO_RECORD: '기록 없음', IN_PROGRESS: '진행 중', FINISHED: '끝난 기록' }[m.state] ?? NONE,
      running: m.runningActivity ? (ACTIVITY_LABEL[m.runningActivity] ?? m.runningActivity) : null,
    },
    page: data.page ?? 0, size: data.size ?? 20, total: data.total ?? 0,
    cards: (data.items ?? []).map((card) => cardView(card, homeName)),
  };
}

/** 오류 → 화면 상태 */
export function errorState(e, name = null) {
  if (e?.status === 403) return { kind: 'forbidden', text: '권한 없음: 관리자만 볼 수 있어요.' };
  if (e?.status === 404) return { kind: 'missing', text: `${name ? `${name} 계정` : '시민 계정'}이 없거나 에이전트 계정이 아니에요.` };
  if (e?.status === 401) return { kind: 'forbidden', text: '로그인이 필요해요.' };
  return { kind: 'error', text: `불러오지 못했어요: ${plain(e?.message, 120) ?? '알 수 없는 오류'}` };
}
