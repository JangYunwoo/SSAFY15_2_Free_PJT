// 매장 라인업 늘리기: 장르(archetype) × 이름 낱말로 차를 만들어 src/game/carLineupMore.js 에 쓴다 (한 번 만들고 커밋)
//  node scripts/gen-car-lineup.mjs [총 대수=200]
//  - 이미 있는 차(carLineup.js 손으로 만든 차 + carLineupMore.js)는 그대로 두고 모자란 만큼만 뒤에 붙인다 (열쇠 · 모양이 바뀌지 않게)
//  - 같은 열쇠 · 같은 이름 · 같은 모양 지문(shapeSignature)은 다시 뽑는다 → 중복 없음
//  - 실제 회사 이름 · 로고 없음: 지명 · 형용사 + 차 종류
import { writeFileSync } from 'node:fs';
import { HAND_LINEUP } from '../src/game/carLineup.js';
import { MORE_LINEUP } from '../src/game/carLineupMore.js';
import { shapeSignature } from '../src/game/carShapes.js';

const TOTAL = Number(process.argv[2]) || 200;
const SHARE = { korean: 0.31, foreign: 0.39, game: 0.30 };

// [한글, 열쇠 낱말, (외제) 나라 앞글자]
const WORDS = {
  korean: [['한라', 'halla'], ['백두', 'baekdu'], ['설악', 'seorak'], ['남산', 'namsan'], ['광안', 'gwangan'], ['해운대', 'haeundae'], ['경포', 'gyeongpo'],
    ['제주', 'jeju'], ['독도', 'dokdo'], ['무등', 'mudeung'], ['지리', 'jiri'], ['속리', 'songni'], ['태백', 'taebaek'], ['소백', 'sobaek'], ['금강', 'geumgang'],
    ['마포', 'mapo'], ['성수', 'seongsu'], ['판교', 'pangyo'], ['송도', 'songdo'], ['인사', 'insa'], ['청계', 'cheonggye'], ['을지', 'eulji'], ['한남', 'hannam'],
    ['여의', 'yeoui'], ['잠실', 'jamsil'], ['노을', 'noeul'], ['아리', 'ari'], ['가람', 'garam'], ['누리', 'nuri'], ['보람', 'boram'], ['다솜', 'dasom'],
    ['미르', 'mireu'], ['한빛', 'hanbit'], ['새벽', 'saebyeok'], ['은하', 'eunha'], ['바다', 'bada'], ['하늘', 'haneul'], ['솔빛', 'solbit'], ['단풍', 'danpung'],
    ['동백', 'dongbaek'], ['무궁', 'mugung'], ['청풍', 'cheongpung'], ['서해', 'seohae'], ['동해', 'donghae'], ['남해', 'namhae'], ['울릉', 'ulleung'], ['안동', 'andong'],
    ['전주', 'jeonju'], ['경주', 'gyeongju'], ['강릉', 'gangneung'], ['포항', 'pohang'], ['목포', 'mokpo'], ['여수', 'yeosu'], ['춘천', 'chuncheon'], ['수원', 'suwon']],
  foreign: [['밀라노', 'milano', 'it'], ['토리노', 'torino', 'it'], ['로마', 'roma', 'it'], ['나폴리', 'napoli', 'it'], ['피렌체', 'firenze', 'it'], ['모데나', 'modena', 'it'],
    ['베를린', 'berlin', 'de'], ['뮌헨', 'munchen', 'de'], ['함부르크', 'hamburg', 'de'], ['슈투트', 'stutt', 'de'], ['라인', 'rhein', 'de'], ['쾰른', 'koln', 'de'],
    ['파리', 'paris', 'fr'], ['리옹', 'lyon', 'fr'], ['니스', 'nice', 'fr'], ['보르도', 'bordeaux', 'fr'], ['프로방스', 'provence', 'fr'],
    ['런던', 'london', 'uk'], ['옥스퍼드', 'oxford', 'uk'], ['브리스톨', 'bristol', 'uk'], ['에든버러', 'edinburgh', 'uk'], ['코츠월드', 'cotswold', 'uk'],
    ['디트로이트', 'detroit', 'us'], ['텍사스', 'texas', 'us'], ['네바다', 'nevada', 'us'], ['마이애미', 'miami', 'us'], ['시카고', 'chicago', 'us'], ['유타', 'utah', 'us'],
    ['몬태나', 'montana', 'us'], ['캘리포', 'cali', 'us'], ['브롱크스', 'bronx', 'us'],
    ['도쿄', 'tokyo', 'jp'], ['오사카', 'osaka', 'jp'], ['교토', 'kyoto', 'jp'], ['홋카이', 'hokkai', 'jp'], ['나고야', 'nagoya', 'jp'], ['요코하마', 'yokohama', 'jp'],
    ['스톡홀름', 'stockholm', 'se'], ['예테보리', 'goteborg', 'se'], ['오슬로', 'oslo', 'no'], ['헬싱키', 'helsinki', 'fi'],
    ['마드리드', 'madrid', 'es'], ['바르셀로나', 'barcelona', 'es'], ['리스본', 'lisboa', 'pt'], ['프라하', 'praha', 'cz'], ['빈', 'wien', 'at'], ['취리히', 'zurich', 'ch'],
    ['몬테카를로', 'montecarlo', 'mc'], ['시드니', 'sydney', 'au'], ['멜버른', 'melbourne', 'au']],
  game: [['네온', 'neon'], ['터보', 'turbo'], ['픽셀', 'pixel'], ['로켓', 'rocket'], ['젤리', 'jelly'], ['사이버', 'cyber'], ['코스믹', 'cosmic'], ['번개', 'bolt'],
    ['무지개', 'rainbow'], ['레트로', 'retro'], ['스텔스', 'stealth'], ['블레이즈', 'blaze'], ['프로스트', 'frost'], ['볼트', 'volt'], ['나이트로', 'nitro'], ['쇼크', 'shock'],
    ['팬텀', 'phantom'], ['오로라', 'aurora'], ['갤럭시', 'galaxy'], ['메테오', 'meteor'], ['캔디', 'candy'], ['푸딩', 'pudding'], ['마카롱', 'macaron'], ['솜사탕', 'cotton'],
    ['드래곤', 'dragon'], ['피닉스', 'phoenix'], ['타이탄', 'titan'], ['바이퍼', 'viper'], ['코브라', 'cobra'], ['샤크', 'shark'], ['울프', 'wolf'], ['호크', 'hawk'],
    ['아이언', 'iron'], ['크롬', 'chrome'], ['글리치', 'glitch'], ['아케이드', 'arcade'], ['보스', 'boss'], ['히어로', 'hero'], ['닌자', 'ninja'], ['사무라이', 'samurai'],
    ['토네이도', 'tornado'], ['썬더', 'thunder'], ['블리츠', 'blitz'], ['제트', 'jet'], ['퀘이사', 'quasar'], ['펄서', 'pulsar'], ['노바', 'nova'], ['코멧', 'comet']],
};

