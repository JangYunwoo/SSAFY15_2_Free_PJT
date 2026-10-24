# 레이싱 리그 구현 계획 · 진행 현황

설계: [`docs/designs/racing-league.md`](designs/racing-league.md) · 엔진 코드: `frontend/src/racing/`

진행 방식: 단계마다 브랜치 → 구현 → 스모크 테스트 → MR · 머지. 눈으로 봐야 하는 단계(★)만 직접 확인을 요청한다.

## 진행 현황

| 단계 | 내용 | 상태 | MR |
|---|---|---|---|
| 0a | F1 엔진 이식 (화면 없음) | ✅ 완료 | !347 |
| 0b ★ | 화면 이식 · 휴대폰 터치 · 메모리/fps 측정 | ✅ 완료 (★ 확인 대기) | !349 |
| — | 0b 측정 결과로 계획 점검 | 사용자 측정 대기 | |
| 1 ★ | 레이싱 센터 셸 · 메뉴 | ✅ 완료 (★ 확인 대기) | !350 |
| 2a ★ | 티어 차체 4종 | ✅ 완료 (★ 확인 대기) | !351 |
| 2b | 스탯 200 · 차고 | ✅ 완료 (25맵 검증 3b 에서 통과) | !353 |
| 3a | 랜덤 맵 · 시드 풀 | ✅ 완료 | !354 |
| 3b ★ | 서울 실제 코스 5개 | ✅ 완료 (★ 확인 대기) | !355 |
| 4a | 기록 서버 | ✅ 완료 (회원 브라우저 확인 대기) | !357 |
| 4b | 랭크 · 랭킹 (MVP 끝) | ✅ 완료 (회원 브라우저 확인 대기) · **MVP 완료** | !358 |
| 5 | 멀티 (확장) | ✅ 완료 (브라우저 여러 대 직접 확인 대기) | !359 |
| 6a | 시즌 · 보상 (확장) | ✅ 완료 (회원 섬 확인 대기) | !363 |
| 6b ★ | F1 섬 주행 · 정교한 외형 (확장) | ✅ 완료 (회원 섬 · 그린 차 확인 대기) | !364 |
| 7 | 실버 아케이드 · 옛 카트 정리 (확장) | ✅ 완료 · **계획 전체 완료** | !365 |

## 단계별 작업

### 0a. F1 엔진 이식 ✅
- F1 레포(`293e417`) `src/` 에서 헤드리스 레이스에 필요한 39개 모듈을 같은 폴더 구조로 `frontend/src/racing/` 에 옮김. 몬차 데이터.
- `@dimforge/rapier3d-compat` 0.21.0.
- 스모크: `npm run racing:smoke` — F1 차 + AI 몬차 3랩, 원본과 우승 기록 동일(308.5초).

### 0b. 화면 이식 ★ ✅
- **한 일:** F1 `FollowCamera` · `EngineSound` · `AudioSystem`(음악 · b206 음성 팩 뺌) · `HUD`(+`dispose`) · `Minimap` · `TouchControls` · 입력 · `PostFx` · `DynamicResolution` · `QualityGovernor` · `Environment` 이식. `core/RacingSession.ts` 가 렌더러를 만들고 `dispose()` 로 전부 정리, 모든 DOM 은 `.racing-root` 안(`racing.css` 로 섬 CSS 와 분리). `?racing=monza&ai=5&laps=3&quality=low|mid|high&touch=1`. 에셋 `public/racing/`(+`CREDITS.md`), 몬차 OSM 경치 추가. 새 의존성 `n8ao` 2.0.1 · `postprocessing` 6.39.5(레이싱 청크에만).
- **스모크:** 빌드 통과, `racing:smoke` 우승 308.5초 그대로, 헤드리스 크롬(PC 1280×720 · 휴대폰 844×390 터치)에서 콘솔 에러 없음 · 출발 후 218 km/h 주행 · Esc 뒤 캔버스 제거. 섬 첫 화면 `main` 청크 2,508.5 → 2,515.7 kB(+7 kB: three 공유 모듈의 tree-shaking 차이), 레이싱은 `dev` 청크 4.97 MB 로 분리.
- **아직 없음(의도):** 피트 · 세이프티카 · 페널티 · 날씨 · 파편 · 포디움 · 트랙 텍스처 스트리밍. 주행 보조는 F1 '초보' 값 고정(티어별은 2a).
- **★ 직접 확인할 것:** `?racing=monza` 로 주행 느낌, 휴대폰(`?racing=monza` — 터치 자동, 가로 화면) 조작, 크롬 작업 관리자로 메모리 · HUD 왼쪽 위 FPS 기록. 왕복 메모리는 1단계(섬 ↔ 레이싱)에서 함께 잰다.

원래 계획:
- F1 `FollowCamera` · `EngineSound` · `AudioSystem` · `HUD` · `Minimap` · `Quality` · `QualityGovernor` · `DynamicResolution` · `PostFx` · 입력(`Keyboard` · `Gamepad` · `Touch` · `InputManager`) 이식.
- `Game.ts` 를 레이싱 전용 렌더러를 스스로 만들고 · 끝낼 때 전부 `dispose` 하는 `RacingSession` 으로 정리(전역 키 리스너 · `location.href` 이동 제거).
- 개발용 진입: `?racing=monza` → 섬을 띄우지 않고 레이싱만.
- F1 GLB(`public/models/f1-2026.glb`, CC-BY) · 엔진 소리(CC0) · HDRI 복사, 크레딧 표기.
- 스모크: 개발 서버에서 몬차 직접 3랩(PC · 휴대폰 화면). 섬 첫 화면 번들 크기 그대로(레이싱은 lazy chunk).
- ★ 확인 요청: 주행 느낌 · 휴대폰 조작. 측정: 섬 + 레이싱 왕복 메모리 · fps 기록 → 계획 점검.

### 1. 레이싱 센터 셸 ★ ✅
- **한 일:** 도봉운전면허시험장 입구를 `mini('racing', '레이싱 센터')` 로 바꿈(옛 카트는 옆에 `카트 (옛 버전)` 으로 남김 — 7단계에서 정리). [E] → 섬 `mode = 'racing'`(섬 렌더 · 섬 HUD · 섬 키 입력 멈춤, 섬 캔버스 숨김) → `racing/center/RacingCenter.ts`(lazy chunk) 가 전체 화면 메뉴 → `RacingSession`. 홈에서 Esc · "섬으로" 면 센터 · 세션 전부 정리 후 들어온 자리로 복귀. 로그아웃 등 다른 모드로 바뀌어도 센터 정리.
  - 메뉴: 홈(혼자 하기 · 멀티/차고/랭킹은 자리만) → 모드(AI 레이스 · 연습, 랭크전 자리) → 차(F1 10팀) → 맵(몬차, 서울 코스 · 랜덤 자리) → 설정(상대 수 · 랩 · 그래픽) → 로딩 → 레이스 → 결과(순위표 · 최고 랩, 다시 달리기 · 홈으로) → 홈. Esc 한 단계 뒤로, 레이스 중 Esc 는 기권(연습은 결과로).
  - `RacingSession` 옵션 추가: `quality`, `onFinish(result)`, `result()`. 센터 안에서는 세션 HUD 결과 상자를 숨기고 센터 결과 패널을 씀.
- **스모크:** 빌드 · `npm test`(893개) · `racing:smoke`(308.5초) 통과. `scripts/racing-center-browser.mjs`(헤드리스 크롬, 손님) 섬 → 센터 → 연습 → 섬 왕복 10번: 섬 HUD 숨김 · 레이싱 캔버스 하나 · 복귀 뒤 레이싱 DOM 0, JS heap 섬 473.8 MB → 1회 496.9 → 10회 499.1 MB(앞뒤 절반 차이 +0.7 MB), 섬 geometry · texture 증가 0, 콘솔 에러 없음. AI 레이스(상대 3대) 출발 · 기권도 확인. 섬 `main` 청크 +0.8 kB.
- **★ 직접 확인할 것:** 섬에서 도봉운전면허시험장 → 레이싱 센터 메뉴 흐름 · UI 겹침, 휴대폰에서 메뉴 버튼 크기, 레이스 끝(결승선) 결과 화면.

