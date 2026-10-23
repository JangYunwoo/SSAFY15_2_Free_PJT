# 레이싱 리그 엔진 (`src/racing`)

설계: [`docs/designs/racing-league.md`](../../../docs/designs/racing-league.md)

- F1 레포(`github.com/jngbnss/f1`, 커밋 `293e417`, 같은 작성자)의 `src/` 에서 헤드리스 레이스에 필요한 모듈만 그대로 옮겼다(0a 단계). 폴더 구조도 원본과 같다 — 원본과 비교 · 동기화하기 쉽게.
  - `physics/` Rapier 래퍼 · `vehicle/` 차 물리 · 스펙 → 물리 · 외형 · `race/` AI · 레이스 진행 · `world/` 서킷 · 레이싱 라인 · `performance/` 그래픽 수준
- 0b: 화면 · 입력 · 소리를 옮겼다 — `camera/` 추격 카메라 · `audio/` 엔진 소리 · `ui/` HUD · 미니맵 · 터치 조작 · `input/` 키보드 · 패드 · 터치 · `render/PostFx` · `performance/` 해상도 · 그래픽 자동 조절 · `world/Environment` 하늘 · 조명.
  - 원본과 다른 곳: `ui/HUD` 에 `dispose()`(전역 키 리스너 제거 · 만든 DOM 제거) 추가, `ui/TouchControls` 는 세션 root 안에 붙고 "나가기" 는 `exit()` 콜백, `audio/AudioSystem` 은 음악 · b206 음성 팩 없이 엔진 루프만(`public/racing/audio/`).
  - `core/RacingSession.ts` — F1 `core/Game.ts` 를 줄인 한 판(렌더러를 스스로 만들고 `dispose()` 로 전부 정리, `location.href` 이동 없음). 피트 · 세이프티카 · 페널티 · 날씨 · 포디움은 아직 없음.
  - `racing.css` — F1 `style.css` · `responsive.css` 의 HUD · 터치 부분을 `.racing-root` 안으로 한정(섬 CSS 와 안 섞임).
  - 개발용 진입: `?racing=monza` (`&ai=5&laps=3&car=f1-ferrari&quality=low|mid|high&touch=1`) — `main.jsx` 가 섬 대신 `dev.ts` 를 lazy import.
  - 에셋: `public/racing/` (F1 GLB CC-BY · 엔진 소리 CC0 · HDRI CC0, `public/racing/CREDITS.md`).
- 1단계: `center/RacingCenter.ts` — 섬(도봉운전면허시험장 "레이싱 센터")에서 들어오는 전체 화면 메뉴(홈 → 모드 → 차 → 맵 → 설정 → 로딩 → 레이스 → 결과). 섬 엔진은 `mode = 'racing'` 동안 렌더 · HUD · 키를 멈춘다. 스모크 `scripts/racing-center-browser.mjs`(왕복 10번 메모리 · 겹침).
- 2a: 티어 차체 4종 — `../../../shared/racing-tiers.json` · `tiers.ts`, `BODY` 의 `kart` · `sports`(+ 원래 있던 `sedan` · `f1`), 카트 외형 `vehicle/cars/KartVisual.ts`, 실버 드리프트 부스트 `vehicle/DriftBoost.ts`, 세션 옵션 `tier` · `assist`. 스모크 `npm run racing:handling`(티어 최고속도 · 0-100 · 횡 g · 드리프트), `CAR=kart-red npm run racing:smoke`.
- 2b: 스탯 200 · 차고 — `../../../shared/racing-stats.json` · `stats.ts`, `buildPhysics(spec, mods)`, `vehicle/cars/index.ts` `customCar`, 그린 차 색 · 무늬 `vehicle/cars/Livery.ts`, 세션 옵션 `stats` · `livery`, 센터 차고 화면. 밸런스 `npm run racing:balance`(`TRACKS=monza,spa TIERS=silver`).
- 3a: 랜덤 맵 — `world/TrackGenerator.ts`(`generateTrack(seed, tier)` 순수 함수 · 검사 · 재시도 · 오늘의 서킷), `world/tracks/random.ts`(`random-<tier>-<seed>` · `daily-<tier>-<날짜>` 로드), `world/Centerline.ts`(Track 과 같은 중심선 샘플). 시드 풀 `npm run racing:pool`(`CHECK=1` 재생성 비교 · `RATE=10000` 통과율) → `../../../shared/racing-seed-pool/`. 랜덤 맵 스모크 `SEED=123 TIER=silver CAR=kart-red npm run racing:smoke`, 밸런스 `TRACKS=pool:20`.
- 서킷 데이터: `world/tracks/data/Monza.csv` · `Spa.csv` · `Monaco.csv` · `Silverstone.csv` · `Suzuka.csv`(밸런스 검증용 중심선만)(TUMFTM racetrack-database, LGPL-3.0), `Monza_mintime.json`(F1 레포에서 계산).
- 스모크: `npm run racing:smoke` — 화면 없이 F1 차 + AI 3대 몬차 3랩 완주. `-- --f1 <F1 레포>` 로 원본과 같은 레이스를 돌려 결과를 비교한다.