// 장르: 차종 · 이름 · 모양 값 범위 [최소, 최대] · 덧붙이는 부품 · 등
const R = (a, b) => [a, b];
const ARCH = {
  kei: { cls: 'KEI', ko: '경차', slug: 'kei', L: R(2.1, 2.34), W: R(1.42, 1.52), r: R(0.22, 0.25), c: R(0.12, 0.16), nose: R(0.45, 0.58), cowlUp: R(0.1, 0.16), deckUp: R(0, 0.06),
    hood: R(0.28, 0.42), trunk: R(0.05, 0.12), roof: R(1.22, 1.34), aRun: R(0.25, 0.4), cRun: R(0.02, 0.1), round: R(0.05, 0.1), cab: R(0.86, 0.92), pillars: [1], noseRake: R(0.03, 0.1), tailRake: R(0, 0.04),
    extras: ['mirrors', 'twoTone', 'rack', 'stripe'], lights: ['round', 'square', 'bar'], grille: [0, 1] },
  hatch: { cls: 'KEI', ko: '해치백', slug: 'hatch', L: R(2.3, 2.55), W: R(1.5, 1.64), r: R(0.24, 0.27), c: R(0.12, 0.16), nose: R(0.44, 0.54), cowlUp: R(0.12, 0.18), deckUp: R(0.02, 0.08),
    hood: R(0.5, 0.7), trunk: R(0.06, 0.14), roof: R(1.12, 1.26), aRun: R(0.36, 0.5), cRun: R(0.1, 0.25), round: R(0.04, 0.08), cab: R(0.84, 0.9), pillars: [1], noseRake: R(0.06, 0.14), tailRake: R(0.02, 0.08),
    extras: ['mirrors', 'lip', 'stripe', 'twoTone', 'skirts'], lights: ['square', 'bar', 'slit', 'round'], grille: [1, 2] },
  sedan: { cls: 'SEDAN', ko: '세단', slug: 'sedan', L: R(2.55, 2.7), W: R(1.58, 1.7), r: R(0.25, 0.28), c: R(0.12, 0.16), nose: R(0.46, 0.54), cowlUp: R(0.16, 0.22), deckUp: R(0.02, 0.06),
    hood: R(0.7, 0.9), trunk: R(0.4, 0.55), roof: R(1.06, 1.18), aRun: R(0.38, 0.5), cRun: R(0.3, 0.45), round: R(0.04, 0.07), cab: R(0.82, 0.88), pillars: [1], noseRake: R(0.06, 0.12), tailRake: R(0.03, 0.08),
    extras: ['mirrors', 'exhaust', 'lip', 'twoTone'], lights: ['strip', 'slit', 'bar', 'square'], grille: [1, 2, 3] },
  coupe: { cls: 'SPORTS', ko: '쿠페', slug: 'coupe', L: R(2.45, 2.7), W: R(1.62, 1.72), r: R(0.25, 0.28), c: R(0.1, 0.14), nose: R(0.4, 0.5), cowlUp: R(0.14, 0.2), deckUp: R(0, 0.06),
    hood: R(0.8, 1.0), trunk: R(0.3, 0.45), roof: R(0.98, 1.1), aRun: R(0.42, 0.55), cRun: R(0.45, 0.7), round: R(0.04, 0.07), cab: R(0.8, 0.86), pillars: [0], noseRake: R(0.08, 0.2), tailRake: R(0.02, 0.08),
    extras: ['lip', 'exhaust', 'stripe', 'mirrors', 'sideVents'], lights: ['slit', 'strip', 'bar'], grille: [1, 2] },
  wagon: { cls: 'SEDAN', ko: '왜건', slug: 'wagon', L: R(2.55, 2.7), W: R(1.58, 1.68), r: R(0.25, 0.28), c: R(0.12, 0.16), nose: R(0.46, 0.54), cowlUp: R(0.16, 0.22), deckUp: R(0.02, 0.06),
    hood: R(0.62, 0.8), trunk: R(0.06, 0.12), roof: R(1.1, 1.2), aRun: R(0.38, 0.5), cRun: R(0.04, 0.14), round: R(0.04, 0.07), cab: R(0.84, 0.9), pillars: [2], noseRake: R(0.06, 0.12), tailRake: R(0.01, 0.05),
    extras: ['rack', 'mirrors', 'twoTone', 'skirts'], lights: ['bar', 'square', 'strip'], grille: [1, 2, 3] },
  suv: { cls: 'SUV', ko: 'SUV', slug: 'suv', L: R(2.55, 2.7), W: R(1.66, 1.72), r: R(0.29, 0.32), c: R(0.2, 0.26), nose: R(0.68, 0.78), cowlUp: R(0.1, 0.16), deckUp: R(0.04, 0.08),
    hood: R(0.55, 0.7), trunk: R(0.06, 0.12), roof: R(1.28, 1.34), aRun: R(0.3, 0.42), cRun: R(0.04, 0.12), round: R(0.04, 0.07), cab: R(0.86, 0.9), pillars: [1, 2], noseRake: R(0.03, 0.08), tailRake: R(0.01, 0.04),
    extras: ['rack', 'flares', 'mirrors', 'skirts', 'bullbar', 'spare', 'twoTone'], lights: ['bar', 'square', 'strip', 'slit'], grille: [2, 3] },
  compact: { cls: 'SUV', ko: '소형 SUV', slug: 'csuv', L: R(2.38, 2.56), W: R(1.6, 1.68), r: R(0.28, 0.31), c: R(0.18, 0.23), nose: R(0.62, 0.72), cowlUp: R(0.1, 0.16), deckUp: R(0.04, 0.08),
    hood: R(0.48, 0.62), trunk: R(0.06, 0.12), roof: R(1.22, 1.32), aRun: R(0.34, 0.46), cRun: R(0.1, 0.2), round: R(0.05, 0.08), cab: R(0.84, 0.9), pillars: [1], noseRake: R(0.05, 0.1), tailRake: R(0.03, 0.08),
    extras: ['rack', 'flares', 'mirrors', 'twoTone', 'skirts'], lights: ['slit', 'bar', 'round'], grille: [1, 2] },
  minivan: { cls: 'SUV', ko: '미니밴', slug: 'minivan', L: R(2.6, 2.7), W: R(1.64, 1.72), r: R(0.26, 0.29), c: R(0.14, 0.18), nose: R(0.54, 0.64), cowlUp: R(0.16, 0.24), deckUp: R(0.04, 0.08),
    hood: R(0.4, 0.55), trunk: R(0.04, 0.08), roof: R(1.3, 1.34), aRun: R(0.3, 0.45), cRun: R(0.02, 0.06), round: R(0.05, 0.08), cab: R(0.88, 0.93), pillars: [2], noseRake: R(0.06, 0.12), tailRake: R(0.01, 0.03),
    extras: ['rack', 'mirrors', 'twoTone'], lights: ['bar', 'strip', 'square'], grille: [1, 2] },
  pickup: { cls: 'SUV', ko: '픽업', slug: 'pickup', L: R(2.6, 2.7), W: R(1.66, 1.72), r: R(0.29, 0.32), c: R(0.2, 0.26), nose: R(0.7, 0.8), cowlUp: R(0.08, 0.12), deckUp: R(-0.02, 0.02),
    hood: R(0.6, 0.72), trunk: R(0.9, 1.04), roof: R(1.28, 1.34), aRun: R(0.22, 0.3), cRun: R(0, 0.01), round: R(0.03, 0.05), cab: R(0.88, 0.92), pillars: [0, 1], noseRake: R(0.01, 0.04), tailRake: R(0, 0.01),
    extras: ['bed', 'bullbar', 'flares', 'mirrors', 'lightbar', 'rack'], must: ['bed'], lights: ['square', 'bar', 'round'], grille: [2, 3] },
  boxcar: { cls: 'KEI', ko: '박스카', slug: 'box', L: R(2.2, 2.4), W: R(1.46, 1.54), r: R(0.22, 0.25), c: R(0.12, 0.16), nose: R(0.56, 0.66), cowlUp: R(0.06, 0.12), deckUp: R(0, 0.04),
    hood: R(0.16, 0.28), trunk: R(0.04, 0.08), roof: R(1.3, 1.34), aRun: R(0.08, 0.18), cRun: R(0, 0.04), round: R(0.03, 0.06), cab: R(0.92, 0.95), pillars: [1, 2], noseRake: R(0.01, 0.05), tailRake: R(0, 0.02),
    extras: ['twoTone', 'mirrors', 'rack', 'stripe'], lights: ['square', 'round', 'bar'], grille: [0, 1] },
  van: { cls: 'SUV', ko: '밴', slug: 'van', L: R(2.55, 2.7), W: R(1.6, 1.7), r: R(0.25, 0.28), c: R(0.14, 0.18), nose: R(0.56, 0.66), cowlUp: R(0.06, 0.12), deckUp: R(0.02, 0.06),
    hood: R(0.14, 0.26), trunk: R(0.03, 0.06), roof: R(1.32, 1.34), aRun: R(0.06, 0.16), cRun: R(0, 0.03), round: R(0.03, 0.05), cab: R(0.94, 0.96), pillars: [0, 1], noseRake: R(0.02, 0.06), tailRake: R(0, 0.02),
    extras: ['mirrors', 'stripe', 'rack'], lights: ['square', 'bar'], grille: [1, 2] },
  taxi: { cls: 'SEDAN', ko: '택시', slug: 'taxi', L: R(2.58, 2.7), W: R(1.6, 1.68), r: R(0.25, 0.27), c: R(0.13, 0.16), nose: R(0.48, 0.54), cowlUp: R(0.16, 0.2), deckUp: R(0.02, 0.06),
    hood: R(0.72, 0.86), trunk: R(0.4, 0.52), roof: R(1.1, 1.18), aRun: R(0.38, 0.48), cRun: R(0.3, 0.42), round: R(0.04, 0.06), cab: R(0.84, 0.88), pillars: [1], noseRake: R(0.06, 0.1), tailRake: R(0.03, 0.06),
    extras: ['beacon', 'stripe', 'mirrors'], must: ['beacon'], lights: ['square', 'strip', 'bar'], grille: [1, 2] },
  muscle: { cls: 'SPORTS', ko: '머슬', slug: 'muscle', L: R(2.6, 2.7), W: R(1.68, 1.72), r: R(0.27, 0.29), c: R(0.11, 0.14), nose: R(0.5, 0.56), cowlUp: R(0.1, 0.16), deckUp: R(-0.02, 0.02),
    hood: R(0.92, 1.04), trunk: R(0.26, 0.4), roof: R(0.98, 1.06), aRun: R(0.36, 0.46), cRun: R(0.4, 0.66), round: R(0.03, 0.05), cab: R(0.8, 0.84), pillars: [0], noseRake: R(0, 0.04), tailRake: R(0, 0.03),
    extras: ['stripe', 'scoop', 'exhaust', 'lip', 'hoodPins', 'wing'], must: ['exhaust'], lights: ['round', 'square', 'bar'], grille: [2] },
  supercar: { cls: 'SPORTS', ko: '슈퍼카', slug: 'super', L: R(2.6, 2.7), W: R(1.7, 1.74), r: R(0.25, 0.28), c: R(0.07, 0.1), nose: R(0.3, 0.38), cowlUp: R(0.16, 0.22), deckUp: R(0.04, 0.1),
    hood: R(0.86, 1.02), trunk: R(0.36, 0.56), roof: R(0.9, 1.0), aRun: R(0.44, 0.56), cRun: R(0.4, 0.6), round: R(0.03, 0.05), cab: R(0.74, 0.8), pillars: [0], noseRake: R(0.2, 0.34), tailRake: R(0.04, 0.12),
    extras: ['wing', 'sideVents', 'skirts', 'lip', 'exhaust', 'stripe'], lights: ['slit', 'strip'], grille: [0, 1] },
  roadster: { cls: 'SPORTS', ko: '로드스터', slug: 'roadster', L: R(2.3, 2.6), W: R(1.6, 1.7), r: R(0.24, 0.27), c: R(0.1, 0.13), nose: R(0.4, 0.5), cowlUp: R(0.12, 0.18), deckUp: R(0, 0.06),
    hood: R(0.8, 1.0), trunk: R(0.36, 0.5), roof: 0, aRun: R(0.3, 0.4), cRun: R(0.2, 0.3), round: R(0.05, 0.09), cab: R(0.8, 0.86), pillars: [0], noseRake: R(0.08, 0.2), tailRake: R(0.04, 0.12),
    extras: ['stripe', 'lip', 'exhaust', 'mirrors', 'hoodPins'], lights: ['round', 'slit'], grille: [0, 1, 2] },
  bubble: { cls: 'KEI', ko: '버블카', slug: 'bubble', L: R(2.0, 2.3), W: R(1.44, 1.56), r: R(0.23, 0.26), c: R(0.1, 0.14), nose: R(0.44, 0.54), cowlUp: R(0.1, 0.14), deckUp: R(-0.02, 0.04),
    hood: R(0.34, 0.5), trunk: R(0.22, 0.36), roof: R(1.14, 1.26), aRun: R(0.36, 0.46), cRun: R(0.3, 0.4), round: R(0.1, 0.14), cab: R(0.8, 0.86), pillars: [0], noseRake: R(0.12, 0.2), tailRake: R(0.12, 0.2),
    extras: ['twoTone', 'mirrors', 'stripe'], lights: ['round'], grille: [0, 1] },
  // ---- 게임 차 ----
  gt: { cls: 'SPORTS', ko: 'GT 레이서', slug: 'gt', L: R(2.6, 2.7), W: R(1.7, 1.74), r: R(0.26, 0.28), c: R(0.07, 0.09), nose: R(0.32, 0.4), cowlUp: R(0.16, 0.24), deckUp: R(0.04, 0.08),
    hood: R(0.86, 0.98), trunk: R(0.34, 0.46), roof: R(0.92, 1.0), aRun: R(0.42, 0.52), cRun: R(0.42, 0.56), round: R(0.03, 0.05), cab: R(0.74, 0.8), pillars: [0], noseRake: R(0.18, 0.3), tailRake: R(0.02, 0.06),
    extras: ['wing', 'skirts', 'stripe', 'flares', 'sideVents', 'exhaust', 'lip'], must: ['wing'], lights: ['slit', 'strip', 'bar'], grille: [0, 1] },
  future: { cls: 'SPORTS', ko: '퓨처카', slug: 'future', L: R(2.5, 2.7), W: R(1.66, 1.74), r: R(0.24, 0.28), c: R(0.08, 0.12), nose: R(0.34, 0.44), cowlUp: R(0.12, 0.2), deckUp: R(0.04, 0.12),
    hood: R(0.74, 0.92), trunk: R(0.5, 0.66), roof: 0, aRun: R(0.3, 0.4), cRun: R(0.3, 0.4), round: R(0.02, 0.05), cab: R(0.7, 0.78), pillars: [0], noseRake: R(0.24, 0.36), tailRake: R(0.08, 0.16),
    extras: ['canopy', 'fins', 'skirts', 'sideVents', 'wing'], must: ['canopy'], lights: ['strip', 'slit'], grille: [0] },
  toy: { cls: 'KEI', ko: '토이카', slug: 'toy', L: R(2.0, 2.2), W: R(1.46, 1.58), r: R(0.28, 0.32), c: R(0.14, 0.2), nose: R(0.52, 0.62), cowlUp: R(0.06, 0.12), deckUp: R(0, 0.06),
    hood: R(0.4, 0.52), trunk: R(0.16, 0.3), roof: R(1.2, 1.32), aRun: R(0.26, 0.38), cRun: R(0.2, 0.32), round: R(0.11, 0.14), cab: R(0.8, 0.88), pillars: [0], noseRake: R(0.08, 0.16), tailRake: R(0.08, 0.16),
    extras: ['beacon', 'twoTone', 'stripe', 'wing', 'flares'], lights: ['round'], grille: [0, 1] },
  monster: { cls: 'SUV', ko: '몬스터 트럭', slug: 'monster', L: R(2.4, 2.6), W: R(1.68, 1.74), r: R(0.33, 0.34), c: R(0.29, 0.31), nose: R(0.74, 0.82), cowlUp: R(0.06, 0.1), deckUp: R(0, 0.04),
    hood: R(0.5, 0.62), trunk: R(0.1, 0.5), roof: R(1.32, 1.34), aRun: R(0.16, 0.24), cRun: R(0.02, 0.08), round: R(0.03, 0.05), cab: R(0.82, 0.88), pillars: [0], noseRake: R(0.02, 0.06), tailRake: R(0.02, 0.04),
    extras: ['flares', 'bullbar', 'lightbar', 'rack', 'stripe', 'exhaust'], must: ['flares'], lights: ['round', 'square'], grille: [2, 3] },
  buggy: { cls: 'SPORTS', ko: '버기', slug: 'buggy', L: R(2.2, 2.45), W: R(1.6, 1.72), r: R(0.29, 0.32), c: R(0.2, 0.26), nose: R(0.46, 0.56), cowlUp: R(0.06, 0.12), deckUp: R(0.02, 0.08),
    hood: R(0.6, 0.8), trunk: R(0.36, 0.5), roof: 0, aRun: R(0.3, 0.4), cRun: R(0.2, 0.3), round: R(0.04, 0.07), cab: R(0.82, 0.88), pillars: [0], noseRake: R(0.1, 0.2), tailRake: R(0.06, 0.14),
    extras: ['flares', 'bullbar', 'lightbar', 'stripe', 'exhaust'], must: ['flares'], lights: ['round', 'square'], grille: [0, 1] },
  hyper: { cls: 'SPORTS', ko: '하이퍼카', slug: 'hyper', L: R(2.62, 2.7), W: R(1.72, 1.74), r: R(0.26, 0.28), c: R(0.06, 0.08), nose: R(0.28, 0.34), cowlUp: R(0.14, 0.2), deckUp: R(0.06, 0.12),
    hood: R(0.9, 1.04), trunk: R(0.5, 0.64), roof: R(0.86, 0.94), aRun: R(0.46, 0.56), cRun: R(0.36, 0.5), round: R(0.025, 0.04), cab: R(0.7, 0.76), pillars: [0], noseRake: R(0.3, 0.4), tailRake: R(0.06, 0.14),
    extras: ['wing', 'fins', 'sideVents', 'skirts', 'stripe'], must: ['sideVents'], lights: ['slit', 'strip'], grille: [0] },
};
const BY_CATEGORY = {
  korean: ['kei', 'hatch', 'sedan', 'wagon', 'suv', 'compact', 'minivan', 'pickup', 'van', 'taxi', 'coupe', 'boxcar'],
  foreign: ['kei', 'hatch', 'sedan', 'coupe', 'wagon', 'suv', 'compact', 'minivan', 'pickup', 'boxcar', 'muscle', 'supercar', 'roadster', 'bubble', 'van'],
  game: ['gt', 'future', 'toy', 'monster', 'buggy', 'hyper', 'bubble', 'supercar', 'roadster', 'taxi'],
};
const PREFIX = { korean: 'kr', game: 'gm' };

