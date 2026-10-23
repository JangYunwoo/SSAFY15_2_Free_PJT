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
| 2b | 스탯 200 · 차고 | 다음 | |
| 3a | 랜덤 맵 · 시드 풀 | | |
| 3b ★ | 서울 실제 코스 5개 | | |
| 4a | 기록 서버 | | |
| 4b | 랭크 · 랭킹 (MVP 끝) | | |
| 5 | 멀티 (확장) | | |
| 6a | 시즌 · 보상 (확장) | | |
| 6b ★ | F1 섬 주행 · 정교한 외형 (확장) | | |
| 7 | 실버 아케이드 · 옛 카트 정리 (확장) | | |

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

### 2b. 스탯 200 · 차고
- `shared/racing-stats.json`(스탯 → 배율, 추천 규칙), 스탯 → `traits` 배율 → `buildPhysics`.
- 차고 화면(막대 5개 · 추천대로 · 직접 조정), 그린 차 색 · 무늬를 티어 틀에 입힘.
- 스모크: 대표 분배 10개 × (실제 맵 5 + 랜덤 20) 헤드리스, 어느 분배도 평균보다 2% 넘게 빠르지 않음.

### 3a. 랜덤 맵 · 시드 풀
- `generateTrack(seed, tier)`(순수 함수) · 검사 · 재시도, 티어 테마.
- `scripts/racing/bake-seed-pool` → `shared/racing-seed-pool/<tier>.json`(시드 · 기준 랩타임 · 구간 최소 시간 · checksum).
- 오늘의 서킷(날짜 시드).
- 스모크: 시드 1만 개 통과율, 풀 checksum 재생성 일치.

### 3b. 서울 실제 코스 ★
- F1 `fetch-osm` 방식으로 남산 · 올림픽대로 · 시청 · 여의도 · 잠실 → `TrackLayout`. 티어별 맵 목록.
- 스모크: 5개 코스 AI 완주, 기준 랩타임 표.
- ★ 확인 요청: 서울다운지 · 달리기 좋은지.

### 4a. 기록 서버
- DB(UTC 타임스탬프 마이그레이션): `racing_results`, `racing_car_builds`.
- `POST /api/v1/racing/races/start`(티켓: 티어 · 차 · 스탯 · 맵/시드) · `POST /api/v1/racing/races`(멱등 키, 기준 랩타임 · 체크포인트 · 시드 풀 검증).
- 스모크: 조작 결과(빠른 랩 · 순서 위반 · 풀 밖 시드 · 남의 티켓) 거절 테스트.

### 4b. 랭크 · 랭킹 (MVP 끝)
- `racing_profiles`(티어 · RP · 승급/강등전 상태), RP 표 · 승급전 · 강등 보호전, AI 랭크전, 첫 시즌 고정.
- 랭킹 화면(티어 RP · 맵 기록 · 친구), 기존 `RaceBoardService` 확장.
- 스모크: 승급 · 강등 PostgreSQL 흐름 테스트, 브라우저로 실버 → 골드.

### 5 · 6a · 6b · 7 (확장)
- 5 멀티: `/ws/racing` 방 서버(기존 `KartRoom*` 일반화), 2~8명, 티어 · 스탯별 속도 상한.
- 6a 시즌 · 보상: 시즌 전환 · 정산, 슈트(옷장) · 트로피(가구), 시즌 1위 황금 헬멧 · 칭호 · 명예의 전당.
- 6b F1 섬 주행 · 정교한 외형: F1 차를 섬 `car.js` 물리로, 그린 차를 티어 틀 모양에 맞춤.
- 7 실버 아케이드 · 정리: 아이템전, 옛 `minigames/kart*.js` 삭제, 모바일 성능.
