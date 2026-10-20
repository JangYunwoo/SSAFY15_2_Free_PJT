// ============================================================
//  화면 설정 (미니게임 "손으로 하기" 켜기 등)
//  브라우저에 따로 저장하지 않음: 회원이면 save.js 가 서버 프로필(settings)과 맞춰 두고, 손님은 이번 판만
// ============================================================
const values = {};
let changed = null;

export const prefs = {
  get: (key) => values[key],
  set(key, value) {
    if (values[key] === value) return;
    values[key] = value;
    changed?.();
  },
  // 로그인·로그아웃할 때 통째로 바꿈 (서버에서 받은 settings)
  replace(next) {
    for (const k of Object.keys(values)) delete values[k];
    Object.assign(values, next);
  },
  all: () => ({ ...values }),
  onChange(fn) { changed = fn; },
};
