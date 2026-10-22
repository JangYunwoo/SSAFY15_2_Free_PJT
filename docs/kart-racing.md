# 카트 레이싱 고도화 MVP — 구현 기록

설계: [designs/kart-racing-advanced-mvp.md](designs/kart-racing-advanced-mvp.md) · 서버 계약: [../backend/docs/kart-races.md](../backend/docs/kart-races.md) · 성능: [performance/kart-benchmark-profile.md](performance/kart-benchmark-profile.md)

## 모듈

| 파일 | 역할 | 의존 |
|---|---|---|
| `minigames/kartConfig.js` | 물리·드리프트·노면·부스터·충돌·복구·난이도·카메라 숫자, `toKmh`, `raceReward` | 없음 |
| `minigames/kartTrack.js` | 기존 `CTRL`·N=480·폭·패드 → `{x,z}` 샘플, 투영·노면·벽·gate 교차·복귀 자리 | three 곡선(샘플 생성 1회만) |
| `minigames/kartPhysics.js` | 고정 step 적분, 조향, 앞뒤 속도, grip, 드리프트 상태 머신, 부스터, 벽 | config·track |
| `minigames/kartRace.js` | 경기 판정(gate·lap·rank·timeout), 카트 충돌, 복구, 역주행, checksum·trace, `FixedStep`, `InputModeTracker`, headless `runRace` | physics·track |
| `minigames/kartAI.js` | intent 만 돌려주는 AI (난이도 3 × 성격 3), 스크립트 플레이어 | track·physics(읽기) |
| `minigames/kartVehicle.js` | 외형 snapshot 정규화, 레이스 전용 GLB 인스턴스, 3초 timeout·실패 → `makeKart()` | myVehicle·vehicleAppearance |
| `minigames/kartPresentation.js` | HUD(DOM 한 번 생성), 카메라 rig, 효과 pool | three·DOM |
| `minigames/kartRecord.js` + `api/kartRaceApi.js` | 경기 1회 finalize, 회원 상세 저장·재시도, 손님 세션 갱신 | — |
| `minigames/kart.js` | `MiniGame` lifecycle, 입력(키보드·손), accumulator, 코어 ↔ Three.js 동기화 | 위 전부 |

물리·경기·AI·트랙 핵심은 DOM·`window`·WebGLRenderer·실제 시각·전역 난수를 쓰지 않는다 (Node `node:test` 로 그대로 실행).

## 주요 결정

