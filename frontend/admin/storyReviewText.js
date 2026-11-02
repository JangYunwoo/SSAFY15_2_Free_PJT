// 관리자 상세 창 스토리 검토 모드 문구 · 사유 검사 (StoryReviewMode.jsx)
const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR') : '-');

/** 상세 창에 보일 한 줄 상태 */
export function reviewModeSummary(state) {
  if (!state) return '';
  if (state.enabled) return `켜짐 · ${when(state.enabledAt)} · 사유: ${state.reason || '-'}`;
  if (!state.allowed) return '꺼짐 · 관리자 · 베타 테스터 계정에만 켤 수 있어요';
  return state.updatedAt ? `꺼짐 · 마지막 변경 ${when(state.updatedAt)} · 사유: ${state.reason || '-'}` : '꺼짐';
}

/** 사유 검사 (서버와 같은 1~500자) → 오류 문구 또는 null */
export function reviewReasonError(reason) {
  const text = (reason || '').trim();
  if (!text) return '기록용 사유를 입력해 주세요.';
  if (text.length > 500) return '사유는 500자 이내로 써 주세요.';
  return null;
}