원래 계획:
- 운전면허시험장 `mini('kart')` 입구를 "레이싱 센터" 로 바꿈 → 섬 렌더 루프 정지 · 섬 HUD 숨김 → `RacingSession` 시작, 나가면 섬 복원.
- 메뉴(전체 화면 패널, Esc 한 단계 뒤로): 홈 → 모드(혼자/멀티 자리만) → 차 → 맵 → 설정 → 로딩 → 레이스 → 결과 → 홈. F1 `Menu.ts` 구조 재사용.
- 스모크: 메뉴 → 연습 → 섬 복귀 왕복 10번, 메모리 증가 · 화면 겹침 없음.
- ★ 확인 요청: 메뉴 흐름 · UI 겹침.

### 2a. 티어 차체 4종 ★ ✅
- **한 일:** `shared/racing-tiers.json`(실버 카트 · 골드 세단 · 플래티넘 스포츠카 · 다이아 F1: 차체 · 주행 보조 · 목표 최고속도 · 랩 · 드리프트) + `racing/tiers.ts`. `BODY` 에 `kart` · `sports` 추가(`sedan` · `f1` 은 있었음), 티어 차 `kart-*` · `sedan-*` · `sports-*` 색 5종씩(티어 안 성능은 같음 — 차이는 2b 스탯으로). 카트 외형 `vehicle/cars/KartVisual.ts`(바닥판 · 포드 · 범퍼 · 좌석 · 운전자), 세단 · 스포츠카는 `ParametricCarVisual`.
  - `RacingSession` 옵션 `tier` · `assist`: 보조 `corner`(조향 우선 + F1 레포 코너 속도 보조, 라인 한계 × `1.08 − 0.14·corner`) · `stability`(스핀 방지) · `traction`(견인력) · `abs`. 다이아는 설정에서 끔(기본) · 중급 · 초보. 0b · 1 의 고정 '초보' 보조는 없앰.
  - 실버 드리프트 부스트 `vehicle/DriftBoost.ts`: 카트 사이드 브레이크는 뒷바퀴 그립 0.75 · 제동 약하게 → 물리로 미끄러짐, 드리프트 중 스핀 방지 ×0.25. 미끄러짐 각 ≥ 8° · 30 km/h 이상에서 게이지가 차고, 다 찬 채 놓으면 1.1초 5 m/s² 부스트. HUD 아래 가운데 게이지.
  - 레이싱 센터 차 화면: 티어 칩 → 그 티어 차. 기본 실버 카트. 상대도 같은 티어 차(`opponentsFor` 가 차체까지 맞춤). `?racing=monza&car=kart-red&tier=silver`.
- **스모크:** `npm run racing:handling`(새, `tests/racing/handling.ts`) — 티어 최고속도가 목표 ±12% 안이면 통과, 실버 드리프트가 미끄러지되(10~80°) 부스트까지.

  | 티어 | 차 | 최고 (목표) | 0-60 | 0-100 | 제동 | 횡 g (최고속의 60%) |
  |---|---|---|---|---|---|---|
  | 실버 | 카트 | 89 (90) | 2.6 s | — | 84-0 18 m | 1.00 @53 |
  | 골드 | 세단 | 178 (180) | 3.8 s | 8.1 s | 173-0 99 m | 0.87 @107 |
  | 플래티넘 | 스포츠카 | 272 (280) | 2.2 s | 3.6 s | 200-0 106 m | 1.03 @163 |
  | 다이아 | F1 | 343 (340) | 1.6 s | 2.6 s | 200-0 50 m | 3.27 @206 |

  실버 드리프트: 최대 미끄러짐 38°, 부스트 발동. `racing:smoke` F1 308.5초 그대로, `CAR=kart-red|sedan-red|sports-red LAPS=1` 로 AI 4대 몬차 1랩 모두 완주(우승 272.1 · 191.3 · 144.3초). `npm test` 895개 통과(드리프트 게이지 단위 테스트 2개 추가), 센터 브라우저 스모크(기본 카트) 왕복 2번 에러 없음, 섬 `main` 청크 그대로.
- **★ 직접 확인할 것:** 티어마다 느낌이 다른지(카트 가벼움 · 세단 무게감 · 스포츠카 그립 · F1 다운포스), 카트 드리프트(Space 꾹 → 게이지 → 놓기) 손맛, 카트 · 세단 · 스포츠카 외형.

원래 계획:
- `catalog/build.ts` `BODY` 에 `kart` · `sedan` · `sports` 추가(`f1` 은 있음), 티어 스펙 `shared/racing-tiers.json`.
- 티어별 주행 보조(`Difficulty`) · 실버 드리프트 부스트(핸드브레이크 뒷바퀴 그립 + 게이지).
- 스모크: `handling` 스크립트로 티어별 최고속도 · 0-100 · 횡 g 가 설계 표 범위 안.
- ★ 확인 요청: 티어마다 느낌이 다른지.

### 2b. 스탯 200 · 차고 ✅
- **한 일:** `shared/racing-stats.json`(스탯 5개 20~60 · 합계 200, 배율 `1 + (s − 40) × 0.004 × 세기`, 스탯마다 바꾸는 물리 값, 티어별 세기 `tierWeights`, 그린 차 옆모습 → 추천 규칙) + `racing/stats.ts`(정규화 · 직접 조정 · 추천 · 저장). `buildPhysics(spec, mods)` 가 틀 · 스펙으로 만든 값 위에 곱함:
  최고속도 = 항력 ÷ m³ · 속도 제한 × m, 가속 = 출발 힘 × m · 출력 × √m · 견인 × m, 코너링 = 타이어 μ × m · 다운포스 × m, 제동 = 제동력 · 제동 그립 × m, 제어 = 무게중심 ÷ m · 안티롤 · 조향 반응 × m · 기계 그립 × √m.
  - 추천: 저장 문서 mesh 의 `aspect` · 윤곽 다각형으로 길이/높이 · 통통함(면적 ÷ 상자, 옆모습뿐이라 폭 대신) · 앞뒤 무게 치우침 → 규칙대로 더하고 합계 200 으로.
  - `vehicle/cars/index.ts` `customCar(차, 스탯, 외형)`, `RacingSession` 옵션 `stats` · `livery`(상대 AI 는 기본 40). 레이싱 라인은 물리 설정마다 따로(내 차와 같은 id 의 AI 가 섞이지 않게).
  - 외형: `vehicle/cars/Livery.ts` — 그린 탈것 look 의 가장 넓은 영역 색 = 바탕, 두 번째 = 장식, 무늬(가로 줄 · 사선 · 물방울 · 체크 · 지그재그)는 차 좌표로 셰이더에서(합친 메시에 UV 가 없어서). F1 GLB 는 색만(무늬는 6b). 모양 · 충돌 · 무게는 틀 그대로.
  - 차고 화면(홈 → 🔧 차고): 티어, 외형(기본 색 · 내 그린 차 — `GET /me/drawn-vehicles`, 손님은 안내), 스탯 막대 5개(−/+ 2씩, 합계 유지) · 추천대로. 분배는 **티어 × 차**(`default` · `drawn:<id>`)마다 이 브라우저 `localStorage` `racing:builds:v1` — 서버 `racing_car_builds` 와 같은 모양(4a 에서 옮김). 차 화면에 지금 분배 · "차고에서 바꾸기".
  - 2a 메모 반영: 플래티넘 `sports` μ 1.2 → 1.32, 다운포스 0.18 → 0.2 — 횡 g 1.03 → 1.14 (골드 0.87).
- **밸런스 검증** `npm run racing:balance`(새, `tests/racing/balance.ts`): 대표 분배 10개(균형 · 한 스탯 몰빵 5 · 두 스탯 몰빵 4)를 AI 같은 운전(pace 0.97)으로 혼자 1랩. 맵은 `TRACKS=` 로 받음 — 지금은 F1 서킷 5곳(몬차 · 모나코 · 스파 · 실버스톤 · 스즈카, TUMFTM csv 추가). **서울 코스 5 + 랜덤 맵 20 의 25맵 검증은 3a · 3b 뒤 다시 돌린다.**
  - 처음 결과로 세기 조정: 실버 카트는 랩 대부분이 90 km/h 제한이라 최고속도 몰빵 +3.9% → 실버 최고속도 세기 0.15. 다이아는 다운포스가 커서 코너링 몰빵 실버스톤 +2.3% → 다이아 코너링 세기 0.35.

  | 티어 | 5맵 중 가장 유리한 분배 (평균 대비) | 가장 불리 | 결과 |
  |---|---|---|---|
  | 실버 | 최고속도+가속 +1.13% (몬차) | 코너링+제동 −1.02% | 통과 |
  | 골드 | 가속+제어 +0.88% (모나코) | 제동 몰빵 −0.77% | 통과 |
  | 플래티넘 | 코너링 몰빵 +1.34% (모나코) | 최고속도+가속 −1.29% | 통과 |
  | 다이아 | 가속+제어 +1.36% (모나코) | 최고속도 몰빵 −1.10% | 통과 |

  제동 몰빵이 거의 모든 맵에서 가장 느림 — AI 가 제동점을 늦추지 않아서일 수 있음(사람은 다를 수 있음, 25맵 검증 때 다시 봄).
