// ============================================================
//  재회 대화 (REUNION_TALK) 고정 대본 · 스토리 프로필 저장소
//  - 대사 · 선택지 · 고정 리액션은 docs/designs/main-story-v2-script.md 1-2 그대로 (LLM 미사용)
//  - 직접 입력은 이 단계에서 LLM 을 쓰지 않으므로 ⛑ 대체 리액션을 쓴다
//  - 프로필은 서버 player_profiles.story (GET/PUT/DELETE /me/story-profile · POST /story/reunion)
// ============================================================
import { storyApi } from '../api/storyApi.js';
import { mainStory } from './mainStory.js';

export const NICK_MAX = 8;
export const MEMORY_MAX = 30;

const fill = (text, { name = '', nick = '' } = {}) => text.replaceAll('{name}', name).replaceAll('{nick}', nick || name);

export const REUNION_SCRIPT = Object.freeze({
  opening: ['야… {name}? 진짜 너야? 와 진짜 오랜만이다!! 하나도 안 변했네 ㅋㅋ', '근데 잠깐, 나 너 뭐라고 불렀더라? 갑자기 기억이 안 나네 ㅋㅋㅋ'],
  nameChoice: '{name} 그대로',
  nameReaction: '맞다맞다, {name}! 그냥 이름 불렀지 ㅋㅋ',
  nickChoice: `별명 직접 입력 (${NICK_MAX}자)`,
  nickReaction: '아 맞다 {nick}!! 그거였지 ㅋㅋㅋ 오랜만에 부르니까 웃기다',
  memoryQuestion: '{nick}, 우리 어릴 때 제일 기억나는 거 뭐야? 난 아직도 가끔 생각나는데.',
  memoryTextChoice: `직접 입력 (${MEMORY_MAX}자)`,
  memoryTextReaction: 'ㅋㅋㅋ 그거 아직도 기억나! 진짜 그땐 그게 세상에서 제일 재밌었지',
  closing: '하… 진짜 반갑다. 서울섬 처음이지? 내가 다 보여 줄게. 일단 광장부터 한 바퀴 돌자!',
  // 1장 시작을 지난 옛 계정의 한 번짜리 재회: 광장 산책 대신 지금 생활을 응원한다
  legacyClosing: '하… 진짜 반갑다. 서울섬 생활 잘하고 있지? 필요한 거 있으면 언제든 나한테 말해!',
  skip: 'ㅋㅋ 할 얘기 너무 많으니까 걸으면서 하자!',
  skipLabel: '건너뛰기',
});

/** 어릴 적 추억 선택지 [코드, 선택지 문구, 고정 리액션]. NONE = 말 안 할래 (추억은 비움) */
export const MEMORY_CHOICES = Object.freeze([
  ['CREEK_FISHING', '개울에서 물고기 잡기', 'ㅋㅋㅋ 너 그때 신발 한 짝 떠내려 보냈잖아! 맞지?'],
  ['SOCCER_TILL_DUSK', '해 질 때까지 공 차기', '맞다맞다, 엄마가 밥 먹으라고 부를 때까지 찼지. 너 슛 진짜 셌어'],
  ['TTEOKBOKKI_STAMPS', '떡볶이집 도장 깨기', '야 그 도장판 아직 있을걸? 열 개 모으면 한 접시 공짜였는데 ㅋㅋ'],
  ['SECRET_BASE', '비밀기지 만들기', '그 뒷산 비밀기지! 우리 거기다 뭐 묻어 놨던 것 같은데… 기억나?'],
]);
export const MEMORY_NONE = Object.freeze(['NONE', '말 안 할래', 'ㅋㅋ 너무 많아서 못 고르지? 나도 그래']);

/**
 * 화면 글은 번역 키(reunion*)로 보여 준다. 한국어 값은 위 대본과 글자 하나까지 같다 (테스트가 지킴).
 * 아래 함수에 t(번역 함수)를 넘기면 번역 키 글, 안 넘기면 대본 그대로.
 */
