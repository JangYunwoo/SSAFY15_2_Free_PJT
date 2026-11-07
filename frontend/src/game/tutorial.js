// ============================================================
//  첫 산책 안내 (튜토리얼) + 기능을 처음 만날 때 한 번 뜨는 사용법 카드
//  - 첫 산책: 걷기 → 말 걸기 → 지도 → 인벤토리 → 폰 → 퀘스트 수첩. 새 주민이 섬에 처음 들어올 때 시작
//  - 사용법 카드: 농장 · 내 차 · 바다낚시 앞에 처음 섰을 때 한 번
//  - 저장: prefs['tutorial.step'] = 진행 중인 단계 번호 | 'done', prefs['tutorial.howto'] = { farm, car, fishing }
//    회원은 save.js 가 서버 프로필 settings 에 맞춰 두고, 손님은 이번 판만
//  - 단계 완료는 ui 상태(지도 · 가방 · 폰 · 퀘스트 수첩 · 대화창이 열렸는지)와 걸은 거리로 판단.
//    엔진은 begin · resume · tick(위치) · near(가까운 대상 종류) 만 부름
//  ui.tutorial: { id, step, total, title, key, text, act, done } (act: 카드의 바로 하기 버튼 — 카드가 지도 등을 가려도 진행할 수 있게) · ui.howto: { id, title, lines }
// ============================================================
import { ui, toast } from './ui.js';
import { prefs } from './prefs.js';
import { WALK_SPEED } from './movementSpeed.js';
import { ACTOR } from './seoulMap.js';
import { i18n } from '../i18n.js';

const KEY = 'tutorial.step', HOWTO = 'tutorial.howto';
const WALK_GOAL = WALK_SPEED * ACTOR * 2.5; // 걷기 단계: 2~3초 걸은 만큼
const NEXT_DELAY = 1100;                     // "잘했어요" 를 보여 주고 다음 단계로
const HOWTO_MS = 20000;                      // 사용법 카드는 닫지 않아도 이만큼 뒤 사라짐

// 단계마다 키보드 · 터치 문구 (번역 키 · publish 가 현재 언어로 풀어 ui 에 넣는다). open: 이 ui 칸이 켜지면 완료 · act: 카드 버튼 (엔진 tutorialAct 가 실행)
//  key[0] 은 키보드 키 이름 그대로, key[1] 은 터치 버튼 이름 키
const STEP_IDS = ['move', 'talk', 'map', 'bag', 'phone', 'quest'];
const STEP_KEYS = { move: 'WASD', talk: 'E', map: 'M', bag: 'I', phone: 'P', quest: 'Q' };
const STEP_OPEN = { talk: 'dialog', map: 'mapBig', bag: 'bag', phone: 'phone', quest: 'questLog' };
const cap = (id) => id[0].toUpperCase() + id.slice(1);
export const STEPS = STEP_IDS.map((id) => ({
  id, open: STEP_OPEN[id] || null, key: [STEP_KEYS[id], `tutorialStep${cap(id)}KeyTouch`],
  title: `tutorialStep${cap(id)}Title`, text: [`tutorialStep${cap(id)}Text`, `tutorialStep${cap(id)}TextTouch`],
  act: id === 'move' ? null : `tutorialStep${cap(id)}Act`,
}));

// 사용법 카드: 가까운 대상 종류(nearest.kind) → 카드
const HOWTO_OF = { farmNpc: 'farm', farmPlot: 'farm', farmTower: 'farm', car: 'car', seaFishing: 'fishing' };
const lines = (keys, t) => keys.map((key) => t(key));
export const HOWTOS = {
  farm: { title: 'tutorialHowtoFarmTitle', lines: (touch, member, t = i18n.t) => [
    ...(member ? [] : [t('tutorialHowtoFarmLogin')]),
    t('tutorialHowtoFarm1'), t('tutorialHowtoFarm2'), t(touch ? 'tutorialHowtoFarm3Touch' : 'tutorialHowtoFarm3'), t('tutorialHowtoFarm4'),
  ] },
  car: { title: 'tutorialHowtoCarTitle', lines: (touch, _member, t = i18n.t) => lines(touch
    ? ['tutorialHowtoCarTouch1', 'tutorialHowtoCarTouch2', 'tutorialHowtoCarTouch3', 'tutorialHowtoCarTouch4']
    : ['tutorialHowtoCarKey1', 'tutorialHowtoCarKey2', 'tutorialHowtoCarKey3', 'tutorialHowtoCarKey4'], t) },
  // worldSeaFishing.js 와 같은 순서: 꺼내기 → 힘 모아 던지기 → "!" 뒤 연타 → 그만하기 (2026-11-05 문구 확정 · 짧게)
  fishing: { title: 'tutorialHowtoFishingTitle', lines: (touch, _member, t = i18n.t) => lines(touch
    ? ['tutorialHowtoFishingTouch1', 'tutorialHowtoFishingTouch2', 'tutorialHowtoFishingTouch3', 'tutorialHowtoFishingTouch4']
    : ['tutorialHowtoFishingKey1', 'tutorialHowtoFishingKey2', 'tutorialHowtoFishingKey3', 'tutorialHowtoFishingKey4'], t) },
};

