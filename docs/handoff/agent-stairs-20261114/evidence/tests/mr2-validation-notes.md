# MR2 검증 정정 기록

- 최초 backend wrapper 실행은 미커밋 파일을 보지 않아 none을 반환했다. 이를 통과 근거로 쓰지 않는다. --files 선택 결과 com.ssafy.seoulisland.agent.*를 확인하고 해당 전체 범위를 직접 실행했다.
- 로컬 Docker daemon 미응답으로 최초 도메인 검사를 중단했다. Docker Desktop 재시작과 daemon ready 확인 후 같은 범위를 실행했다.
- d0200f414 CI 296608: 필수 checks/agents/frontend/backend 성공. backend CI artifact의 실제 선택은 pure tests + MigrationAndConstraintTest, 실행 179(성공178/skip1)로 API 테스트를 포함하지 않았다. 이를 API 통과로 주장하지 않는다.
- 로컬 전체 도메인 검사 중 집 권한 회귀는 PERMISSION_CHANGED 기대 대신 NETWORK로 실패. DB 기록 seenAt 19:46:12.811 → 실패19:46:26.149(13.338초), 기존 10초 실행기 단절 한도 초과였다. 권한/퇴장 상태 검사에 제어 Clock을 고정했고 timeout 전용 회귀는 유지했다.
- 같은 실행에서 AgentRosterApiTest population-fill도 실패. 공유 DB에 enabled 카드가 이미 150 상한을 넘었고 after-test 정리가 없었다. 새 API fixture가 다른 테스트의 인구 정원을 소비하지 않도록 생성한 카드만 AfterEach에서 retire하도록 했다. 운영 데이터/한도는 변경하지 않는다.
- 원래 실패와 후속 수정 검증은 별도로 보존한다. 설명 없는 실패를 무시하거나 성공할 때까지 반복한 것으로 집계하지 않는다.
