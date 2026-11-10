// ============================================================
//  에이전트 목록 + 상세 (2026-11-10 관리자 재설계 ②) — 화면 없이 도는 순수 함수 (tests/agentWorkspace.test.js)
//  목록: 이름 · 상태(출근 · 퇴근 · 입장 전 · 꺼짐) · 진짜 문제. 여러 명 고르기(Shift 범위). 상세의 명령 입력칸 해석.
// ============================================================

export const AGENT_FILTERS = Object.freeze([
  ['all', '전체'], ['on', '출근'], ['off', '퇴근'], ['new', '입장 전'], ['problem', '문제 있음'], ['disabled', '꺼짐'],
]);
export const STATE_LABEL = Object.freeze({ on: '출근', off: '퇴근', new: '입장 전', disabled: '꺼짐' });

/** 한 명의 상태: 입장 전(게임 계정 없음) · 꺼짐 · 출근 · 퇴근 */
export function agentState(a = {}, onDutyIds = null) {
  if (!a.playerId) return 'new';
  if (a.enabled === false) return 'disabled';
  return onDutyIds?.has(a.playerId) ? 'on' : 'off';
}

/** 퇴근 중인 사람의 "활동 없음"은 문제가 아니다 (거짓 경보 빼기) */
export function realProblems(labels = [], state = 'off') {
  return (labels || []).filter((l) => !(state !== 'on' && /활동 없음/.test(l)));
}

/** 이름 목록 + 출근 ID + 문제 지도(playerId → 라벨들) → 화면 줄 */
export function decorateAgents(list = [], onDutyIds = null, problemMap = new Map()) {
  return (list || []).map((a) => {
    const state = agentState(a, onDutyIds);
    return { ...a, state, problems: realProblems(problemMap.get(a.playerId) || [], state) };
  });
}

export function countAgents(rows = []) {
  const c = { all: rows.length, on: 0, off: 0, new: 0, problem: 0, disabled: 0 };
  for (const r of rows) { c[r.state] += 1; if (r.problems.length) c.problem += 1; }
  return c;
}

export function filterAgents(rows = [], filter = 'all', q = '') {
  const needle = String(q || '').trim().toLowerCase();
  return rows.filter((r) => (filter === 'all' || (filter === 'problem' ? r.problems.length > 0 : r.state === filter))
    && (!needle || r.nickname.toLowerCase().includes(needle) || String(r.loginId || '').toLowerCase().includes(needle)));
}

