# 1108 AI 에이전트 행동·생활 검증 (로컬 서버 실측)

작업지시: `문종빈/1108/1_AI에이전트_행동생활_검증_Claude프롬프트.md`. 기준일 2026-11-08.

## 다시 재는 법

로컬에서 실행합니다. 운영 서버에서 돌리면 안 됩니다.

```bash
# 1) 인프라 + 백엔드 (GPU 워커 · NPC 릴레이는 끔)
docker compose up -d
docker start -a seoulisland-objectstorage-init  # Docker 재시작 뒤 버킷이 없으면
cd backend && APP_WORKER_AUTOSTART=false APP_NPC_RELAYAUTOSTART=false ./gradlew bootRun

# 2) 에이전트 실행기 (로컬 전용 비밀번호)
AGENT_BASE=http://localhost:8080 AGENT_PASSWORD=<로컬 비밀번호> node agents/runner.mjs

# 3) 15~30분 뒤 수치
docker cp agents/tools/verify-1108/metrics.sql seoulisland-postgres:/tmp/metrics.sql
docker exec seoulisland-postgres psql -U seoulisland -d seoulisland -v since="<시작 시각 UTC>" -f /tmp/metrics.sql
```

각 도구가 하는 일:

- `metrics.sql`
  - 행동마다 시도 · 성공 · 실패 · 성공률 · 완료 시간 p50/p95를 냅니다.
  - 실패 코드와 실패 뒤 자동 복구율(`recovered_from`)도 냅니다.
  - 5초 이상 막힘 하트비트와 이동 수단별 하트비트 수를 셉니다.
- `crowd-sim.mjs N`: 실제 걷기 지도(`data/walkgrid.json`)에서 N명이 한 출발점에서 동시에 오가게 해, 포기율과 이동 시간 p50/p95를 잽니다. 서버는 쓰지 않습니다.
- `queue-fifo.mjs`
  - 실서버에서 계산대(1자리)와 슬롯머신(3자리)에 에이전트 4명을 줄 세워 FIFO 규칙을 확인합니다.
  - 확인하는 규칙은 세 가지입니다: 새치기 없음, 앞사람이 나가면 다음 사람이 이용, 남은 사람은 한 칸씩 당겨짐.
  - 계정 `verifyq1~4` 와 `agent_cards`(enabled) 가 필요합니다. 로컬 DB에서만 만듭니다.
- `session.mjs`: 위 스크립트들이 쓰는 로그인 · CSRF · 쿠키 도우미입니다.

## 결과 (로컬 서버 · 에이전트 4~14명)

