// ============================================================
//  에이전트 한 명 출퇴근 (2026-11-10) — 화면 없이 도는 순수 함수 (tests/agentDutyUx.test.js)
//  상세 [운영 명령]의 지금 출근 · 지금 퇴근 · 자동 교대 복귀.
//  상태는 세 줄로 나눠 보여 준다: 접속 여부 / 출근 여부 / 실행기 반영 여부.
//  요청 뒤 최대 15초 동안 GET /admin/agents/{id}/duty 를 다시 읽고,
//  실제로 섬에 들어오면 "출근 완료", 실행기가 읽지 않으면 "출근 요청됨 · 실행기 미응답".
// ============================================================

/** 요청 뒤 자동 갱신: 2초마다, 최대 15초 */
export const DUTY_POLL_MS = 2_000;
export const DUTY_WATCH_MS = 15_000;

/** 버튼 세 개. onDuty 는 POST /admin/agents/duty 에 그대로 보낸다 (null = 자동 교대 복귀) */
export const DUTY_ACTIONS = Object.freeze([
  { key: 'in', onDuty: true, label: '지금 출근' },
  { key: 'out', onDuty: false, label: '지금 퇴근' },
  { key: 'auto', onDuty: null, label: '자동 교대 복귀' },
]);

const SOURCE_TEXT = {
  individual: '이 에이전트만 고정',
  all_in: '모두 출근 (전체 설정)',
  all_out: '모두 퇴근 (전체 설정)',
  fixed: '관리자 고정 시간 (전체 설정)',
  auto: '자동 교대',
};

export function dutyActionLabel(onDuty) {
  return onDuty == null ? '자동 교대 복귀' : onDuty ? '출근' : '퇴근';
}

/** 서버 상태 → 세 줄. 상태가 아직 없으면 null */
export function dutyLines(s) {
  if (!s) return null;
  const presence = s.online ? { ok: true, text: '접속 중 (섬에 있음)' } : { ok: false, text: '접속 안 함' };
  const source = SOURCE_TEXT[s.mode] || s.mode || '자동 교대';
  const duty = s.enabled === false
    ? { ok: false, text: '퇴근 · 관리자가 끔' }
    : { ok: !!s.onDuty, text: `${s.onDuty ? '출근' : '퇴근'} · ${source}` };
  const r = s.runner || {};
  let runner;
  if (r.state === 'applied') runner = { kind: 'ok', text: '실행기 반영됨' };
  else if (r.state === 'waiting') runner = { kind: 'waiting', text: '실행기 반영 대기 (15초마다 확인)' };
  else if (r.state === 'stale') runner = { kind: 'error', text: '실행기 미응답 (2분 넘게 확인 없음)' };
  else runner = { kind: 'error', text: '실행기 응답 기록 없음' };
  return { presence, duty, runner };
}

/** 목록 이름 옆 짧은 표시 */
export function dutyChip(row = {}) {
  if (row.status === '꺼짐') return { text: '꺼짐', on: false };
  return row.onDuty ? { text: '출근', on: true } : { text: '퇴근', on: false };
}

/**
 * 에이전트 목록(이름만) 한 줄: 출근/퇴근 표시와 그 한 명만 바꾸는 버튼.
 * onDutyIds = GET /admin/agents/workforce 의 onDutyIds (Set). 아직 입장 전 · 꺼짐이면 표시 없음 (목록이 이미 따로 보여 준다).
 */
export function nameDuty(a = {}, onDutyIds = null) {
  if (!a.playerId || a.enabled === false) return null;
  if (!onDutyIds) return { text: '…', on: false, canToggle: false };
  const on = onDutyIds.has(a.playerId);
  return { text: on ? '출근' : '퇴근', on, canToggle: true, action: on ? '퇴근' : '출근', want: !on };
}

/** 퇴근 상태에서 행동 명령을 내리면 서버가 먼저 출근시킨다 (command-mode 의 clockedIn) */
export function offDutyCommandHint(row = {}) {
  if (row.status === '꺼짐' || row.onDuty) return '';
  return '지금 퇴근 상태예요. 행동 명령(한 번 실행 · 추천 조치)을 내리면 자동으로 출근한 뒤 실행합니다.';
}

/**
 * 요청 결과 표시.
 * want: true(지금 출근) · false(지금 퇴근) · null(자동 교대 복귀). elapsedMs: 요청 성공 뒤 지난 시간.
 * 돌려주는 값: { kind: ok|waiting|error, text, done } — done 이면 더 갱신하지 않는다.
 */
export function dutyRequestState(status, want, elapsedMs) {
  const label = dutyActionLabel(want);
  const timeout = elapsedMs >= DUTY_WATCH_MS;
  if (!status) return timeout
    ? { kind: 'error', text: `${label} 요청됨 · 상태를 못 읽음`, done: true }
    : { kind: 'waiting', text: `${label} 요청 중…`, done: false };
  const applied = status.runner?.state === 'applied';
  if (want === true) {
    if (status.onDuty && status.online && applied) return { kind: 'ok', text: '출근 완료', done: true };
    if (!status.onDuty) return { kind: 'error', text: `출근 요청이 적용되지 않음 (${status.reason || '서버 판단 퇴근'})`, done: true };
    if (applied) return timeout
      ? { kind: 'waiting', text: '출근 반영됨 · 아직 섬에 접속 안 함', done: true }
      : { kind: 'waiting', text: '출근 반영됨 · 섬에 들어오는 중…', done: false };
    return timeout
      ? { kind: 'error', text: '출근 요청됨 · 실행기 미응답', done: true }
      : { kind: 'waiting', text: '출근 요청됨 · 실행기 확인 중…', done: false };
  }
  if (want === false) {
    if (!status.onDuty && !status.online && applied) return { kind: 'ok', text: '퇴근 완료', done: true };
    if (status.onDuty) return { kind: 'error', text: `퇴근 요청이 적용되지 않음 (${status.reason || '서버 판단 출근'})`, done: true };
    if (applied) return timeout
      ? { kind: 'waiting', text: '퇴근 반영됨 · 하던 행동을 마치면 나갑니다', done: true }
      : { kind: 'waiting', text: '퇴근 반영됨 · 하던 행동을 마치는 중…', done: false };
    return timeout
      ? { kind: 'error', text: '퇴근 요청됨 · 실행기 미응답', done: true }
      : { kind: 'waiting', text: '퇴근 요청됨 · 실행기 확인 중…', done: false };
  }
  const now = status.onDuty ? '출근' : '퇴근';
  if (applied) return { kind: 'ok', text: `자동 교대 복귀 완료 · 지금 ${now}`, done: true };
  return timeout
    ? { kind: 'error', text: '자동 교대 복귀 요청됨 · 실행기 미응답', done: true }
    : { kind: 'waiting', text: '자동 교대 복귀 요청됨 · 실행기 확인 중…', done: false };
}
