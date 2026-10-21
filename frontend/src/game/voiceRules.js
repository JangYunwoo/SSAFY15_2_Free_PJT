// ============================================================
//  🎙️ 근접 보이스 규칙 (순수 함수 · SDK 없이 테스트)
//  - 소리 크기: 4m 이내 1.0 → 18m 에서 0.0 (smoothstep)
//  - 구독: 22m 안으로 들어오면 시작, 24m 밖으로 나가야 끊음 (경계에서 왔다 갔다 해도 churn 없음)
//  - 섬 밖(가게 · 미니게임 · 열차 · 수상택시 · 망원경)이면 말하지도 듣지도 않음
//  - 말하기(B)는 막힐 이유가 하나라도 있으면 바로 음소거 (fail-closed)
//  ※ 거리 구독은 정직한 클라이언트의 대역폭·UX 최적화일 뿐 사적 채널 보장이 아님 (같은 방의 누구나 구독 권한이 있음)
// ============================================================

export const VOICE_NEAR = 4;       // m: 이 안은 최대 소리
export const VOICE_FAR = 18;       // m: 여기부터 소리 0
export const SUBSCRIBE_IN = 22;    // m: 이 안으로 들어오면 구독 시작
export const SUBSCRIBE_OUT = 24;   // m: 이 밖으로 나가면 구독 끊음
export const SPATIAL_TICK_MS = 250; // 거리 판정 주기 (매 프레임 SDK 를 부르지 않음)
export const VOICE_PLACE = 'world';
export const PTT_KEY = 'KeyB';     // V 는 차 부르기

/** 거리 → 소리 크기 0..1. 4m 까지 1, 18m 부터 0, 그 사이는 부드럽게 */
export function voiceGain(d) {
  if (!Number.isFinite(d)) return 0;
  if (d <= VOICE_NEAR) return 1;
  if (d >= VOICE_FAR) return 0;
  const t = (d - VOICE_NEAR) / (VOICE_FAR - VOICE_NEAR);
  return 1 - t * t * (3 - 2 * t);
}

/** 히스테리시스 구독: 지금 구독 중이면 24m 까지 유지, 아니면 22m 안에서만 시작 */
export function nextSubscribed(was, d) {
  if (!Number.isFinite(d)) return false;
  return was ? d < SUBSCRIBE_OUT : d <= SUBSCRIBE_IN;
}

/**
 * 원격 주민 하나의 목표 상태 { subscribe, volume }
 *  local/remote: { x, z, place } · was: 지금 구독 중인지 · muted: 내가 개별 음소거했는지
 */
export function remotePlan(local, remote, was, muted) {
  if (!local || !remote || local.place !== VOICE_PLACE || remote.place !== VOICE_PLACE) return { subscribe: false, volume: 0 };
  const d = Math.hypot(remote.x - local.x, remote.z - local.z);
  const subscribe = nextSubscribed(was, d);
  return { subscribe, volume: subscribe && !muted ? voiceGain(d) : 0 };
}

/**
 * vk(안정 identity) → 원격 주민. 같은 vk 가 둘이면 나중에 들어온 쪽 (다시 접속한 창).
 * 이름은 쓰지 않는다 — 이름이 같은 다른 주민과 섞이지 않게.
 */
export function remotesByIdentity(remotes) {
  const m = new Map();
  for (const r of remotes || []) if (r?.vk) m.set(r.vk, r);
  return m;
}

/**
 * 지금 마이크를 열어도 되는지. 하나라도 걸리면 false (keyup 을 놓쳐도 여기서 닫힘)
 *  gate: { mode, place, chatOpen, dialog, phone, hidden, focused }
 */
export function talkAllowed(gate) {
  if (!gate) return false;
  return gate.mode === 'world' && gate.place === VOICE_PLACE && !gate.chatOpen && !gate.dialog && !gate.phone
    && !gate.hidden && gate.focused !== false && !gate.typing;
}

/** 화면에 보여 줄 상태 글자 */
export const VOICE_STATUS = {
  off: '꺼짐',
  connecting: '연결 중',
  listening: '듣는 중',
  talking: '말하는 중',
  denied: '권한 거부',
  nodevice: '장치 없음',
  failed: '연결 실패',
  reconnecting: '재연결 중',
};

/** 연결 상태 + 마이크 상태 → 보여 줄 상태 키 */
export function voiceStatusKey(v) {
  if (!v || v.status === 'off') return 'off';
  if (v.status === 'connecting' || v.status === 'reconnecting' || v.status === 'failed') return v.status;
  if (v.mic === 'denied') return 'denied';
  if (v.mic === 'nodevice') return 'nodevice';
  return v.talking ? 'talking' : 'listening';
}

/** 토큰·마이크·연결 오류 → { status, mic, error } (오류 원문 · 장치 이름은 담지 않음) */
export function classifyVoiceError(e, where) {
  const name = e?.name || '';
  const failure = e?.failure || '';
  if (where === 'mic') {
    if (failure === 'PermissionDenied' || name === 'NotAllowedError' || name === 'SecurityError') return { mic: 'denied', error: '마이크 권한이 거부됐어요. 브라우저 주소창의 권한 설정에서 허용한 뒤 다시 켜 주세요. 듣기는 계속돼요' };
    if (failure === 'NotFound' || name === 'NotFoundError' || name === 'OverconstrainedError') return { mic: 'nodevice', error: '마이크를 찾지 못했어요. 듣기만 할게요' };
    if (failure === 'DeviceInUse' || name === 'NotReadableError') return { mic: 'nodevice', error: '다른 프로그램이 마이크를 쓰고 있어요. 듣기만 할게요' };
    return { mic: 'nodevice', error: '마이크를 열지 못했어요. 듣기만 할게요' };
  }
  if (where === 'token') {
    if (e?.status === 401) return { status: 'failed', error: '로그인한 주민만 보이스를 쓸 수 있어요' };
    if (e?.code === 'VOICE_DISABLED' || e?.code === 'VOICE_NOT_CONFIGURED') return { status: 'failed', error: '지금은 보이스 서버가 꺼져 있어요' };
    if (e?.status === 429) return { status: 'failed', error: '연결 요청이 너무 잦아요. 잠시 뒤에 다시 켜 주세요' };
  }
  return { status: 'failed', error: '보이스 서버에 연결하지 못했어요. 잠시 뒤에 다시 켜 주세요' };
}
