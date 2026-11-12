// ============================================================
//  AI 자동차 2단계 베타: "게임 디자인 자동차" / "실제 자동차" 두 모드
//  - 서버 설정(GET /vehicle-creation/options 의 ai.v2)이 켜 준 사람만 모드 카드를 본다. 아니면 예전 화면 그대로
//  - 지금은 두 모드 모두 같은 Hunyuan 파이프라인. 다음 단계에서 모드마다 다른 모델을 붙이기 위한 경로 분리다
//  - 서버가 최종으로 막는다 (베타가 아닌데 모드를 보내면 403). 화면은 표시만
//  화면 없이 테스트하려고 계산을 컴포넌트 밖에 둔다
// ============================================================

export const GEN_MODE = Object.freeze({ LEGACY: 'LEGACY', GAME: 'GAME_DESIGN', PHOTO: 'REALISTIC_PHOTO' });
// 베타 화면에서 고를 수 있는 모드 (LEGACY 는 고를 수 없다)
export const V2_MODES = Object.freeze([GEN_MODE.GAME, GEN_MODE.PHOTO]);

// 화면 문구 키 (i18n). 모드마다 제목 · 설명 · 베타 안내
export const MODE_TEXT = Object.freeze({
  [GEN_MODE.GAME]: { title: 'aiModeGameTitle', desc: 'aiModeGameDesc', beta: 'aiModeGameBeta', icon: '🎨' },
  [GEN_MODE.PHOTO]: { title: 'aiModePhotoTitle', desc: 'aiModePhotoDesc', beta: 'aiModePhotoBeta', icon: '📷' },
});

/** 서버 응답 ai.v2 → { enabled, modes }. 구버전 응답(필드 없음) · 이상한 모양은 꺼짐 (예전 화면이 안전한 쪽) */
export function normalizeV2(raw) {
  const modes = Array.isArray(raw?.modes) ? raw.modes.filter((m) => V2_MODES.includes(m)) : [];
  const enabled = raw?.enabled === true && modes.length > 0;
  return { enabled, modes: enabled ? modes : [] };
}

/** 이 화면에서 모드 카드를 쓰는가 (새 진입 화면이 켜졌고 서버가 베타를 켜 줬을 때만) */
export const v2On = (opts, flow) => !!flow && opts?.status === 'ready' && opts.ai?.v2?.enabled === true;

export const isV2Mode = (mode) => V2_MODES.includes(mode);
// 실사 모드는 사진을 올려서 만든다 (그림판 없음)
export const isPhotoMode = (mode) => mode === GEN_MODE.PHOTO;

/** 분석 이벤트용 소문자 이름. 모르는 값은 남기지 않는다 (사용자 입력 문자열을 그대로 보내지 않음) */
export function modeWire(mode) {
  return Object.values(GEN_MODE).includes(mode) ? mode.toLowerCase() : null;
}

/** GA 이벤트 매개변수: mode 만 (이미지 · 프롬프트 · 주소 · 경로는 넣지 않는다) */
export const modeParams = (mode) => { const m = modeWire(mode); return m ? { mode: m } : {}; };

/**
 * 지금 고른 모드. 되찾은 작업(새로고침 · 재로그인)이 베타 모드면 그 모드를 따른다 —
 * 결과 화면 · 다시 만들기가 같은 모드로 이어지게. 베타가 꺼졌으면 고른 모드는 없다
 */
export function currentMode(chosen, job, enabled, allowed = V2_MODES) {
  if (!enabled) return null;
  if (isV2Mode(job?.mode) && allowed.includes(job.mode)) return job.mode;
  return allowed.includes(chosen) ? chosen : null;
}

/** 접수 본문에 붙일 모드. 베타 화면이 아니면 아무것도 보내지 않는다 (기존 요청 그대로 → 서버 LEGACY) */
export const requestMode = (mode, enabled) => (enabled && isV2Mode(mode) ? mode : undefined);
