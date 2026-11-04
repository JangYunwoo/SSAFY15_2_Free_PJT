// ============================================================
//  게임 엔진 ↔ React 화면을 잇는 작은 저장소
//  - 엔진(three.js)은 ui.set({...})으로 화면에 보여 줄 값만 바꿈 (값이 같으면 무시)
//  - React는 useUi(선택 함수)로 필요한 값만 구독 (useSyncExternalStore)
// ============================================================
import { useSyncExternalStore } from 'react';
import { loadHudScale, normalizeHudScale, saveHudScale } from './hudScale.js';

const initial = {
  mode: 'loading',          // loading | title(시작 화면) | make(주민 만들기) | world | interior | mini
  constructionSolo:null,
  hud: { area: '강북', zone: '광화문광장', coins: 0, time: '7:00', ampm: 'AM', date: '' },
  dusk: false,              // 해 질 녘~새벽: 노을 테마
  hint: true,               // 처음 "WASD로 걸어 보세요" 안내
  tutorial: null,           // 첫 산책 안내 카드 { step, total, title, key, text, find, done } (tutorial.js)
  howto: null,              // 처음 보는 기능 사용법 카드 { id, title, lines } (농장 · 내 차 · 바다낚시)
  tutorialDialogOpen: false, // 게임·시장 튜토리얼 대화 중 이동 입력 중지
  prompt: null,             // 가까운 상호작용 대상 이름 (E 알약)
  marketCamera: null,       // 노량진 시장 시점: close | wide
  dialog: null,             // { name, tag, text, ask, pick }
  coffee: 0,                // 남산 카페 커피 각성 남은 초 (0 = 없음 · coffeeBuff.js)
  remiConversation: null,
  reunion: null,            // 김싸피 재회 대화 창 { mode: 'story' | 'legacy', name } (StoryReunion.jsx)
  realtorConsultation: null,// 4장 몽실 복덕방 상담 고정 대화
  toast: null,              // { msg, id }
  cab: null,                // { query, list, sel }
  subway: null,             // { here, stops }
  travel: null,             // { kind: 'subway'|'cab', title, sub }
  mapBig: false,
  passportOpen: 0,          // 콘텐츠 스탬프: 연 시각(0 = 닫힘) · 메뉴에서 다시 누르면 접힌 카드도 다시 펼침
  storyMapTutorial: null,   // 1장 레미 찾기: { placeId, ready } · 목적지와 길 안내 버튼 외 조작 잠금
  storyQuests: [],          // 받은 이야기 퀘스트 전체의 간단한 진행 정보
  npcRequests: [],          // 받은 주민 부탁 (engine refreshRequestMarks · requestMarks.npcRequestQuests) → 📖 받은 퀘스트 칸 · 수첩 진행 중
  questDone: null,          // 퀘스트 완료 연출 { id, code, title, coins, icon } (QuestComplete.jsx · QuestTracker 의 ✓ 줄)
  exitConfirm: false,       // 탐색 화면에서 시작 화면으로 돌아가기 전 확인
  hudScale: loadHudScale(), // 이 브라우저의 탐색 UI 크기 (기본 110%)
  mapSelection: null,
  navigation: null,         // { name, steps, angle } 도보 길 안내
  mapPick: null,            // 큰 지도에서 고른 목적지 후보 { x, z, name, snapped } | { error }
  touring: false,           // 남산타워 전망대 · 첫 튜토리얼 컷신 보는 중 (HUD 숨김)
  coachMarksReplay: 0,      // '튜토리얼 다시 보기'를 끝낸 시각 → 첫 화면 HUD 짚어 주기(CoachMarks.jsx)를 한 번 더
  firstTutorial: null,      // 🎬 신규 가입자 첫 튜토리얼 { phase: cutscene|talk, step, replay, confirm, touch, shot: { id, n, line, badge, cut }, goal }
  mini: null,               // 미니게임 위쪽 표시줄 { title, hint, hearts, maxHearts, timer, score, combo, showTimer }
  miniTime: '',
  countdown: null,          // 카운트다운 글자
  result: null,             // 결과 창 { id, title, rows, score, best, isBest, coins, ranking, myRank }
  survivalRanking: null,    // { mode: 'solo'|'coop', participants: 2..6 }
  garage: null,             // 내 차 만들기 창 { tab: 'draw' | 'mine' }
  propertyDemo: null,       // MVP 5 서버 집·가구 상태
  propertyBusy: false,
  propertyPanel: null,
  propertyActive: null,
  propertyEditing: false,
  player: null,             // { id, nickname, coins } (서버 저장)
  server: 'unknown',        // online | offline | unknown
  // 멀티플레이
  net: { status: 'off', count: 0, max: 0 }, // off | connecting | online | offline | kicked
  residents: [],            // 같은 섬 주민 목록 [{ id, name, where, me }]
  chat: [],                 // 채팅 [{ key, id, name, text, mine, old }]
  chatOpen: false,          // 채팅 입력 중
  chatHidden: false,        // 공개 채팅 전체 숨김
  homeInvite: null,         // 🔑 집 초대 창 { mode: 'make' } (HomeInvitePanel · 메인 스토리 '집 초대 준비하기')
  guestbook: null,          // 📮 집 앞 우체통 · 방명록 창 { propertyId, ownerName, mine } (GuestbookPanel)
  report: null,             // 🚨 신고 창 { id(섬 공개 번호), name, guest? }
  // 🎙️ 근접 보이스 (voice.js 가 채움 · 직렬화 가능한 값만)
  music: { on: true, volume: 0.5, track: null, resting: false }, // 🎵 배경음악 설정 · 지금 곡 · 피로 방지로 쉬는 중 (bgm.js 가 채움)
  voice: { status: 'off', mic: null, talking: false, devices: [], device: '', speaking: [], muted: [], blocked: false, error: null },
  bouquets: 0,              // 🌸 내 꽃다발 수 (폰 친구 목록에서 꽃 주기)
  lottoDrawn: null,         // 마지막으로 알림 받은 로또 추첨 회차 (은행 창 새로 불러오기)
  casino: null,             // 강원 아일랜드 777 { wager, jackpot, reels?, payout?, busy?, error? }
  casinoChips: null,        // 카지노 안 HUD에 표시할 사용 가능한 칩 수
  casinoAnnouncement: null, // 같은 섬 주민의 잭팟 알림
  notices: [],              // 📢 플레이 화면에 띄울 게임 공지 (로또 추첨 · 상점 새 물건). id 오름차순, 맨 앞부터 알림(toast)으로 하나씩
  // 📱 폰
  phone: null,              // { app: null | 'car' | 'settings' | 'friends' | 'mail', with?: { playerId, nickname } (친구 앱 대화) }
  photo: null,              // 카메라 사진 모드 { shot: null | dataURL }
  social: null,             // 회원 폰 배지 { unread(메시지), requests(받은 친구 신청), mail(안 읽은 메일), notices(안 읽은 공지) }
  socialEvent: null,        // 마지막 친구·메시지 소식 { type: 'friend' | 'dm' | 'mail', kind?, from?, msg?, mail?, seq } (열린 폰 화면이 새로 불러옴)
  mailPopups: [],           // ✉️ 오른쪽 위 새 메일 알림 [{ key, mail }] (MailPopups · 잠시 뒤 저절로 · X 로 바로 닫음)
};