export class Tutorial {
  constructor({ touch = () => false, member = () => false, onFinish = () => {} } = {}) {
    this.touch = touch; this.member = member; this.onFinish = onFinish;
    this.step = -1;          // 진행 중인 단계 (-1: 안 함)
    this.from = null;        // 걷기 단계 시작 자리
    this.walked = 0;
    this.doneT = 0; this.howtoT = 0;
    ui.subscribe(() => this.watch());
    // 언어를 바꾸면 보이는 카드도 그 언어로
    i18n.subscribe(() => { if (this.active) this.publish(!!ui.get().tutorial?.done); if (ui.get().howto) this.showHowto(ui.get().howto.id); });
  }
  get active() { return this.step >= 0; }

  // 새 주민이 섬에 처음 들어올 때. 이미 끝냈거나 끈 주민은 그대로
  begin() { if (prefs.get(KEY) !== 'done') this.go(typeof prefs.get(KEY) === 'number' ? prefs.get(KEY) : 0); }
  // 이어하기: 하던 중이면 그 단계부터 (예전 주민은 시작하지 않음)
  resume() { const s = prefs.get(KEY); if (typeof s === 'number') this.go(s); }
  // 메뉴 [첫 산책 안내 다시 보기]
  restart() { this.go(0); }
  // 단계 하나 건너뛰기 · 그만 보기
  skip() { if (this.active) this.next(); }
  quit() {
    if (!this.active) return;
    this.finish(false);
    toast(i18n.t('tutorialQuitToast'));
  }
  // 시작 화면으로 나가거나 계정이 바뀌면 화면에서만 내림 (저장한 단계는 그대로)
  stop() { clearTimeout(this.doneT); this.step = -1; this.from = null; ui.set({ tutorial: null }); this.closeHowto(); }

  go(i) {
    clearTimeout(this.doneT);
    if (i >= STEPS.length) { this.finish(); toast(i18n.t('tutorialDoneToast')); return; }
    this.step = i; this.from = null; this.walked = 0;
    prefs.set(KEY, i);
    this.publish(false);
    this.watch(); // 이미 열려 있는 창이면 바로 완료
  }
  next() { this.go(this.step + 1); }
  finish(completed = true) { clearTimeout(this.doneT); this.step = -1; this.from = null; prefs.set(KEY, 'done'); ui.set({ tutorial: null }); if (completed) this.onFinish(); }

  publish(done) {
    const s = STEPS[this.step], t = this.touch() ? 1 : 0;
    ui.set({ tutorial: { id: s.id, step: this.step + 1, total: STEPS.length, title: i18n.t(s.title), key: t ? i18n.t(s.key[t]) : s.key[0], text: i18n.t(s.text[t]), act: s.act ? i18n.t(s.act) : null, done } });
  }
  complete() {
    if (ui.get().tutorial?.done) return;
    this.publish(true);
    const at = this.step;
    this.doneT = setTimeout(() => { if (this.step === at) this.next(); }, NEXT_DELAY);
  }

  // 지도 · 가방 · 폰 · 퀘스트 수첩 · 대화창이 열리면 그 단계 완료
  watch() {
    const s = STEPS[this.step];
    if (s?.open && ui.get()[s.open] && !ui.get().tutorial?.done) this.complete();
  }
  // 섬 위에서 매 프레임: 걷기 단계는 걸은 거리로
  tick(pos) {
    if (STEPS[this.step]?.id !== 'move' || ui.get().tutorial?.done) return;
    if (this.from) this.walked += Math.hypot(pos.x - this.from.x, pos.z - this.from.z);
    this.from = { x: pos.x, z: pos.z };
    if (this.walked >= WALK_GOAL) this.complete();
  }

  // 가까운 상호작용 대상이 바뀔 때: 처음 보는 기능이면 사용법 카드 한 번
  near(kind) {
    const id = HOWTO_OF[kind];
    if (!id || ui.get().howto) return;
    const seen = prefs.get(HOWTO) || {};
    if (seen[id]) return;
    prefs.set(HOWTO, { ...seen, [id]: true });
    this.showHowto(id);
    clearTimeout(this.howtoT);
    this.howtoT = setTimeout(() => this.closeHowto(), HOWTO_MS);
  }
  // 카드 내용을 현재 언어로 (처음 띄울 때 · 언어를 바꿀 때)
  showHowto(id) {
    const h = HOWTOS[id];
    if (!h) return;
    ui.set({ howto: { id, title: i18n.t(h.title), lines: h.lines(this.touch(), this.member()) } });
  }
  closeHowto() { clearTimeout(this.howtoT); if (ui.get().howto) ui.set({ howto: null }); }
}
