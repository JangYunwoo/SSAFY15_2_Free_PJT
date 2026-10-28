import { SurvivalCoopGame } from './survivalCoop.js';
import { SurvivalGame } from './survival.js';

// Authenticated solo uses the same authoritative combat and payout as multiplayer.
export class SurvivalSoloGame extends SurvivalCoopGame {
  static meta = { ...SurvivalGame.meta, hint: 'WASD 이동 · 클릭 발사 · Space 회피 · 우클릭/Q 스코프 · Esc 개인 메뉴' };
  start() {
    if (!this.chosen && !this.selectedMode) { this.showModeSelector(); return; }
    super.start();
  }
}
