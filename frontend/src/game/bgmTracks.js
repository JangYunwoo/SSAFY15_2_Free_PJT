// 🎵 장소별 배경음악 곡 목록 (bgm.js 플레이어 · 크레딧 화면 · CREDITS.md 가 같은 목록)
//  파일: public/audio/bgm (BASE_URL 기준 · 원본 references/bgm 을 128kbps 로 다시 인코딩)
//  다섯 곡 모두 Kevin MacLeod (incompetech.com) · CC BY 4.0 → 크레딧 화면에 출처 표기
export const BGM_TRACKS = Object.freeze([
  { id: 'town', title: 'Wholesome', place: '마을 · 서울섬 야외', file: 'audio/bgm/town-wholesome.mp3' },
  { id: 'lounge', title: 'Bossa Antigua', place: '건물 안 (카지노 빼고)', file: 'audio/bgm/lounge-bossa-antigua.mp3' },
  { id: 'island', title: 'Island Meet and Greet', place: '강원 아일랜드 · 농장섬 · 바다', file: 'audio/bgm/island-meet-and-greet.mp3' },
  { id: 'casino', title: 'Deadly Roulette', place: '카지노', file: 'audio/bgm/casino-deadly-roulette.mp3' },
  { id: 'driving', title: 'Cool Blast', place: '운전 · 레이싱 센터', file: 'audio/bgm/driving-cool-blast.mp3' },
]);
export const BGM_TRACK = Object.freeze(Object.fromEntries(BGM_TRACKS.map((t) => [t.id, t])));

export const BGM_CREDIT = Object.freeze({
  author: 'Kevin MacLeod',
  site: 'incompetech.com',
  siteUrl: 'https://incompetech.com',
  license: 'Licensed under Creative Commons: By Attribution 4.0 License',
  licenseUrl: 'http://creativecommons.org/licenses/by/4.0/',
});
