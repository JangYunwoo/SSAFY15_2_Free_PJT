// ============================================================
//  🏘️ 미니 놀이 주인을 '사는 주민'으로 (설계 npc-life-companion 8장 · 14장 8단계)
//  - 서버 주민 목록(계획표와 같이 오는 people: { code: { name, ui } }, people/{code}.json)에 있는 미니 놀이 주인(HOSTS 키 = 주민 code)은
//    하루 계획표대로 걷고, 말 걸기 창에 [이야기하기] 가 붙어 LLM · 노트 대화를 한다 (미니 놀이 입장은 그대로)
//  - 주민 목록 · 화면 문구 · 생활 지점이 모두 서버 데이터라 주민을 늘려도 이 화면 코드는 안 고친다
//  - 여기는 three 없이 도는 부분만 (테스트) — 그림을 바꾸는 건 llmNpc.js adoptHostResident
// ============================================================

// 화면 문구 기본값 (people/{code}.json 의 ui 가 없을 때). 섬 안의 말로
export const UI_DEFAULT = {
  open: '응, 무슨 얘기 할까?',
  guest: '주민 등록을 하고 오면 천천히 얘기하자.',
  busy: '잠깐, 너무 빨라. 천천히 말해 줘.',
  queue: '지금 다른 주민이랑 얘기 중이야. 조금만 기다려 줘. (대기 {n}번째)',
  resting: '잠깐 숨 좀 돌릴게. 이따 또 얘기하자.',
  missed: '응? 잘 못 들었어. 한 번만 더 말해 줄래?',
  stuck: '어? 잠깐, 발이 안 떨어지네. 조금 있다 다시 해 보자.',
  fallback: '음… 잠깐 딴생각했어. 다시 말해 줄래?',
};

// 놀이 입구 → 주인 code (HOSTS 키). 대부분 놀이 id 그대로, 레이싱 센터(옛 카트 입구)는 부릉(kart)이 지킴 — 레이싱 리그 1에서 입구 id 가 racing 으로 바뀐 뒤 부릉이 안 서 있었음
export const HOST_OF_GAME = { racing: 'kart' };
export const hostCode = (it) => HOST_OF_GAME[it.game] || it.game;

// 미니 놀이 입구 고르기 (김싸피 말고 모든 주인 · 주민이 된 주인도 같게): 놀이 입장 · 다음에 (1102 · 예전 주민 주인은 [할래! · 이야기하기 · 다음에])
//  주민과 수다는 섬을 걸어 다니는 그 주민에게 직접 말을 걸어서 함
export const PLAY_CHOICES = ['나도 해볼래!', '다음에 할래'];
export const HOST_CHOICES = PLAY_CHOICES;
export const HOST_KEYS = ['yes', 'no'];
// 회원이면 입구에서도 [🙋 부탁 있어?] (1103): 누르면 걸어 다니는 그 주민 대화창이 열리며 바로 부탁을 묻는다
//  (입구 캐릭터는 놀이 입장용이라 부탁 단추가 없어서 "레미한테 말 걸었는데 부탁이 안 떠" 가 됐다)
export const ASK_LABEL = '🙋 부탁 있어?';
export const MEMBER_HOST_CHOICES = [PLAY_CHOICES[0], ASK_LABEL, PLAY_CHOICES[1]];
export const MEMBER_HOST_KEYS = ['yes', 'ask', 'no'];

// 대화 상대 정의 (llmNpc.js 의 RANGI · MONGSIL 과 같은 모양): 생김새 · 이름표는 미니 놀이 주인(HOSTS), 문구는 서버 데이터
export function residentDef(code, host, person = {}) {
  const ui = { ...UI_DEFAULT, ...(person?.ui || {}) };
  return {
    code, name: host.name, tag: host.tag, look: host.look, pitch: 1, host: true,
    lines: [ui.open], fallback: [ui.fallback, ui.missed],
    guest: ui.guest, busy: ui.busy, queue: (n) => ui.queue.replace('{n}', n), resting: ui.resting, missed: ui.missed, stuck: ui.stuck,
  };
}

// 고르기 키 → 어떤 고르기 (Digit1~3 · ← → 로 고른 번호)
export const choiceKey = (keys, i) => (keys ? keys[i] : i ? 'no' : 'yes');