- **스모크:** 빌드 · `npm test` 899개(스탯 단위 테스트 4개 추가) · `racing:smoke` 308.5초 그대로 · `racing:handling` 통과(플래티넘 262 km/h · 1.14 g). 센터 브라우저 스모크에 차고 단계 추가 — 최고속도 +4 → 44/39×4(합계 200) · 추천대로 → 균형, 무늬(가로 줄) 입힌 카트로 연습 출발 콘솔 에러 없음, 왕복 3번 메모리 증가 없음. 섬 `main` 청크 그대로.
- **★ 직접 확인할 것:** 로그인해서 차고에 내 그린 차가 뜨고 색 · 무늬가 카트 · 세단 · 스포츠카에 입혀지는지, 스탯을 몰빵했을 때 느낌 차이(작게 — ±8% 안).

원래 계획:
- `shared/racing-stats.json`(스탯 → 배율, 추천 규칙), 스탯 → `traits` 배율 → `buildPhysics`.
- 차고 화면(막대 5개 · 추천대로 · 직접 조정), 그린 차 색 · 무늬를 티어 틀에 입힘.
- 스모크: 대표 분배 10개 × (실제 맵 5 + 랜덤 20) 헤드리스, 어느 분배도 평균보다 2% 넘게 빠르지 않음.

### 3a. 랜덤 맵 · 시드 풀 ✅
- **생성기** `racing/world/TrackGenerator.ts` — `generateTrack(seed, tier)` 순수 함수(시드 PRNG mulberry32, Math.random 없음):
  각도 12~20칸 · 칸마다 반지름 흔들기 · 헤어핀(14%) · 시케인(12%) · 긴 직선(점 빼기, 14%) → 닫힌 centripetal Catmull-Rom → 티어 길이로 늘이기 → 5 m 간격 · 이웃 평균 10번 → 최소 반경보다 급한 곳만 반복해서 펴기 → 검사.
  - 검사(`checkTrack`): 최소 반경, 길 따라 3 × gap 넘게 떨어진 두 점 간격 ≥ gap(= 배리어 × 2 + 4 m; 꼬임 · 겹침도 여기서 걸림), 가장 긴 직선 · 코너 수 범위. 실패하면 seed + 1 … 최대 50번.
  - 티어 규칙 `TRACK_RULES`(길이 · 도로 폭 · 런오프 · 최소 반경 · 직선 · 코너 수 · 경치 테마). 출발선 = 가장 긴 직선, 방향 · 회전도 시드. 좌표 0.01 m 반올림.
  - 길이(km): 실버 0.8~1.5 · 골드 1.5~2.5 · 플래티넘 2.5~4 · 다이아 3.5~5.5 (설계 표). 경치는 테마(하늘 · 조명 · 잔디)만 — 건물 · 숲은 아직 없음.
  - 생성기를 바꾸면 같은 시드가 다른 맵 → `GENERATOR_VERSION` 올리고 풀 다시 굽기.
- **맵 id:** `random-<tier>-<seed>` · 오늘의 서킷 `daily-<tier>-<YYYY-MM-DD>`(한국 날짜) — `world/tracks` `findTrack` 이 그대로 받음(개발용 `?racing=random-silver-123&tier=silver&car=kart-red` 도). `TrackLayout.theme` 추가(세션이 `themeFor(id, theme)`).
- **시드 풀** `npm run racing:pool`(`tests/racing/seedPool.ts`) → `shared/racing-seed-pool/<tier>.json`: 티어마다 **500개**(첫 시도에 통과한 6자리 시드), 맵마다 길이 · 코너 수 · 가장 긴 직선 · `refLap`(티어 기본 차 스탯 40씩, 레이싱 라인 속도 프로필 이상 랩타임) · 구간 8개 시작점 `checkpoints` · 구간 이상 시간 `sectorMin` · 맵 점 checksum `shape`, 파일 `checksum`. 굽기 약 50초(4티어). 레이싱 라인은 트랙을 짓지 않고 `world/Centerline.ts`(Track 과 같은 중심선 샘플, Track 도 이걸 씀)로.
  - 서버(4a)는 이 파일만 읽음: 최소 랩 = `refLap` × 티어 · 스탯 계수, 구간 순서 · 최소 시간.
- **오늘의 서킷:** 날짜 · 티어 해시로 **풀 안의** 시드를 고름(`dailyPoolIndex`) — 하루 랭킹 · 서버 검증이 풀로 됨. 풀 파일은 티어별 lazy chunk(각 약 130 kB, 오늘의 서킷 고를 때만).
- **센터 맵 화면:** 🎲 랜덤 맵(시드 칸 · 다시 뽑기, 그 티어 길이) · 📅 오늘의 서킷 카드 열림. 서울 코스는 3b.
- **밸런스 스크립트:** `TRACKS=seed:123,pool:20` (그 티어 랜덤 맵 / 풀 앞 20개). 풀 2개 × 4티어 시험: 가장 유리 +1.17% (다이아 가속+제어) — 통과.
- **스모크:**
  - 시드 1..10,000 통과율(`RATE=10000 npm run racing:pool`):

    | 티어 | 첫 시도 통과 | 50번 안 | 평균 시도 |
    |---|---|---|---|
    | 실버 | 72.3% | 100% | 1.38 |
    | 골드 | 79.1% | 100% | 1.26 |
    | 플래티넘 | 76.6% | 100% | 1.31 |
    | 다이아 | 67.8% | 100% | 1.48 |

  - `CHECK=1 npm run racing:pool`: 4티어 풀을 다시 만들어 checksum · 내용 모두 같음. `npm test` 에 풀 앞 25개를 생성기로 다시 만들어 `shape` 비교(`tests/racingTrackGen.test.js`, 6개).
  - 랜덤 맵 AI 4대 1랩 완주(`SEED= TIER= CAR= npm run racing:smoke`): 티어마다 시드 4개씩 16판 모두 완주.
  - 빌드 · `npm test` 905개 · `racing:smoke` 몬차 308.5초 그대로 · 섬 `main` 청크 그대로. 센터 브라우저 스모크에 랜덤 맵(시드 424242 입력) · 오늘의 서킷 출발 추가 — 맵 이름 확인, 콘솔 에러 없음, 왕복 메모리 증가 없음.
- **★ 직접 볼 것(필수 아님):** 랜덤 맵이 달리기 좋은 모양인지(티어별 몇 개), 시드 칸 · 다시 뽑기.
- **3b 에 넘기는 것:** 서울 코스도 `TrackLayout` 로 만들면 맵 화면 · 밸런스(`TRACKS=`) · 서버 기준 랩타임 표에 같은 방식으로 붙음. 25맵 밸런스 검증 = 서울 5 + `pool:20`.

원래 계획:
- `generateTrack(seed, tier)`(순수 함수) · 검사 · 재시도, 티어 테마.
- `scripts/racing/bake-seed-pool` → `shared/racing-seed-pool/<tier>.json`(시드 · 기준 랩타임 · 구간 최소 시간 · checksum).
- 오늘의 서킷(날짜 시드).
- 스모크: 시드 1만 개 통과율, 풀 checksum 재생성 일치.

