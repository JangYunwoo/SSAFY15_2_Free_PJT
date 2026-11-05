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

const KEY = 'tutorial.step', HOWTO = 'tutorial.howto';
const WALK_GOAL = WALK_SPEED * ACTOR * 2.5; // 걷기 단계: 2~3초 걸은 만큼
const NEXT_DELAY = 1100;                     // "잘했어요" 를 보여 주고 다음 단계로
const HOWTO_MS = 20000;                      // 사용법 카드는 닫지 않아도 이만큼 뒤 사라짐

// 단계마다 키보드 · 터치 문구. open: 이 ui 칸이 켜지면 완료 · act: 카드 버튼 (엔진 tutorialAct 가 실행)
export const STEPS = [
  { id: 'move', title: '걸어 보기', key: ['WASD', '조이스틱'],
    text: ['WASD나 방향키로 걸어 보세요.', '오른쪽 아래 조이스틱을 밀어 걸어 보세요.'] },
  { id: 'talk', title: '이웃에게 말 걸기', key: ['E', '말 걸기'], open: 'dialog', act: '가까운 이웃 찾기',
    text: ['주민 가까이 가면 화면 아래에 말 걸기 표시가 떠요.\nE를 눌러 말을 걸어 보세요.',
      '주민 가까이 가면 아래에 말 걸기 버튼이 떠요.\n눌러서 말을 걸어 보세요.'] },
  { id: 'map', title: '지도 보기', key: ['M', '지도'], open: 'mapBig', act: '지도 열기',
    text: ['M을 누르거나 오른쪽 위 지도를 눌러 큰 지도를 열어 보세요.\n가고 싶은 곳을 고르면 길을 안내해 줘요.',
      '지도 열기를 눌러 큰 지도를 열어 보세요.\n다음엔 오른쪽 위 작은 지도를 눌러도 돼요.'] },
  { id: 'bag', title: '인벤토리', key: ['I', '☰ 메뉴'], open: 'bag', act: '인벤토리 열기',
    text: ['I를 누르거나 ☰ 메뉴 → 인벤토리를 눌러\n가진 물건과 냥을 확인해 보세요.',
      '인벤토리 열기를 눌러 가진 물건과 냥을 확인해요.\n다음엔 ☰ 메뉴 → 인벤토리에서 열 수 있어요.'] },
  { id: 'phone', title: '휴대폰', key: ['P', '휴대폰'], open: 'phone', act: '휴대폰 열기',
    text: ['P를 누르거나 오른쪽 아래 휴대폰을 눌러 보세요.\n택시 · 내 차 · 친구 · 농장 앱과 조작법이 들어 있어요.',
      '휴대폰 열기를 눌러 보세요. 오른쪽 아래 휴대폰에\n택시 · 내 차 · 친구 · 농장 앱이 있어요.'] },
  { id: 'quest', title: '퀘스트 수첩', key: ['Q', '받은 퀘스트'], open: 'questLog', act: '퀘스트 수첩 열기',
    text: ['Q를 누르거나 오른쪽 위 "받은 퀘스트"를 눌러\n할 일을 확인해 보세요.',
      '퀘스트 수첩 열기를 눌러 할 일을 확인해요.\n다음엔 오른쪽 위 "받은 퀘스트"를 눌러요.'] },
];

