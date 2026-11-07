// 🎵 장소별 배경음악 곡 목록 (bgm.js 플레이어 · 크레딧 화면 · CREDITS.md 가 같은 목록)
//  파일: public/audio/bgm (BASE_URL 기준 · 원본 references/bgm 을 128kbps 로 다시 인코딩)
//  여섯 곡 모두 Kevin MacLeod (incompetech.com) · CC BY 4.0 → 크레딧 화면에 출처 표기
//  level: 곡 음량 배율 (설정 음량 × level · 없으면 1) · fatigue: false 면 피로 방지로 줄이지 않음
//  fresh: 새로 고를 때마다 처음부터 (떠나며 줄어드는 도중에 다시 와도 이어서 틀지 않음)
// 첫 튜토리얼 곡 음량 배율: 기본 설정 음량(0.5)에서 0.35 로 들림 (음악 끄기 · 음량 설정은 그대로 따름)
export const TUTORIAL_BGM_LEVEL = 0.7;
export const BGM_TRACKS = Object.freeze([
  { id: 'town', placeKey: 'bgmPlaceTown', title: 'Wholesome', place: '마을 · 서울섬 야외', file: 'audio/bgm/town-wholesome.mp3' },
  { id: 'lounge', placeKey: 'bgmPlaceLounge', title: 'Bossa Antigua', place: '건물 안 (카지노 빼고)', file: 'audio/bgm/lounge-bossa-antigua.mp3' },
  { id: 'island', placeKey: 'bgmPlaceIsland', title: 'Island Meet and Greet', place: '강원 아일랜드 · 농장섬 · 바다', file: 'audio/bgm/island-meet-and-greet.mp3', level: 0.8 },
  { id: 'casino', placeKey: 'bgmPlaceCasino', title: 'Deadly Roulette', place: '카지노', file: 'audio/bgm/casino-deadly-roulette.mp3' },
  { id: 'driving', placeKey: 'bgmPlaceDriving', title: 'Cool Blast', place: '운전 · 레이싱 센터', file: 'audio/bgm/driving-cool-blast.mp3' },
  { id: 'tutorial', placeKey: 'bgmPlaceTutorial', title: 'Plain Loafer', place: '첫 튜토리얼', file: 'audio/bgm/tutorial-plain-loafer.mp3', level: TUTORIAL_BGM_LEVEL, fatigue: false, fresh: true },
]);
export const BGM_TRACK = Object.freeze(Object.fromEntries(BGM_TRACKS.map((t) => [t.id, t])));

export const BGM_CREDIT = Object.freeze({
  author: 'Kevin MacLeod',
  site: 'incompetech.com',
  siteUrl: 'https://incompetech.com',
  license: 'Licensed under Creative Commons: By Attribution 4.0 License',
  licenseUrl: 'http://creativecommons.org/licenses/by/4.0/',
});