### 3b. 서울 실제 코스 ★ ✅
- **코스 굽기** `npm run racing:seoul`(`tests/racing/seoulCourses.ts`): Overpass(OSM) 로 지역마다 도로(고속화도로 ~ 3차 도로 · 연결로) · 건물 · 숲을 받아(캐시 `OSM_CACHE`, 기본 OS 임시 폴더) →
  코스마다 정한 **도로 중간 경유점**을 "그 구간 도로 이름 1배 · 연결로 2.5배 · 다른 길 6배" 비용 최단 경로로 잇기(일방통행을 지킨 길 / 무시한 길 중 꼬임이 적은 쪽) →
  25 m 안으로 되돌아오는 꼬임 · 분리 차로 왕복 자르기 → 1 m 로 250번 매끄럽게 → 반경 15 m 보다 급한 교차로만 더 펴기 → 가장 긴 직선에 출발선 → `checkTrack`(겹침 · 반경) 통과해야 저장.
  결과(네트워크 없이 빌드되게 저장소에 넣음): `shared/racing-tracks/seoul-<코스>.json`(중심선 2.5 m · 도로 폭 14 m · 탈출로 3 m · 시가지 `street` · 주변 260 m 건물 · 숲 · 길) + `maps.json`(티어별 맵 목록 · 서울 코스 메뉴 정보). 서버(4a)도 같은 파일.
- **서울 코스 8개** (실제 도로 이름은 OSM):

  | id | 이름 | 도로 | km | 티어 |
  |---|---|---|---|---|
  | seoul-namsan | 남산 소파로 | 소파로 · 퇴계로 · 소월로 | 2.87 | 실버 · 골드 |
  | seoul-cityhall | 시청 · 광화문 | 세종대로 · 율곡로 · 삼일대로 · 을지로 | 4.13 | 골드 |
  | seoul-cityhall-short | 시청 · 종각 | 세종대로 · 종로 · 남대문로 · 을지로 | 2.02 | 실버 |
  | seoul-yeouido | 여의도 한 바퀴 | 여의서로 · 여의동로 | 6.91 | 골드 |
  | seoul-yeouido-park | 여의도공원 | 여의대로 · 의사당대로 · 여의공원로 | 2.02 | 실버 |
  | seoul-banpo | 반포대교 · 올림픽대로 | 반포대교(녹사평대로) · 강변북로 · 한남대로 · 올림픽대로 | 5.88 | 골드 |
  | seoul-banpo-short | 반포 · 서초 | 반포대로 · 사평대로 · 신반포로 | 2.14 | 실버 |
  | seoul-jamsil | 잠실 종합운동장 | 올림픽로 · 백제고분로 · 한가람로 | 2.27 | 실버 · 골드 |

  - "남산 순환로"는 OSM 에서 차가 다니는 길(highway 등급)이 아니라 남산 북쪽 기슭 소파로 · 소월로 · 퇴계로 고리로. 잠실은 종합운동장 서쪽(탄천 쪽)에 이어진 차도가 없어 동쪽 블록(올림픽로 · 백제고분로 · 한가람로)으로.
  - 실버 "짧게 자른 판"은 같은 지역의 안쪽 블록(시청 · 여의도 · 반포), 남산 · 잠실은 짧아서 그대로 같이 씀. 실버 서울 코스는 2.0~2.9 km(랜덤 맵 0.8~1.5 km 보다 김).
  - 평지(고저차 없음), 한강 물은 OSM 에서 관계(relation)라 아직 안 그림 — 반포 · 여의도는 강 없이 둔치 경치.
- **티어별 맵 목록**(`maps.json`, 메뉴 `tierTracks(tier)`): 실버 · 골드 서울 5곳, **플래티넘 = 짧은 F1 서킷 8곳**(모나코 · 레드불링 · 잔드보르트 · 멕시코 · 인터라고스 · 헝가로링 · 몬트리올 · 카탈루냐), **다이아 = F1 서킷 24곳 전부**. 그래서 F1 레포 csv 19개를 더 옮김(약 0.8 MB, 맵 고를 때만 받는 lazy chunk). 몬차 말고는 주변 경치 데이터 없음.
  - `world/tracks/circuits.ts`(F1 서킷 목록, Node 스크립트도 씀) · `world/tracks/seoul.ts`(`seoulLayout`) · `world/tracks/index.ts` `SEOUL_TRACKS` · `tierTracks`. 센터 맵 화면: 그 티어 실제 맵 카드(🏙️ 서울) + 시드 맵(랜덤 · 오늘의 서킷), 티어를 바꾸면 맵도 그 티어 첫 맵으로.
- **기준 기록 표** `npm run racing:tracks`(`tests/racing/trackRefs.ts`, `CHECK=1` 재계산 비교) → `shared/racing-tracks/refs.json`: 티어 × 그 티어 실제 맵마다 길이 · `refLap`(티어 기본 차 스탯 40씩) · 구간 8개 · `sectorMin` · 맵 checksum. 시드 풀과 같은 계산(`tests/racing/reference.ts` 로 묶음 — 시드 풀 CHECK 그대로 같음). 4a 서버는 시드 풀 + 이 표로 검증.
- **스모크:**
  - AI 4대 1랩 완주(`TRACK=<id> CAR= LAPS=1 npm run racing:smoke`, 출발 포함 우승 기록 · 기준 랩타임):

    | 코스 | 실버 카트 (s) | 기준 | 골드 세단 (s) | 기준 |
    |---|---|---|---|---|
    | 시청 · 종각 | 103.3 | 84.5 | | |
    | 여의도공원 | 103.9 | 85.0 | | |
    | 반포 · 서초 | 108.8 | 89.5 | | |
    | 잠실 종합운동장 | 115.4 | 95.1 | 96.0 | 77.0 |
    | 남산 소파로 | 139.2 | 115.2 | 112.9 | 91.4 |
    | 시청 · 광화문 | | | 155.8 | 128.1 |
    | 여의도 한 바퀴 | | | 173.9 | 147.2 |
    | 반포대교 · 올림픽대로 | | | 178.5 | 147.8 |

    플래티넘 8곳 · 다이아 24곳 기준 랩타임은 `refs.json`(예: 플래티넘 모나코 104.6 s, 다이아 몬차 90.8 s).
  - **25맵 밸런스(2b 에서 미룬 것):** `TRACKS=tier,pool:20` — 서울 5 + 시드 풀 20, 대표 분배 10개.
    - 실버: 25맵 모두 통과, 가장 유리 +1.13%(시드 맵 제어 몰빵), 서울 코스는 최고속도+가속 +0.63~0.89%.
    - 골드: 처음 돌렸을 때 **여의도 한 바퀴에서 최고속도+가속 +2.14% 로 실패**(완만한 6.9 km 라 180 km/h 제한에 오래 붙음) → 골드 최고속도 세기 0.6 → 0.3(`shared/racing-stats.json` `tierWeights.gold`). 다시 돌려 25맵 모두 통과, 가장 유리 +1.14%(시드 맵 가속+제어), 여의도 한 바퀴 +1.05%. 실버 · 다이아 세기는 그대로.
  - 빌드 · `npm test` 908개(서울 코스 테스트 3개 추가: 맵 목록 · 코스 검사 · 기준 표 checksum) · `racing:smoke` 몬차 308.5초 · `racing:handling` 통과 · 섬 `main` 청크에 서울 데이터 없음(코스마다 lazy chunk, 31~230 kB).
  - 센터 브라우저 스모크(헤드리스, 왕복 2번): 기본(실버 시청 · 종각)으로 연습, 골드로 바꾸면 맵 목록이 서울 5곳, 여의도 한 바퀴 출발 — 맵 이름 확인, 콘솔 에러 없음, 메모리 · geometry · texture 증가 없음.
- **★ 직접 볼 것:** 서울다운지(건물 높이 · 도심 느낌) · 달리기 좋은지(90° 교차로를 반경 15 m 로 편 코너, 도로 끝 벽), 플래티넘 · 다이아 맵 목록. 헤드리스로는 화면을 못 봤다.
- **4a 에 넘기는 것:** 서버는 `shared/racing-tracks/maps.json`(티어별 맵) · `refs.json`(실제 맵 기준 기록) · `shared/racing-seed-pool/`(랜덤 맵) 만 읽으면 됨. 맵 id: 실제 맵 = `maps.json` id, 랜덤 = `random-<tier>-<seed>`, 오늘의 서킷 = `daily-<tier>-<날짜>`.

원래 계획:
- F1 `fetch-osm` 방식으로 남산 · 올림픽대로 · 시청 · 여의도 · 잠실 → `TrackLayout`. 티어별 맵 목록.
- 스모크: 5개 코스 AI 완주, 기준 랩타임 표.
- ★ 확인 요청: 서울다운지 · 달리기 좋은지.

