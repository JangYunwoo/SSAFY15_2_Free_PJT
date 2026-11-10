// ============================================================
//  어종별 3D 물고기 생김새 (caughtFishMesh.js 가 체형 SPEC 위에 덮어씀)
//   키 = 서버 어종 code (fish-catalog.v2.json · fish_species.code). 없으면 체형 그대로
//   덮어쓰는 값: 체형 값(h · w · peak · nose · ped · belly · tail · tl · dorsal · anal · pelvic · pec · scales · bigScales · mouth · whiskers)
//    + pattern 무늬 · extra 덧무늬[] · pc 무늬 색 · bars 띠 수 · faint 옅게 · eyeScale 눈 크기 · eyeSide 넙치류 눈 쪽(1 · -1)
//    + wing 날개 지느러미 색(날치 · 성대: 큰 가슴지느러미) · barbel 턱수염 · mouthC 입 높이(위로 향한 입은 +)
//  지느러미: [앞 u0, 뒤 u1, 높이, soft | spiny | sickle | band] (u: 0 꼬리 ~ 1 주둥이)
// ============================================================
const ADIPOSE = [0.12, 0.17, 0.028, 'soft']; // 기름지느러미 (송어 · 동자개: 꼬리 앞 작은 지느러미)
const FINLETS = true;