// 사용법 카드: 가까운 대상 종류(nearest.kind) → 카드
const HOWTO_OF = { farmNpc: 'farm', farmPlot: 'farm', farmTower: 'farm', car: 'car', seaFishing: 'fishing' };
export const HOWTOS = {
  farm: { title: '🌱 농사 시작하기', lines: (touch, member) => [
    ...(member ? [] : ['농사는 로그인한 주민만 할 수 있어요']),
    '성북구 부동산이나 농장섬 농장 상점에서 농장 빌딩 텃밭을 분양받으면 4칸짜리 밭이 생겨요 (한 사람당 하나 · 16칸까지 넓힐 수 있어요)',
    '씨앗은 농장섬 광장 옆 농장 상점에서 사요',
    `밭 칸 앞에서 ${touch ? '버튼' : 'E'} — 심기 → 물 주기 → 다 익으면 거두기`,
    '자라는 동안은 폰 농장 앱이나 농부 보리에게 물어봐요',
  ] },
  car: { title: '🚗 내 차 타기', lines: (touch) => touch ? [
    '폰 → 내 차 → 내 차 부르기로 옆에 세워요 (넓은 길에서)',
    '차 옆에서 타기 버튼, 내릴 때는 내리기 버튼',
    '조이스틱으로 운전 · ⚡ 부스터',
    '폰 내 차 앱에서 차를 그려서 만들 수 있어요',
  ] : [
    'V로 내 차를 불러요 (넓은 길에서)',
    '차 옆에서 E로 타고, 다시 E로 내려요',
    'W 가속 · S 브레이크 · A/D 핸들 · Shift 부스터',
    'G 차고에서 차를 그려서 만들 수 있어요',
  ] },
  fishing: { title: '🎣 바다낚시', lines: (touch) => {
    // worldSeaFishing.js 와 같은 순서: 힘 모으기 → 던지기 → 가짜 입질(톡톡) → 진짜 입질 "!" → 연타 (2026-11-05: 예전 초록 바 맞추기 설명을 고침)
    const k = touch ? '화면을' : 'Space(또는 클릭)를';
    return [
      `${touch ? '낚시하기 버튼' : '물가에서 E'}로 낚싯대를 꺼내요`,
      ...(touch ? [] : ['A/D로 던질 방향을 정해요']),
      `${k} 누르고 있으면 힘이 모이고, 떼면 찌를 던져요`,
      '찌가 톡톡 움직이는 건 가짜 입질이에요. 이때 당기면 물고기가 도망가요',
      `머리 위에 "!"가 뜨면 진짜 입질! ${touch ? '화면을' : 'Space를'} 빠르게 연타해요`,
      touch ? '다시 버튼을 누르면 그만해요' : 'E나 Esc로 그만해요',
    ];
  } },
};

export class Tutorial {
  constructor({ touch = () => false, member = () => false, onFinish = () => {} } = {}) {
    this.touch = touch; this.member = member; this.onFinish = onFinish;
    this.step = -1;          // 진행 중인 단계 (-1: 안 함)
    this.from = null;        // 걷기 단계 시작 자리
    this.walked = 0;
    this.doneT = 0; this.howtoT = 0;
    ui.subscribe(() => this.watch());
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
    toast('첫 산책 안내를 껐어요 · ☰ 메뉴에서 다시 볼 수 있어요');
  }
  // 시작 화면으로 나가거나 계정이 바뀌면 화면에서만 내림 (저장한 단계는 그대로)
  stop() { clearTimeout(this.doneT); this.step = -1; this.from = null; ui.set({ tutorial: null }); this.closeHowto(); }

  go(i) {
    clearTimeout(this.doneT);
    if (i >= STEPS.length) { this.finish(); toast('첫 산책 안내 끝! 이웃에게 말을 걸고 퀘스트를 받아 동글서울을 둘러보세요'); return; }
    this.step = i; this.from = null; this.walked = 0;
    prefs.set(KEY, i);
    this.publish(false);
    this.watch(); // 이미 열려 있는 창이면 바로 완료
  }
  next() { this.go(this.step + 1); }
  finish(completed = true) { clearTimeout(this.doneT); this.step = -1; this.from = null; prefs.set(KEY, 'done'); ui.set({ tutorial: null }); if (completed) this.onFinish(); }

  publish(done) {
    const s = STEPS[this.step], t = this.touch() ? 1 : 0;
    ui.set({ tutorial: { id: s.id, step: this.step + 1, total: STEPS.length, title: s.title, key: s.key[t], text: s.text[t], act: s.act || null, done } });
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
    const h = HOWTOS[id];
    ui.set({ howto: { id, title: h.title, lines: h.lines(this.touch(), this.member()) } });
    clearTimeout(this.howtoT);
    this.howtoT = setTimeout(() => this.closeHowto(), HOWTO_MS);
  }
  closeHowto() { clearTimeout(this.howtoT); if (ui.get().howto) ui.set({ howto: null }); }
}