### 4a. 기록 서버 ✅
- **DB** `V20261023143043__racing_league_records.sql`: `racing_car_builds`(회원 × 티어 × 차 키 분배) · `racing_race_tickets`(출발 티켓, 한 번만 · 새로 출발하면 안 쓴 티켓 지움) · `racing_results`(검증 통과한 판, 같은 키 재전송용 응답 저장).
- **서버** `backend/.../racing/league/`: `RacingLeagueData`(shared 의 `racing-tiers` · `racing-stats` · `racing-tracks/maps` · `refs` · `racing-seed-pool` 만 읽음) · `RacingLeagueService` · `RacingLeagueController` · `RacingLeagueException`(+ 오류 본문). `/api/v1/racing/**` 는 회원만 · CSRF 검사(SecurityConfig · 프런트 `v1.js`).
  - `POST /racing/races/start` `{ raceId, tier, carId, carKey, stats, mapId, laps, aiCount }` → `{ raceId, startedAt, refLap }`. 스탯 5개 20~60 합계 200. 기록하는 맵만: 그 티어 실제 맵 · 그 티어 **시드 풀 안** 랜덤 맵 · 오늘(또는 어제 — 자정을 걸친 판)의 오늘의 서킷. 아니면 400 `RACING_MAP_NOT_RECORDABLE`.
  - `POST /racing/races` (Idempotency-Key) `{ raceId, dnf, finishRank, finishTime, splits[{lap, sector, t}] }`: 내 안 쓴 티켓(아니면 409 `RACE_NOT_STARTED`) → 구간 순서 1랩 0~7, 2랩 0~7 … 시간은 늘기만(409 `RACE_CHECKPOINT_ORDER`) → 구간 ≥ 기준 구간 × `minSectorFactor` · 랩 ≥ 기준 랩 × `minLapFactor` · 경기 시간 ≤ 티켓 뒤 지난 서버 시간 + 2초(409 `RACE_TOO_FAST`) → 순위 1..AI+1. 같은 키 · 같은 본문은 저장한 응답(replay), 다르면 409. 기권(`dnf`)도 지난 구간까지 기록(4b RP 용).
  - 응답: 랩타임 · 최고 랩 · 이 티어 × 맵 내 최고 기록(새 기록 여부). RP · 코인 보상은 4b · 6a.
  - `GET · PUT /racing/builds`: 차고 분배.
- **검증 계수** `shared/racing-tiers.json` `record`: 랩 0.85 · 구간 0.7 (실버 0.8 · 0.65 — 드리프트 부스트). 스탯 최대 ±8% · 실력 · 측정 오차를 넉넉히. AI(pace 0.97) 는 기준의 랩 1.11~1.22배 · 구간 1.07배 이상(`REF_TIER=gold TRACK=seoul-namsan npm run racing:smoke` 가 비율 출력).
- **프런트:** `RaceManager` 가 차마다 구간(한 바퀴 8등분, 맵 기준 기록과 같은 수) 경계를 처음 지난 경기 시각을 기록 → `RaceResult.sectorTimes · finishTime · finished`. 레이싱 센터: 회원 · AI 레이스 · 기록하는 맵이면 출발 전에 티켓, 결승선에서 결과(기권은 dnf), 결과 화면에 "✅ 기록 저장됨 — 🏆 최고 기록 · ⏱️ 최고 랩" / 실패 이유. 연습 · 풀 밖 시드 · 손님은 기록 안 함("로그인하면 기록이 저장돼요"). 차고 분배: 들어올 때 서버 분배로 덮어씀 · 바꾸면 이 브라우저 + 서버(0.5초 묶음), 손님은 이 브라우저만. `api/racingLeagueApi.js`.
- **스모크:** 백엔드 `RacingLeagueApiTest` 9개(정직한 판 저장 · 같은 키 replay · 다른 본문 409, 너무 빠른 구간, 서버 시간보다 긴 경기, 구간 건너뜀, 풀 밖 시드 · 다른 티어 시드 · 목록 밖 맵 · 지난 오늘의 서킷 거절 / 풀 안 시드 · 오늘의 서킷 받음, 남의 티켓, 스탯 합계, 차고 왕복 · CSRF 없으면 403, 오늘의 서킷 풀 번호가 프런트와 같음) + 마이그레이션 · 카트 테스트 통과. 프런트 `npm run build` · `npm test` 908개 · `racing:smoke` 308.5초 그대로 · 레이싱 센터 브라우저 스모크(손님) 에러 없음.
- ★ 확인: 회원으로 AI 레이스 완주 → 결과 화면 "기록 저장됨", 다른 브라우저에서 차고 분배가 같은지.
- **4b 에 넘기는 것:** `racing_results` 에 티어 · 맵 · 순위 · AI 수 · dnf 가 있음 → RP 계산은 여기서. 랭크전은 랩 3 · 맵을 서버가 고르게(지금은 플레이어가 고른 기록하는 맵이면 기록). 순위는 아직 클라이언트가 보낸 값(AI 순위 서버 재계산은 4b).

원래 계획:
- DB(UTC 타임스탬프 마이그레이션): `racing_results`, `racing_car_builds`.
- `POST /api/v1/racing/races/start`(티켓: 티어 · 차 · 스탯 · 맵/시드) · `POST /api/v1/racing/races`(멱등 키, 기준 랩타임 · 체크포인트 · 시드 풀 검증).
- 스모크: 조작 결과(빠른 랩 · 순서 위반 · 풀 밖 시드 · 남의 티켓) 거절 테스트.

### 4b. 랭크 · 랭킹 (MVP 끝) ✅
- **DB** (`V20261023144745__racing_league_rank.sql`, 스크립트로 생성): `racing_profiles`(시즌 1 고정 · 티어 · RP 0~1000 · 진행 중인 승급전/강등 보호전 판 수 · 통과 수 · 최고 티어 · 랭크전 판 수), 티켓 · 결과에 `mode`(record · ranked) · 티켓 `ai_field`(서버 AI 기록) · 결과 `rank_change`.
- **규칙** `shared/racing-rank.json` · `backend/.../racing/league/RacingRank.java`(순수 함수 · 단위 테스트):
  - RP 표 8명 기준 +40 +28 +18 +8 −5 −12 −20 −28(미완주 = 꼴찌). 인원이 적으면 순위를 8명 표 위치로 비례 · 폭 ×(인원−1)/7. 다이아 오르는 폭 ×0.8, 실버 내리는 폭 ×0.5.
  - RP 1000 → 승급전: 다음 3판 중 2판 3위 안 → 다음 티어 RP 200 / 2판 못 하면 RP 800. 다이아는 1000 에서 멈춤.
  - RP 0 에서 또 잃으면 → 강등 보호전: 다음 3판 중 1판 4위 안 → RP 100 / 못 하면 아래 티어 RP 700. 실버는 강등 없음. 승급전 · 강등전 판은 RP 가 안 움직임. 최고 티어(`peak_tier`)는 내려가지 않음(승급 보상 6a).
- **AI 랭크전** (`POST /racing/races/start` `{ mode: "ranked", raceId, carId, carKey, stats, tier? }`): 티어 = 내 랭크 티어(아니면 409 `RACING_RANKED_TIER`), 맵은 서버가 50% 티어 실제 맵 · 50% 티어 시드 풀에서 고름, 3랩 · AI 7대, 스탯은 티켓에 잠김.
  - 서버 AI 실력표: AI i 기록 = 맵 기준 랩 × 3 × (ladder[i] × 티어 pace ± 0.02 시드 흔들림) + 2초. ladder 1.10~1.38, pace 실버 1.06 · 골드 1.03 · 플래티넘 1 · 다이아 0.97. 시드는 서버 SecureRandom, 티켓에 AI 기록째 저장 → 결과 순위 = 내 완주 시간보다 빠른 AI 수 + 1(클라이언트 순위는 무시).
  - 결과 응답에 `rank`(티어 · RP 전후 · delta · event · series)와 `standings`(서버 AI + 나). 같은 키 재전송은 저장한 응답이라 RP 가 두 번 안 움직임.
  - 안 낸 랭크전 티켓은 다음 출발(랭크 · 기록 모두) 때 미완주(꼴찌)로 RP 반영 + 기록 — 나쁜 판을 버리고 다시 뽑지 못하게.
