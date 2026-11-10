// ============================================================
//  손 · 몸 인식(MediaPipe)으로 할 수 있는 섬 미니게임 · 손 인식 보상 ×4
//  - CAMERA_GAMES 는 서버 GameCatalog.CAMERA_GAMES 와 같아야 함 (서버가 MEDIAPIPE 판에만 냥 ×4)
//  - 냥은 서버가 판 시작 때 적은 inputMode 로 계산한다 (화면은 표시만)
//  - playedGames: 한 번이라도 끝까지 해 본 게임 (서버 GET /games/played · 다시 시작으로 닫힌 판은 빼고)
// ============================================================

import { i18n } from '../i18n.js';

/** 카메라 게임: 손(camctl.js) — 과일 · 낚시 · 오리배 · 인형뽑기 · 홈런 · 지휘자 · 로봇 공장 · 물 주기, 몸 — 퍼레이드 · K-팝 */
export const CAMERA_GAMES = new Set(['fruit', 'fish', 'duckboat', 'claw', 'homerun', 'conductor', 'kpop', 'parade', 'factory', 'garden']);
export const CAMERA_BONUS = 4;
export const HAND_BONUS_BADGE = `🖐️ 손 인식 보상 ×${CAMERA_BONUS}`;
/** 손 인식 보상 배지를 현재 언어로 */
export const handBonusBadge = () => i18n.t('miniHandBonus', { bonus: CAMERA_BONUS });

export const isCameraGame = (id) => CAMERA_GAMES.has(id);

/** 카메라를 못 켰을 때 안내 */
export function cameraErrorText(e) {
  return e?.name === 'NotAllowedError' ? i18n.t('miniCameraDenied') : i18n.t('miniCameraFailed', { reason: e?.message || e });
}


/** 입구 이름 ("강남 K-팝 포즈 챌린지 하기" → "강남 K-팝 포즈 챌린지") */
export function minigameName(it) {
  return (it?.title || it?.label || '').replace(/\s*(시작|하기|하러 가기)$/, '') || i18n.t('miniDefaultName');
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
