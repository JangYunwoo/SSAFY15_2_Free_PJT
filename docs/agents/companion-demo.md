# 발표 시연: 주민 동행 (2026-11-16)

말을 건 주민(AI 주민 · 지도 주민)이 끝인사 전까지 따라오며 게임 · 낚시 · 배 · 차 · 옷가게를 함께하는 **하드코딩 시뮬레이션**.
요구사항 원문: `docs/prompts/agent-companion-hardcoded-simulation-hotfix.md` (R01~R12).

## 스위치 (켜기 · 끄기)

| 위치 | 값 |
| --- | --- |
| 서버 | `app.demo.companion.enabled` = `${DEMO_COMPANION_ENABLED:true}` (`CompanionDemo`) |
| 화면 | `GET /api/v1/demo/features` → `{ companion }` (로그인 전에도 읽음, 1분마다 다시 읽음) |

- 기본 켜짐 (모든 일반 유저). 끄기: 운영 환경 변수 `DEMO_COMPANION_ENABLED=false` 로 백엔드 재시작 → 화면은 1분 안에 꺼짐을 읽고 시연용 분신 · 차 · 가상 참가자 · 타이머를 정리한다 (`CompanionDemo.onDisable`).
- 새 DB 테이블 · 마이그레이션 없음. 시연 상태는 서버 메모리(대화 세션 · 동행 계획 메타)와 화면 메모리에만 있다.
- 실제 재화 · 인벤토리 · 공식 랭킹 · 다른 사람의 자리 · 제작 차량 원본은 바꾸지 않는다.

## 공통 동행 상태

- 화면: `frontend/src/game/companionDemo.js` (`engine.companion()` / `engine.companionDemo`)
  - `{ kind: agent|npc, id, name, publicId, code, session, version, activity, space, car, look }`
  - 이름은 늘 지금 동행에서 가져온다 (고정 문자열 없음). 동행이 바뀌면 `version` 이 올라가고, 늦게 온 이전 결과(`patch(…, oldVersion)`)는 버린다.
  - 단일 동행 구조: 한 사람에게 지금 동행 한 명. 다른 주민에게 말을 걸면 바뀐다.
- 서버 AI 주민: 기존 대화 세션(`AgentConversation`) + 동행 계획(`AgentInteractions`, `agent_social_plans.interaction`).
- 지도 주민: 기존 동행 세션(`NpcCompanions`, follow).

## 단계별 기록

### 1. 자동 동행 · 지속 동행 (R01 · R02 · R12 일부)

| 항목 | 내용 |
| --- | --- |
| 브랜치 | `hotfix/agent-demo-follow` |
| 선행 기능 | 없음 |
| AI 주민 | 더블클릭 · 이름 호출로 대화를 열면 이미 바로 따라옴 (기존). 시연에서 바뀐 것: 동행 기능 자체를 켬(`interactions-enabled` 또는 시연), 사용자가 게임 · 가게 · 집 · 실내에 먼저 들어가도 동행이 끝나지 않고 주민이 섬에서 기다림(`apart`), 나오면 같은 계획 그대로 다시 따라감 (멀면 기존 제한된 재합류). 게임 화면(채팅이 접힘)에서도 화면이 2초마다 대화 확인을 보냄 |
| 지도 주민 | 대화창을 열면(`POST /npcs/{code}/hold`) [따라와] 없이 동행 시작. 친밀도 · 기분 · 잠 · 확률 · GPU 쉼으로 거절하지 않음. 70초 → 12시간 (사실상 끝인사까지). 다른 사람과 걷는 중인 주민은 빼앗지 않음 |
| 끝나는 경우 | 끝인사("잘 가" · "그만 따라와"), 지도 주민 [그래, 가 봐], 다른 주민으로 바꿈, 새 호출자, 실제 접속 끊김, 탭 숨김 30분 |
| 가상 상태 정리 | 서버: 기존 취소 경로(끝인사 · 끊김). 화면: 스위치가 꺼지면 `companion.setEnabled(false)` |
| 롤백 | 스위치 끄기 → 이 MR revert |

### 2. 게임 같이 하기 · 중간 실력 · 이름 연결 (R03 · R04 · R05 · R12)

