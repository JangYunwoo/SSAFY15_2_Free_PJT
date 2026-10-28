// ============================================================
//  관리자 콘솔이 부르는 API 묶음 + 화면 없는 도움 함수 (node --test 로 확인)
//  docs/designs/server-scale-and-admin.md F-4 · F-5 · F-6 · F-7
//  call 은 src/api/v1.js 의 call(method, path, body, key) — 테스트에서는 가짜를 넣는다
// ============================================================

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
  if (!Number.isInteger(amount) || amount <= 0) return { error: '1벨 이상 정수로 넣어 주세요.' };
  if (!reason) return { error: '사유(기록용)를 써 주세요.' };
  const body = { title, mailBody: (form.mailBody || '').trim(), amount, target, reason };
  if (target === 'ACTIVE_SINCE') {
    const days = Number(form.days);
    if (!Number.isInteger(days) || days < 1 || days > 90) return { error: '최근 며칠(1~90)을 넣어 주세요.' };
    body.days = days;
  }
  return { body };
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
export function adminApi(call, newKey = () => `k-${Date.now()}-${Math.random().toString(36).slice(2)}`) {
  return {
    check: () => call('GET', '/admin/audit?limit=1'),
    dashboard: () => call('GET', '/admin/dashboard'),
    daily: (from, to) => call('GET', `/admin/metrics/daily${q({ from, to })}`),
    rebuildDaily: (from, to, reason) => call('POST', '/admin/metrics/daily/rebuild', { from, to: to || null, reason }, null, 60000),

    campaigns: () => call('GET', '/admin/reward-campaigns'),
    createCampaign: (body) => call('POST', '/admin/reward-campaigns', body),
    previewCampaign: (id) => call('POST', `/admin/reward-campaigns/${id}/preview`),
    // 지급은 한 사람씩이라 오래 걸릴 수 있다 (2분)
    runCampaign: (id, expectedCount) => call('POST', `/admin/reward-campaigns/${id}/run`, { expectedCount: expectedCount ?? null }, null, 120000),
    cancelCampaign: (id, reason) => call('POST', `/admin/reward-campaigns/${id}/cancel`, { reason }),

    queries: () => call('GET', '/admin/queries'),
    runQuery: (id, params) => call('GET', `/admin/queries/${encodeURIComponent(id)}${q(params)}`),
    sql: (text) => call('POST', '/admin/sql-console', { sql: text }, null, 15000),

    designQueue: () => call('GET', '/admin/design-versions?size=50'),
    contentReports: () => call('GET', '/admin/content-reports?size=50'),
    moderate: (versionId, status, reason, reportId) => call('POST', `/admin/design-versions/${versionId}/moderation`,
      { status, reason, ...(reportId ? { reportId } : {}) }, newKey()),
    drawnVehicles: (params) => call('GET', `/admin/drawn-vehicles${q(params)}`),
    homeSites: (params) => call('GET', `/admin/home-sites${q(params)}`),
    removeHomeSite: (id, reason, message, banHours) => call('POST', `/admin/home-sites/${id}/remove`, { reason, message: message || null, banHours: banHours || 0 }),
    liftHomeBan: (playerId, reason) => call('POST', `/admin/home-sites/bans/${playerId}/lift`, { reason }),
    hideDrawn: (id, reason, message) => call('POST', `/admin/drawn-vehicles/${id}/hide`, { reason, message: message || null }),
    unhideDrawn: (id, reason) => call('POST', `/admin/drawn-vehicles/${id}/unhide`, { reason }),

    seasons: () => call('GET', '/admin/race-seasons'),
    createSeason: (body) => call('POST', '/admin/race-seasons', body),
    activateSeason: (id) => call('POST', `/admin/race-seasons/${id}/activate`),
    endSeason: (id) => call('POST', `/admin/race-seasons/${id}/end`),
  };
}