/** 체크칸: 그냥 누르면 한 명 토글, Shift 를 누르면 마지막으로 누른 사람부터 여기까지 모두 고르기 */
export function toggleSelection(selected, ids, id, anchor = null, range = false) {
  const next = new Set(selected);
  if (range && anchor != null && ids.includes(anchor) && ids.includes(id)) {
    const [a, b] = [ids.indexOf(anchor), ids.indexOf(id)].sort((x, y) => x - y);
    for (const x of ids.slice(a, b + 1)) next.add(x);
    return next;
  }
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

/** 삭제 확인 창에 보일 이름 (10명까지 + 외 N명) */
export function namesPreview(names = [], max = 10) {
  return names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} 외 ${names.length - max}명`;
}

/** 근무 상태(GET /admin/agents/{id}/duty) → 근무 버튼 셋 중 어느 것 (auto · in · out) */
export function dutyChoice(status) {
  if (!status || status.mode !== 'individual') return 'auto';
  return status.onDuty ? 'in' : 'out';
}
export const DUTY_CHOICES = Object.freeze([['auto', '자동 교대', null], ['in', '출근 고정', true], ['out', '퇴근 고정', false]]);

const STAT_WORDS = { 생활: 'life', 스토리: 'story', 게임: 'minigame', 사교: 'social', 탐험: 'explore', life: 'life', story: 'story', minigame: 'minigame', social: 'social', explore: 'explore' };

/** 명령 입력칸에서 고를 수 있는 명령 (자동 완성 목록) */
export const COMMAND_HELP = Object.freeze([
  ['이름 <새 이름>', '닉네임 바꾸기'],
  ['출근 · 퇴근 · 자동', '근무 바꾸기'],
  ['실행 <행동>', '낚시 · 농사 · 미니게임 · 구경 · 대화 · 집 · 장소'],
  ['성향 게임=60 사교=40', '성향 숫자 바꾸기 (0~100)'],
  ['멈추기 · 켜기', '이 에이전트 끄고 켜기'],
  ['해제', '강제 지시 풀기'],
  ['지시 <하고 싶은 말>', '판단 AI 에게 말로 지시'],
]);

/**
 * 명령 한 줄 → 보낼 요청 (실행 전 미리보기). 모르는 명령은 error.
 * ctx = { playerId, nickname, stats(지금 성향), actions: { 코드: 한국어 이름 }, onceOk: Set(코드) }
 * 돌려주는 값: { preview, method, path, body } — body 의 reason 은 실행할 때 붙인다
 */
export function parseAgentCommand(text, ctx = {}) {
  const line = String(text || '').trim();
  if (!line) return { error: '' };
  if (!ctx.playerId) return { error: '아직 섬에 들어온 적이 없어서 명령을 못 보내요. [카드] 탭에서 고칠 수 있어요.' };
  const [head, ...restParts] = line.split(/\s+/);
  const rest = restParts.join(' ').trim();
  const id = ctx.playerId;
  const duty = { 출근: true, 퇴근: false, 자동: null };
  if (head in duty && !rest) {
    const onDuty = duty[head];
    return { preview: `근무: ${onDuty == null ? '자동 교대로 되돌리기' : onDuty ? '출근 고정' : '퇴근 고정'}`, method: 'POST', path: '/admin/agents/duty', body: { playerIds: [id], onDuty } };
  }
  if (head === '이름') {
    if (!rest) return { error: '새 이름을 같이 적어 주세요. 예) 이름 새벽달' };
    if (rest === ctx.nickname) return { error: '지금 이름과 같아요.' };
    return { preview: `닉네임: ${ctx.nickname} → ${rest} (로그인 아이디 · 기록은 그대로)`, method: 'PATCH', path: `/admin/agents/${id}`, body: { nickname: rest } };
  }
  if (head === '실행') {
    const actions = ctx.actions || {};
    const code = Object.keys(actions).find((k) => k === rest || actions[k] === rest);
    if (!code || !(ctx.onceOk || new Set()).has(code)) return { error: `한 번 실행할 수 있는 행동: ${[...(ctx.onceOk || [])].map((k) => actions[k] || k).join(' · ')}` };
    return { preview: `지금 한 번: ${actions[code] || code}`, method: 'POST', path: '/admin/agents/command-mode', body: { playerIds: [id], mode: 'once', activity: code } };
  }
  if (head === '성향') {
    const stats = { ...(ctx.stats || {}) };
    const pairs = rest.split(/[\s,]+/).filter(Boolean);
    if (!pairs.length) return { error: '예) 성향 게임=60 사교=40' };
    const changed = [];
    for (const p of pairs) {
      const [k, v] = p.split('=');
      const key = STAT_WORDS[k];
      const n = Number(v);
      if (!key || !Number.isInteger(n) || n < 0 || n > 100) return { error: `"${p}" 를 못 읽었어요. 생활 · 스토리 · 게임 · 사교 · 탐험 = 0~100` };
      stats[key] = n; changed.push(`${k} ${n}`);
    }
    for (const k of ['life', 'story', 'minigame', 'social', 'explore']) if (!Number.isInteger(stats[k])) stats[k] = 50;
    return { preview: `성향: ${changed.join(' · ')}`, method: 'POST', path: `/admin/agents/${id}/control`, body: { activity: 'auto', stats } };
  }
  if (['멈추기', '중지', '끄기'].includes(head) && !rest) return { preview: '이 에이전트 끄기 (섬에서 나가요)', method: 'POST', path: `/admin/agents/${id}/control`, body: { settings: { enabled: false } } };
  if (head === '켜기' && !rest) return { preview: '이 에이전트 다시 켜기', method: 'POST', path: `/admin/agents/${id}/control`, body: { settings: { enabled: true } } };
  if (head === '해제' && !rest) return { preview: '강제 지시 풀기 (다시 스스로 판단)', method: 'POST', path: '/admin/agents/command-mode', body: { playerIds: [id], mode: 'clear' } };
  if (head === '지시') {
    if (!rest) return { error: '하고 싶은 말을 같이 적어 주세요. 예) 지시 광장에서 낚시해' };
    return { preview: `판단 AI 에게 지시: "${rest}"`, method: 'POST', path: '/admin/agents/command', body: { playerIds: [id], text: rest } };
  }
  return { error: '모르는 명령이에요. 아래 목록에서 골라 주세요.' };
}