- **SIM_HZ = 120.** `tests/kartPhysics.test.js` 의 `SIM_HZ oracle` 이 120Hz 를 기준으로 60Hz → 90Hz 순서로 비교한다. 측정 결과 60Hz 는 드리프트 fixture 위치 0.20m(> 0.15m), 벽 반사 속도 0.127m/s(> 0.10m/s), 옆 충돌 이벤트 수 2 vs 3, 3바퀴 기록 2.5 tick 차이로, 90Hz 는 벽 반사 속도·옆 충돌 이벤트 수·기록으로 탈락해 규칙대로 120Hz 를 고정했다. 테스트는 `SIM_HZ` 가 oracle 의 선택과 같은지 검사하므로 숫자를 바꾸면 바로 깨진다. 카트 4대 × 120Hz 는 headless 로 3바퀴 경기 1회가 약 30ms 다.
- **frame 정책.** accumulator 는 frame 당 최대 8 step, 250ms 를 넘는 frame 은 버리고 trace 에 pause/resume marker 를 남긴다. `document.hidden` 동안 `FixedStep.pause()` 로 simulation·AI·입력·race clock 을 함께 멈추고 돌아오면 accumulator 를 비운다. `finishTime` 과 150초 제한은 완료된 tick 의 active time(+복구 벌점)이다.
- **단위.** 거리 m, 속도 m/s. 화면 km/h = m/s × 9 (기존 HUD 아케이드 배율 그대로). 드리프트 45km/h 문턱도 같은 `fromKmh(45)` = 5 m/s.
- **countdown.** `MiniGame` 에 opt-in `meta.countdown` 을 추가했다. 카트만 정확히 3.0초에 play 로 넘어가고 그 프레임에서 넘친 시간만 step 한다. `'시작!'` 은 `goOverlay` 0.5초 겹쳐 보인다. 다른 미니게임은 기존 3.2초 + 0.5초 그대로(회귀 테스트 `tests/kartRace.test.js`).
- **드리프트.** `NORMAL → ENTERING → SLIDING → RELEASE`(boost) 또는 `SPIN → NORMAL`. 진입은 5m/s 이상 · Space · |steer| ≥ 0.3 · 아스팔트/연석. SLIDING 중에는 속력을 유지한 채 진행 방향만 차체 쪽으로 돌려 slip 이 yaw/grip 근처에서 버틴다. 오래 꺾고 버티면 yaw 가 커져 slip 0.85rad 를 0.45초 넘기면 spin. charge 30/60/90 → 0.6/1.0/1.4초. 최소 유효 0.45초 + release cooldown 0.5초로 연타를 막는다.
- **부스터 쌓기.** `refresh-max`: 남은 시간 = max(남은, 새 값), 상한 1.5초. 패드는 패드별·카트별 2초 cooldown. 모든 속도는 `speedCap` 21m/s 이하.
- **충돌.** 모든 카트 반지름 0.75 원. 쌍마다 step 당 한 번, 한 step 에 지름 절반 넘게 움직인 쌍만 swept(TOI) 처리. 법선 impulse(반발 0.3) + impulse 비례 감쇠, AI → 플레이어 impulse 0.55배. 쌍별 0.3초 간격으로만 `kartHit` 이벤트(소리·불꽃). 벽은 중심선에서 7m 수학 경계: 법선 입사가 클수록 크게 감속·반사, 긁힘은 조금.
- **checkpoint.** finish 제외 8개 gate 를 고르게 둔다. 이전→현재 선분이 gate 선분을 진행 방향으로 지나고, 카트가 추적 중인 샘플이 gate 에서 30 샘플 안일 때만 인정(순간이동 무효). 8개를 순서대로 지난 뒤 finish 를 지나야 lap. 정상 3바퀴 = 24.
- **AI.** `decide()` 는 `{throttle, brake, steer, drift, boost, recover}` 만 돌려준다. 판단은 reaction 간격(180/120/80ms), 조향은 매 step. 앞 구간마다 "돌 수 있는 속도"를 제동 거리로 환산해 코너 전에 감속, 드리프트로 돌 코너는 drift yaw 기준으로 덜 감속, 드리프트 중 조향은 pure pursuit 곡률을 drift yaw 식에 거꾸로 넣어 고른다. TTC 1.4초 안의 앞차는 빈 lane 으로 추월, 없으면 간격을 두고 속도를 맞춘다. catch-up 은 진행도 차이 1 gate 를 넘을 때만 목표 속도 ±8% 안에서, 난이도 배율(목표 속도·throttle)은 그 뒤에 곱한다. `boost` intent 는 곧은 길에서 앞 패드를 노려 중심선으로 가는 판단이다(물리에는 영향 없음).
- **yuka 미채택.** `yuka` Vehicle 은 자기 위치·속도를 직접 적분하므로 "AI 는 intent 만" 계약과 checksum 결정론에 반하고, track-relative controller 가 20경기·난이도·no-stuck 기준을 이미 통과해 spike 로 얻을 이점이 없었다. `cannon-es` 도 쓰지 않는다.
- **입력.** W/↑, S/↓(먼저 제동 → 멈추면 후진), A/D·←/→, Space, R(누를 때 한 번). 핸들 감도 3단계(`kart.steer`)는 키보드·손에 같은 `steerCurve` 로 적용. 손을 놓치면 키보드가 이어받고 상태를 초기화하지 않는다. `CamControl` 에 opt-in `live` 를 추가해 카트만 경기 중 입력 장치를 바꾼다(다른 미니게임은 기존 restart).
- **inputMode.** dead zone(0.05)을 넘어 실제 차에 들어간 throttle/brake/steer/drift/recover 만 센다. 같은 동작에 키보드가 눌렸으면 키보드 몫, 아니면 손 몫.

## 차량 외형

engine 의 `kartAppearance()` 가 장착 차 서버 상세(`myVehicleDetail`)를 snapshot 으로 바꾸는 유일한 곳이다. 그린 판 차·기본 차·손님은 `null` → 기본 카트.

| 필드 | 레이스 적용 | 비고 |
|---|---|---|
| `vehicleId` | 기록 요청의 `vehicleId` | |
| `modelUrl` | GLB 를 `loadVehicleGlb`(자산 id 캐시) → `instantiateVehicleModel` 복제 → 카트 상자(2.0×1.3×0.95m)에 `fitBody`. `wheelPolicy` 가 template 이면 카트 바퀴를 붙임 | 절차형(PROCEDURAL) 차는 `null` → 기본 카트 |
| `bodyColor` | GLB 칠(`applyVehicleAppearance`) 또는 기본 카트 몸통 색 | |
| `secondaryColor`, `finish`, `wheelId`, `parts`, `decals` | **적용 안 함, 보존만** | 레이스용 runtime 자산이 아직 없다 |

준비는 미니게임에 들어올 때(소개 화면) 시작한다. 3초가 지나거나 실패·데이터 없음이면 바로 `makeKart()` 로 시작하고, 늦게 온 모델은 그 경기에 끼우지 않는다. collider·physics config 는 외형과 무관하게 모든 카트가 같다. AI 는 기본 카트.

