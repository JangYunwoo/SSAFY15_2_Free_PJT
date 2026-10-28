import { HandInput } from '../hands.js';
import { sfx } from '../sfx.js';
import { miniHud } from '../ui.js';
import { prefs } from '../prefs.js';
import { cameraErrorText } from '../cameraGames.js';

const $ = (id) => document.getElementById(id);
const hands = new HandInput(); // 카메라는 하나만 (게임끼리 같이 씀)

// ============================================================
//  미니게임 공통 "✋ 손으로 하기" 켜기/끄기
//  - 게임 build()에서 this.camCtl = new CamControl(this, { hint, onEvent }) 만들면
//    base.js가 시작할 때 버튼·미리보기를 붙이고, 카메라 준비될 때까지 카운트다운을 멈추고, 나갈 때 끔
//  - 게임은 this.camCtl.on 일 때 this.camCtl.hands(HandInput)에서 손 위치·모양을 읽음
// ============================================================
export class CamControl {
  //  live: true 인 게임(카트)만 경기 중 켜고 끄면 처음부터 다시 하지 않고 입력 장치만 바꿈. 기본은 예전처럼 restart
  constructor(game, { hint = '', onEvent = null, live = false } = {}) {
    this.game = game; this.hint = hint; this.onEvent = onEvent; this.live = live;
    this.key = `cam.${game.meta.id}`;
    this.on = prefs.get(this.key) === true;
    this.pending = false; this.err = null;
  }
  get hands() { return hands; }
  // 시작할 때 고르는 창에 쓰는 정보 (base.chooseControl)
  get choice() { return { label: '✋ 손으로 하기', desc: '웹캠에 손만 비추면 돼요', how: this.hint.replace(/^✋+\s*/, ''), on: this.on, set: (on) => this.save(on) }; }

  // base.start()가 오버레이를 비운 뒤 부름
  mount() {
    const o = $('miniOverlay');
    this.btn?.remove(); // live 전환으로 다시 붙일 때 예전 버튼은 뗌
    const btn = document.createElement('button'); btn.className = 'btn parade-cam-btn';
    this.btn = btn;
    btn.textContent = this.on ? '⌨️ 키보드로 하기' : '✋ 손으로 하기';
    btn.title = this.on ? '카메라를 끄고 키보드·마우스로 해요' : '웹캠에 손을 비춰서 조종해요 (영상은 내 컴퓨터 밖으로 나가지 않아요)';
    btn.onclick = () => { sfx.click(); btn.blur(); this.set(!this.on); };
    o.appendChild(btn);
    if (this.err) {
      const e = document.createElement('div'); e.className = 'parade-cam-err'; e.textContent = this.err; o.appendChild(e);
      this.err = null; setTimeout(() => e.remove(), 4000);
    }
    if (!this.on) { hands.stop(); hands.canvas.remove(); return; }
    o.appendChild(hands.canvas);
    hands.label = '';
    hands.onEvent = (type, h) => { if (this.on && this.game.state === 'play') this.onEvent?.(type, h); };
    if (this.hint) miniHud({ hint: this.hint });
    if (hands.running) return;
    this.pending = true; this.left = false;
    hands.start().then(() => {
      this.pending = false;
      if (this.left) hands.stop();
    }).catch((e) => {
      this.pending = false;
      this.err = cameraErrorText(e, this.game.storyMission);
      if (this.left) this.save(false); else this.set(false);
    });
  }
  save(on) { this.on = on; prefs.set(this.key, on); }
  // 켜고 끄면 처음부터 다시 (live 게임은 경기 중이면 입력 장치만 바꿈: 속도·드리프트·경기 상태 유지)
  set(on) {
    this.save(on);
    if (this.live && (this.game.state === 'play' || this.game.state === 'countdown')) { this.game.onInputSource?.(on); this.mount(); return; }
    this.game.restart();
  }
  stop() { this.left = true; hands.stop(); }
}