- **랭킹 API**: `GET /racing/profile`, `GET /racing/rankings?tier&scope=all|friends|me`(티어 RP 순위, 랭크전 1판 이상), `GET /racing/rankings/maps?tier&mapId&scope`(맵 최고 랩 · 완주). 친구 필터는 `RaceBoardService` 와 같은 `friendships` 쿼리 — 옛 카트 보드와 표가 달라 새 서비스(`RacingRankService`)로.
- **프런트** (`RacingCenter.ts`): 홈에 티어 · RP 막대 · 승급전/강등전 상태, 🏆 랭킹 화면(티어 · 전체/친구/나 · RP 순위 또는 맵 최고 랩), 모드에 🎖️ 랭크전(회원). 랭크전은 차(내 랭크 티어만) → 설정 → 출발: 티켓을 먼저 받아 서버가 고른 맵을 불러옴. 결과 화면 = 서버 순위 · RP 변화 · 사건(승급전 시작 · 승급 · 강등 보호 등) · 서버 결과표. 레이스 중 Esc = 기권(미완주)도 RP 결과를 보여 줌.
- **스모크:** 백엔드 `RacingRankApiTest` 8개(서버가 순위 다시 계산 · RP +40/−14, replay 에 RP 한 번만, 승급전 성공 → 플래티넘 RP 200 · 다음 랭크전 플래티넘 맵, 승급전 실패 → RP 800, 강등 보호 성공 RP 100 · 강등 → 실버 RP 700 · 최고 티어 유지, 실버 강등 없음, 버린 랭크전 꼴찌 처리 · 다른 티어 409, 랭킹 전체 · 친구 · 나 · 맵 최고 랩) + `RacingRankTest` 3개 + `RacingLeagueApiTest` 9개 · 마이그레이션 테스트 통과. 프런트 `npm run build` · `npm test` 909개 · `racing:smoke` 308.5초 그대로 · 레이싱 센터 브라우저 스모크(손님, 왕복 2번) 에러 · 메모리 증가 없음.
  - 실버 → 골드는 브라우저로 직접 달리지 않고 API 테스트(골드 RP 990 → 승급전 → 플래티넘)로 확인.
- ★ 확인: 회원으로 랭크전 한 판 → 결과 화면 순위 · RP, 홈 RP 막대, 랭킹 화면. 화면 속 AI(클라이언트 AI)와 서버 AI 기록이 달라 화면 순위와 결과 순위가 다를 수 있음 — 느낌이 이상하면 `racing-rank.json` `ai.ladder` 로 조정.
- **5 에 넘기는 것:** 멀티 랭크방은 `RacingRank.apply(profile, rank, field)` 를 그대로 쓰면 됨(인원 비례 표). 서버 AI 실력표는 AI 채우기용. 코인 보상은 아직 없음(6a).

원래 계획:
- `racing_profiles`(티어 · RP · 승급/강등전 상태), RP 표 · 승급전 · 강등 보호전, AI 랭크전, 첫 시즌 고정.
- 랭킹 화면(티어 RP · 맵 기록 · 친구), 기존 `RaceBoardService` 확장.
- 스모크: 승급 · 강등 PostgreSQL 흐름 테스트, 브라우저로 실버 → 골드.

### 5. 멀티 ✅
- **서버** (`backend/.../racing/league/RacingRoom{Match,Service,Controller,Socket}.java`): 옛 `KartRoom*` 구조(방 · 소켓 · 재접속 20초 · 방장 넘김)를 레이싱 리그 맵 · 티어로 일반화. 옛 `/ws/kart-race` 는 7단계까지 그대로.
  - REST `/api/v1/racing/rooms`(목록 `?tier` · `me` · 만들기 · `{id}/join` · `join`{code} · `{id}/leave`), 소켓 `/ws/racing/{room}`(보냄 pos · ready · start · loaded · leave / 받음 welcome · room · s(위치 묶음 20Hz) · snap · denied).
  - 랭크방: 내 랭크 티어 · 같은 티어만 참가(409 `RACING_ROOM_CONFLICT`) · AI 없음 · 사람 4명 이상 · 3랩 · 맵은 서버(실제 맵 · 시드 풀). 친선방: 아무 티어 · 맵(티어 실제 맵 · 시드 풀 · 오늘의 서킷, 없으면 서버) · 1~5랩 · 빈자리 AI(방장 브라우저가 운전). 정원 2~8, 방 코드 6자리.
  - 차 · 스탯은 참가할 때 검사(티어 차 · 20~60 · 합 200)하고 잠김. 흐름: 대기 → 방장 출발 → loading(모두 loaded 또는 25초) → 서버 시계 초록불 4초 → 경주 → 끝.
  - 판정: 위치는 클라이언트 20Hz, 서버가 역순 버림 · 속도 상한(티어 목표 최고속도 × 최고속도 스탯 배율 × 1.3 + 3 m/s) · 순간이동(받은 간격 × 상한 + 0.3초 지연 + 3 m) · 첫 위치는 출발선 150 m 안 → 어기면 snap(마지막 자리). 구간은 맵 기준 기록(`refs.json` · 시드 풀)의 구간 시작점 반경 25 m 를 **순서대로** 지나야 세고, 기준 구간 × minSectorFactor 보다 빨리 닿으면 안 셈(옆 구간 스침), 랩이 기준 × minLapFactor 보다 빠르면 미완주. 순위 · 완주 시간은 서버 시계. 서버는 도로 모양을 모름(맵 생성기는 TS) → 벽 밖 판정 없음.
  - 정산: 사람마다 `racing_results` 한 줄(mode `room_ranked` · `room_friendly`, `room_id`, race_id = 방 × 사람 → 한 번만), 랭크방은 같은 트랜잭션에서 `RacingRank.apply(profile, 순위, 출발 인원)`(미완주 = 꼴찌). 맵 최고 랩 랭킹에도 오름. 마이그레이션 `V20261023150543__racing_league_rooms.sql`.
- **프런트**: `net/RoomClient.ts`(소켓 · 재접속 · 서버 시계 = 지연이 가장 짧은 표본), `net/NetRace.ts`(F1 레포 `net/NetRace` 의 보간 — 다른 차는 kinematic 으로 110ms 과거, 내 차 · 방장의 AI 는 20Hz 로 보냄, 초록불은 서버 `startAt`, snap 이면 그 자리로), `RacingSession` 옵션 `grid`(출발 자리 순서 · me/ai/remote) · `net`. 레이싱 센터 👥 멀티(회원): 방 목록(티어) · 코드로 참가 · 방 만들기(랭크방/친선방 · 정원 · 랩 · 빈자리 AI · 맵) → 대기실(코드 · 준비 · 방장 출발 · 나가기) → 레이스 → 결과(서버 순위 · 완주 시간 · RP). `api/racingRoomApi.js`.
- **스모크:** `RacingRoomMatchTest` 8개(구간 · 랩 · 순위 · 완주 서버 판정, 속도 상한 · 순간이동 · NaN · 역순 · 출발선 밖 · 남의 자리, 구간 건너뛰기, 출발 조건 · 정원 · 방장 넘김, 친선 AI 는 방장만 · 방장 나가면 AI 미완주, 재접속 시간, 속도 상한 계산, 8명 부하) · `RacingRoomApiTest` 2개(PostgreSQL · 실제 HTTP · WebSocket: 랭크방 만들기 · 코드 참가 · 다른 티어 차/스탯 400 · 다른 티어 사람 409 · 없는 코드 404 · 나갔다 다시, 4명 3랩 → 순위 1~4 · RP = `rpDelta(인원 4)` · 정산 두 번 돌려도 RP · 기록 한 번 · 맵 랭킹, 친선방 소켓: 풀 밖 맵 400 · 출발 → loading → loaded → racing · 위치 묶음 · 순간이동 snap · 나가기) · `RacingRoomTraceTest`(브라우저 엔진 AI 실제 주행 — 실버 시청 · 종각 카트, 다이아 스즈카 F1 — 20Hz 기록을 서버 판정으로 재생: snap 0 · 8구간 · 완주). 기존 racing · duckboat · 마이그레이션 테스트 통과.
  - 8명 방 부하(한 스레드): 3랩 위치 보고 46,958개 판정 84 ms(1.8 µs/개), 위치 묶음 6,362프레임 직렬화 139 ms, 한 사람이 받는 양 약 19 KB/s.
  - 프런트 `npm run build` · `npm test` 910개 · `racing:smoke` 308.5초 그대로 · `npm run racing:net`(화면 없이 두 세계: 원격 차가 실제 경로를 평균 0.2 m · 최대 0.22 m 안으로 따라감, 20Hz) · 레이싱 센터 브라우저 스모크(손님) 에러 · 메모리 증가 없음.
  - 판정 재생 기록은 `npm run racing:net-trace` 로 다시 만듦(`backend/src/test/resources/racing-room-trace.json`).
