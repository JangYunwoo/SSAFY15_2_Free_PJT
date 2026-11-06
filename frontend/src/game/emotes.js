// ============================================================
//  감정 표현 (채팅 옆 버튼 · 서버 Island.EMOTES 와 같은 id) — three 없이 (node --test)
//  - main: 채팅 옆에 늘 보이는 버튼 · 나머지는 "더보기"로 펼침
//  - secs: 머리 위 말풍선 · 몸 동작 시간 (몸 동작은 character.js emotePose)
//  새 id 를 넣으면 backend Island.EMOTES 에도 같이 넣어야 함 (서버가 모르는 id 는 버림)
// ============================================================
export const EMOTE_LIST = Object.freeze([
  { id: 'wave', icon: '👋', label: '인사', secs: 2.6, main: true },
  { id: 'heart', icon: '❤️', label: '하트', secs: 2.6, main: true },
  { id: 'laugh', icon: '😆', label: '웃음', secs: 2.4, main: true },
  { id: 'wow', icon: '❗', label: '놀람', secs: 2.0, main: true },
  { id: 'clap', icon: '👏', label: '박수', secs: 2.4 },
  { id: 'bow', icon: '🙇', label: '꾸벅', secs: 2.0 },
  { id: 'dance', icon: '💃', label: '춤', secs: 4.0 },
  { id: 'hooray', icon: '🎉', label: '만세', secs: 2.2 },
  { id: 'sad', icon: '😢', label: '시무룩', secs: 3.0 },
  { id: 'think', icon: '🤔', label: '갸웃', secs: 3.0 },
].map((e) => Object.freeze(e)));

export const EMOTES = Object.freeze(Object.fromEntries(EMOTE_LIST.map((e) => [e.id, e.icon])));
export const EMOTE_LABEL = Object.freeze(Object.fromEntries(EMOTE_LIST.map((e) => [e.id, e.label])));

// 채팅 춤: 채팅에 이 말을 치면 (대소문자 무관 · 문장 안에 있어도) 말풍선은 그대로 · 몸만 춤춤
//  서버를 거치지 않음 — 채팅을 받은 사람마다 같은 말을 보고 그 주민을 춤추게 함 (그래서 Island.EMOTES 에 넣지 않음)
export const CHAT_DANCES = Object.freeze([
  Object.freeze({ id: 'sobad', match: /she['’]?s\s+so\s+bad/i, secs: 3.0 }), // 오른손 가슴 앞 · 가슴만 둥다다당 펌핑
]);
export const chatDance = (text) => (typeof text === 'string' && CHAT_DANCES.find((d) => d.match.test(text))?.id) || null;

export const emoteSecs = (id) => (EMOTE_LIST.find((e) => e.id === id) ?? CHAT_DANCES.find((d) => d.id === id))?.secs ?? 2.6;

// 지금 하고 있는 감정 표현 { id, age(초) } · 끝났으면 null (내 캐릭터 · 다른 주민 같은 계산)
export function emoteNow(e, nowMs) {
  if (!e) return null;
  const age = (nowMs - e.at) / 1000;
  return age >= 0 && age < emoteSecs(e.id) ? { id: e.id, age } : null;
}
