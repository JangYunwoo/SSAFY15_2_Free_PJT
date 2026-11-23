// ============================================================
//  관리자 콘솔이 부르는 API 묶음 + 화면 없는 도움 함수 (node --test 로 확인)
//  docs/designs/server-scale-and-admin.md F-4 · F-5 · F-6 · F-7
//  call 은 src/api/v1.js 의 call(method, path, body, key) — 테스트에서는 가짜를 넣는다
// ============================================================

/** 관리자 쓰기 사유 (서버 AdminReason 과 같은 규칙: 앞뒤 공백 빼고 2~500자). 아니면 null → 버튼을 막는다 */
export function adminReason(raw) {
  const reason = typeof raw === 'string' ? raw.trim() : '';
  return reason.length >= 2 && reason.length <= 500 ? reason : null;
}

/** 관리자 확인(GET /admin/audit) 실패 → 로그인 화면 · 권한 없음 화면 */
export function gateFromError(e) {
  return e?.status === 403 ? 'denied' : 'login';
}

/** 표 → CSV 글자 (엑셀이 한글을 알아보게 BOM, 쉼표 · 따옴표 · 줄바꿈은 따옴표로 감쌈) */
export function toCsv(columns, rows) {
  const cell = (v) => {
    if (v == null) return '';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map(cell).join(',')];
  for (const r of rows) lines.push(r.map(cell).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

/** CSV 를 파일로 내려받기 (브라우저) */
export function downloadCsv(name, columns, rows) {
  const blob = new Blob([toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 캠페인 만들기 본문 — 틀리면 글로 된 오류 */
export function campaignBody(form) {
  const amount = Number(form.amount);
  const target = form.target === 'ACTIVE_SINCE' ? 'ACTIVE_SINCE' : 'ALL_MEMBERS';
  const title = (form.title || '').trim();
  const reason = (form.reason || '').trim();
  if (!title) return { error: '제목을 써 주세요.' };
  if (!Number.isInteger(amount) || amount <= 0) return { error: '1냥 이상 정수로 넣어 주세요.' };
  const body = { title, mailBody: (form.mailBody || '').trim(), amount, target, reason: reason || `지급 캠페인: ${title}`.slice(0, 500) };
  if (target === 'ACTIVE_SINCE') {
    const days = Number(form.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) return { error: '최근 며칠(1~90)을 넣어 주세요.' };
    body.days = days;
  }
  return { body };
}

/** 단건 냥 조정 입력 — 화면에서는 양수만 받고 지급/회수를 명시적으로 고른다. */
export function coinAdjustment(form) {
  const raw = String(form.amount || '').trim();
  const reason = (form.reason || '').trim();
  if (!/^[0-9]+$/.test(raw)) return { error: '1냥 이상 정수로 넣어 주세요.' };
  const value = BigInt(raw);
  if (value <= 0n) return { error: '1냥 이상 정수로 넣어 주세요.' };
  // 사유는 선택 메모 (작업지시 6번): 비우면 작업 이름이 감사 기록에 남는다
  const amount = form.mode === 'RECLAIM' ? -value : value;
  if (amount < -9223372036854775808n || amount > 9223372036854775807n) {
    return { error: 'signed 64-bit 정수 범위로 넣어 주세요.' };
  }
  return {
    body: {
      amount: amount.toString(),
      reason: reason || (form.mode === 'RECLAIM' ? '냥 회수' : '냥 지급'),
      mail: Boolean(form.mail),
      publicReason: (form.publicReason || '').trim() || null,
    },
  };
}

/** 대시보드 원시 수치 → 운영자가 바로 이해하고 이동할 작업 목록 */
export function dashboardInsights(d) {
  const open = d?.open || {};
  const server = d?.server || {};
  const queue = server.generationQueue;
  const npc = server.npcMode;
  const items = [];
  const add = (tone, title, detail, tab, action) => items.push({ tone, title, detail, tab, action });

  if (Number(queue?.stuckRunning) > 0) add('danger', '차량 생성 멈춤 확인', `${queue.stuckRunning}건이 실행 중 멈춰 있어요.`, 'ops', '운영 상태 보기');
  if (Number(queue?.staleQueued) > 0) add('warn', '차량 생성 대기 확인', `${queue.staleQueued}건이 오래 기다리고 있어요.`, 'ops', '운영 상태 보기');
  if (Number(open.playerReports) > 0) add('warn', '유저 신고 처리', `${open.playerReports}건이 아직 열려 있어요.`, 'reports', '신고함 열기');
  if (Number(open.contentReports) > 0) add('warn', '콘텐츠 신고 처리', `${open.contentReports}건이 아직 열려 있어요.`, 'content', '콘텐츠 신고 열기');
  if (Number(open.tickets) > 0) add('info', '버그·의견 확인', `${open.tickets}건이 처리 중이에요.`, 'qa', 'QA 보드 열기');
  if (Number(open.campaignsRunning) > 0) add('info', '보상 지급 상태 확인', `${open.campaignsRunning}개 캠페인이 지급 중이에요.`, 'campaigns', '보상 캠페인 열기');
  if (npc && Number(npc.talk) + Number(npc.rest) > 0) {
    const total = Number(npc.talk) + Number(npc.rest);
    const restPct = Math.round((Number(npc.rest) / total) * 100);
    add(restPct >= 30 ? 'warn' : 'info', 'AI 주민 답변 품질', `최근 24시간 답변 ${total}건 중 ${restPct}%가 고정 응답이었어요.`, 'npc', '주민 상태 보기');
  }
  if (!items.some((x) => x.tone === 'danger' || x.tone === 'warn')) {
    items.unshift({ tone: 'good', title: '긴급 처리 항목 없음', detail: '신고와 생성 대기열에서 즉시 대응할 문제를 찾지 못했어요.', tab: null, action: null });
  }
  return items;
}

/** 값 목록 → SVG 꺾은선 path (빈 값은 0) */
export function linePath(values, width, height, pad = 2) {
  if (!values.length) return '';
  const max = Math.max(1, ...values.map((v) => Number(v) || 0));
  const step = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  return values.map((v, i) => {
    const x = pad + i * step;
    const y = height - pad - ((Number(v) || 0) / max) * (height - pad * 2);
    return `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

const q = (params) => {
  const s = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => { if (v !== '' && v != null) s.set(k, String(v)); });
  const t = s.toString();
  return t ? `?${t}` : '';
};

/** 버튼 → API 한 곳 */
const SERVER_LABEL = { arena: 'arena', racing: 'racing' };
const GAME_LABEL = { battle: '배틀로얄', soccer: '축구', survival: '서바이벌', duckboat: '오리배', kart: '카트', racing: '레이싱' };

/** 노드 상태의 서버 합계 방 한도 (1번 추가할 일 1) → 줄마다 "arena 514/2190 KB/s (23%) — 배틀로얄 406 · 축구 108" */
export function capacityLines(capacity) {
  return Object.entries(capacity || {}).map(([server, c]) => {
    const pct = c.budget > 0 ? ` (${Math.round((c.used / c.budget) * 100)}%)` : ' (한도 끔)';
    const games = Object.entries(c.games || {}).map(([g, v]) => `${GAME_LABEL[g] || g} ${v}`).join(' · ');
    const limit = c.budget > 0 ? c.budget : '∞';
    return { server, full: c.budget > 0 && c.used >= c.budget, text: `${SERVER_LABEL[server] || server} ${c.used}/${limit}${c.unit ? ` ${c.unit}` : ''}${pct}${games ? ` — ${games}` : ''}` };
  });
}

/** 서버 Idempotency-Key 규칙 (8~64자, 영문 · 숫자 · _ -) */
export const ONCE_KEY = /^[A-Za-z0-9_-]{8,64}$/;

/** changed:false = 이미 처리된 요청 (두 번째 요청 · 다른 관리자가 먼저). 화면은 이 문구를 보여 준다 */
export function doneText(r, text) {
  return r?.changed === false ? '이미 처리됐어요.' : text;
}

export function adminApi(call, newKey = () => `k-${Date.now()}-${Math.random().toString(36).slice(2)}`) {
  /**
   * 위험 쓰기 한 번만 (9번 2-c): 대화상자(확인 창)를 열 때 newKey() 로 만든 키를 넘긴다.
   * 그 창의 재시도 · 두 번 클릭은 같은 키 → 서버가 처음 응답을 그대로 돌려준다. 창을 닫았다 열면 새 키.
   */
  const callOnce = (method, path, body, key, timeout) => {
    if (typeof key !== 'string' || !ONCE_KEY.test(key)) return Promise.reject(new Error('Idempotency-Key 가 없어요.'));
    return timeout ? call(method, path, body, key, timeout) : call(method, path, body, key);
  };
  return {
    callOnce,
    check: () => call('GET', '/admin/audit?limit=1'),
    dashboard: () => call('GET', '/admin/dashboard'),
    online: () => call('GET', '/admin/online'),
    chatHistory: (params) => call('GET', `/admin/chat-history${q(params)}`),
    daily: (from, to) => call('GET', `/admin/metrics/daily${q({ from, to })}`),
    rebuildDaily: (from, to, reason) => call('POST', '/admin/metrics/daily/rebuild', { from, to: to || null, reason }, null, 60000),

    campaigns: () => call('GET', '/admin/reward-campaigns'),
    createCampaign: (body, key) => callOnce('POST', '/admin/reward-campaigns', body, key),
    previewCampaign: (id) => call('POST', `/admin/reward-campaigns/${id}/preview`),
    // 지급은 한 사람씩이라 오래 걸릴 수 있다 (2분)
    // 처음 실행은 미리보기가 준 인원 · 확인 토큰을 그대로 (10분). RUNNING 이어서 지급은 토큰 없이 빈 본문
    runCampaign: (id, preview) => call('POST', `/admin/reward-campaigns/${id}/run`,
      preview ? { expectedCount: preview.count, confirmToken: preview.confirmToken } : {}, null, 120000),
    cancelCampaign: (id, reason) => call('POST', `/admin/reward-campaigns/${id}/cancel`, { reason }),

    queries: () => call('GET', '/admin/queries'),
    runQuery: (id, params) => call('GET', `/admin/queries/${encodeURIComponent(id)}${q(params)}`),
    sql: (text) => call('POST', '/admin/sql-console', { sql: text }, null, 15000),

    designQueue: () => call('GET', '/admin/design-versions?size=50'),
    contentReports: () => call('GET', '/admin/content-reports?size=50'),
    moderate: (versionId, status, reason, reportId) => call('POST', `/admin/design-versions/${versionId}/moderation`,
      { status, reason, ...(reportId ? { reportId } : {}) }, newKey()),
    drawnVehicles: (params) => call('GET', `/admin/drawn-vehicles${q(params)}`),
    farmLots: (params) => call('GET', `/admin/farm-lots${q(params)}`),
    transferFarmLot: (id, targetNickname, reason) => call('POST', `/admin/farm-lots/${id}/transfer`, { targetNickname, reason }),
    drawnVehicleRecipients: () => call('GET', '/admin/drawn-vehicles/recipients'),
    copyDrawnVehicle: (id, targetPlayerId, key = newKey()) => callOnce('POST', `/admin/drawn-vehicles/${id}/copy`, { targetPlayerId }, key),
    homeSites: (params) => call('GET', `/admin/home-sites${q(params)}`),
    removeHomeSite: (id, reason, message, banHours) => call('POST', `/admin/home-sites/${id}/remove`, { reason, message: message || null, banHours: banHours || 0 }),
    liftHomeBan: (playerId, reason) => call('POST', `/admin/home-sites/bans/${playerId}/lift`, { reason }),
    hideDrawn: (id, reason, message) => call('POST', `/admin/drawn-vehicles/${id}/hide`, { reason, message: message || null }),
    unhideDrawn: (id, reason) => call('POST', `/admin/drawn-vehicles/${id}/unhide`, { reason }),
    setPlayerTitle: (id, body) => call('PUT', `/admin/players/${id}/title`, body),
    removePlayerTitle: (id, reason) => call('DELETE', `/admin/players/${id}/title`, { reason }),
    renamePlayer: (id, body) => call('PATCH', `/admin/players/${id}/nickname`, body),
    restartMainStory: (id, chapter, reason, key) => callOnce('POST', `/admin/players/${id}/main-story/restart`, { chapter, reason }, key),
    setMainStoryActive: (id, active, reason) => call('PUT', `/admin/players/${id}/main-story/status`, { active, reason }),
    mainStoryFunnel: (days, segment) => call('GET', `/admin/main-story/funnel${q({ days, segment })}`),
    inspectMainStory: (id) => call('GET', `/admin/players/${id}/main-story/inspect`),
    moveMainStory: (id, target, reason) => call('POST', `/admin/players/${id}/main-story/move`, { ...target, reason }),
    mainStoryFlags: () => call('GET', '/admin/main-story/flags'),
    // 스토리 검토 모드 (관리자 · 베타 테스터 계정만 켬 · 사유 1~500자 · 감사 로그)
    storyReviewMode: (id) => call('GET', `/admin/players/${id}/main-story/review-mode`),
    setStoryReviewMode: (id, enabled, reason) => call('PUT', `/admin/players/${id}/main-story/review-mode`, { enabled, reason }),
    economyIncome: (days) => call('GET', `/admin/economy/income${q({ days })}`),
    // 경제 지표 (13번 8장): 일 스냅샷 표만 읽음 · 확인함 · 다시 계산은 사유 + 감사 로그
    economyFlows: (days, source) => call('GET', `/admin/economy/flows${q({ days, source })}`),
    economyDistribution: () => call('GET', '/admin/economy/distribution'),
    economyPurchaseTimes: () => call('GET', '/admin/economy/purchase-times'),
    economyAnomalies: ({ days, rule, status, limit } = {}) => call('GET', `/admin/economy/anomalies${q({ days, rule, status, limit })}`),
    ackEconomyAnomaly: (id, reason) => call('POST', `/admin/economy/anomalies/${encodeURIComponent(id)}/ack`, { reason }),
    economyLedgerCheck: (limit) => call('GET', `/admin/economy/ledger-check${q({ limit })}`),
    rebuildEconomySnapshot: (day, reason) => call('POST', '/admin/economy/snapshots/rebuild', day ? { day, reason } : { reason }),

    seasons: () => call('GET', '/admin/race-seasons'),
    createSeason: (body, key) => callOnce('POST', '/admin/race-seasons', body, key),
    activateSeason: (id, reason) => call('POST', `/admin/race-seasons/${id}/activate`, { reason }),
    endSeason: (id, reason) => call('POST', `/admin/race-seasons/${id}/end`, { reason }),
    cancelAnnouncement: (id, reason) => call('POST', `/admin/announcements/${id}/cancel`, { reason }),
    endMaintenance: (id, reason) => call('POST', `/admin/maintenance/${id}/end`, { reason }),
    extendMaintenance: (id, endsAt, reason) => call('POST', `/admin/maintenance/${id}/extend`, { endsAt, reason }),

    // 기능 스위치 (9번 2-d): 바꾸기는 확인 창 키 하나 + 화면이 본 version (다른 관리자가 먼저 바꿨으면 409 VERSION_CONFLICT)
    featureSwitches: () => call('GET', '/admin/feature-switches'),
    setFeatureSwitch: (code, body, key) => callOnce('PUT', `/admin/feature-switches/${encodeURIComponent(code)}`, body, key),
    resetFeatureSwitch: (code, reason) => call('DELETE', `/admin/feature-switches/${encodeURIComponent(code)}`, { reason }),
  };
}

/** 기능 스위치 만료 최대 (기본안 D8) */
export const SWITCH_MAX_DAYS = 7;

/**
 * 스위치 바꾸기 본문. 서버와 같은 규칙을 먼저 본다 (서버가 다시 검사한다).
 * @returns {{ body } | { error }}
 */
export function featureSwitchBody(sw, { enabled, expiresAt, message, reason }, now = Date.now()) {
  const why = adminReason(reason) ?? `${sw?.code ?? '기능'} 스위치 ${enabled === true ? '켜기' : '끄기'}`; // 메모 선택 (작업지시 6번)
  let expires = null;
  if (expiresAt) {
    const at = Date.parse(expiresAt);
    if (!Number.isFinite(at) || at <= now || at > now + SWITCH_MAX_DAYS * 86_400_000) {
      return { error: `만료 시각은 지금 뒤 ${SWITCH_MAX_DAYS}일 이내로 골라 주세요 (비우면 무기한).` };
    }
    expires = new Date(at).toISOString();
  }
  const text = (message || '').trim();
  if (text.length > 200) return { error: '안내 문구는 200자까지예요.' };
  return { body: { enabled: enabled === true, expiresAt: expires, message: text || null, reason: why, expectedVersion: sw?.version ?? 0 } };
}

/** 점검 기록 상태 칸: 끝난 이유 · 끝낸 사람 */
export function maintenanceEndText(m) {
  if (!m?.endedAt) return m?.active ? '진행 중' : '예약';
  if (m.endReason === 'EXPIRED') return '예상 종료에 자동으로 끝남';
  return `끝냄${m.endedByName ? ` (${m.endedByName})` : ''}`;
}