let state = initial;
const subs = new Set();

function shallowEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}

export const ui = {
  get: () => state,
  setHudScale(value) {
    const hudScale = normalizeHudScale(value);
    ui.set({ hudScale });
    saveHudScale(hudScale);
  },
  // patch의 각 칸이 객체면 얕게 비교해서 바뀐 것만 반영
  set(patch) {
    let changed = false;
    const next = { ...state };
    for (const [k, v] of Object.entries(patch)) {
      if (shallowEqual(state[k], v)) continue;
      next[k] = v; changed = true;
    }
    if (!changed) return;
    state = next;
    for (const fn of subs) fn();
  },
  // 객체 칸 일부만 바꾸기: ui.merge('hud', { zone: '남산' })
  merge(key, patch) { ui.set({ [key]: { ...(state[key] || {}), ...patch } }); },
  subscribe(fn) { subs.add(fn); return () => subs.delete(fn); },
};

export function useUi(select) {
  return useSyncExternalStore(ui.subscribe, () => select(state));
}

// 미니게임 공통 표시줄 (base.js에서 씀)
export const miniHud = (patch) => ui.merge('mini', patch);
export const countdown = (text) => ui.set({ countdown: text });

// ✉️ 새 메일 알림 (오른쪽 위): 최근 MAIL_POPUP_MAX 통만 쌓음 · 닫기는 MailPopups 가 (시간 끝 · X)
//  mail = { kind, title, body, app? } — 받은 메일 말고 친구 · 꽃다발 소식도 같은 모양 (app: 누르면 열 폰 앱)
const MAIL_POPUP_MAX = 3;
let mailPopupKey = 0;
export function mailPopup(mail) {
  ui.set({ mailPopups: [...state.mailPopups, { key: ++mailPopupKey, mail }].slice(-MAIL_POPUP_MAX) });
}
export function dismissMailPopup(key) {
  ui.set({ mailPopups: state.mailPopups.filter((p) => p.key !== key) });
}

