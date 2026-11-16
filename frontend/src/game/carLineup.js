// ============================================================
//  자동차 매장 라인업 (부릉부릉 자동차 매장 · 에이전트도 사서 탄다)
//  - 열쇠(key) = 서버 vehicle_models.model_code = appearance.realModel (같은 값)
//  - 모양은 carShapes.buildCarShape 가 spec 으로 그 자리에서 만든다 (GLB 파일 없음)
//  - 실제 회사 이름 · 로고는 쓰지 않는다: 그 나라 · 그 장르 느낌의 모양에 지어낸 이름
//  - category: korean(국산 느낌) · foreign(외제차 느낌) · game(게임 차)
//  - 등급은 모두 고급(4800냥 · 이탈리아 V8 과 같은 값): 첫 차 값(경제 모델 firstCar)을 바꾸지 않는다
//    순서 = 매장 정렬 순서. 실용차 → 스포티 → 게임 차 (에이전트 목표 등급 practical · sporty · super 가 앞 · 가운데 · 뒤를 고른다)
//  - 서버 행은 마이그레이션(V…__car_lineup_*.sql)이 넣는다. 둘이 맞는지 tests/carLineup.test.js 가 본다
// ============================================================

import { MORE_LINEUP } from './carLineupMore.js';

export const CAR_CATEGORIES = Object.freeze(['korean', 'foreign', 'game']);

