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
- 3b: 서울 실제 코스 — `npm run racing:seoul`(`tests/racing/seoulCourses.ts`, Overpass OSM 도로 → 경유점을 이름 우선 최단 경로로 잇기 → 꼬임 자르기 · 매끄럽게 · 최소 반경 15 m · 가장 긴 직선에 출발선 · 주변 건물 · 숲 · 길) → `../../../shared/racing-tracks/seoul-*.json` + `maps.json`(티어별 맵 목록 · 서울 코스 메뉴). `world/tracks/seoul.ts`(`seoulLayout`, 시가지 `street`), `world/tracks/circuits.ts`(F1 서킷 24곳 — Node 스크립트도 씀), `world/tracks/index.ts` `SEOUL_TRACKS` · `tierTracks(tier)`. 기준 기록 표 `npm run racing:tracks`(`tests/racing/trackRefs.ts`, `CHECK=1`) → `shared/racing-tracks/refs.json`. Node 쪽 맵 읽기 `tests/racing/trackFiles.ts`(`TRACK=seoul-namsan npm run racing:smoke`, 밸런스 `TRACKS=tier,pool:20`).
- 4a: 기록 서버 — `race/RaceManager.ts` 구간 시각(`sectorTimes`, 한 바퀴 8등분) → `RaceResult`, 센터가 회원 AI 레이스를 `../api/racingLeagueApi.js`(출발 티켓 · 결과 · 차고 분배)로 냄. 서버 `backend/.../racing/league/`, 검증 계수 `shared/racing-tiers.json` `record`. AI 가 기준의 몇 배인지 `REF_TIER=gold TRACK=seoul-namsan CAR=sedan-red npm run racing:smoke`.
- 4b: 랭크 · 랭킹 — 규칙 `../../../shared/racing-rank.json`(RP 표 · 승급전 · 강등 보호전 · 서버 AI 실력표), 서버 `backend/.../racing/league/RacingRank*.java`. 센터: 홈 RP, 🎖️ 랭크전(티켓을 먼저 받아 서버가 고른 맵 · 3랩 · AI 7), 결과 = 서버 순위 · RP, 🏆 랭킹 화면(`racingLeagueApi.profile · rankings · mapRankings`).
- 5: 멀티 — `net/RoomClient.ts`(소켓 `/ws/racing/{room}` · 서버 시계) · `net/NetRace.ts`(F1 레포 `net/NetRace` 보간: 다른 차 kinematic 110ms 과거 · 20Hz 보내기 · snap), 세션 옵션 `grid` · `net`, 센터 👥 멀티(방 목록 · 코드 · 대기실 · 서버 결과). 서버 `backend/.../racing/league/RacingRoom*.java`(판정 · RP). 스모크 `npm run racing:net`, 판정 재생 기록 `npm run racing:net-trace`.
- 6b: 그린 차 정교한 외형 — `vehicle/cars/DrawnArt.ts`(저장된 그린 탈것 → 옆면 그림 텍스처 · 섬 `composeLook` 과 같은 합성), `Livery.applyLook`(카트 · 세단 · 스포츠 옆면 셰이더), `F1Livery.drawnF1Livery`(F1 사이드포드 데칼). 섬 F1 은 `../game/realCars.js` 열쇠 `f1` · `../game/racingF1.js`(황금 리버리). 스모크 `npm run racing:f1-island`.
- 7: 실버 아케이드 아이템전 — 규칙 `race/ArcadeItems.ts`(순수 · 시드 결정적), 세션 연결 `core/ArcadeMode.ts`(상자 · 미사일 · 실드 · 아이템 칸 · E/Shift), `RacingSession` `items` 옵션(센터 아케이드만 · 방에는 안 붙음). 헤드리스 `ITEMS=1` · 개발용 `&items=1`. 휴대폰 성능 `npm run racing:mobile`.
- 서킷 데이터: `world/tracks/data/*.csv` F1 서킷 24곳 중심선(TUMFTM racetrack-database LGPL-3.0 · 일부 OSM, `data/README.md`), `Monza_mintime.json` · `Monza_osm.json`(F1 레포에서 계산). 몬차 말고는 주변 경치 데이터 없음.
- 스모크: `npm run racing:smoke` — 화면 없이 F1 차 + AI 3대 몬차 3랩 완주. `-- --f1 <F1 레포>` 로 원본과 같은 레이스를 돌려 결과를 비교한다.