| 항목 | 내용 |
| --- | --- |
| 브랜치 | `hotfix/agent-demo-games` |
| 선행 기능 | 1단계 (공통 동행 상태) |
| 방식 | 실제 네트워크 참가 대신 **내 화면 가상 참가자** (`companionPlay.js` · `companionGames.js` · `companionGameView.js`). 실제 참가가 불안정한 게임을 매번 시험하지 않도록 모든 섬 미니게임은 처음부터 이 경로 |
| 이름 연결 | `engine.companion()` → `CompanionGames.start` 에서 그 순간 동행 이름 · 버전을 받음. 입장 카드 · 진행 카드 · 결과 화면 줄 · 나올 때 알림이 같은 이름. 동행이 바뀌면(버전) 하던 판 연출을 바로 치움 |
| 중간 실력 | `MEDIUM` 하나를 모든 주민 · 게임에 씀: 점수 = 서버 `GameCatalog` 점수 상한의 38~58%, 득점 간격 0.9~2.4초, 실수 14%. 순위 = 전체의 35~65%. 결과는 판 시작 때 정함 → 유저가 잘하면 이기고 못하면 짐. `seeded(seed)` 로 재현. 배틀 봇: 같이 하는 주민이 있으면 연습 난이도 `normal`, 시연 중 모든 에이전트 배틀 능력 = 레벨 0.5 (`AgentGameSkill`, 기록은 그대로) |
| 데이터 | 결과 화면 `rows` 에 한 줄만 덧붙임. 유저 점수 · 냥 · 랭킹 제출(`save.submit`)은 그대로. 카지노는 "가상 칩" 표기만 |
| 복귀 | 미니게임에서 나오면(`setMode` mini → 다른 모드) 연출 정리 · "○○ 님이 다시 따라와요" · 실제 주민은 1단계대로 섬에서 기다리다 다시 따라옴 |

게임별 기록 (자동 테스트: `frontend/tests/companionPlay.test.js` 가 등록부 `minigames/index.js` 를 읽어 27개 모두 지원하는지 확인. 실제 화면 검증: 아래 모두 **미검증** — 배포 뒤 확인)

| 게임 ID | 실제 입장 경로 | 봇 재사용 | 시뮬레이션 | 결과 단위 |
| --- | --- | --- | --- | --- |
| fruit · fish · chicken · bug · locks · catchball · feed · karaoke · guide · parade · flight · fashion · claw · homerun · conductor · kpop · factory · garden · stairs | 섬 입구 → `enterMinigame` → `setMode('mini')` | 없음 | 장면 안 주민 모습(유저 옆) + 진행 카드 + 결과 줄 | 점수 (서버 상한 기준 중간) |
| soccer | 같음 | 없음 (팀 봇 이름은 그대로) | 같음 | 점수 |
| duckboat | 같음 | 없음 | 같음 | 점수 |
| soccermulti · duckboatmulti · survival · survivalcoop · stairsrelay | 각 대기실 → `setMode('mini')` | 없음 (다른 실제 유저 자리 · 이름 안 바꿈) | 카드 + 결과 줄 | 골 · 순위 · 웨이브 · 층 |
| battleroyale | 동행이 있으면 섬 안 연습 경기 (`battleWithCompanion`, 기존 "주민과 같이 배틀") · 없으면 예전 전용 페이지 | **있음**: 첫 봇 이름 = 동행 이름, 난이도 normal | 카드 + 결과 줄 (장면 모습은 봇이 대신) | 순위 |
| racing (카트 · 투어링 · GT3 · F1) | `enterRacing` → mode `racing` | 없음 | 카드(랩 진행) + 나올 때 결과 알림 | 순위 · 1위와 시간 차 |
| construction · coopbuild | mode `construction*` | 없음 | 카드 + 나올 때 결과 | 옮긴 부품 수 |
| casino | 카지노 패널(`ui.casino`) | 없음 | 카드 + 나올 때 결과 | 가상 칩 (실제 냥 아님) |

남은 제한: 미니게임 장면 안 주민 모습은 유저 몸 옆에 서서 따라다니는 그림이라 게임 물체와 겹쳐 보일 수 있음. 다른 사람 화면에는 가상 참가자가 보이지 않음 (내 화면 연출).

