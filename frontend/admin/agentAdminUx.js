// ============================================================
//  에이전트 운영 화면 도우미 (2026-11-07 터미널 2) — 화면 없이 도는 순수 함수 (tests/agentAdminUx.test.js)
//  목록 서버 페이지네이션 질의 · 운영자 설정 기억 · 6칸 요약 · 계정 유형 배지 · 대화 빈도 단계 · 출퇴근 전달 상태 · 생성 버튼
// ============================================================

/** 계정 유형 (서버 accounts.account_type). 화면은 닉네임 모양으로 추정하지 않고 이 값만 쓴다 */
export const ACCOUNT_TYPES = Object.freeze({
  REAL_USER: { label: '실제 유저', badge: '' },
  AI_AGENT: { label: 'AI 에이전트', badge: 'AI' },
  GUEST_BOT: { label: '시험 봇', badge: '봇' },
  ADMIN: { label: '관리자', badge: '관리자' },
  TEST_ACCOUNT: { label: '시험 계정', badge: '시험' },
});

/** 유저 목록 탭: 기본은 실제 유저만. 시험 탭은 봇 + 시험 계정 */
export const ACCOUNT_TABS = Object.freeze([
  { type: 'REAL_USER', label: '실제 유저' },
  { type: 'AI_AGENT', label: 'AI 에이전트' },
  { type: 'ADMIN', label: '관리자' },
  { type: 'TEST', label: '시험 · 봇' },
]);

export function accountTypeLabel(type) {
  return ACCOUNT_TYPES[type]?.label ?? '알 수 없음';
}

/** 행 배지: 실제 유저는 배지 없음, 모르는 값은 "유형 없음" (추정하지 않는다) */
export function accountBadge(type) {
  if (!type) return '유형 없음';
  return ACCOUNT_TYPES[type]?.badge ?? '유형 없음';
}

/** 탭 숫자: 서버 summary.byType 에서. 시험 탭은 봇 + 시험 계정 (삭제는 빼고, 한 계정은 한 탭에만) */
export function accountTabCount(summary, type) {
  const by = summary?.byType ?? {};
  const active = (t) => Number(by[t]?.active ?? 0);
  if (type === 'TEST') return Number(by.GUEST_BOT?.total ?? 0) - Number(by.GUEST_BOT?.deleted ?? 0) + Number(by.TEST_ACCOUNT?.total ?? 0) - Number(by.TEST_ACCOUNT?.deleted ?? 0);
  return active(type);
}

// ---------- 목록 ----------

export const LIST_DEFAULTS = Object.freeze({ page: 1, size: 20, q: '', status: 'all', place: '', goal: '', problem: 'all', sort: 'name' });
export const PAGE_SIZES = [10, 20, 50, 100];
export const LIST_SORTS = [['problems', '문제 심각한 순'], ['name', '이름순'], ['progress', '진행률 높은 순'], ['recent', '최근 활동순']];
export const LIST_STATUS = [['all', '전체'], ['active', '활동 중'], ['online', '접속 중'], ['duty', '출근 중'], ['offduty', '퇴근'], ['offline', '접속 안 함'], ['disabled', '꺼짐']];
export const LIST_PROBLEMS = [['all', '문제 전체'], ['any', '문제 있음'], ['high', '바로 봐야 함'], ['none', '문제 없음']];
const PREFS_KEY = 'admin.agentList.v1';

/** 서버 질의: 기본값과 같은 칸은 뺀다 */
export function boardQuery(state = {}) {
  const s = { ...LIST_DEFAULTS, ...state };
  const params = new URLSearchParams();
  for (const k of Object.keys(LIST_DEFAULTS)) {
    const v = s[k];
    if (v === '' || v == null) continue;
    if (k !== 'page' && k !== 'size' && v === LIST_DEFAULTS[k]) continue;
    params.set(k, String(v));
  }
  return params.toString();
}

/** 운영자 설정(페이지 크기 · 정렬)만 브라우저에 기억한다. 저장소가 막혀도 기본값으로 동작 */
export function readListPrefs(storage) {
  try {
    const raw = storage?.getItem(PREFS_KEY);
    const p = raw ? JSON.parse(raw) : {};
    return {
      size: PAGE_SIZES.includes(p.size) ? p.size : LIST_DEFAULTS.size,
      sort: LIST_SORTS.some(([k]) => k === p.sort) ? p.sort : LIST_DEFAULTS.sort,
    };
  } catch {
    return { size: LIST_DEFAULTS.size, sort: LIST_DEFAULTS.sort };
  }
}

export function saveListPrefs(storage, { size, sort }) {
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify({ size, sort }));
    return true;
  } catch {
    return false;
  }
}

/**
 * 이동 칸 (작업지시 1번 · 이동 관측): "차 → coex" · "막힘 15초 · 길이 막힘" · 서 있으면 "-".
 * 서버 row.travel(수단 이름) · destination(목적지 코드) · stuck({reason, seconds}) 을 그대로 쓴다.
 */