export const REUNION_KEYS = Object.freeze({
  opening: ['reunionOpening1', 'reunionOpening2'],
  nameChoice: 'reunionNameChoice', nameReaction: 'reunionNameReaction', nickChoice: 'reunionNickChoice', nickReaction: 'reunionNickReaction',
  memoryQuestion: 'reunionMemoryQuestion', memoryTextChoice: 'reunionMemoryTextChoice', memoryTextReaction: 'reunionMemoryTextReaction',
  closing: 'reunionClosing', legacyClosing: 'reunionLegacyClosing', skip: 'reunionSkip', skipLabel: 'reunionSkipLabel',
});
/** 추억 선택지 코드 → [선택지 번역 키, 리액션 번역 키] */
export const MEMORY_KEYS = Object.freeze({
  CREEK_FISHING: ['reunionMemoryCreek', 'reunionMemoryCreekReply'],
  SOCCER_TILL_DUSK: ['reunionMemorySoccer', 'reunionMemorySoccerReply'],
  TTEOKBOKKI_STAMPS: ['reunionMemoryTteokbokki', 'reunionMemoryTteokbokkiReply'],
  SECRET_BASE: ['reunionMemorySecretBase', 'reunionMemorySecretBaseReply'],
  NONE: ['reunionMemoryNone', 'reunionMemoryNoneReply'],
});
const scriptValues = (key, names = {}) => ({ name: names.name || '', nick: names.nick || names.name || '', max: key === 'nickChoice' ? NICK_MAX : MEMORY_MAX });

/** 대본 한 줄 (빈칸 {name} · {nick} 채움) */
export function reunionLine(key, names, t = null) { return t ? t(REUNION_KEYS[key], scriptValues(key, names)) : fill(REUNION_SCRIPT[key], names); }

/** 첫인사 두 줄 */
export function openingLines(names, t = null) {
  return t ? REUNION_KEYS.opening.map((key) => t(key, scriptValues('opening', names))) : REUNION_SCRIPT.opening.map((line) => fill(line, names));
}

/** 호칭 리액션: 이름 그대로면 이름 리액션, 별명이면 ⛑ 고정 리액션 */
export function nickReaction(nick, names, t = null) {
  return nick ? reunionLine('nickReaction', { ...names, nick }, t) : reunionLine('nameReaction', names, t);
}

/** 추억 리액션: 선택지 코드면 그 고정 리액션, 직접 입력이면 ⛑ 고정 리액션, 말 안 할래면 그 리액션 */
export function memoryReaction(choice, t = null) {
  if (choice?.text) return t ? t(REUNION_KEYS.memoryTextReaction) : REUNION_SCRIPT.memoryTextReaction;
  const known = MEMORY_CHOICES.find(([code]) => code === choice?.code);
  if (t) return t(MEMORY_KEYS[known ? known[0] : MEMORY_NONE[0]][1]);
  if (choice?.code === MEMORY_NONE[0]) return MEMORY_NONE[2];
  return known?.[2] || MEMORY_NONE[2];
}

/** 추억 선택지 문구 (코드 → 글) */
export function memoryLabel(code, t = null) {
  const keys = MEMORY_KEYS[code];
  if (!keys) return null;
  return t ? t(keys[0]) : [...MEMORY_CHOICES, MEMORY_NONE].find(([c]) => c === code)?.[1];
}

/** 레미 대화 선택지 [서버에 저장하는 값(한국어 그대로), 번역 키] — 저장 값은 NPC 대화가 그대로 읽으므로 바꾸지 않는다 */
export const REMI_HOBBIES = Object.freeze([['노래하기', 'remiTalkHobbySing'], ['게임하기', 'remiTalkHobbyGame'], ['산책하기', 'remiTalkHobbyWalk'], ['말 안 할래', 'remiTalkNone']]);
export const REMI_RESTS = Object.freeze([['음악 듣기', 'remiTalkRestMusic'], ['낮잠 자기', 'remiTalkRestNap'], ['친구 만나기', 'remiTalkRestFriends'], ['말 안 할래', 'remiTalkNone']]);

/** 글자 수 (한글 · 이모지 한 글자 = 1) */
export const charCount = (text) => [...(text || '')].length;
/** 앞뒤 공백 자르고 줄바꿈 접기 (서버와 같은 규칙) */
export const tidy = (text) => (text || '').trim().replace(/\s+/g, ' ');

/** POST /story/reunion 본문 */
export function reunionBody({ nick, memory, skip } = {}) {
  if (skip) return { skip: true };
  const body = {};
  if (nick) body.nickname = tidy(nick);
  if (memory?.text) body.memoryText = tidy(memory.text);
  else if (memory?.code) body.memoryChoice = memory.code;
  return body;
}

