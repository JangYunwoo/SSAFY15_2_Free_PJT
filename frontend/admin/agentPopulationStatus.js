// 에이전트 수 채우기 상태 글자 (2026-11-07): 서버 /admin/agents/population-status · population-fill 결과를 사람이 읽는 문장으로

const FAILURE_LABEL = {
  NICKNAME_RETRY_EXHAUSTED: '닉네임 겹침 (다시 시도 다 씀)',
  DRAFT_EXHAUSTED: '카드 초안 못 만듦',
  VALIDATION: '카드 검사 거절',
  DB_ERROR: 'DB 오류',
  SERVER_ERROR: '서버 오류',
};

export const failureLabel = (code) => FAILURE_LABEL[code] || code || '';

const clock = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/** 상태 줄 세 칸: 요약 · 최근 24시간 · 마지막 실패 (없으면 null) */
export function populationStatusText(status) {
  if (!status || status.error) {
    return { summary: `채우기 상태를 못 불러왔어요${status?.error ? `: ${status.error}` : ''}`, recent: '', lastFailure: null, failedRecently: false };
  }
  const r = status.recent || {};
  const failed = Number(r.failed || 0);
  const summary = `목표 ${status.target ?? 0}명 · 카드 ${status.cards ?? 0}장 · 지금 접속 ${status.online ?? 0}명`;
  const recent = `최근 ${r.windowHours ?? 24}시간: 만듦 ${r.created ?? 0} · 실패 ${failed}${r.retried ? ` · 닉네임 다시 뽑기 ${r.retried}` : ''}${status.lastRun ? ` · 마지막 실행 ${clock(status.lastRun.at)}` : ' · 아직 실행 기록 없음'}`;
  const lf = status.lastFailure;
  const lastFailure = lf ? `마지막 실패 ${clock(lf.at)} — ${failureLabel(lf.code)}${lf.reason ? `: ${lf.reason}` : ''}` : null;
  return { summary, recent, lastFailure, failedRecently: failed > 0 };
}

/** [지금 채우기] 결과 한 줄 */
export function fillResultText(r) {
  if (!r) return '';
  const made = Number(r.created || 0);
  const failed = Number(r.failed || 0);
  if (!made && !failed) return '더 만들 필요가 없어요.';
  const parts = [];
  if (made) parts.push(`새 에이전트 ${made}명: ${(r.nicknames || []).join(', ')}`);
  if (failed) {
    const kinds = Object.entries(r.failures || {}).map(([k, v]) => `${failureLabel(k)} ${v}`).join(' · ');
    parts.push(`실패 ${failed}명${kinds ? ` (${kinds})` : ''}${r.lastFailure?.reason ? ` — ${r.lastFailure.reason}` : ''}`);
  }
  return parts.join(' / ');
}