export function movementText(row = {}) {
  if (row.stuck) return `막힘 ${Number(row.stuck.seconds) || 0}초 · ${row.stuck.reason || '막힘'}`;
  if (!row.travel) return '-';
  return row.destination ? `${row.travel} → ${row.destination}` : row.travel;
}

/** 전체 현황 숫자 칸: "이동 12 · 막힘 2" (요약이 아직 없으면 …) */
export function movementSummaryText(m) {
  if (!m) return '…';
  return `이동 ${m.moving ?? 0} · 막힘 ${m.stuckCount ?? 0}`;
}

/** AI 운영 숫자: 성공률 · 지연 · 실행/대기 · 막힘 · 재시도 복구를 빈 응답에도 안전하게 표시한다. */
export function aiUsageSummary(data = {}) {
  const s = data.summary || {}, g = data.gate || {};
  const percent = (value) => `${Math.round((Number(value) || 0) * 100)}%`;
  return {
    mode: g.mode || 'UNKNOWN',
    successRate: percent(s.successRate),
    failureRate: percent(s.failureRate),
    latency: `${Number(s.avgLatencyMs) || 0}ms / ${Number(s.p95LatencyMs) || 0}ms`,
    queue: `${Number(g.active) || 0}/${Number(g.maxConcurrent) || 0} 실행 · ${Number(g.waiting) || 0} 대기`,
    stuck: `${Number(s.stuckAgents) || 0}명 · 장기 ${Number(s.stuckLong) || 0}명`,
    retry: `${Number(g.recoveredByRetry) || 0}건 복구 · 규칙 전환 ${Number(g.fallbacks) || 0}건`,
  };
}

/**
 * 목록 칸 (작업지시 6번 순서: 닉네임 | 유형 | 현재 행동 | 현재 위치 | 진행도 | 대기 이유 | 최근 실패 | 다음 행동 | 접속 상태)
 * 현재 위치: 장소 + (움직이면) 수단 → 목적지 · 대기 이유: 막힘이 먼저, 그다음 기다림 · 최근 실패: 24시간 안 마지막 실패
 */
export function locationText(row = {}, placeLabel = (p) => p) {
  const here = !row.place || row.place === '-' ? '-' : placeLabel(row.place);
  const move = movementText({ travel: row.travel, destination: row.destination });
  return move === '-' ? here : `${here} · ${move}`;
}

export function waitText(row = {}) {
  if (row.stuck) return `막힘 ${Number(row.stuck.seconds) || 0}초 · ${row.stuck.reason || '막힘'}`;
  return row.waiting || '-';
}

export function lastFailureText(row = {}) {
  const f = row.lastFailure;
  if (!f) return '-';
  return `${f.activity || '?'} · ${f.failure || '?'}`;
}

export function progressCell(row = {}) {
  const g = goalText(row), p = progressText(row);
  if (g === '-') return p;
  return p === '-' ? g : `${g} ${p}`;
}

/** 칸 2: 접속 · 출근 한 줄 */
export function presenceText(row = {}) {
  const status = row.status || '접속 안 함';
  if (status === '꺼짐') return '꺼짐';
  return `${status} · ${row.onDuty ? '출근' : '퇴근'}`;
}

/** 칸 4 · 5: 현재 목표 · 진행률 (서버 goalSummary 가 없으면 장기 목표) */
export function goalText(row = {}) {
  const g = row.goalSummary || row.nextGoal || row.longGoal;
  if (!g) return '-';
  return String(g).replace(/\s\d{1,3}%$/, '');
}

export function progressText(row = {}) {
  const p = Number(row.goalProgress);
  return Number.isFinite(p) ? `${Math.round(Math.max(0, Math.min(1, p)) * 100)}%` : '-';
}

/** 칸 6: 경고 여러 개 → "문제 3개" 하나 + 심각도 */
export function problemText(row = {}) {
  const n = Number(row.problems ?? (row.warnings || []).length) || 0;
  if (n === 0) return { text: '-', severity: 'none' };
  return { text: `문제 ${n}개`, severity: row.severity === 'high' ? 'high' : 'medium' };
}

/** 쪽 번호 버튼 (현재 쪽 앞뒤 2쪽 + 처음 · 끝) */
export function pageButtons(page, totalPages) {
  const last = Math.max(1, totalPages || 1);
  const set = new Set([1, last]);
  for (let p = page - 2; p <= page + 2; p++) if (p >= 1 && p <= last) set.add(p);
  return [...set].sort((a, b) => a - b);
}