### 3. 낚시 · 배 (R06 · R07 · R12)

| 항목 | 내용 |
| --- | --- |
| 브랜치 | `hotfix/agent-demo-fishing-boats` |
| 선행 기능 | 1 · 2단계 |
| 미니게임 낚시 (`fish`) | 2단계 가상 참가자 (점수) |
| 섬 낚시 (한강 · 바다, AI 주민) | 실행기(`agents/interaction.mjs`): 유저가 낚시 중이고 옆(1~2칸, 걸을 수 있는 땅)에 서 있으면 던지기 → 기다리기 → 입질 → 감기 → 낚아 올림 → 거두기를 되풀이 (`fishingCycle`, 브라우저 낚시와 같은 단계 이름이라 모든 화면에 그대로 보임). 상태 하나라 낚싯대가 둘이 되지 않음. 잡은 물고기 · 보상 · 기록 · 유저 내구도 변화 없음. 유저가 그만두면 거둠 |
| 배 (수상택시 · 내 보트) | 수상택시는 운전자 한 명뿐이라 동승 자리가 없음 → **별도 배로 따라오기** (`companionBoat.js`, 내 화면 연출). 유저 배 물길을 4.5m 뒤에서 따라오고 물 밖으로는 가지 않음. 유저가 배에서 낚시하면 따라온 배 앞갑판에서 낚싯대를 든 자세. 그동안 실제 주민 몸은 내 화면에서만 숨김(`others.hideLocally` · 지도 주민 `demoHidden`) → 육지에 둘로 보이지 않음 |
| 서버 · 실행기 | 유저가 배 위(`place=boat`)면 1단계 `apart` 로 주민은 육지에서 기다림 (물 위 걷기 · 물 위 순간이동 없음). 내리면 그 자리에서 다시 따라옴 (멀면 기존 제한된 재합류, 육지 칸만) |
| 오리배 레이스 | 2단계 게임 규칙 (`duckboat` · `duckboatmulti`) |
| 정리 | 내리면 · 동행이 바뀌면 · 스위치를 끄면 따라온 배와 주민 모습을 치우고 숨김을 풂 |
| 자동 테스트 | `agents/test/interaction.test.mjs` (낚시 한 바퀴 순서 · 되풀이 · 낚싯대 하나), `frontend/tests/companionBoat.test.js` (뒤따름 간격 · 물 밖 금지 · 멈출 때 부드럽게) |
| 실제 화면 | 미검증 |
| 남은 제한 | 다른 사람 화면에는 따라오는 배가 보이지 않음 (그 화면에선 주민이 선착장에서 기다림). 지도 주민은 섬 낚시 때 옆에 서 있기만 함 |

### 4. 사람들이 만든 차 무작위 (R11)

| 항목 | 내용 |
| --- | --- |
| 브랜치 | `hotfix/agent-demo-created-cars` |
| 선행 기능 | 1~3단계 |
| 후보 | 차량 거래소에 지금 올라와 있는 차 (`GET /market/vehicle-listings`, 서버가 판매 중 · 쓸 수 있음 · 숨김/삭제 아님만 줌). 모양은 매물 상세(`GET /market/vehicle-listings/{id}`): 그린 탈것 `drawnPreview`, AI 차 `previewUrl`(서명된 GLB). 로그인한 누구나 보는 기존 조회만 씀 — 원본 수정 · 구매 · 소유권 변경 · 새 생성 없음 |
| 고르기 | `createdCars.js` `CreatedCarPicker`: 주민마다 무작위 한 대, 다른 주민이 쓰는 차는 후보가 넉넉하면 피함. 목록은 5분에 한 번만 받음 (프레임마다 조회 · 고르기 없음) |
| 실패 | 상세 없음(팔림 · 내려감 · 비공개) · 깨진 모델(`usableModel`) · 못 불러옴 → 이 화면에서 후보 제외, 최대 4번 다시 고름. 다 실패 · 후보 없음 → `null` (기본 차를 제작 차라고 하지 않음). 이미 고른 차는 그 동행 동안 유지 |
| 적용 1 — 동행 주민 | 동행이 정해지면 미리 골라 `companion.car` 에 둠 → 5단계 "자기 차로 따라오기" 가 이 차를 씀 |
| 적용 2 — 평소 AI 주민 차 | 10초마다 섬의 AI 주민 목록(`/agent-conversations/nearby`)을 보고, 기본 차로 다니는 주민의 차를 내 화면에서만 제작 차로 그림 (`others.useCreatedCar`). 서버가 진짜 차를 보내면 그 차가 우선. 스위치를 끄면 원래 차로 되돌림 |
| 시연 전 확인 | 브라우저 콘솔 `__game` 이 없는 운영에서는 엔진 API `createdCarCandidates()` 로 후보 수 확인 (0 이면 차를 고르지 못함) |
| 자동 테스트 | `frontend/tests/createdCars.test.js` (여러 후보 · 겹치지 않게 · 빈 후보 · 삭제/비공개/깨짐/로드 실패 · 목록 한 번만) |
| 실제 화면 | 미검증. 운영 거래소에 지금 올라와 있는 차 수 미확인 |
| 남은 제한 | 다른 사람 화면에는 그 사람 화면이 고른 차가 보임 (화면마다 다를 수 있음). 지금 거래소에 매물이 없으면 차를 고르지 못함 |