| # | 항목 | 상태 | 증거 |
|---|---|---|---|
| 1 | 이동 · 회피 · 막힘 복구 | 수정 · 검증 통과 | 서로 양보하다 둘 다 포기하는 교착을 고쳤습니다 (!1910).<br>시뮬레이션 포기율: 14명 66% → 0%, 30명 83% → 0.1%.<br>실측: 5초 막힘이 관리자 이동 화면(`/admin/agents/movement`)에 DB 하트비트로 표시됩니다.<br>20초 포기: run6 · run8 에서 0건 |
| 2 | 계산대 · 슬롯 FIFO 줄 | 검증 통과 | `queue-fifo.mjs` 실서버 8/8.<br>다음 사람이 자리를 받는 응답은 39~45ms |
| 3 | 지하철 · 차도 · 출발 분산 | 검증 통과 | 실제 열차 탑승 7회, 대체 이동 0회.<br>하트비트 단계: to_station → waiting → riding → final.<br>차도에서 쉬다 인도로 비켜 섬(`curb`) 동작을 확인했습니다.<br>시작이 3~5초씩 어긋납니다 |
| 4 | 구매한 그린 자동차 | 수정 · 검증 통과 | 모든 구매가 `428 IF_MATCH_REQUIRED` 로 실패하던 문제를 고쳤습니다 (!1911).<br>사서 장착하면 DB에서 SOLD · 소유권 이전 · 냥 정산이 맞고, 재로그인 뒤에도 같은 차가 유지됩니다.<br>섬에서 새로 들어온 관찰자에게도 `dv` 가 보입니다 |
| 5 | 옷가게 · 미용실 · 성형외과 | 보류 (MR 충돌) | !1899 가 develop 과 충돌한 상태입니다 |
| 6 | 운전면허 | 수정 · 검증 통과 (진행도 표시는 !1900 대기) | `not_driving` 13번을 고쳤습니다 (!1912).<br>run6 에서 3/3 합격, `player_driving_licenses` 에 저장됩니다 |
| 7 | 이름 · 외국인 비율 · 생성 화면 | 보류 (MR 충돌) | !1901 이 develop 과 충돌한 상태입니다 |
| 8 | 농사 · 낚시 · 가구 · 집 | 검증 통과 | 실행기를 6번 재시작하는 동안 텃밭은 에이전트마다 한 번만 분양했습니다 (8명 · 8칸, 재분양 0).<br>낚시 → 판매 17번, 가구점 출입과 집 꾸미기 DONE.<br>재시작 뒤 "하던 생활 이어서" 77번, 원장으로 지갑 고침 86번 |
| 9 | 건설 알바 | 새로 구현 · 검증 통과 | 서버 협동 현장에서 실제 교대를 하게 했습니다 (!1914).<br>3/3 교대 완료, 조립 7/7, 지붕까지 마침.<br>에이전트 실측: `coop_session_results SHIFT_COMPLETE 104냥` |
| 10 | 남은 메인 스토리 | 조사 완료 · 위조 없음 | 첫 차 · 레이스 · 고급 집 · 여권 · 숙련 · 집으로 돌아가기 · 마지막은 서버가 `AGENT_UNSUPPORTED` 로 건너뜁니다.<br>2026-11-06부터 스토리 단계 기록은 사람도 멈춘 상태입니다 (`MainStoryService.get`).<br>"집으로 돌아가기" 증거(`main_story_step_completions`)는 관리자 검수만 씁니다 |

### 행동 수치 (DB `agent_action_runs`)

| 구간 | 끝난 행동 | 성공률 | 실패 |
|---|---|---|---|
| run5 (막힘 교착만 고친 뒤 · 14분) | 215 | 69.2% | 56: TRAVEL_FAILED 22 · GAME_FAILED 13(면허) · INVALID_STATE_TRANSITION 11 · CHECKPOINT_TOO_FAR 3 |
| run6 (면허 · 체크포인트 수정 뒤 · 18분) | 49 | 97.6% | 1: CHECKPOINT_TOO_FAR |
| run8 (건설까지 · 17분) | 42 | 100% | 0 |

run8 행동별 완료 시간 p50/p95 (초):

| 행동 | p50 | p95 |
|---|---|---|
| 낚시 | 206 | 218 |
| story | 53 | 56 |
| 판매 | 42 | 44 |
| story_obj | 18 | 56 |
| 미니게임 | 47 | 77 |
| 같이 놀기 | 90 | 98 |
| 농사 | 60 | 65 |
| 구경 | 22 | 27 |

자동 복구율과 막힘 수:

- 실패 뒤 자동 복구율: run5 42.9% (12/28), run6 100% (1/1).
- 5초 이상 막힘: run6 · run8 각 2회 (2명).
- 20초 포기: run6 · run8 모두 0회.

### DB 저장 · 재접속 복원

| 대상 | 결과 |
|---|---|
| 그린 차 | 장착 1/1 · 재로그인 1/1 · 섬 관찰자 1/1 |
| 텃밭 | 소유가 재시작 6번 동안 8/8 유지 |
| 면허 | 합격 기록이 DB에 남습니다 |
| 건설 | 결과 · 지급이 DB에 남습니다 |