// 손으로 만든 첫 10대 (나머지는 carLineupMore.js · scripts/gen-car-lineup.mjs 가 만든다)
export const HAND_LINEUP = Object.freeze([
  // ---- 국산 느낌 ----
  { key: 'kr-kei-ttokttok', name: '똑똑이 경차', category: 'korean', bodyClass: 'KEI', grade: 'PREMIUM',
    spec: { L: 2.24, W: 1.46, r: 0.23, c: 0.14, wb: 1.5, nose: 0.5, cowl: 0.66, deck: 0.7, tail: 0.66, hood: 0.36, trunk: 0.08,
      roof: 1.32, aRun: 0.32, cRun: 0.04, noseRake: 0.06, tailRake: 0.02, hoodCurve: 0.8, round: 0.08, cab: 0.9, pillars: 1,
      grille: 1, lights: 'round', extras: ['mirrors'] } },
  { key: 'kr-sedan-hangang', name: '한강 세단', category: 'korean', bodyClass: 'SEDAN', grade: 'PREMIUM',
    spec: { L: 2.68, W: 1.62, r: 0.26, c: 0.15, wb: 1.66, nose: 0.5, cowl: 0.7, deck: 0.74, tail: 0.68, hood: 0.78, trunk: 0.48,
      roof: 1.15, aRun: 0.42, cRun: 0.36, noseRake: 0.1, tailRake: 0.06, hoodCurve: 0.55, round: 0.06, cab: 0.86, pillars: 1,
      grille: 2, lights: 'strip', extras: ['mirrors'] } },
  { key: 'kr-suv-bukhansan', name: '북한산 SUV', category: 'korean', bodyClass: 'SUV', grade: 'PREMIUM',
    spec: { L: 2.62, W: 1.7, r: 0.31, c: 0.24, wb: 1.62, nose: 0.74, cowl: 0.88, deck: 0.94, tail: 0.9, hood: 0.62, trunk: 0.1,
      roof: 1.34, aRun: 0.36, cRun: 0.08, noseRake: 0.05, tailRake: 0.03, hoodCurve: 0.6, round: 0.06, cab: 0.88, pillars: 2,
      grille: 2, lights: 'bar', extras: ['rack', 'flares', 'mirrors', 'skirts'] } },

  // ---- 외제차 느낌 ----
  { key: 'de-sedan-autobahn', name: '아우토반 세단', category: 'foreign', bodyClass: 'SEDAN', grade: 'PREMIUM',
    spec: { L: 2.7, W: 1.66, r: 0.27, c: 0.14, wb: 1.74, wo: -0.04, nose: 0.48, cowl: 0.68, deck: 0.72, tail: 0.66, hood: 0.86, trunk: 0.46,
      roof: 1.1, aRun: 0.46, cRun: 0.42, noseRake: 0.08, tailRake: 0.05, hoodCurve: 0.45, round: 0.05, cab: 0.84, pillars: 1,
      grille: 3, lights: 'slit', extras: ['mirrors', 'exhaust'] } },
  { key: 'us-muscle-route66', name: '루트66 머슬', category: 'foreign', bodyClass: 'SPORTS', grade: 'PREMIUM',
    spec: { L: 2.7, W: 1.72, r: 0.28, c: 0.13, wb: 1.66, wo: -0.06, nose: 0.52, cowl: 0.66, deck: 0.66, tail: 0.64, hood: 1.0, trunk: 0.3,
      roof: 1.0, aRun: 0.4, cRun: 0.62, noseRake: 0.02, tailRake: 0.02, hoodCurve: 0.2, round: 0.035, cab: 0.82, pillars: 0,
      grille: 2, lights: 'round', extras: ['stripe', 'scoop', 'exhaust', 'lip', 'hoodPins'] } },
  { key: 'jp-box-sakura', name: '사쿠라 박스카', category: 'foreign', bodyClass: 'KEI', grade: 'PREMIUM',
    spec: { L: 2.3, W: 1.5, r: 0.23, c: 0.14, wb: 1.56, nose: 0.6, cowl: 0.7, deck: 0.7, tail: 0.68, hood: 0.22, trunk: 0.06,
      roof: 1.34, aRun: 0.14, cRun: 0.02, noseRake: 0.03, tailRake: 0.0, hoodCurve: 0.9, round: 0.045, cab: 0.94, pillars: 2,
      grille: 0, lights: 'square', extras: ['twoTone', 'mirrors'] } },
  { key: 'us-pickup-ranch', name: '목장 픽업', category: 'foreign', bodyClass: 'SUV', grade: 'PREMIUM',
    spec: { L: 2.7, W: 1.72, r: 0.31, c: 0.24, wb: 1.76, wo: -0.04, nose: 0.76, cowl: 0.86, deck: 0.86, tail: 0.86, hood: 0.66, trunk: 0.98,
      roof: 1.32, aRun: 0.26, cRun: 0.0, noseRake: 0.02, tailRake: 0.0, hoodCurve: 0.7, round: 0.04, cab: 0.9, pillars: 1,
      grille: 2, lights: 'square', extras: ['bed', 'bullbar', 'flares', 'mirrors'] } },

  // ---- 게임 차 ----
  { key: 'gm-gt-thunder', name: '썬더 GT 레이서', category: 'game', bodyClass: 'SPORTS', grade: 'PREMIUM',
    spec: { L: 2.7, W: 1.74, r: 0.27, c: 0.08, wb: 1.7, wo: -0.05, nose: 0.34, cowl: 0.56, deck: 0.62, tail: 0.6, hood: 0.92, trunk: 0.4,
      roof: 0.94, aRun: 0.46, cRun: 0.5, noseRake: 0.26, tailRake: 0.04, hoodCurve: 0.3, round: 0.04, cab: 0.76, pillars: 0,
      grille: 1, lights: 'slit', extras: ['wing', 'skirts', 'stripe', 'flares', 'sideVents', 'exhaust'] } },
  { key: 'gm-future-neon', name: '네온 퓨처카', category: 'game', bodyClass: 'SPORTS', grade: 'PREMIUM',
    spec: { L: 2.68, W: 1.7, r: 0.26, c: 0.1, wb: 1.64, nose: 0.4, cowl: 0.56, deck: 0.64, tail: 0.6, hood: 0.84, trunk: 0.6,
      roof: 0, aRun: 0.3, cRun: 0.3, noseRake: 0.3, tailRake: 0.12, hoodCurve: 0.0, round: 0.03, cab: 0.72, pillars: 0,
      grille: 0, lights: 'strip', extras: ['canopy', 'fins', 'skirts', 'sideVents'] } },
  { key: 'gm-jelly-bubble', name: '젤리 버블카', category: 'game', bodyClass: 'KEI', grade: 'PREMIUM',
    spec: { L: 2.04, W: 1.5, r: 0.25, c: 0.12, wb: 1.3, nose: 0.5, cowl: 0.62, deck: 0.62, tail: 0.5, hood: 0.4, trunk: 0.3,
      roof: 1.2, aRun: 0.4, cRun: 0.36, noseRake: 0.16, tailRake: 0.16, hoodCurve: 1.0, round: 0.13, cab: 0.82, pillars: 0,
      grille: 0, lights: 'round', extras: ['twoTone', 'beacon'] } },
]);

export const CAR_LINEUP = Object.freeze([...HAND_LINEUP, ...MORE_LINEUP]);
export const LINEUP_BY_KEY = Object.freeze(Object.fromEntries(CAR_LINEUP.map((c) => [c.key, c])));
export const lineupCar = (key) => (key && LINEUP_BY_KEY[key]) || null;