/** 느린 응답 · 오류 · 빈 목록 화면 상태 */
export function listState({ loading, error, data, slow }) {
  if (error) return { kind: 'error', text: `목록을 못 불러왔어요: ${error}`, retry: true };
  if (loading && !data) return { kind: 'loading', text: slow ? '응답이 느려요. 조금만 더 기다리거나 다시 시도해 주세요.' : '불러오는 중…', retry: !!slow };
  if (data && (data.agents || []).length === 0) {
    return { kind: 'empty', text: Number(data.allAgents) > 0 ? '조건에 맞는 에이전트가 없어요. 필터를 줄여 보세요.' : '아직 에이전트가 없어요. 위에서 새로 만들어 보세요.', retry: false };
  }
  return { kind: 'ok', text: '', retry: false };
}

// ---------- 생성 ----------

/** 생성 화면 맨 위 버튼 (이유를 먼저 묻지 않는다) */
export const CREATE_ACTIONS = Object.freeze([
  { mode: 'life', label: '생활형 랜덤 생성' },
  { mode: 'game', label: '게임형 랜덤 생성' },
  { mode: 'ai', label: 'AI로 생성' },
  { mode: 'blank', label: '새 초안 만들기' },
]);

/** 대화 빈도: 내부 숫자(0~100) 대신 다섯 단계. 도움말에만 예상 시간당 범위 */
export const TALK_LEVELS = Object.freeze([
  { label: '매우 적음', value: 10, max: 19, perHour: '0~1번' },
  { label: '적음', value: 30, max: 39, perHour: '1~2번' },
  { label: '보통', value: 50, max: 59, perHour: '2~4번' },
  { label: '많음', value: 70, max: 79, perHour: '4~6번' },
  { label: '매우 많음', value: 90, max: 100, perHour: '6~10번' },
]);

export function talkLevel(value) {
  const v = Math.max(0, Math.min(100, Number(value) || 0));
  return TALK_LEVELS.find((l) => v <= l.max) ?? TALK_LEVELS[TALK_LEVELS.length - 1];
}

/** 성향 0~100 → 다섯 단계 이름 (화면에는 숫자 대신) */
export function levelWord(value) {
  return talkLevel(value).label;
}

/** 행동 프로필 다시 만들기 결과: 바뀐 칸 전 · 후 한 줄씩. 바뀐 게 없으면 성공으로 보이지 않게 null */
export function profileChangeLines(changes) {
  if (!Array.isArray(changes) || changes.length === 0) return null;
  const show = (v) => (Array.isArray(v) ? v.join(' · ') : v == null ? '없음' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  return changes.map((c) => `${c.label || c.field}: ${show(c.before)} → ${show(c.after)}`);
}

/** 검증 단계 → 한 줄 (통과 ✓ · 문제 ✕ · 승인 대기 …) */
export function validationLine(steps) {
  if (!Array.isArray(steps) || steps.length === 0) return '';
  return steps.map((s) => `${s.ok === true ? '✓' : s.ok === false ? '✕' : '…'} ${s.label}${s.ok === false && s.problems?.length ? ` (${s.problems.join(', ')})` : ''}`).join(' · ');
}

// ---------- 출퇴근 ----------

export const WORKFORCE_MODES = Object.freeze({ auto: '자동 교대', all_in: '모두 출근', all_out: '모두 퇴근', fixed: '관리자 고정' });

/**
 * 출퇴근 상태 줄. 저장만 되고 실행기가 아직 읽지 않았으면 "반영 중", 2분 넘게 못 읽은 에이전트가 있으면 "전달 실패" —
 * 성공(반영됨)은 delivery.confirmed 일 때만.
 */
export function workforceStatus(w) {
  if (!w) return null;
  const d = w.delivery || {};
  const mode = WORKFORCE_MODES[w.mode] || w.mode;
  const applied = w.mode === 'fixed' ? `매일 ${w.fixedOn} 출근 · ${w.fixedOff} 퇴근` : mode;
  let delivery;
  if (d.confirmed) delivery = { kind: 'ok', text: `실행기 반영됨 (${d.acked ?? 0}/${d.targets ?? 0}명)` };
  else if (Number(d.failed) > 0) delivery = { kind: 'error', text: `전달 실패 ${d.failed}명${(d.notReached || []).length ? ` (${d.notReached.slice(0, 3).join(', ')}${d.notReached.length > 3 ? ' …' : ''})` : ''}` };
  else delivery = { kind: 'waiting', text: `반영 중 ${d.acked ?? 0}/${d.targets ?? 0}명 (실행기가 15초마다 확인)` };
  return {
    mode, applied, delivery,
    counts: `출근 ${w.onDutyNow ?? 0}명 / 전체 ${w.agents ?? 0}명${w.disabled ? ` · 꺼짐 ${w.disabled}명` : ''}`,
    next: w.nextSwitchAt ? `다음 전환 ${new Date(w.nextSwitchAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : null,
    canToast: !!d.confirmed,
  };
}

/** "09:00" 형식 확인 (서버도 다시 검사) */
export function validClock(text) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(String(text || ''));
}
