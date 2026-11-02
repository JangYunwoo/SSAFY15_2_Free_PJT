// ============================================================
//  AI 생성 관리 (8번 공통 생성 플랫폼) — API 묶음 + 화면 없는 도움 함수 (node --test 로 확인)
//  차량 · 물고기 · 사진 분석 모두 같은 표 · 같은 버튼. 종류는 프로필 코드로만 나뉜다.
//  call 은 src/api/v1.js 의 call(method, path, body, key) — 테스트에서는 가짜를 넣는다
// ============================================================

export const PROFILES = [
  ['', '전체'],
  ['VEHICLE', '차량'],
  ['PHOTO_STYLE_ANALYSIS', '사진 분석'],
  ['FISH', '물고기 (운영자)'],
  ['FURNITURE', '가구'],
  ['COSMETIC', '치장'],
];

export const STATUSES = [
  ['', '전체'],
  ['ACTIVE', '진행 중'],
  ['QUEUED', '대기'],
  ['FAILED', '실패'],
  ['TIMEOUT', '시간 초과'],
  ['CANCELLED', '취소'],
  ['SUCCEEDED', '성공'],
];

const STATUS_LABEL = {
  QUEUED: '대기',
  PREPROCESSING: '전처리',
  GENERATING: '생성 중',
  STYLING: '스타일',
  OPTIMIZING: '최적화',
  VALIDATING: '검사',
  SUCCEEDED: '성공',
  FAILED: '실패',
  TIMEOUT: '시간 초과',
  CANCELLED: '취소',
};

const CONTENT_LABEL = {
  GENERATING: '만드는 중',
  PENDING_REVIEW: '승인 대기',
  APPROVED: '승인',
  REJECTED: '반려',
  FAILED: '실패',
  SUPERSEDED: '교체됨',
  DISABLED: '꺼 둠',
};

export const statusLabel = (s) => STATUS_LABEL[s] || s || '-';
export const contentLabel = (s) => CONTENT_LABEL[s] || s || '-';

/** 빈 값은 빼고 쿼리 문자열로. 날짜(YYYY-MM-DD)는 그날 0시(KST)부터 · 다음날 0시 전까지로 바꾼다. */
export function jobQuery(filters = {}) {
  const params = new URLSearchParams();
  const put = (key, value) => { if (value != null && String(value).trim() !== '') params.set(key, String(value).trim()); };
  put('player', filters.player);
  put('profile', filters.profile);
  put('status', filters.status);
  if (filters.from) put('from', kstDayStart(filters.from));
  if (filters.to) put('to', kstDayStart(filters.to, 1));
  put('limit', filters.limit);
  const text = params.toString();
  return text ? `?${text}` : '';
}

/** 'YYYY-MM-DD' → 그날(+plusDays) 0시 KST 의 ISO 시각. 틀린 날짜면 빈 문자열. */
export function kstDayStart(day, plusDays = 0) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!match) return '';
  const utc = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + plusDays) - 9 * 3600 * 1000;
  return new Date(utc).toISOString();
}

/** 이 작업에 보여 줄 버튼 */
export function jobActions(job) {
  const terminal = ['SUCCEEDED', 'FAILED', 'TIMEOUT', 'CANCELLED'].includes(job?.status);
  return {
    retry: ['FAILED', 'TIMEOUT', 'CANCELLED'].includes(job?.status),
    cancel: !terminal && !job?.cancelRequested,
    disable: Boolean(job?.assetId) && !job?.assetDisabled,
    enable: Boolean(job?.assetId) && Boolean(job?.assetDisabled),
  };
}

/** 실패 이유 한 줄 */
export function failureText(job) {
  if (!job?.errorCode && !job?.errorMessage) return '';
  return [job.errorCode, job.errorMessage].filter(Boolean).join(' — ');
}

/** 초 → '1분 05초' */
export function seconds(value) {
  if (value == null || Number.isNaN(Number(value))) return '-';
  const total = Math.round(Number(value));
  if (total < 60) return `${total}초`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}분 ${String(s).padStart(2, '0')}초`;
}

const pct = (v) => (v == null ? '-' : `${Math.round(v * 1000) / 10}%`);
const pair = (avg, p95) => (avg == null && p95 == null ? '-' : `${seconds(avg)} · ${seconds(p95)}`);

/** 지표 응답 → 표 한 줄씩 (작업이 하나도 없던 꺼진 프로필은 뺀다) */
export function metricRows(metrics) {
  const label = Object.fromEntries(PROFILES);
  return (metrics?.profiles || [])
    .filter((p) => (p.total || 0) > 0 || (p.queued || 0) > 0 || (p.running || 0) > 0 || ['VEHICLE', 'PHOTO_STYLE_ANALYSIS', 'FISH'].includes(p.profile))
    .map((p) => ({
      profile: p.profile,
      label: label[p.profile] || p.name || p.profile,
      total: p.total || 0,
      succeeded: p.succeeded || 0,
      failureRate: pct(p.failureRate),
      retryRate: pct(p.retryRate),
      // AI 모양이 검사에서 떨어져 기본 차 모양에 색만 입혀 대신 준 비율 (성공으로 세지만 진짜 AI 모양은 아님)
      fallbackRate: p.fallbackRate == null ? '-' : `${pct(p.fallbackRate)} (${p.fallbackUsed || 0}건)`,
      total_: pair(p.avgTotalSeconds, p.p95TotalSeconds),
      run: pair(p.avgRunSeconds, p.p95RunSeconds),
      queue: `${p.queued || 0} · ${p.running || 0}${p.oldestQueuedSeconds != null ? ` (최장 ${seconds(p.oldestQueuedSeconds)})` : ''}`,
    }));
}

export function generationAdminApi(call) {
  return {
    jobs: (filters) => call('GET', `/admin/generation/jobs${jobQuery(filters)}`),
    job: (id) => call('GET', `/admin/generation/jobs/${id}`),
    retry: (id, reason) => call('POST', `/admin/generation/jobs/${id}/retry`, { reason }),
    cancel: (id, reason) => call('POST', `/admin/generation/jobs/${id}/cancel`, { reason }),
    disableAsset: (assetId, reason) => call('POST', `/admin/generation/assets/${assetId}/disable`, { reason }),
    enableAsset: (assetId, reason) => call('POST', `/admin/generation/assets/${assetId}/enable`, { reason }),
    contentAssets: (profile, status) => call('GET', `/admin/generation/content-assets${jobQuery({ profile, status })}`),
    contentAsset: (id) => call('GET', `/admin/generation/content-assets/${id}`),
    approve: (id, reason) => call('POST', `/admin/generation/content-assets/${id}/approve`, { reason }),
    reject: (id, reason) => call('POST', `/admin/generation/content-assets/${id}/reject`, { reason }),
    disableContent: (id, reason) => call('POST', `/admin/generation/content-assets/${id}/disable`, { reason }),
    enableContent: (id, reason) => call('POST', `/admin/generation/content-assets/${id}/enable`, { reason }),
    metrics: (hours) => call('GET', `/admin/generation/metrics${hours ? `?hours=${hours}` : ''}`),
  };
}
