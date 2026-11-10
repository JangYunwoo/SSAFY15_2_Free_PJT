// ============================================================
//  내 이야기 (폰 설정 '내 이야기' · StoryProfileList): 주민들이 기억하는 고향 친구 프로필 저장소
//  - 프로필은 서버 player_profiles.story (GET/PUT/DELETE /me/story-profile)
// ============================================================
import { storyApi } from '../api/storyApi.js';

export const NICK_MAX = 8;
export const MEMORY_MAX = 30;

/** 어릴 적 추억 선택지 [코드, 선택지 문구] (예전 재회 대화에서 고른 값을 문구로 보여 줌) */
export const MEMORY_CHOICES = Object.freeze([
  ['CREEK_FISHING', '개울에서 물고기 잡기'],
  ['SOCCER_TILL_DUSK', '해 질 때까지 공 차기'],
  ['TTEOKBOKKI_STAMPS', '떡볶이집 도장 깨기'],
  ['SECRET_BASE', '비밀기지 만들기'],
]);

/** 글자 수 (한글 · 이모지 한 글자 = 1) */
export const charCount = (text) => [...(text || '')].length;
/** 앞뒤 공백 자르고 줄바꿈 접기 (서버와 같은 규칙) */
export const tidy = (text) => (text || '').trim().replace(/\s+/g, ' ');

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
  constructor(api = storyApi) {
    this.api = api; this.owner = null; this.profile = null; this.flight = null; this.listeners = new Set();
  }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  get = () => this.profile;
  emit() { for (const fn of this.listeners) fn(this.profile); }
  adopt(profile, owner = this.owner) {
    if (owner !== this.owner) return this.profile;
    this.profile = profile || null;
    this.emit(); return this.profile;
  }
  /** 회원(owner)의 프로필을 한 번 불러온다 (주인이 바뀌면 다시) */
  load(owner) {
    if (!owner) return Promise.resolve(null);
    if (owner !== this.owner) { this.owner = owner; this.profile = null; this.flight = null; }
    if (this.profile) return Promise.resolve(this.profile);
    if (!this.flight) {
      const request = this.api.storyProfile().then((p) => this.adopt(p, owner)).finally(() => { if (this.flight === request) this.flight = null; });
      this.flight = request;
    }
    return this.flight;
  }
  async update(field, value) { const owner = this.owner; return this.adopt(await this.api.updateStoryProfile({ [field]: value }), owner); }
  async remove(field) { const owner = this.owner; return this.adopt(await this.api.deleteStoryProfileField(field), owner); }
}

export const storyProfile = new StoryProfileStore();