// 🎉 퀘스트 완료 연출: 가운데 완료 카드 + 냥이 HUD 냥 칸으로 날아감 + 받은 퀘스트 목록에 ✓ 줄 (QuestComplete.jsx · QuestTracker)
//  보상은 서버가 준 값 그대로 (grantedCoins) · 칸이 하나라 연달아 끝내면 마지막 것만 보임
//  메인 미션 단계 · 주민 부탁도 같은 카드: heading('미션 완료!') · kicker('MAIN MISSION') · next(다음 미션) · note(냥 없을 때 한 줄)
export const QUEST_DONE_MS = 3200;
let questDoneT = 0, questDoneId = 0;
//  theme('jackpot'): 숨은 미션 — 보라 · 금빛 잭팟 카드 (전구 테두리 · 777)
//  미니게임 중(mode 'mini') · 결과 창이 떠 있을 때 끝난 미션은 카드가 안 보이는 채로 사라지므로 미뤄 두었다가
//  섬(world · interior)으로 돌아오고 결과 창을 닫으면 그때 띄운다 (1102: 댄스 챌린지 뒤 다음 미션으로 넘어가 있는데 팝업이 없었음)
let questDoneHeld = null;
export const questDoneVisible = (s = state) => (s.mode === 'world' || s.mode === 'interior') && !s.result;
function showQuestDone(card) {
  ui.set({ questDone: { id: ++questDoneId, ...card } });
  clearTimeout(questDoneT);
  questDoneT = setTimeout(() => ui.set({ questDone: null }), QUEST_DONE_MS);
}
export function questCompleted({ code = null, title, coins = 0, icon = '⭐', heading = '퀘스트 완료!', kicker = 'QUEST CLEAR', next = null, note = null, theme = null }) {
  const card = { code, title, coins, icon, heading, kicker, next, note, theme };
  if (questDoneVisible()) showQuestDone(card); else questDoneHeld = card; // 여러 개가 밀리면 마지막 것 (카드 칸이 하나)
}
ui.subscribe(() => {
  if (!questDoneHeld || !questDoneVisible()) return;
  const card = questDoneHeld; questDoneHeld = null;
  setTimeout(() => showQuestDone(card), 350); // 화면 전환(페이드)이 끝난 뒤
});

let toastT = 0, toastId = 0;
export function toast(msg, ms = 2600) {
  ui.set({ toast: { msg, id: ++toastId } });
  clearTimeout(toastT);
  toastT = setTimeout(() => ui.set({ toast: null }), ms);
}
