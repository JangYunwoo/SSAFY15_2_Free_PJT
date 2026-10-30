// ============================================================
//  손 · 몸 인식(MediaPipe)으로 할 수 있는 섬 미니게임 · 손 인식 보상 ×4 · 메인 스토리 미니게임 추천
//  - CAMERA_GAMES 는 서버 GameCatalog.CAMERA_GAMES 와 같아야 함 (서버가 MEDIAPIPE 판에만 냥 ×4 · 스토리 미션은 키보드 판도 인정)
//  - 냥은 서버가 판 시작 때 적은 inputMode 로 계산한다 (화면은 표시만)
//  - playedGames: 한 번이라도 끝까지 해 본 게임 (서버 GET /games/played · 다시 시작으로 닫힌 판은 빼고)
// ============================================================

/** 카메라 게임: 손(camctl.js) — 과일 · 낚시 · 오리배 · 인형뽑기 · 홈런 · 지휘자 · 로봇 공장 · 물 주기, 몸 — 퍼레이드 · K-팝 */
export const CAMERA_GAMES = new Set(['fruit', 'fish', 'duckboat', 'claw', 'homerun', 'conductor', 'kpop', 'parade', 'factory', 'garden']);
export const CAMERA_BONUS = 4;
export const HAND_BONUS_BADGE = `🖐️ 손 인식 보상 ×${CAMERA_BONUS}`;
/** 메인 스토리 미니게임 미션 판 안내: 카메라를 먼저 권하고, 키보드도 인정된다고 (×4 는 손 · 몸 인식 판만) */
export const STORY_CAMERA_RECOMMENDED = `카메라를 켜고 손(몸) 인식으로 하면 냥이 ${CAMERA_BONUS}배예요 · 키보드로 해도 미션은 인정돼요`;
export const STORY_KEYBOARD_OK = `키보드로 해도 괜찮아요! 미션은 인정돼요 · 대신 손으로 하면 냥이 ${CAMERA_BONUS}배예요`;

export const isCameraGame = (id) => CAMERA_GAMES.has(id);

/** 카메라를 못 켰을 때 안내 (미션 판이면 키보드로 해도 인정된다는 말로) */
export function cameraErrorText(e, mission = false) {
  if (mission) return STORY_KEYBOARD_OK;
  return e?.name === 'NotAllowedError' ? '카메라를 허용하지 않아서 키보드로 할게요' : `카메라를 켜지 못했어요 (${e?.message || e})`;
}

/** 이 브라우저가 카메라를 쓸 수 있는가 (있으면 미션 판에서 카메라 시작을 먼저 권함) */
export function cameraSupported() {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

/**
 * 메인 스토리 '가까운 미니게임 찾기': 아직 안 해 본 카메라 게임 중 가장 가까운 입구.
 * @param {Array} interactables world.interactables
 * @param {{x:number,z:number}} pos 플레이어 위치
 * @param {Set<string>|string[]} played 해 본 게임 id
 * @param {(game:string)=>boolean} [locked] 등급 잠금 등으로 지금 못 하는 게임
 * @returns 입구(interactable) 또는 null (다 해 봤거나 입구가 없음)
 */
export function pickStoryMinigame(interactables, pos, played, locked = () => false) {
  const done = played instanceof Set ? played : new Set(played || []);
  let best = null, bestD = Infinity;
  for (const it of interactables || []) {
    if (it.kind !== 'minigame' || it.hidden || !isCameraGame(it.game) || done.has(it.game) || locked(it.game)) continue;
    const d = Math.hypot(it.x - pos.x, it.z - pos.z);
    if (d < bestD) { bestD = d; best = it; }
  }
  return best;
}

/** 입구 이름 ("강남 K-팝 포즈 챌린지 하기" → "강남 K-팝 포즈 챌린지") */
export function minigameName(it) {
  return (it?.title || it?.label || '').replace(/\s*(시작|하기|하러 가기)$/, '') || '미니게임';
}

/** 해 본 미니게임 (회원 · 주인이 바뀌면 다시 받아 옴) */
export class PlayedGames {
  constructor() { this.ids = new Set(); this.owner = null; this.listeners = new Set(); }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit() { for (const fn of this.listeners) fn(this.ids); }
  has(id) { return this.ids.has(id); }
  async load(owner, fetch) {
    this.owner = owner;
    if (!owner) { this.ids = new Set(); this.emit(); return this.ids; }
    try {
      const r = await fetch();
      if (this.owner === owner) { this.ids = new Set(r?.games || []); this.emit(); }
    } catch { /* 못 받으면 예전 목록 그대로 */ }
    return this.ids;
  }
  /** 판을 끝까지 냈을 때 (서버 응답을 기다리지 않고 지도 · 추천을 바로 바꿈) */
  mark(id) { if (id && !this.ids.has(id)) { this.ids = new Set(this.ids).add(id); this.emit(); } }
}

export const playedGames = new PlayedGames();