### 5. 자동차 동승 · 자기 차로 따라오기 (R08 · R09 · R12)

| 항목 | 내용 |
| --- | --- |
| 브랜치 | `hotfix/agent-demo-car-companion` |
| 선행 기능 | 1~4단계 (4단계에서 고른 제작 차) |
| "같이 타자" (AI 주민) | `AgentConversation.rideRole`: 시연이면 "같이 타자" · "내 차 타" · "차에 타" = 주민이 **내 차에 탐**. 이미 내 차를 몰고 있으면 바로 기존 동승 계획(`ride_user_driver`, 기존 좌석 · 탑승 처리). 아직 걷는 중이면 "차에 타서 기다려 주시면 같이 탈게요" + 요청을 **3분 동안 한 번만** 기억 → 그 안에 내 차를 몰면 keepalive 가 동승 계획을 연다 (`rideWhenDriving`). 3분이 지나거나 쓰면 지움 → 다음 차 · 다음 활동까지 남지 않음 |
| 부정 · 남의 말 | "같이 타지 마" · "그만" 은 CANCEL 로 읽고 기다리던 요청도 지움. 대화 세션은 말한 본인 것만 처리 (다른 사람 채팅은 이 세션에 들어오지 않음) |
| 자동 수락 | 화면 `RideAlong.autoAccept`: 동승 계획이 열려 있는 지금 동행 주민의 타기 요청만 묻지 않고 수락. 다른 사람 · 운전 바꾸기 요청은 예전처럼 카드. 좌석이 꽉 차면 서버가 `full` 로 거절 (다른 사람 내리지 않음) |
| 동승 없이 운전 (R09) | `companionCar.js`: 내 차가 지나온 길을 7m 뒤에서 따라오는 제작 차 + 운전석의 주민 (내 화면). 지나온 길만 따라가니 물을 가로지르지 않음. 서거나 후진해 다가오면 기다리거나 물러남. 동승 중이면 이 연출을 쓰지 않음 (둘로 보이지 않게). 그동안 실제 주민 몸은 내 화면에서만 숨김 |
| 하차 | 내리면 따라오던 차를 치우고 "다시 따라와요" → 실제 주민이 걸어서 따라옴 (멀면 기존 제한된 재합류). 동승했던 주민은 기존 하차 처리 뒤 다시 따라옴 |
| 자동 테스트 | backend `AgentInteractionsApiTest` (걷는 중 "같이 타자" → 운전 시작 때 탑승 · 한 번만 · "타지 마" 취소 / 운전 중 "차에 타" 바로 탑승), frontend `companionCar.test.js` (간격 · 꺾인 길 · 서기/후진), `rideAlong.test.js` (자동 수락 범위) |
| 실제 화면 | 미검증 |
| 남은 제한 | 지도 주민(NPC)은 "같이 타자" 동승을 하지 않고 자기 차로 따라오기만 함. 제작 차 후보가 없으면 따라오는 차 없이 실제 주민이 뒤따라 달려옴 |