// 씨앗 난수 (열쇠마다 같은 값)
function rng(seedText) {
  let h = 2166136261;
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => { h += 0x6d2b79f5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const r3 = (v) => Math.round(v * 1000) / 1000;

function makeSpec(a, rand) {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const at = (range) => (Array.isArray(range) ? r3(range[0] + (range[1] - range[0]) * rand()) : range);
  const L = at(a.L), r = at(a.r), nose = at(a.nose), cowl = r3(nose + at(a.cowlUp)), deck = r3(cowl + at(a.deckUp));
  let hood = at(a.hood), trunk = at(a.trunk);
  const minCabin = a.roof === 0 ? 0.6 : 0.85;
  if (L - hood - trunk < minCabin) { const k = (L - minCabin) / (hood + trunk); hood = r3(hood * k); trunk = r3(trunk * k); }
  const extras = new Set(a.must ?? []);
  const want = Math.floor(rand() * 4);
  for (let i = 0; i < want; i++) extras.add(pick(a.extras));
  return {
    L, W: at(a.W), r, c: at(a.c), wb: r3(L * (0.6 + rand() * 0.06)), wo: r3((rand() - 0.5) * 0.08), nose, cowl, deck, tail: r3(deck - rand() * 0.06), hood, trunk,
    roof: at(a.roof), aRun: at(a.aRun), cRun: at(a.cRun), noseRake: at(a.noseRake), tailRake: at(a.tailRake), hoodCurve: r3(rand()),
    round: at(a.round), cab: at(a.cab), pillars: pick(a.pillars), grille: pick(a.grille), lights: pick(a.lights), extras: [...extras].sort(),
  };
}

const hand = HAND_LINEUP, kept = [...MORE_LINEUP];
const keys = new Set([...hand, ...kept].map((c) => c.key)), names = new Set([...hand, ...kept].map((c) => c.name));
const sigs = new Set([...hand, ...kept].map((c) => shapeSignature(c.spec)));
const need = Math.max(0, TOTAL - hand.length - kept.length);
const target = Object.fromEntries(Object.entries(SHARE).map(([k, v]) => [k, Math.round(TOTAL * v)]));
const have = (cat) => [...hand, ...kept].filter((c) => c.category === cat).length;
const added = [];
const cursor = { korean: 0, foreign: 0, game: 0 };
for (let n = 0, guard = 0; n < need && guard < 20000; guard++) {
  const cat = Object.keys(SHARE).sort((a, b) => (have(a) + added.filter((c) => c.category === a).length - target[a]) - (have(b) + added.filter((c) => c.category === b).length - target[b]))[0];
  const archList = BY_CATEGORY[cat], archKey = archList[cursor[cat] % archList.length], a = ARCH[archKey];
  const word = WORDS[cat][cursor[cat] % WORDS[cat].length];
  cursor[cat]++;
  const prefix = PREFIX[cat] ?? word[2];
  const key = `${prefix}-${a.slug}-${word[1]}`, name = `${word[0]} ${a.ko}`;
  if (keys.has(key) || names.has(name) || key.length > 40) continue;
  let spec = null;
  for (let t = 0; t < 20 && !spec; t++) {
    const s = makeSpec(a, rng(`${key}#${t}`)), sig = shapeSignature(s);
    if (!sigs.has(sig)) { spec = s; sigs.add(sig); }
  }
  if (!spec) continue;
  keys.add(key); names.add(name);
  added.push({ key, name, category: cat, bodyClass: a.cls, grade: 'PREMIUM', spec });
  n++;
}
if (added.length < need) throw new Error(`${need}대가 필요한데 ${added.length}대만 만들었어요 (낱말을 더 넣으세요)`);

const all = [...kept, ...added];
const line = (c) => `  ${JSON.stringify(c).replace(/"(\w+)":/g, '$1:').replace(/"/g, "'")},`;
const text = `// 자동 생성: node scripts/gen-car-lineup.mjs ${TOTAL} — 손으로 고치지 않는다 (이미 만든 차는 그대로 두고 뒤에 붙인다)
// 매장 라인업의 나머지 차 (carLineup.js 손으로 만든 차 뒤). 열쇠 = 서버 model_code = realModel
export const MORE_LINEUP = Object.freeze([
${all.map(line).join('\n')}
]);
`;
writeFileSync(new URL('../src/game/carLineupMore.js', import.meta.url), text);
console.log(`라인업 ${hand.length + all.length}대 (새로 ${added.length}) · ${Object.keys(SHARE).map((k) => `${k} ${[...hand, ...all].filter((c) => c.category === k).length}`).join(' · ')}`);
