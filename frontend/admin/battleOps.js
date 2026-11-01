// 배틀 경기 관리자 화면 (5번 추가할 일 1장) 의 화면 없는 도움 함수 (node --test 로 확인).
// 서버가 다시 검사한다 — 여기서는 버튼을 막고 같은 요청을 두 번 보내지 않게만 한다.

export const BATTLE_REFRESH_MS = 5_000;
export const BATTLE_REASON_MAX = 200;

// 제어 문자 (서버 Character.isISOControl 과 같은 범위)
const CONTROL = /[\u0000-\u001F\u007F-\u009F]/;

/** 강제 종료 사유 (서버와 같은 규칙: 앞뒤 공백 빼고 2~200자(코드포인트) · 제어 문자 없음). 아니면 null → 버튼을 막는다 */
export function battleEndReason(raw) {
  const reason = typeof raw === 'string' ? raw.trim() : '';
  const length = [...reason].length;
  if (length < 2 || length > BATTLE_REASON_MAX || CONTROL.test(reason)) return null;
  return reason;
}

const PHASE = { waiting: '대기', countdown: '카운트다운', playing: '경기 중', finished: '끝남' };
export function phaseLabel(phase) {
  return PHASE[phase] || phase || '-';
}

const MODE = { solo: '개인전', team: '2팀전' };
/** "연습 · 개인전" · "커스텀 · 2팀전" */
export function modeLabel(m) {
  const lobby = m?.practice ? '봇 연습' : m?.lobbyMode === 'custom' ? '커스텀' : '빠른 매칭';
  return `${lobby} · ${MODE[m?.gameMode] || m?.gameMode || '-'}`;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
/** 초 → "3:05" */
export function clock(seconds) {
  if (!isNum(seconds)) return '-';
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "3/9단계 · 75m → 45m · 20초 뒤 수축" */
export function zoneText(zone) {
  if (!zone) return '-';
  const r = (v) => (isNum(v) ? `${Math.round(v)}m` : '-');
  const next = zone.shrinkInSec > 0 ? `${Math.ceil(zone.shrinkInSec)}초 뒤 수축` : '수축 중';
  return `${zone.stage}/${zone.stages}단계 · ${r(zone.radius)} → ${r(zone.nextRadius)} · ${next}`;
}

/** tick: "마지막 1.2ms · 10초 최대 3.4ms · 밀림 0ms" */
export function tickText(tick) {
  if (!tick) return '-';
  const ms = (v) => (isNum(v) ? `${Math.round(v * 10) / 10}ms` : '-');
  return `마지막 ${ms(tick.lastMs)} · 10초 최대 ${ms(tick.maxMs10s)} · 밀림 ${ms(tick.backlogMs)}`;
}

/** 노드 한 줄: "self (blue) 정상" · "http://… 배틀 없음" · "http://… 닿지 않음 (ResourceAccessException)" */
export function nodeText(node) {
  const name = node.color ? `${node.url} (${node.color})` : node.url;
  if (!node.ok) return `${name} 닿지 않음${node.error ? ` (${node.error})` : ''}`;
  return node.battle === false ? `${name} 배틀 없음` : `${name} 정상`;
}

/** 강제 종료 결과 문구 */
export function endResultText(r) {
  if (!r) return '';
  const saved = r.auditSaved ? '감사 로그 저장됨' : '감사 로그 저장 중 (서버가 다시 시도해요)';
  return r.alreadyEnded ? `이미 강제 종료한 경기예요 · ${saved}` : `강제 종료했어요 (이전 단계: ${phaseLabel(r.phaseBefore)}) · 보상 없음 · ${saved}`;
}

/**
 * 관리자 배틀 API. call 은 src/api/v1.js 의 call(method, path, body, key).
 * end(id, reason): 같은 방에 요청이 가는 중이면 새로 보내지 않고 그 요청을 같이 기다린다 (두 번 눌러도 요청 1번).
 * 사유가 규칙에 안 맞으면 보내지 않고 거절한다.
 */
export function battleOpsApi(call) {
  const inFlight = new Map();
  return {
    list: () => call('GET', '/admin/battle/matches'),
    detail: (id) => call('GET', `/admin/battle/matches/${encodeURIComponent(id)}`),
    busy: (id) => inFlight.has(id),
    end(id, raw) {
      const reason = battleEndReason(raw);
      if (!reason) return Promise.reject(new Error(`강제 종료 사유를 2~${BATTLE_REASON_MAX}자로 적어 주세요`));
      if (inFlight.has(id)) return inFlight.get(id);
      const req = Promise.resolve()
        .then(() => call('POST', `/admin/battle/matches/${encodeURIComponent(id)}/end`, { reason }))
        .finally(() => inFlight.delete(id));
      inFlight.set(id, req);
      return req;
    },
  };
}
