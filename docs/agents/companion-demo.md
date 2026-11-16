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