- ★ 확인: 회원 계정 2개 이상(브라우저 둘)으로 친선방 한 판(빈자리 AI 포함) · 랭크방은 같은 티어 4명. 브라우저 여러 대 실제 판은 헤드리스로 돌리지 못함(로컬 백엔드 재시작 필요). 로컬 백엔드는 새 마이그레이션 때문에 재시작해야 함.
- **6a 에 넘기는 것:** 방 결과 줄은 `racing_results` 에 있어 시즌 정산 · 보상 집계에 같이 쓰면 됨(mode `room_ranked`). 코인 보상 · 연승 등은 아직 없음. 서버 판정은 위치만 보므로 벽 밖 지름길은 구간 순서 · 최소 시간으로만 막음 — 고스트 입력 재생은 나중 후보.

### 6a. 시즌 · 보상 ✅
- 규칙 한 곳: `shared/racing-rewards.json` (시즌 6주 · RP 압축 `rp × 0.5 + 250` · 승급 · 시즌 · 오늘의 서킷 보상). 서버 `racing/league/RacingSeasonService` · `RacingRewardService`.
- DB(`V20261023153001__racing_league_season_rewards`): `racing_seasons`(ACTIVE 하나, 첫 시즌 2026-10-23 ~ 12-04 KST) · `racing_season_results` · `racing_rewards`((player, code) 한 줄 = 보상 한 번, 강등 · 전환에도 안 지움) · `racing_daily_settlements`. 보상 F1 = HIDDEN 성능 모델 `racing-f1`(값 0).
- 시즌 전환(5분마다 정기 작업, 시즌 행 잠금으로 한 번만): 티어별 최종 순위 → 다이아 1·2·3위 황금 · 은 · 동 헬멧 + 칭호(다음 시즌 끝까지), 1위 황금 F1 리버리, 다이아 상위 10 시즌 트로피, 티어 상위 10%(최소 1명) 시즌 배지(`player_race_badges`, `race_seasons` 에 `league-sN` 행) → RP 압축 · 티어 유지 · 승급/강등전 초기화 → 다음 시즌.
- 승급 보상: 랭크 반영 때 최고 티어가 처음 오르면 같은 트랜잭션에서 — 골드 🏁 레이싱 슈트(옷장 top) · 플래티넘 🏆 트로피(가구, 꼭대기 차 모형) · 다이아 🏎️ 섬 차고 성능 모델. 결과 응답 `rank.rewards`.
- 오늘의 서킷: 지난 날 티어별 daily 맵 최고 랩 1위 → 다음날 하루 "👑 오늘의 서킷 왕" 칭호 + 500벨(게임 보상 하루 한도 3000 안). (날짜, 티어) 한 번만.
- 보상 아이템(`racing_suit` · `racing_helmet_*` · `racing_trophy*`)은 `reward: true` — 상점 목록 · 구매에서 뺌(회원 · 손님 · 집 가구 구매 모두 거절).
- API: `GET /racing/rewards`(보상함) · `GET /racing/public/titles` · `GET /racing/public/hall-of-fame`(손님도). 프로필에 `seasonEndsAt`.
- 화면: 레이싱 센터 🎁 보상함(받은 것 · 쓰는 곳 · 황금 리버리 켜기) · 홈에 시즌 남은 날 · 랭크 결과에 승급 보상. 섬: 이름표 앞 칭호, 도봉운전면허시험장 명예의 전당 동상(지난 시즌 다이아 1위 이름판). 옷 `racesuit` · 모자 `helmet` · 가구 `trophy` 모양.
- 스모크: `RacingSeasonApiTest` 3개(승급 보상 한 번 · 강등 뒤 유지 · 재승급 중복 없음 · F1 모델 값 0 / 전환 두 번 = 한 번, RP 압축 · 시즌 보상 · 배지 · 칭호 · 명예의 전당 / 오늘의 서킷 1위 칭호 · 코인 한도 200 · 두 번째 정산 없음), racing.league 전체 · 마이그레이션 · 꾸미기 · 상점 테스트 통과. 프런트 `npm run build` · `npm test` 911 통과, 레이싱 센터 브라우저 스모크 에러 · 메모리 증가 없음.
- ★ 확인 요청: 회원으로 슈트 입기(옷장) · 트로피 내 집 배치 · 칭호 이름표 · 명예의 전당 동상 모습 (시즌이 끝나야 실제로 생김 — 테스트는 시각을 당겨서 확인). 로컬 백엔드는 새 마이그레이션 때문에 재시작 필요.
- 안 한 것: 슈트 등에 닉네임 글씨(지금은 티어 색 + 줄무늬만), 보상 F1 의 섬 외형 · 주행 값(6b), 운영자 수동 전환 버튼.
- **6b 에 넘기는 것:** 다이아 승급 F1 = `player_vehicle_models` 의 `racing-f1`(SPORTS · ELITE 튜닝 임시값, HIDDEN). 6b 에서 F1 외형 · 섬 물리 값을 이 모델에 맞추면 됨. 황금 리버리 보유 = `racing_rewards` `livery:gold`.

### 6b. F1 섬 주행 · 정교한 외형 ✅
- **섬 F1 차체:** 레이싱 F1 GLB(Qvist_designs · CC-BY)를 `assets/vehicles/sources/f1/prep-f1.mjs`(LOD0 만 · 양자화 풀기 · 줄이기) → `scripts/build-real-car.mjs f1` 로
  섬 차 크기 `public/models/vehicles/f1.glb`(2.7 × 1.17 m · 약 1.3만 삼각형 · 430 KB)로. `realCars.js` 에 열쇠 `f1` (슈퍼카와 같은 실제 차 모델 길: 템플릿 바퀴 · 차체색 · 꾸미기).
  옆면 꾸미기 영역(`chassis-sides.v2.json` · fit 케이스)도 다시 뽑음 — 백엔드 `ChassisFitTest` 가 F1 42 케이스까지 프런트와 같은 답.
- **섬 물리:** 레이싱 F1 물리를 섬에 넣지 않고 섬 `car.js` 그대로(차종 SPORTS · 충돌 상자 1.5 × 2.6). 마이그레이션 `V20261023225247__racing_f1_island_look.sql`:
  `racing-f1` 외형 `realModel: f1` · 튜닝 speed 10 · accel 8 (ELITE 예산 18 안, 슈퍼카 9 · 6 · 3 보다 직선 · 가속이 조금 더) → maxSpeed 13.75.
- **황금 리버리 (섬):** `game/racingF1.js` — 내 차가 F1 차체이고 보상함에 `livery:gold` 가 있으면 차체색만 금색(내 화면만 · 꾸미기 원장은 그대로).
- **그린 차 정교한 외형 (레이싱):** `vehicle/cars/DrawnArt.ts` 가 저장된 그린 탈것(mesh.paint 영역 지도 · 실루엣 mask · look)을 섬과 같은 합성(`composeLook`)으로 옆면 그림 텍스처로.
  - 카트 · 세단 · 스포츠: `Livery.applyLook` 가 도장 재질 셰이더에서 옆면(법선이 좌우)에만, 틀 옆면 상자 안에 그림 비율대로(`artRect`) · 실루엣 밖은 투명. 무늬와 같이.
  - F1: `drawnF1Livery` — 팀 리버리 대신 그린 차 바탕 · 장식색 리버리, 옆면 그림은 사이드포드 ~ 엔진 커버 옆(메인 스폰서 자리) 데칼로. 황금 리버리도 이 길(금속감).
  - 모양 · 충돌 · 무게는 틀 그대로. 스티커는 안 넣음(스티커 이미지를 따로 받아야 함).
- 스모크: `npm run build` · `npm test` 925 통과(새 `racingF1Island.test.js` 4개), `racing:smoke` 308.5초 그대로, 레이싱 센터 브라우저 왕복 2번 에러 · 메모리 증가 없음.
  새 `npm run racing:f1-island`(헤드리스, 손님): racing-f1 모델 → F1 차체 · 도로 3초(물에 안 빠짐) · 다리 칸 위 2초(16 m · 다리 칸 20번) · 4틀에 가짜 그림 입혀 렌더 GL 에러 · 콘솔 에러 없음.
  백엔드: ChassisFit · VehicleModel · 마이그레이션 · RacingSeasonApiTest(racing-f1 외형 · 튜닝 확인 추가) 통과.
