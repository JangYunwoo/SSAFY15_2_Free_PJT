# 기존 데모 ERD에서 MVP 2로 달라진 점

## 한눈에 보기

기존 구조는 닉네임으로 구분하는 주민 `player`, 소지품 `player_item`, 게임 기록 `game_record` 3개 테이블 중심이었다.
새 구현은 `docs/erd-api-design.md`의 MVP 2를 PostgreSQL 물리 스키마로 옮겨, 회원·게임 상태·거래 근거를 분리했다.
전체 MVP 3~8의 논리 ERD를 모두 구현한 것은 아니다.

| 영역 | 기존 데모 | MVP 2 구현 | 바꾼 이유 |
|---|---|---|---|
| 로그인 | `player.nickname`만으로 접속 | `accounts` + `auth_identities` + JDBC 세션 | 닉네임을 아는 타인의 계정 접근 방지, 나중에 OAuth 신원 연결 |
| 주민 | BIGINT `player.id`, 계정 구분 없음 | UUID `players.id`, 고유 `account_id`, `coin_balance` | 로그인 주체와 캐릭터 데이터를 분리 |
| 아이템 | `player_item` 현재 수량 | `item_definitions` + `inventory_stacks` + `item_transactions` | 아이템 규칙·보유량·증감 근거 분리 |
| 코인 | `player.coins` 직접 변경 | `players.coin_balance` + `coin_transactions` | 현재 잔액과 지급 근거를 함께 검증 |
| 요청 재전송 | 처리 결과 기록 없음 | `business_operations` | 동일 키 응답 재사용·다른 본문 키 재사용 차단 |
| 퀘스트 | 없음 | `quest_definitions` + `quest_runs` | 규칙과 사용자 진행을 분리, 반복마다 새 기록 |
| 과일 수집 | 없음 | `collectible_spawns` + `player_collect_events` | 서버 회차와 사용자별 중복 수집 검증 |
| 콘텐츠 | 코드에만 존재 | `content_versions` + `npc_definitions` | 퀘스트 규칙 버전과 NPC 연결 |
| 스키마 관리 | H2/MySQL, Hibernate update | PostgreSQL, Flyway, Hibernate validate | 환경별 스키마 차이와 무기록 변경 방지 |

새 MVP 2 테이블은 14개, Spring Session 테이블은 2개다. 기존 데모 테이블 3개는 별도로 남아 있다.
이전 H2의 주민·코인이 새 계정에 자동 이전되는 구조는 아니다.

## 새 관계

```mermaid
erDiagram
    accounts ||--o{ auth_identities : authenticates
    accounts ||--|| players : owns
    players ||--o{ quest_runs : accepts
    quest_definitions ||--o{ quest_runs : defines
    content_versions ||--o{ quest_definitions : versions
    npc_definitions ||--o{ quest_definitions : gives
    players ||--o{ inventory_stacks : holds
    item_definitions ||--o{ inventory_stacks : describes
    item_definitions ||--o{ collectible_spawns : spawns
    collectible_spawns ||--o{ player_collect_events : collected
    quest_runs ||--o{ player_collect_events : progresses
    players ||--o{ business_operations : requests
    business_operations ||--o{ item_transactions : records
    business_operations ||--o{ coin_transactions : records
```

## DB에서 강제하는 규칙

- 계정당 플레이어 1명, `(provider, provider_subject)` 중복 금지.
- 잔액·아이템 수량 음수 금지, 예약 수량은 보유 수량 이하.
- 같은 사용자·퀘스트의 진행 중 기록은 partial unique index로 하나만 허용.
- 같은 사용자·스폰·회차의 수집은 한 번만 허용.
- 사용자·작업 종류·멱등 키 조합 고유, 퀘스트 진행 기록의 보상 원장 고유.
- 과일 -10, 코인 +100, 원장·진행 상태·응답 저장을 같은 트랜잭션에 처리.

## 명세와 다른 구현 선택

- 명세의 quest_run → inventory_stack → player 대신 player → quest_run → inventory_stack 순서로 잠근다.
  사용자별 요청을 직렬화해 최초 멱등 키와 반복 수락의 경쟁도 함께 막는다.
- 새 테이블 접근은 JPA 엔티티 대신 JDBC SQL을 사용한다. `row_version`은 증가 기록이며 낙관적 충돌 검사는 아니다.
- 기존 데모 API·WebSocket은 기본 설정에서 차단한다. 새 계정 경제 데이터와 데모 경제 데이터를 혼용하지 않는다.
- 스폰 조회와 CSRF 취득 API는 연결에 필요한 추가 경로다.

## 최초 백엔드 구현 당시의 프론트 후속 항목 (이력)

MR 기준 최신 main `2870503`에는 회원·과일 퀘스트 화면이 이미 추가되어 있다. 당시 작업은 backend와 요청한 MR 컨벤션 파일만 수정했다. 아래 항목은 이후 S15P31B206-52에서 연결했으며, 현재 변경은 다음 V3 절을 참고한다.
프론트의 CSRF 전송, 목록 `{items}`/배열 형식, 실행 ID `id`/`questRunId`, 스폰 `availableAt`, NPC 배치 계약을 맞추는 후속 작업은
[S15P31B206-52](https://ssafy.atlassian.net/browse/S15P31B206-52)에서 추적한다.
기존 데모 경로 차단과 자동 데이터 이전 미지원도 MR 검토 시 확인해야 한다.

세부 검증과 한계는 `SPEC_AUDIT.md`, `VALIDATION.md`에서 확인할 수 있다.

## 프론트 연동 V3에서 달라진 점 (S15P31B206-52)

테이블·컬럼·관계·제약조건은 추가하거나 바꾸지 않습니다. 기존 V1/V2 파일은 그대로 유지합니다. V3는 `npc_definitions`의 FRUIT_GUIDE 이름을 청과상 보리로, 좌표를 (34.9,0,-8.9)로 변경하고 `collectible_spawns`의 기존 과일 10개 좌표만 시장 둘레로 갱신합니다. UUID·스폰 코드·재생성 300초·목표 10개·보상 100코인은 유지됩니다. 기존 회원·퀘스트·인벤토리·보상 원장의 보존은 별도 PostgreSQL 스키마에서 V2→V3로 업그레이드하며 검증합니다. 화면 연동 검토 절차는 FRONTEND_REVIEW.md에 있습니다.