## 결과 저장

- 경기 시작 때 `raceId` 와 `Idempotency-Key`(둘 다 UUID)를 만든다. finish·timeout·quit(경기가 시작된 뒤) 을 한 번만 finalize 한다.
- 회원: `POST /api/v1/kart-races` 만 호출한다(일반 `save.submit` 안 부름). 결과 화면은 바로 띄우고 저장 상태(`저장 중 / 저장함 / 실패 — 다시 시도 / 거절`)를 보여 준다. 재시도는 같은 raceId·key·body. 성공하면 서버 `reward`·`records` 가 기준이며 잔액은 `reward.totalCoins` 로 맞춘다.
- 손님: 서버를 부르지 않는다. 같은 공식(`raceReward`)으로 이번 세션의 벨·최고 기록만 한 번 갱신.
- quit 은 공통 동작(결과 화면 없음, "보상 없음" 안내)을 그대로 두고 카트만 DNF 기록을 저장한다.
- 요청은 서버 계약의 13개 필드만 보낸다(서버는 모르는 필드를 400 으로 거절).

## 검증 방법

```bash
cd frontend
npm test                    # 단위·통합 (node:test)
npm run build
# 실서버 API 스모크 (별도 DB·포트 18080, docs/mvp3/VEHICLE_CUSTOMIZATION.md 와 같은 절차)
SMOKE_API=http://localhost:18080 node scripts/smoke-kart-race.mjs
# 브라우저 E2E·성능·메모리 (개발 서버 5173 = 백엔드 CORS 허용 origin)
BACKEND_PORT=18080 npx vite --port 5173
node scripts/kart-browser.mjs e2e --headless
node scripts/kart-browser.mjs perf            # headed, 1920×1080, DPR 1
node scripts/kart-browser.mjs memory --repeat 20
cd ../backend && ./gradlew test && ./gradlew postgresTest
```

브라우저 스크립트는 개발 빌드 전용 `mini.autopilot` 에 `scriptedPlayer` 를 넣어 3바퀴를 자동으로 돈다(배포 빌드에서는 `import.meta.env.DEV` 가 false 라 무시).

## 범위 밖 · 알려진 제한

- 멀티플레이, 서버 권한 물리·anti-cheat, 모바일, 게임패드, 키 재설정, 신규 트랙, 성능 튜닝, 아이템전, 사용자 replay, 온라인 랭킹은 없다.
- 난이도는 출발 전 overlay 버튼(`kart.difficulty`)으로만 고른다.
- 외형의 parts·decals·wheelId·finish·secondaryColor 는 보존만 한다.
- 브라우저 FPS·메모리 수치는 지정 benchmark 조건(고성능 전원, 로컬 콘솔, 다른 앱 종료)을 만족하지 못한 개발 PC 참고값이다 — 성능 문서 참고.

## 트랙 · 싱글 모드 (15단계)

- 트랙 정의는 `shared/kart-tracks.json` 한 곳(백엔드 `KartTracks` 도 같은 파일로 기록 검증). `minigames/kartTracks.js` 가 읽어 `getTrack(id)` 로 기하를 한 번만 만든다.
  - `rookie` 면허시험장 초보 코스 — 기존 트랙 그대로(같은 중심선·checksum).
  - `technical` 남산 테크니컬 코스 — 좁은 길(반폭 2.6m · 벽 5.6m), 연속 헤어핀·S자.
  - `speed` 올림픽대로 스피드 코스 — 넓은 길(반폭 3.6m · 벽 8m), 긴 직선, 부스터 4개.
- `validateTrack()`: gate 8개 · arc 순서 · 간격, 폭 순서(아스팔트 < 연석 < 벽), 서로 다른 구간의 중심선 거리 ≥ 벽×2+2m(벽을 가로지르는 지름길 없음), 커브 반경 ≥ 2.5m,
  패드 아스팔트 위, 출발 격자·복귀 자리 길 위, 서버 최소 랩 ≤ 길이×0.6/최고 속도.
- 모드(`MODES`): AI 그랑프리(4대 · 순위 보상) · 타임어택(혼자 · 기록만 · 보상 0) · 연습(혼자 · 99바퀴 · 15분 · 저장 안 함). 출발 전 overlay 버튼(`kart.track`·`kart.mode`)으로 고른다.
- 모든 트랙·모드가 같은 `KART_PHYSICS`·collider·AI 코드. checksum 은 rookie 가 아니면 트랙 id 를 섞는다.
- 브라우저: `node scripts/kart-browser.mjs tracks --headless --url http://localhost:5420/` (손님 · 백엔드 없이 트랙 3 × 모드 3).
