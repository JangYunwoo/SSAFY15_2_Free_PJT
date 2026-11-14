// 교대 출근 상태 (2026-11-07). 서버 GET /api/v1/agent/duty 응답을 실행기 상태로 바꾸고, 섬에서 나갈지 정한다.
//
// - 관리자 고정 출퇴근(mode=fixed)은 출근 시간대면 forcedOnDuty=true(모두 출근과 같음), 밖이면 onDuty=false(퇴근).
// - 관리자가 "모두 출근"(mode=all_in, forcedOnDuty=true)이면 교대 퇴근 · 개인 귀가(출퇴근 · 집에 가기) · 쉬러 나가기를 모두 멈추고 계속 섬에 있는다.
//   네트워크 오류 · 서버 재시작으로 끊기면 다시 붙는 것은 그대로 한다 (나가는 게 아니라 재접속).
// - "교대 자동"으로 돌아오면 출근 대상이 아닌 에이전트는 하던 중단 불가 행동(이동 · 낚시 …)을 끝내고 퇴근한다.
// - "모두 퇴근"은 가능한 빨리, 그래도 하던 행동은 끝내고 안전하게 나간다.
// - 서버 응답이 없으면(오류 · 재시작 중) 마지막 상태를 그대로 쓴다 → 모두 출근이 풀리지 않는다.

/** 서버 응답 → { onDuty, forced, mode, until, reason }. 형식이 틀리면 null (지금 상태 유지) */
export function dutyFrom(json) {
  if (!json || typeof json.onDuty !== 'boolean') return null;
  const mode = ['auto', 'all_in', 'all_out', 'fixed'].includes(json.mode) ? json.mode : null;
  const forced = json.onDuty && (json.forcedOnDuty === true || mode === 'all_in');
  const until = json.until ? Date.parse(json.until) : null;
  const version = Number.isInteger(json.version) ? json.version : null;
  return { onDuty: json.onDuty, forced, mode, until: Number.isFinite(until) ? until : null, reason: json.reason ?? null, version };
}

/**
 * 섬에서 나갈 이유. null 이면 계속 있는다.
 * 'shift' = 교대 퇴근 · 모두 퇴근, 'home' = 개인 루틴(출퇴근 · 집에 가서 쉬기)
 */
export function leaveReason({ duty = null, busy = false, walking = false, routine = null, continuous = false, now = Date.now() } = {}) {
  if (duty?.forced) return null; // 모두 출근: 어떤 자동 퇴장도 없음
  if (duty && duty.onDuty === false) return busy || walking ? null : 'shift'; // 하던 일 · 이동을 끝내고
  if (continuous && duty?.onDuty === true) return null;
  if (routine?.shouldGoHome({ busy, walking }, now)) return 'home';
  return null;
}

/** 모두 출근이 켜지면 집에서 쉬던 중이어도 바로 섬으로 돌아온다. 돌려주는 값: 더 기다릴 ms */
export function homeWaitMs(duty, routine, now = Date.now(), continuous = false) {
  if (!routine?.atHome(now)) return 0;
  if (duty?.forced || (continuous && duty?.onDuty === true)) { routine.homeUntil = now; return 0; }
  return Math.max(0, routine.homeUntil - now);
}