export const FISH_SPECIES = {
  // ---- 바리 · 능성어 (grouper) ----
  LONGTOOTH_GROUPER: { pattern: 'bars', bars: 6, slant: 0.5, faint: true, h: 0.42, mouth: 1 },              // 자바리: 비스듬한 흐린 띠, 큰 입
  RED_SPOTTED_GROUPER: { pattern: 'redspots', pc: '#e8763d', h: 0.38 },                                       // 붉바리: 주황 점
  SEVENBAND_GROUPER: { pattern: 'bars', bars: 7, h: 0.4 },                                                   // 능성어: 일곱 줄 세로 띠

  // ---- 참치 · 방어 (tuna) ----
  BLUEFIN_TUNA: { h: 0.32, extra: ['bellyDots'], tl: 0.27 },                                                 // 참다랑어: 토막지느러미, 배 쪽 흰 점
  GREATER_AMBERJACK: { finlets: false, pattern: 'headband', extra: ['goldLine'], pc: '#d9b44a', tail: 'fork', tl: 0.22, dorsal: [[0.55, 0.62, 0.04, 'spiny'], [0.18, 0.54, 0.07, 'soft']], anal: [[0.18, 0.34, 0.06, 'soft']] }, // 잿방어: 눈 지나는 띠
  YELLOWTAIL: { finlets: false, pattern: 'goldLine', pc: '#f2c94c', tail: 'fork', tl: 0.22, h: 0.3, dorsal: [[0.55, 0.62, 0.04, 'spiny'], [0.18, 0.54, 0.07, 'soft']], anal: [[0.18, 0.34, 0.06, 'soft']] }, // 대방어: 노란 옆줄
  YELLOWTAIL_AMBERJACK: { finlets: false, pattern: 'goldLine', pc: '#f2c94c', tail: 'fork', tl: 0.22, h: 0.26, dorsal: [[0.55, 0.62, 0.04, 'spiny'], [0.18, 0.54, 0.07, 'soft']], anal: [[0.18, 0.34, 0.06, 'soft']] }, // 부시리: 더 날씬
  SKIPJACK_TUNA: { pattern: 'bellyLines', h: 0.32, tl: 0.24 },                                               // 가다랑어: 배에 검은 줄

  // ---- 도미류 (deep) ----
  ROCK_BREAM: { pattern: 'bars', bars: 7, pc: '#2a2a2a', mouth: 0.25, h: 0.48 },                             // 돌돔: 검은 세로 띠 일곱, 작은 입
  BLACKTHROAT_SEAPERCH: { pattern: 'none', eyeScale: 1.45, h: 0.32, w: 0.6, peak: 0.6 },                     // 금태: 큰 눈, 날씬한 몸
  TILEFISH: { pattern: 'goldLine', pc: '#f6d36b', faint: true, nose: 0.1, h: 0.3, w: 0.55, dorsal: [[0.12, 0.72, 0.05, 'band']], anal: [[0.12, 0.45, 0.045, 'band']], tail: 'square' }, // 옥돔: 뭉툭한 머리, 긴 등지느러미
  BLACK_SEA_BREAM: { pattern: 'bars', bars: 6, faint: true, h: 0.44 },                                       // 감성돔: 흐린 세로 띠
  SEA_BREAM: { pattern: 'speckle' },                                                                         // 참돔: 푸른 점
  LARGESCALE_BLACKFISH: { pattern: 'none', h: 0.42, nose: 0.3, mouth: 0.2, tail: 'square', bigScales: true }, // 벵에돔: 둥근 몸, 큰 비늘

  // ---- 농어 · 볼락 · 민어 (stout) ----
  BROWN_CROAKER: { pattern: 'none', h: 0.28, nose: 0.5, dorsal: [[0.52, 0.68, 0.08, 'spiny'], [0.16, 0.5, 0.06, 'soft']], tail: 'square' }, // 민어: 길고 은회색, 긴 뒷 등지느러미
  SEA_BASS: { pattern: 'spots', faint: true, h: 0.26, nose: 0.6, mouth: 0.8, dorsal: [[0.48, 0.66, 0.09, 'spiny'], [0.2, 0.44, 0.07, 'soft']], tail: 'fork' }, // 농어: 두 갈래 등지느러미, 큰 입
  PACIFIC_COD: { pattern: 'blotch', h: 0.3, nose: 0.4, barbel: true, scales: false, dorsal: [[0.56, 0.7, 0.07, 'soft'], [0.36, 0.52, 0.07, 'soft'], [0.14, 0.32, 0.06, 'soft']], anal: [[0.36, 0.5, 0.05, 'soft'], [0.14, 0.32, 0.05, 'soft']], tail: 'square' }, // 대구: 등지느러미 셋, 턱수염
  ROCKFISH: { pattern: 'blotch', mouth: 0.8, extra: ['eyeStreaks'] },                                         // 조피볼락(우럭): 얼룩, 눈 뒤 줄
  YELLOW_CROAKER: { pattern: 'goldBelly', pc: '#f2c14e', h: 0.27, nose: 0.4, dorsal: [[0.52, 0.66, 0.07, 'spiny'], [0.16, 0.5, 0.05, 'soft']], tail: 'square' }, // 참조기: 노란 배
  DARKBANDED_ROCKFISH: { pattern: 'bars', bars: 5, faint: true, eyeScale: 1.3 },                             // 볼락: 큰 눈, 흐린 띠
  MANDARIN_FISH: { pattern: 'tiger', mouth: 1, h: 0.32, nose: 0.55 },                                         // 쏘가리: 호피 무늬, 큰 입
  MULLET: { pattern: 'lines', h: 0.24, w: 0.9, nose: 0.3, bigScales: true, dorsal: [[0.5, 0.58, 0.07, 'spiny'], [0.24, 0.32, 0.06, 'soft']], anal: [[0.2, 0.3, 0.05, 'soft']], tail: 'fork' }, // 숭어: 원통형, 가로 줄, 짧은 등지느러미 둘
  GOLDEYE_ROCKFISH: { pattern: 'none', eyeScale: 1.35 },                                                     // 불볼락(열기): 붉고 큰 눈
  RED_GURNARD: { pattern: 'none', h: 0.26, nose: 0.15, ped: 0.08, peak: 0.72, wing: '#5aa9e6', pec: 0.26, scales: false, dorsal: [[0.56, 0.7, 0.07, 'spiny'], [0.18, 0.52, 0.05, 'soft']], anal: [[0.18, 0.5, 0.05, 'soft']], tail: 'square' }, // 성대: 큰 머리, 푸른 날개 가슴지느러미

  // ---- 날렵한 물고기 (stream) ----
  SNAKEHEAD: { pattern: 'mottle', h: 0.17, w: 0.95, ped: 0.4, peak: 0.6, nose: 0.3, mouth: 0.8, dorsal: [[0.06, 0.68, 0.05, 'band']], anal: [[0.06, 0.45, 0.045, 'band']], tail: 'round', tl: 0.13 }, // 가물치: 뱀 같은 긴 몸, 긴 등지느러미
  SPANISH_MACKEREL: { pattern: 'spots', h: 0.18, nose: 0.8, finlets: FINLETS, tail: 'crescent', tl: 0.18 },  // 삼치: 길쭉, 점, 토막지느러미
  FAT_GREENLING: { pattern: 'blotch', extra: ['lines'], h: 0.26, nose: 0.45, dorsal: [[0.16, 0.72, 0.06, 'soft']], anal: [[0.16, 0.42, 0.05, 'soft']], tail: 'square' }, // 쥐노래미: 긴 등지느러미, 얼룩
  REDFIN_CULTER: { pattern: 'none', h: 0.26, w: 0.45, mouthC: 0.2, dorsal: [[0.44, 0.56, 0.09, 'soft']], tail: 'fork', tl: 0.22 }, // 강준치: 위로 향한 입, 납작한 은빛 몸
  GIZZARD_SHAD: { pattern: 'shoulderSpot', extra: ['backDots'], h: 0.32, w: 0.5, dorsal: [[0.44, 0.54, 0.07, 'soft']], tail: 'fork' }, // 전어: 어깨 검은 점, 등 점줄
  MASU_SALMON: { pattern: 'pinkBand', pc: '#e48a92', extra: ['spots'], dorsal: [[0.44, 0.58, 0.08, 'soft'], ADIPOSE], tail: 'square' }, // 송어: 분홍 띠, 기름지느러미
  MACKEREL: { pattern: 'wavy', finlets: FINLETS },                                                           // 고등어: 물결무늬
  JACK_MACKEREL: { pattern: 'goldLine', pc: '#e9cf63', faint: true, extra: ['scutes'] },                     // 전갱이: 노란 옆줄, 모비늘
  PISCIVOROUS_CHUB: { pattern: 'bars', bars: 6, faint: true, pc: '#5b7fa6', mouth: 0.8, mouthC: 0.05, h: 0.24 }, // 끄리: 큰 입, 푸른 흐린 띠

  // ---- 가는 물고기 (slender) ----
  FLYING_FISH: { pattern: 'none', wing: '#7cc0ea', pec: 0.36, tail: 'fork', tl: 0.2, h: 0.18 },              // 날치: 날개 같은 큰 가슴지느러미
  PACIFIC_SAURY: { pattern: 'none', h: 0.12, nose: 0.95, finlets: FINLETS, tl: 0.13 },                       // 꽁치: 가늘고 뾰족한 주둥이
  ANCHOVY: { pattern: 'stripe', eyeScale: 1.3, h: 0.17 },                                                    // 멸치: 은빛 띠, 큰 눈
  MINNOW: { pattern: 'none', eyeScale: 1.5, h: 0.2, mouthC: 0.15, scales: false, dorsal: [[0.2, 0.3, 0.05, 'soft']], anal: [[0.16, 0.36, 0.05, 'band']] }, // 송사리: 큰 눈, 위로 향한 입

  // ---- 장어 (eel) ----
  JAPANESE_EEL: {},                                                                                          // 뱀장어
  CONGER_EEL: { pattern: 'dotLine' },                                                                        // 붕장어: 옆줄 흰 점

  // ---- 넙치 · 가자미 (flat) ----
  OLIVE_FLOUNDER: { eyeSide: 1 },                                                                            // 넙치(광어): 눈이 왼쪽
  FINESPOTTED_FLOUNDER: { eyeSide: -1, pattern: 'spots' },                                                   // 도다리: 눈이 오른쪽, 점
  FLATFISH: { eyeSide: -1, pattern: 'none', h: 0.46 },                                                       // 가자미: 눈이 오른쪽, 매끈

  // ---- 메기류 (catfish) ----
  YELLOWHEAD_CATFISH: { pattern: 'mottle', whiskers: 4, dorsal: [[0.56, 0.64, 0.07, 'spiny'], ADIPOSE], h: 0.24 }, // 동자개(빠가사리): 얼룩, 수염 네 쌍
  CATFISH: { whiskers: 2 },                                                                                  // 메기: 긴 수염

  // ---- 잉어류 (carp) ----
  CARP: { whiskers: 2 },                                                                                     // 잉어: 큰 비늘, 수염 두 쌍
  CRUCIAN_CARP: { h: 0.42, whiskers: 0 },                                                                    // 붕어: 수염 없음, 높은 몸
  STEED_BARBEL: { h: 0.26, nose: 0.65, bigScales: false, whiskers: 1, dorsal: [[0.46, 0.6, 0.09, 'soft']] }, // 누치: 길쭉한 주둥이, 수염 한 쌍

  // ---- 한 종만 쓰는 체형 ----
  PUFFER: { pattern: 'spots', extra: ['whiteBelly'] },                                                       // 복어(자주복): 점, 흰 배
  HAIRTAIL: {},                                                                                              // 갈치
  // 부캉이 (까치상어 · S+): 둥근 주둥이 · 아래쪽 입 · 위가 긴 꼬리 · 매끈한 삼각 지느러미 · 옆으로 펼친 큰 가슴지느러미 · 검은 점 + 등 안장 무늬 · 흰 배
  BUKHANG_SHARK: {
    pattern: 'dots', extra: ['saddles', 'whiteBelly'], bars: 6, gillW: 0.006, h: 0.24, w: 0.95, peak: 0.62, nose: 0.3, ped: 0.07, belly: 0.02,
    mouth: 0.7, mouthC: -0.55, eyeScale: 0.9, tail: 'hetero', tl: 0.27, pecShape: 'fin', pec: 0.14, solidFins: true,
    dorsal: [[0.48, 0.62, 0.14, 'fin'], [0.2, 0.26, 0.06, 'fin']], anal: [[0.2, 0.25, 0.045, 'fin']],
  },
  GOBY: {},                                                                                                  // 망둑어
  // ---- 도감 새 어종 32종 (fish_dex_new_species_art) ----
  STRIPED_MARLIN: { pattern: 'bars', bars: 10, faint: true, pc: '#7fb4e8', tail: 'crescent', tl: 0.24, h: 0.24, nose: 0.95 }, // 청새치
  OCEAN_SUNFISH: { pattern: 'speckle', faint: true, h: 0.7, w: 0.35, tail: 'square', tl: 0.08 }, // 개복치
  SWORDFISH: { pattern: 'none', tail: 'crescent', tl: 0.24, h: 0.22, nose: 0.95, scales: false }, // 황새치
  MOTTLED_SKATE: { eyeSide: 1, pattern: 'speckle', h: 0.62 }, // 홍어
  AMUR_STURGEON: { pattern: 'dotLine', pc: '#d8d2c0' }, // 철갑상어
  CHUM_SALMON: { pattern: 'none', h: 0.26, dorsal: [[0.44, 0.58, 0.08, 'soft'], ADIPOSE], tail: 'square' }, // 연어
  JOHN_DORY: { pattern: 'shoulderSpot', h: 0.56, w: 0.35, mouth: 0.9 }, // 달고기
  SILVER_POMFRET: { pattern: 'none', h: 0.6, w: 0.35, mouth: 0.2, tail: 'fork' }, // 병어
  ANGLERFISH: { pattern: 'blotch', mouth: 1, h: 0.36, w: 0.8, scales: false }, // 아귀
  ATKA_MACKEREL: { pattern: 'bars', bars: 5, faint: true, dorsal: [[0.16, 0.72, 0.06, 'soft']], tail: 'fork' }, // 임연수어
  CHINESE_HERRING: { pattern: 'none', h: 0.34, w: 0.45, mouthC: 0.2, tail: 'fork', tl: 0.22 }, // 준치
  SNAILFISH: { pattern: 'mottle', faint: true, scales: false }, // 꼼치(물메기)
  SWEETFISH: { pattern: 'none', extra: ['goldLine'], pc: '#f2d36b', faint: true, dorsal: [[0.44, 0.58, 0.08, 'soft'], ADIPOSE], tail: 'fork' }, // 은어
  KOREAN_SHINER: { pattern: 'stripe', pc: '#e89a3a', h: 0.18 }, // 쉬리
  FILEFISH: { pattern: 'blotch', faint: true, h: 0.5, w: 0.35, mouth: 0.15, scales: false }, // 쥐치
  MARBLED_ROCKFISH: { pattern: 'blotch', mouth: 0.9, eyeScale: 1.2 }, // 쏨뱅이
  ALASKA_POLLOCK: { pattern: 'blotch', faint: true, h: 0.24, scales: false, dorsal: [[0.56, 0.7, 0.07, 'soft'], [0.36, 0.52, 0.07, 'soft'], [0.14, 0.32, 0.06, 'soft']], anal: [[0.36, 0.5, 0.05, 'soft'], [0.14, 0.32, 0.05, 'soft']], tail: 'square' }, // 명태
  SANDFISH: { pattern: 'mottle', mouthC: 0.2, pec: 0.24, scales: false }, // 도루묵
  JAPANESE_WHITING: { pattern: 'none', h: 0.18, nose: 0.7 }, // 보리멸
  RAINBOW_TROUT: { pattern: 'pinkBand', pc: '#e48a92', extra: ['spots'], dorsal: [[0.44, 0.58, 0.08, 'soft'], ADIPOSE], tail: 'square' }, // 무지개송어
  KOREAN_AUCHA_PERCH: { pattern: 'bars', bars: 6, mouth: 0.9 }, // 꺽지
  LARGEMOUTH_BASS: { pattern: 'stripe', pc: '#3d4a2a', mouth: 1 }, // 배스
  PEARL_CHROMIS: { pattern: 'none', h: 0.5, mouth: 0.2, tail: 'fork' }, // 자리돔
  PACIFIC_HERRING: { pattern: 'none', h: 0.2 }, // 청어
  HALFBEAK: { pattern: 'stripe', h: 0.12, nose: 0.95, tl: 0.13 }, // 학꽁치
  SARDINE: { pattern: 'dotLine', pc: '#2a3440', h: 0.2 }, // 정어리
  SAND_LANCE: { pattern: 'stripe', h: 0.11, nose: 0.8 }, // 까나리
  BLUEGILL: { pattern: 'bars', bars: 6, faint: true, h: 0.52, mouth: 0.3 }, // 블루길
  POND_SMELT: { pattern: 'stripe', faint: true, h: 0.16, dorsal: [[0.44, 0.56, 0.06, 'soft'], ADIPOSE] }, // 빙어
  PALE_CHUB: { pattern: 'bars', bars: 9, faint: true, pc: '#7f9cc8', h: 0.22 }, // 피라미
  CHINESE_MINNOW: { pattern: 'speckle', h: 0.2 }, // 버들치
  POND_LOACH: { pattern: 'speckle' }, // 미꾸라지
  // ---- 수산생물 200종 새 117종 (aquatic_catalog_200) ----
  STRIPED_JEWFISH: { pattern: 'bars', bars: 5, faint: true, h: 0.38, mouth: 0.9 }, // 돗돔
  BLACK_MARLIN: { pattern: 'none', tail: 'crescent', tl: 0.25, h: 0.25, nose: 0.95 }, // 흑새치
  SAILFISH: { pattern: 'bars', bars: 12, faint: true, pc: '#8cc4ee', tail: 'crescent', tl: 0.24, h: 0.2, nose: 0.95, dorsal: [[0.18, 0.74, 0.28, 'band']] }, // 돛새치
  BIGEYE_TUNA: { h: 0.36, eyeScale: 1.4, extra: ['bellyDots'], tl: 0.27 }, // 눈다랑어
  SHORTFIN_MAKO: { pattern: 'whiteBelly', h: 0.27 }, // 청상아리
  YELLOWFIN_TUNA: { pattern: 'goldLine', pc: '#f2c94c', h: 0.3, dorsal: [[0.52, 0.64, 0.12, 'sickle'], [0.3, 0.37, 0.2, 'sickle']], anal: [[0.3, 0.37, 0.18, 'sickle']] }, // 황다랑어
  ROUGHSCALE_SOLE: { eyeSide: -1, pattern: 'blotch', h: 0.5 }, // 줄가자미
  SPOTTED_KNIFEJAW: { pattern: 'spots', mouth: 0.25, h: 0.48 }, // 강담돔
  SPOTTED_HALIBUT: { eyeSide: -1, pattern: 'spots', h: 0.5 }, // 범가자미
  BULLHEAD_WRASSE: { pattern: 'none', h: 0.4, nose: 0.15, mouth: 0.5, tail: 'square' }, // 혹돔
  RED_STINGRAY: { eyeSide: 1, pattern: 'none', h: 0.66, tail: 'point', tl: 0.3 }, // 노랑가오리
  YELLOW_GROUPER: { pattern: 'bars', bars: 5, h: 0.4 }, // 구문쟁이
  SMALLSCALE_BLACKFISH: { pattern: 'none', h: 0.42, nose: 0.3, mouth: 0.2, tail: 'fork', tl: 0.24 }, // 긴꼬리벵에돔
  BLACKTIP_GROUPER: { pattern: 'bars', bars: 6, faint: true, pc: '#9a2f22', h: 0.38 }, // 홍바리
  YELLOWFIN_PUFFER: { pattern: 'lines', extra: ['whiteBelly'] }, // 까치복
  STONE_FLOUNDER: { eyeSide: -1, pattern: 'mottle', faint: true, h: 0.5 }, // 돌가자미
  DAGGERTOOTH_PIKE_CONGER: { pattern: 'none', mouth: 0.9 }, // 갯장어
  SPOTTED_SEA_BASS: { pattern: 'spots', h: 0.26, nose: 0.6, mouth: 0.8, dorsal: [[0.48, 0.66, 0.09, 'spiny'], [0.2, 0.44, 0.07, 'soft']], tail: 'fork' }, // 점농어
  LARGE_YELLOW_CROAKER: { pattern: 'goldBelly', pc: '#f2c14e', h: 0.27, nose: 0.4, dorsal: [[0.52, 0.66, 0.07, 'spiny'], [0.16, 0.5, 0.05, 'soft']], tail: 'square' }, // 부세
  RED_CUSK_EEL: { pattern: 'none', h: 0.18, barbel: true, tail: 'round' }, // 붉은메기
  STRIPED_JACK: { pattern: 'goldLine', pc: '#e9cf63', extra: ['scutes'], h: 0.34 }, // 줄전갱이
  YELLOWBACK_SEABREAM: { pattern: 'redspots', pc: '#f2c94c', h: 0.5 }, // 황돔
  DEVIL_STINGER: { pattern: 'mottle', mouth: 0.9, scales: false, eyeScale: 1.2, wing: '#d98a5a', pec: 0.22 }, // 쑤기미
  MAHI_MAHI: { pattern: 'spots', faint: true, h: 0.3, nose: 0.05, dorsal: [[0.12, 0.92, 0.07, 'band']], anal: [[0.12, 0.45, 0.05, 'band']], tail: 'fork', tl: 0.24 }, // 만새기
  CRIMSON_SEABREAM: { pattern: 'speckle', h: 0.5 }, // 붉돔
  THREELINE_GRUNT: { pattern: 'lines', h: 0.3, tail: 'fork' }, // 벤자리
  KAWAKAWA: { pattern: 'wavy', extra: ['bellyDots'], h: 0.32 }, // 점다랑어
  SPOTTED_GRUNT: { pattern: 'bars', bars: 3, h: 0.5 }, // 동갈돗돔
  BARRED_GRUNT: { pattern: 'bars', bars: 4, slant: 0.8, h: 0.52 }, // 군평선이
  STARSPOTTED_SMOOTHHOUND: { pattern: 'bellyDots', h: 0.22 }, // 별상어
  RED_LIONFISH: { pattern: 'bars', bars: 9, pc: '#fff1e0', wing: '#f0b49a', pec: 0.3, h: 0.32 }, // 쏠배감펭
  BLACK_ROCKFISH_KOREAN: { pattern: 'blotch', mouth: 0.8, eyeScale: 1.2 }, // 개볼락
  MORAY_EEL: { pattern: 'mottle', mouth: 0.9 }, // 곰치
  WHITE_CROAKER_YELLOW: { pattern: 'lines', faint: true, h: 0.27, tail: 'square' }, // 수조기
  PANTHER_PUFFER: { pattern: 'blotch', extra: ['whiteBelly'] }, // 졸복
  THREAD_SAIL_FILEFISH: { pattern: 'none', h: 0.42, w: 0.35, mouth: 0.15, scales: false }, // 말쥐치
  MARBLED_SOLE: { eyeSide: -1, pattern: 'freckle', h: 0.5 }, // 문치가자미
  BARTAIL_FLATHEAD: { pattern: 'freckle', h: 0.18, w: 1.4, nose: 0.2 }, // 양태
  GOLDEN_THREADFIN_BREAM: { pattern: 'goldLine', pc: '#f2d36b', h: 0.38, tail: 'fork', tl: 0.26 }, // 실꼬리돔
  RED_GOATFISH: { pattern: 'goldLine', pc: '#f2c94c', barbel: true, h: 0.26 }, // 노랑촉수
  REDLIP_MULLET: { pattern: 'lines', h: 0.24, w: 0.9, nose: 0.3, bigScales: true, dorsal: [[0.5, 0.58, 0.07, 'spiny'], [0.24, 0.32, 0.06, 'soft']], anal: [[0.2, 0.3, 0.05, 'soft']], tail: 'fork' }, // 가숭어
  RAVEN_SCULPIN: { pattern: 'mottle', mouth: 1, scales: false, h: 0.36 }, // 삼세기
  INSHORE_HAGFISH: { pattern: 'none', eyeScale: 0.7, barbel: true }, // 먹장어
  MOTTLED_SPINEFOOT: { pattern: 'speckle', h: 0.42 }, // 독가시치
  WHITE_CROAKER: { pattern: 'shoulderSpot', h: 0.27, tail: 'square' }, // 보구치
  SMOOTH_LUMPSUCKER: { pattern: 'none', scales: false }, // 도치
  ROCK_SOLE_TONGUE: { eyeSide: 1, pattern: 'freckle', h: 0.32, tail: 'point', tl: 0.1 }, // 참서대
  CLOUDY_CATSHARK: { pattern: 'bars', bars: 7, faint: true, h: 0.2 }, // 두툽상어
  BEARDED_CLOWNFISH: { pattern: 'bars', bars: 2, pc: '#ffffff', h: 0.46, tail: 'round' }, // 흰동가리
  STRIPEY: { pattern: 'bars', bars: 5, slant: 1, pc: '#2a2a2a', h: 0.56 }, // 범돔
  SURFPERCH: { pattern: 'none', h: 0.5 }, // 망상어
  SPOTTY_BELLY_GREENLING: { pattern: 'blotch', h: 0.26, dorsal: [[0.16, 0.72, 0.06, 'soft']], tail: 'round' }, // 노래미
  BLACKFIN_FLOUNDER: { eyeSide: -1, pattern: 'none', h: 0.44 }, // 기름가자미
  SPINYHEAD_CROAKER: { pattern: 'goldBelly', pc: '#f2c14e', h: 0.28 }, // 강달이
  MULTICOLORFIN_WRASSE: { pattern: 'stripe', pc: '#e88a6a', h: 0.22 }, // 용치놀래기
  STRIPED_EEL_CATFISH: { pattern: 'stripe', pc: '#f2d36b', whiskers: 4, h: 0.2, tail: 'point', anal: [[0.02, 0.4, 0.05, 'band']], dorsal: [[0.56, 0.64, 0.06, 'spiny'], [0.02, 0.4, 0.04, 'band']] }, // 쏠종개
  JAVELIN_GOBY: { pattern: 'freckle', h: 0.22 }, // 풀망둑
  MUDSKIPPER: { pattern: 'speckle', eyeScale: 1.3, h: 0.24 }, // 짱뚱어
  SCALED_SARDINE: { pattern: 'none', h: 0.26, w: 0.45 }, // 밴댕이
  REDFIN_VELVETFISH: { pattern: 'mottle', h: 0.3, dorsal: [[0.2, 0.92, 0.12, 'spiny']] }, // 미역치
  OBSCURE_PUFFER: { pattern: 'goldBelly', pc: '#f2c94c', extra: ['spots'] }, // 황복
  KOREAN_BULLHEAD: { pattern: 'mottle', whiskers: 4, dorsal: [[0.56, 0.64, 0.07, 'spiny'], ADIPOSE], h: 0.2 }, // 눈동자개
  GRENADIER_ANCHOVY: { pattern: 'metal', h: 0.16, w: 0.4 }, // 웅어
  BIGHEAD_CARP: { pattern: 'blotch', faint: true, whiskers: 0, h: 0.34, mouthC: 0.1, mouth: 0.7 }, // 대두어
  GRASS_CARP: { whiskers: 0, h: 0.3, nose: 0.4 }, // 초어
  SILVER_CARP: { whiskers: 0, h: 0.32, mouthC: 0.1, bigScales: false }, // 백련어
  KOREAN_SLENDER_CATFISH: { whiskers: 2, h: 0.2, dorsal: [[0.58, 0.62, 0.03, 'soft']] }, // 미유기
  LONGNOSE_BARBEL: { pattern: 'dotLine', pc: '#3a3a2a', whiskers: 1, h: 0.24, nose: 0.6, bigScales: false }, // 참마자
  USSURI_BULLHEAD: { whiskers: 4, h: 0.18, dorsal: [[0.56, 0.64, 0.06, 'spiny'], ADIPOSE] }, // 대농갱이
  KOREAN_DARK_SLEEPER: { pattern: 'mottle', h: 0.26 }, // 동사리
  KOREAN_GUDGEON: { pattern: 'dotLine', pc: '#3a3a2a', barbel: true, h: 0.2, nose: 0.5 }, // 모래무지
  KOREAN_TORRENT_CATFISH: { whiskers: 4, h: 0.2, tail: 'round', anal: [[0.06, 0.3, 0.04, 'band']] }, // 퉁가리
  DARK_CHUB: { pattern: 'stripe', pc: '#2a3a2a', h: 0.24 }, // 참갈겨니
  DEEPBODY_CRUCIAN: { h: 0.44, whiskers: 0 }, // 떡붕어
  STRIPED_SHINER: { pattern: 'stripe', pc: '#2a2a20', h: 0.24 }, // 돌고기
  ZACCO_CHUB: { pattern: 'stripe', pc: '#3a4a5a', eyeScale: 1.3, h: 0.24 }, // 갈겨니
  SLENDER_BITTERLING: { pattern: 'stripe', pc: '#5a8ac8', h: 0.4, whiskers: 1 }, // 납자루
  SHARPBELLY: { pattern: 'none', h: 0.24, w: 0.45, mouthC: 0.15 }, // 치리
  KOREAN_SHARPBELLY: { pattern: 'none', h: 0.22, w: 0.45 }, // 살치
  KOREAN_SPINED_LOACH: { pattern: 'bars', bars: 12, pc: '#5a4a2a', h: 0.15 }, // 참종개
  KOREAN_ROSY_BITTERLING: { pattern: 'pinkBand', pc: '#e48a92', h: 0.42 }, // 각시붕어
  KOREAN_SPINED_LOACH_SMALL: { pattern: 'dotLine', pc: '#5a4a2a', h: 0.15 }, // 기름종개
  DARK_SLEEPER_GOBY: { pattern: 'freckle' }, // 민물검정망둑
  COMMON_FRESHWATER_GOBY: { pattern: 'speckle' }, // 밀어
  JAPANESE_SPINY_LOBSTER: { lobster: true, spines: true, antenna: 1.1, thick: 0.022, curl: 0.05, h: 0.2, w: 1.1, bands: 6, pc: '#e8c890', legLen: 0.22 }, // 닭새우
  SNOW_CRAB: { legLen: 1.25, claw: 0.32, cw: 1, spiky: false }, // 대게
  BOTAN_SHRIMP: { curl: 0.28, antenna: 1.4, spots: true, pc: '#fff1e8', h: 0.2 }, // 도화새우
  HAIRY_CRAB: { legLen: 0.6, claw: 0.38, cw: 0.9, hairy: true }, // 털게
  KURUMA_PRAWN: { curl: 0.22, antenna: 1.6, bands: 8, pc: '#4a3a3a', h: 0.19 }, // 보리새우
  RED_SNOW_CRAB: { legLen: 1.15, claw: 0.3, cw: 0.95 }, // 홍게
  SWIMMING_CRAB: { legLen: 0.75, claw: 0.42, cw: 1.45, paddle: true, spiky: true, spots: true }, // 꽃게
  FLESHY_PRAWN: { curl: 0.2, antenna: 1.8, h: 0.18 }, // 대하
  MANTIS_SHRIMP: { mantis: true, curl: 0, antenna: 0.4, h: 0.14, w: 1.5, bands: 7, pc: '#6a5a3a' }, // 갯가재
  NORTHERN_PINK_SHRIMP: { curl: 0.3, antenna: 1.5, h: 0.19 }, // 북쪽분홍새우
  STONE_CRAB: { legLen: 0.7, claw: 0.42, cw: 1.2, paddle: true, spiky: true }, // 민꽃게
  SOUTHERN_ROUGH_SHRIMP: { curl: 0.28, antenna: 1.2, spots: true, pc: '#d0503a', h: 0.2 }, // 꽃새우
  MUD_SHRIMP: { curl: 0.05, antenna: 0.5, h: 0.2, w: 1.15, claws: 0.12 }, // 쏙
  SENTINEL_CRAB: { legLen: 0.55, claw: 0.28, cw: 1.5, eyeStalk: 0.12 }, // 칠게
  ASIAN_SHORE_CRAB: { legLen: 0.6, claw: 0.36, cw: 1, hairy: true }, // 풀게
  AKIAMI_PASTE_SHRIMP: { curl: 0.25, antenna: 1.6, h: 0.16 }, // 젓새우
  ORIENTAL_RIVER_PRAWN: { curl: 0.18, antenna: 1.2, claws: 0.42, slim: true, h: 0.18 }, // 징거미새우
  KOREAN_CRAYFISH: { lobster: true, claws: 0.36, antenna: 0.7, curl: 0.04, h: 0.2, w: 1.1 }, // 가재
  MITTEN_CRAB: { legLen: 0.85, claw: 0.36, cw: 1, hairy: true }, // 참게
  RIVER_SHRIMP: { curl: 0.22, antenna: 1.3, bands: 6, pc: '#8a6a4a', h: 0.17 }, // 줄새우
  FRESHWATER_SHRIMP: { curl: 0.25, antenna: 0.9, h: 0.2 }, // 새뱅이
  GIANT_PACIFIC_OCTOPUS: { armLen: 1.35, mantle: 0.36, pattern: 'mottle' }, // 대문어
  COMMON_OCTOPUS: { armLen: 1.15, mantle: 0.34, pattern: 'mottle' }, // 참문어
  BIGFIN_REEF_SQUID: { fin: 'skirt', h: 0.24, armLen: 0.3, tentacle: 0.5, pattern: 'speckle' }, // 흰오징어
  SWORDTIP_SQUID: { fin: 'tip', finLen: 0.45, h: 0.16, armLen: 0.18, tentacle: 0.45 }, // 한치
  LONGARM_OCTOPUS: { armLen: 1.7, mantle: 0.24, thin: true }, // 낙지
  GOLDEN_CUTTLEFISH: { fin: 'skirt', h: 0.36, w: 1.25, armLen: 0.22, tentacle: 0.3, pattern: 'stripes' }, // 갑오징어
  JAPANESE_FLYING_SQUID: { fin: 'tip', finLen: 0.3, h: 0.17, armLen: 0.28, tentacle: 0.5 }, // 살오징어
  WEBFOOT_OCTOPUS: { armLen: 1, mantle: 0.4, ocelli: true }, // 주꾸미
  SPEAR_SQUID: { fin: 'tip', finLen: 0.42, h: 0.13, armLen: 0.18, tentacle: 0.35 }, // 화살꼴뚜기
  FIREFLY_SQUID: { fin: 'tip', finLen: 0.3, h: 0.2, armLen: 0.3, tentacle: 0.3, glow: true }, // 반딧불오징어
  BEKA_SQUID: { fin: 'tip', finLen: 0.4, h: 0.2, armLen: 0.26, tentacle: 0.3 }, // 꼴뚜기
  BOBTAIL_SQUID: { fin: 'round', h: 0.42, w: 1.1, armLen: 0.3, tentacle: 0.2 }, // 귀오징어
};