// --- 설정 화면 '내 이야기' ------------------------------------------------

/** 칸 → [이름, 최대 글자 수 | 선택지]. 순서대로 보여 준다 */
export const PROFILE_FIELDS = Object.freeze([
  ['nickname', '김싸피가 부르는 호칭', NICK_MAX],
  ['memory', '어릴 적 추억', MEMORY_MAX],
  ['hobby', '취미', 20],
  ['rest', '쉴 때 하는 것', 20],
  ['food', '좋아하는 음식', 20],
  ['dream', '꿈', 20],
  ['dreamMood', '요즘 꿈 상태', [['GOOD', '잘 되는 중'], ['STRUGGLING', '고생 중'], ['SEARCHING', '아직 찾는 중']]],
  ['reason', '서울 온 이유', 30],
  ['mbti', 'MBTI', 'ISTJ ISFJ INFJ INTJ ISTP ISFP INFP INTP ESTP ESFP ENFP ENTP ESTJ ESFJ ENFJ ENTJ'.split(' ').map((t) => [t, t])],
  ['travel', '여행 · 가 본 곳', 20],
]);

/** 저장된 값 → 보여 줄 글 (선택지 코드는 문구로) */
export function profileValueLabel(field, value) {
  if (!value) return '';
  if (field === 'memory') return MEMORY_CHOICES.find(([code]) => code === value)?.[1] || value;
  const options = PROFILE_FIELDS.find(([key]) => key === field)?.[2];
  if (Array.isArray(options)) return options.find(([code]) => code === value)?.[1] || value;
  return value;
}

/** 저장된 칸 목록 [{ field, label, value, text, max | options }] */
export function profileRows(profile) {
  return PROFILE_FIELDS.filter(([field]) => profile?.[field]).map(([field, label, rule]) => ({
    field, label, value: profile[field], text: profileValueLabel(field, profile[field]),
    ...(Array.isArray(rule) ? { options: rule } : { max: rule }),
  }));
}

// --- 저장소 -----------------------------------------------------------------

export class StoryProfileStore {
  constructor(api = storyApi, story = mainStory) {
    this.api = api; this.story = story; this.owner = null; this.profile = null; this.flight = null; this.listeners = new Set();
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  get = () => this.profile;
  emit() { for (const fn of this.listeners) fn(this.profile); }
  adopt(profile, owner = this.owner) {
    if (owner !== this.owner) return this.profile;
    this.profile = profile || null;
    this.story?.setNick?.(this.profile?.nickname || null);
    this.emit(); return this.profile;
  }
  /** 회원(owner)의 프로필을 한 번 불러온다 (주인이 바뀌면 다시) */
  load(owner) {
    if (!owner) return Promise.resolve(null);
    if (owner !== this.owner) { this.owner = owner; this.profile = null; this.flight = null; this.story?.setNick?.(null); }
    if (this.profile) return Promise.resolve(this.profile);
    if (!this.flight) {
      const request = this.api.storyProfile().then((p) => this.adopt(p, owner)).finally(() => { if (this.flight === request) this.flight = null; });
      this.flight = request;
    }
    return this.flight;
  }
  /** 재회 대화 저장 (건너뛰기 포함) → 메인 스토리 단계도 함께 갱신 */
  async reunion(choice) {
    const owner = this.owner;
    const result = await this.api.reunion(reunionBody(choice));
    if (result?.mainStory) this.story?.adopt?.(result.mainStory);
    return this.adopt(result?.profile, owner);
  }
  async update(field, value) { const owner = this.owner; return this.adopt(await this.api.updateStoryProfile({ [field]: value }), owner); }
  async remove(field) { const owner = this.owner; return this.adopt(await this.api.deleteStoryProfileField(field), owner); }
}

export const storyProfile = new StoryProfileStore();

/** 옛 계정 한 번짜리 재회 모달을 띄울까: 1장 시작(김싸피 만나기 · 재회 대화)을 지났는데 재회를 안 했을 때 */
export function needsLegacyReunion(snapshot, profile) {
  if (!snapshot?.enabled || !snapshot.enrolled || !profile || profile.reunionDone) return false;
  if (snapshot.status === 'PAUSED') return false;
  return !(snapshot.currentChapter === 1 && ['ARRIVE_GWANGHWAMUN', 'REUNION_TALK'].includes(snapshot.currentStep));
}
