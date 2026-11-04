import { useSyncExternalStore } from 'react';

export const LANGUAGES = [
  { code: 'ko', label: '한국어', flag: '/flags/kr.svg' },
  { code: 'en', label: 'English', flag: '/flags/us.svg' },
];
const COPY = {
  ko: { language: '언어', loading: '동글서울을 불러오는 중…', canvas: '동글서울 3D 화면. WASD 또는 클릭으로 이동, 드래그로 시점 회전', kicker: '함께 사는 동글동글 주민 생활', continue: '이어하기', choose: '회원 모습 고르기', loginNoteGitlab: '아이디·비밀번호 또는 GitLab 계정으로 로그인할 수 있어요.', loginNote: '아이디와 비밀번호로 로그인하거나 새로 가입할 수 있어요.', nicknamePending: '닉네임 미설정', honorific: ' 님', logout: '로그아웃', login: '아이디 로그인', signup: '회원가입', gitlab: 'GitLab로 로그인 · 가입', credits: '크레딧', enterContinue: 'Enter 이어하기', enterStart: 'Enter 시작', loginRequired: '로그인이 필요해요', playTime: '누적 플레이 시간', currency: '냥' },
  en: { language: 'Language', loading: 'Loading Donggle Seoul…', canvas: 'Donggle Seoul 3D view. Move with WASD or click, drag to rotate the camera.', kicker: 'A round little life we share together', continue: 'Continue', choose: 'Choose resident appearance', loginNoteGitlab: 'Sign in with an ID and password or a GitLab account.', loginNote: 'Sign in with an ID and password or create a new account.', nicknamePending: 'Nickname not set', honorific: '', logout: 'Log out', login: 'Sign in', signup: 'Create account', gitlab: 'Continue with GitLab', credits: 'Credits', enterContinue: 'Enter to continue', enterStart: 'Enter to start', loginRequired: 'Sign in required', playTime: 'Total play time', currency: 'Nyang' },
};

const storage = globalThis.localStorage;
const detected = storage?.getItem('language') || (globalThis.navigator?.language?.toLowerCase().startsWith('ko') ? 'ko' : 'en');
let language = COPY[detected] ? detected : 'ko';
const listeners = new Set();
const applyLanguage = () => { if (globalThis.document?.documentElement) globalThis.document.documentElement.lang = language; };
applyLanguage();

export const i18n = {
  get: () => language,
  set(next) { if (!COPY[next] || next === language) return; language = next; storage?.setItem('language', next); applyLanguage(); for (const listener of listeners) listener(); },
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  t(key) { return COPY[language]?.[key] || COPY.ko[key] || key; },
};

export function useI18n() {
  const current = useSyncExternalStore(i18n.subscribe, i18n.get, i18n.get);
  return { language: current, setLanguage: i18n.set, t: i18n.t };
}