- ★ 확인 요청: 회원으로 다이아 보상 F1 을 섬 차고에서 골라 타 보기(크기 · 속도 · 다리), 레이싱 센터 차고에서 그린 차를 골라 4틀 옆면 그림 모양, 황금 리버리(시즌 1위만 · 테스트 계정은 DB 로).
- 안 한 것: 슈트 등 닉네임 글씨(캐릭터 빌더가 닉네임을 모름 · 따로), 황금 리버리를 다른 주민 화면에도(꾸미기 원장에 넣어야 함), F1 스티커.

### 7. 실버 아케이드 · 옛 카트 정리 ✅
- **아케이드:** 레이싱 센터 모드 🎁 실버 아케이드(실버 카트만 · 실제 맵 · 아무 시드 · 오늘의 서킷 · AI 1대 이상). 기록 · 보상 없음(출발 티켓을 받지 않음).
  - 규칙 `racing/race/ArcadeItems.ts`(순수 · 시드 결정적): 한 바퀴 25 · 55 · 85% 지점에 길 폭을 가로질러 상자 3개씩(9개), 빈 칸일 때만 아이템, 3초 뒤 다시 생김.
    부스터 1.4초 가속 · 실드 5초 미사일 하나 막음 · 미사일은 바로 앞 차를 쫓아가 맞으면 속도 35% 로 · 1.2초 스핀. 뒤에 있을수록 부스터 · 미사일이 잘 나옴. AI 는 1~3초 뒤 씀(선두는 미사일을 들고 있음).
  - 세션 연결 `racing/core/ArcadeMode.ts`: 상자 · 미사일 · 실드 그리기, 위 가운데 아이템 칸(클릭 · 터치로 씀), E · Shift 키. `RacingSession` `items` 옵션 — 레이싱 센터가 아케이드에만 넘기고, 방(`net`)이 있으면 붙이지 않는다 → 랭크전 · AI 레이스 · 멀티에는 아이템 없음.
  - 부릉(안내 NPC) 문구를 레이싱 센터 · 아케이드 안내로.
- **옛 카트 삭제 (프런트):** `game/minigames/kart*.js` 19개 · 운전면허시험장 "카트 (옛 버전)" 입구 · 카트 결과 화면 · 카트 대회 패널(`RaceEvents`) · `kartRaceApi` · `raceEventApi` · 손님 카트 기록 · 카트 CSS · 테스트 11개 · 스크립트(`kart-browser` · `smoke-kart-race` · `export-kart-track-samples`).
  - 섬 도로 레이스 "같이 달리기" 방이 쓰던 방 연결은 `game/raceRoomClient.js` 로 옮김(`MULTI` 값 15Hz · 재접속 20초 포함, 테스트 `raceRoomClient.test.js`). `roadRace*.js` 는 그대로.
- **남긴 것 (백엔드 · 데이터):**
  - `/ws/kart-race` 방 서버 · `KartRoom*` — 섬 도로 레이스 방이 같은 서버를 쓴다.
  - `shared/kart-tracks.json` · `kart-track-samples.json` — 백엔드 `KartTracks` · `KartRoomTrack` 이 읽는다(프런트는 더 안 씀).
  - `kart_races` · 카트 랭킹 · 고스트 조회 · 대회 · 시즌 서비스 — 지난 기록 조회용. **새 기록 쓰기(`POST /kart-races/start` · `POST /kart-races` · `PUT /kart-races/{id}/ghost`)는 410 `KART_RETIRED`.**
    `app.kart.legacy-writes`(기본 false)로 막고, 테스트 프로필만 true 로 켜서 기존 카트 · 랭킹 · 대회 테스트가 그대로 돈다(`KartRetiredTest` 가 기본 410 확인).
  - `handPen.js`(손 그리기) — 그린 서킷이 쓰던 것. 레이싱 센터에 "내가 그린 서킷"(설계 5-3)을 붙일 때 다시 쓴다.
- **모바일 성능:** 기본 그래픽은 터치 기기에서도 '낮음'(`DEFAULT_TIER`), `QualityGovernor` 항상 켜짐. 새 `npm run racing:mobile`(헤드리스 · 844×390 · DPR 2 · 터치 · 안드로이드 UA · CPU 느리게, 실버 카트 랜덤 맵 AI 5대):
  | CPU 느리게 | 평균 fps | 최저 fps | 해상도 배율 | 그림자 · 후처리 |
  |---|---|---|---|---|
  | ×4 | 115 | 85 | 0.75 | 끔 · 끔 |
  | ×6 | 66 | 46 | 0.75 | 끔 · 끔 |
  헤드리스는 GPU 없이 그리고 화면 주사율 제한이 없어 실제 휴대폰과 다르다 — 비교용 대리 값. 저사양 30fps 기준은 실제 기기 확인이 남음.
- **스모크:** 빌드 통과, `npm test` 819개 통과(옛 카트 테스트 빠짐 · 아이템 4개 · 방 연결 1개 추가), `racing:smoke` 308.5초 그대로,
  `ITEMS=1 SEED=777 TIER=silver CAR=kart-red LAPS=2 npm run racing:smoke` → AI 4대 완주 · 아이템 9번 줍고 7번 씀 · 미사일 1번 명중,
  레이싱 센터 브라우저 스모크(손님 · 왕복 2번): AI 레이스에 아이템 없음, 아케이드 출발 · 아이템 칸 🚀 · E 로 사용, 콘솔 에러 · 메모리 증가 없음,
  백엔드 kart · racing · roadrace · 마이그레이션 테스트 162개 통과.

## 남은 확인 · 열린 일

계획 13단계는 모두 머지됐다. 아래는 사람이 직접 봐야 하는 것과 남은 일.

- **★ 직접 확인:**
  - 0b: `?racing=monza` 주행 느낌 · 휴대폰 가로 터치 조작 · FPS/메모리 (계획 점검 항목)
  - 1: 섬 → 레이싱 센터 메뉴 흐름 · UI 겹침 · 휴대폰 메뉴 버튼 크기 · 완주 뒤 결과 · 다시 달리기
  - 2a · 2b: 티어별 주행 느낌 · 카트 드리프트 손맛 · 차고에 회원 그린 차 · 색 · 무늬 · 스탯 몰빵 체감
  - 3a · 3b: 랜덤 맵 모양 · 서울 코스가 서울다운지(`?racing=seoul-cityhall&tier=gold&car=sedan-red`) · 편 교차로 · 벽 느낌
  - 4a · 4b: 회원 AI 레이스 "기록 저장됨" · 다른 브라우저 차고 동기화 · 랭크전 순위 · RP · 랭킹 화면(화면 속 AI 와 서버 AI 순위 차이 → `racing-rank.json` `ai.ladder`)
  - 5: 회원 2명 친선방 한 판(다른 차 움직임 · 순위), 같은 티어 4명 랭크방
  - 6a · 6b: 옷장 슈트 · 헬멧, 트로피 배치, 칭호 · 명예의 전당(시즌 끝), 섬 차고 F1 주행(크기 · 속도 · 다리), 그린 차 4틀 옆면 그림(F1 사이드포드)
  - 7: 아케이드 한 판(아이템 손맛 · 미사일 · 실드), 실제 저사양 휴대폰 30fps
- **열린 일:**
  - 레이싱 슈트 등에 닉네임 글씨 (6a · 6b 에서 못 함 — 캐릭터 그리기가 닉네임을 모름)
  - 섬 황금 F1 리버리를 다른 주민 화면에도 (지금은 내 화면만 — 차 꾸미기 원장에 넣어야 함)
  - "내가 그린 서킷"(설계 5-3)을 레이싱 센터 연습 · 친선에 (옛 카트 서킷 그리기는 7단계에서 지움)
  - 옛 `kart_races` · 카트 대회 · 시즌 화면은 새 기록이 없으니, 레이싱 리그 랭킹으로 완전히 넘어간 뒤 백엔드 코드 · 표 정리 여부 결정
  - 로컬 백엔드는 4a 이후 새 마이그레이션이 있어 재시작해야 반영
