# 두근두근 서울섬 ERD·API 설계

- 기준일: 2026-10-19
- 대상: MVP 1~8 전체 확장 구조
- 우선 구현: MVP 2 회원·과일 수집 퀘스트·코인 보상
- DB 목표: PostgreSQL
- MVP 4 상세 설계: `docs/mvp4.md`

## 1. 문서 목적

현재 코드는 `Player`, `PlayerItem`, `GameRecord` 중심의 데모 구조다. MVP 2부터 회원 인증, 퀘스트 진행, 인벤토리, 코인 거래 기록이 필요하다. 이후 AI 자동차, 창작 거래소, 부동산, 생활·치장, 콘텐츠 확장, 멀티플레이까지 확장해도 공통 구조를 다시 만들지 않도록 데이터 경계와 API 규칙을 먼저 고정한다.

이 문서에서 확정하는 것:

- MVP 1~8이 공유할 도메인 경계
- MVP 2에서 실제 생성할 물리 테이블과 MVP 4 창작 거래소의 구현 계약
- 클라이언트가 조작할 수 없는 서버 중심 경제 처리
- 중복 요청, 동시 요청, 재접속 처리
- 이후 MVP가 연결될 확장 지점

이 문서에서 아직 확정하지 않는 것:

- 퀘스트·게임별 최종 보상 수치
- 부동산 가격과 거래 수수료
- AI 생성 비용과 일일 제한
- 미니게임별 상세 판정 알고리즘

## 2. 현재 구현과 목표 구조

### 2.1 현재 구현

| 영역 | 현재 구현 | 문제 |
|---|---|---|
| 사용자 | 닉네임만으로 `POST /api/players` | 같은 닉네임으로 다른 사람이 접속 가능 |
| 코인 | `player.coins` 직접 증감 | 지급·사용 이유와 중복 지급 추적 어려움 |
| 게임 보상 | 클라이언트가 `coins` 제출 | 개발자 도구로 보상값 변경 가능 |
| 아이템 | `player_item(player_id, item_id, count)` | 거래 기록과 예약 수량 없음 |
| 퀘스트 | 없음 | 수락·진행·완료·보상 상태 저장 불가 |
| 멀티플레이 | 인메모리 `Island`, `/ws/island` | 서버 재시작 시 세션 소멸, 계정 인증·경기 결과 구조 없음 |
| DB | 로컬 H2, 배포 MySQL | 목표 PostgreSQL과 동작 차이 발생 가능 |
| 스키마 | Hibernate `ddl-auto=update` | 배포별 스키마 변경 이력 추적 어려움 |

### 2.2 목표 구조

- `Account`: 로그인 주체
- `Player`: 게임 캐릭터와 현재 코인 잔액
- `CoinTransaction`: 모든 코인 증감 원장
- `ItemDefinition`: 아이템 정의
- `InventoryStack`: 수량형 아이템 보유량
- `ItemTransaction`: 모든 아이템 증감 원장
- `QuestDefinition`: 운영자가 정한 퀘스트 규칙
- `QuestRun`: 사용자별 퀘스트 실행 기록
- `CollectibleSpawn`: 맵에 배치된 수집물
- `PlayerCollectEvent`: 수집 중복 방지 기록
- `BusinessOperation`: 동일 요청 재전송 시 중복 처리 방지

## 3. 설계 원칙

1. 클라이언트는 입력과 화면 표시만 담당한다.
2. 서버가 보상, 가격, 잔액, 소유자, 순위를 계산한다.
3. 코인·아이템 변경은 현재값과 변경 불가능한 원장을 함께 저장한다.
4. 코인·아이템·퀘스트 상태 변경은 하나의 DB 트랜잭션으로 묶는다.
5. 수량형 아이템과 자동차·집·AI 작품 같은 고유 자산을 분리한다.
6. API의 사용자 ID는 세션에서 구한다. 요청 본문의 `playerId`를 신뢰하지 않는다.
7. 경제 변경 API는 `Idempotency-Key`로 중복 실행을 막는다.
8. 콘텐츠 규칙은 버전으로 고정한다. 진행 중인 퀘스트 규칙을 중간에 바꾸지 않는다.
9. PostgreSQL 제약조건과 Flyway 마이그레이션을 정본으로 사용한다.

## 4. MVP별 데이터 범위

| MVP | 핵심 기능 | 주요 데이터 |
|---|---|---|
| 1 | 서울섬 탐험 | 월드, 장소, NPC, 마지막 위치 |
| 2 | 퀘스트·수입 | 계정, 퀘스트 실행, 수집, 인벤토리, 코인 원장 |
| 3 | AI 자동차 | 업로드 파일, 생성 작업, 고유 자산, 차량 |
| 4 | 창작 거래소 | 제작자 디자인·버전, 호환 템플릿, 판매 글, 구매, 개인 사용권, 적용, 정산·검수 |
| 5 | 집·부동산 | 필지, 부동산 자산, 공간, 가구 배치 |
| 6 | 생활·치장 | 상점 상품, 구매, 장착 슬롯, 외형 |
| 7 | 콘텐츠 확장 | 교통 서비스, 탑승 기록, 추가 게임·퀘스트 |
| 8 | 게임·멀티플레이 | 방, 참가자, 경기 세션, 이벤트, 결과 |

## 5. 전체 논리 ERD

```mermaid
erDiagram
    ACCOUNT ||--|| PLAYER : owns
    ACCOUNT ||--o{ AUTH_IDENTITY : authenticates_with
    ACCOUNT ||--o{ AUTH_SESSION : has

    PLAYER ||--o{ BUSINESS_OPERATION : initiates
    PLAYER ||--o{ COIN_TRANSACTION : owns
    PLAYER ||--o{ INVENTORY_STACK : owns
    PLAYER ||--o{ ITEM_TRANSACTION : owns

    CONTENT_VERSION ||--o{ QUEST_DEFINITION : versions
    NPC_DEFINITION ||--o{ QUEST_DEFINITION : gives
    QUEST_DEFINITION ||--o{ QUEST_RUN : instantiates
    PLAYER ||--o{ QUEST_RUN : performs

    WORLD ||--o{ LOCATION : contains
    LOCATION ||--o{ COLLECTIBLE_SPAWN : contains
    ITEM_DEFINITION ||--o{ COLLECTIBLE_SPAWN : represents
    PLAYER ||--o{ PLAYER_COLLECT_EVENT : collects
    COLLECTIBLE_SPAWN ||--o{ PLAYER_COLLECT_EVENT : claimed_as

    ITEM_DEFINITION ||--o{ INVENTORY_STACK : stacked_as
    BUSINESS_OPERATION ||--o{ COIN_TRANSACTION : records
    BUSINESS_OPERATION ||--o{ ITEM_TRANSACTION : records

    PLAYER ||--o{ OWNED_ASSET : owns
    OWNED_ASSET ||--o| VEHICLE_INSTANCE : details
    OWNED_ASSET ||--o| PROPERTY_INSTANCE : details
    OWNED_ASSET ||--o| GENERATED_ASSET : details

    GENERATION_JOB ||--o{ GENERATION_JOB_INPUT : receives
    UPLOADED_FILE ||--o{ GENERATION_JOB_INPUT : supplies
    UPLOADED_FILE ||--o{ GENERATION_ARTIFACT : stores
    GENERATION_JOB ||--o| GENERATION_ARTIFACT : previews
    GENERATION_ARTIFACT ||--o| GENERATED_ASSET : purchased_as
    VEHICLE_TEMPLATE ||--o{ GENERATION_JOB : constrains
    ITEM_DEFINITION ||--o{ VEHICLE_TEMPLATE : prices
    ASSET_STYLE_PROFILE ||--o{ GENERATION_JOB : styles
    VEHICLE_TEMPLATE ||--o{ VEHICLE_INSTANCE : drives
    PLAYER ||--o{ PLAYER_VEHICLE_SELECTION : selects
    WORLD ||--o{ PLAYER_VEHICLE_SELECTION : scopes
    OWNED_ASSET ||--o{ PLAYER_VEHICLE_SELECTION : active_vehicle

    GAME_DEFINITION ||--o{ GAME_SESSION : starts
    ROOM ||--o{ ROOM_MEMBER : contains
    ROOM ||--o| GAME_SESSION : starts
    GAME_SESSION ||--o{ GAME_PARTICIPANT : contains
    GAME_PARTICIPANT ||--o| GAME_RESULT : receives

    PROPERTY_PARCEL ||--o| PROPERTY_INSTANCE : occupied_by
    PROPERTY_INSTANCE ||--|| SPACE_INSTANCE : contains
    SPACE_INSTANCE ||--o{ PLACED_ASSET : contains

    PLAYER ||--o{ CREATOR_DESIGN : creates
    CREATOR_DESIGN ||--o{ DESIGN_VERSION : versions
    DESIGN_VERSION ||--o{ DESIGN_TEMPLATE_COMPATIBILITY : fits
    DESIGN_VERSION ||--o{ MARKET_LISTING : offered_as
    MARKET_LISTING ||--o{ MARKET_PURCHASE : receives
    MARKET_PURCHASE ||--|| DESIGN_LICENSE : grants
    DESIGN_LICENSE ||--o{ DESIGN_APPLICATION : authorizes
```

## 6. MVP 2 물리 ERD

MVP 2에서는 아래 테이블만 실제 마이그레이션한다. 이후 MVP 테이블은 논리 설계로 유지한다.

```mermaid
erDiagram
    ACCOUNT {
        uuid id PK
        varchar role
        varchar status
        timestamptz created_at
        timestamptz updated_at
    }
    AUTH_IDENTITY {
        uuid id PK
        uuid account_id FK
        varchar provider
        varchar provider_subject UK
        varchar password_hash
        timestamptz last_login_at
    }
    PLAYER {
        uuid id PK
        uuid account_id FK_UK
        varchar nickname UK
        bigint coin_balance
        bigint row_version
        timestamptz created_at
        timestamptz updated_at
    }
    BUSINESS_OPERATION {
        uuid id PK
        uuid actor_player_id FK
        varchar operation_type
        varchar idempotency_key
        varchar request_hash
        varchar status
    }
    CONTENT_VERSION {
        uuid id PK
        varchar version UK
        varchar status
    }
    ITEM_DEFINITION {
        uuid id PK
        varchar code UK
        varchar name
        varchar item_type
        boolean stackable
        boolean tradable
    }
    INVENTORY_STACK {
        uuid player_id PK_FK
        uuid item_definition_id PK_FK
        integer quantity
        integer reserved_quantity
        bigint row_version
    }
    ITEM_TRANSACTION {
        uuid id PK
        uuid player_id FK
        uuid item_definition_id FK
        integer quantity_delta
        varchar reason_type
        uuid reason_id
        uuid business_operation_id FK
        timestamptz created_at
    }
    COIN_TRANSACTION {
        uuid id PK
        uuid player_id FK
        bigint amount
        bigint balance_after
        varchar reason_type
        uuid reason_id
        uuid business_operation_id FK
        timestamptz created_at
    }
    NPC_DEFINITION {
        uuid id PK
        varchar code
        varchar name
        jsonb position
        uuid content_version_id FK
    }
    QUEST_DEFINITION {
        uuid id PK
        varchar code
        varchar title
        uuid npc_id FK
        varchar repeat_type
        jsonb objective_config
        bigint reward_coins
        uuid content_version_id FK
        varchar status
    }
    QUEST_RUN {
        uuid id PK
        uuid player_id FK
        uuid quest_definition_id FK
        integer attempt_no
        varchar status
        integer current_count
        integer target_count
        bigint reward_coins_snapshot
        uuid content_version_id FK
        timestamptz accepted_at
        timestamptz claimed_at
    }
    COLLECTIBLE_SPAWN {
        uuid id PK
        varchar spawn_code
        uuid item_definition_id FK
        jsonb position
        integer respawn_seconds
        boolean active
    }
    PLAYER_COLLECT_EVENT {
        uuid id PK
        uuid player_id FK
        uuid spawn_id FK
        varchar spawn_cycle_key
        uuid quest_run_id FK
        timestamptz collected_at
    }

    ACCOUNT ||--o{ AUTH_IDENTITY : has
    ACCOUNT ||--|| PLAYER : owns
    PLAYER ||--o{ BUSINESS_OPERATION : initiates
    PLAYER ||--o{ QUEST_RUN : performs
    PLAYER ||--o{ INVENTORY_STACK : owns
    PLAYER ||--o{ COIN_TRANSACTION : owns
    PLAYER ||--o{ ITEM_TRANSACTION : owns
    CONTENT_VERSION ||--o{ QUEST_DEFINITION : versions
    NPC_DEFINITION ||--o{ QUEST_DEFINITION : gives
    QUEST_DEFINITION ||--o{ QUEST_RUN : creates
    ITEM_DEFINITION ||--o{ INVENTORY_STACK : stacked_as
    ITEM_DEFINITION ||--o{ COLLECTIBLE_SPAWN : appears_as
    COLLECTIBLE_SPAWN ||--o{ PLAYER_COLLECT_EVENT : collected_as
    QUEST_RUN ||--o{ PLAYER_COLLECT_EVENT : progresses
    BUSINESS_OPERATION ||--o{ COIN_TRANSACTION : records
    BUSINESS_OPERATION ||--o{ ITEM_TRANSACTION : records
```

## 7. MVP 2 테이블 계약

### 7.1 `accounts`

| 컬럼 | 타입 | 규칙 |
|---|---|---|
| `id` | UUID | PK |
| `role` | VARCHAR(20) | `USER`, `ADMIN` |
| `status` | VARCHAR(20) | `ACTIVE`, `SUSPENDED`, `DELETED` |
| `created_at` | TIMESTAMPTZ | 필수 |
| `updated_at` | TIMESTAMPTZ | 필수 |

게임 데이터는 `account_id`에 연결한다. 나중에 LOCAL 로그인을 GitLab OAuth로 바꿔도 플레이어와 경제 데이터는 유지한다.

### 7.2 `auth_identities`

| 컬럼 | 타입 | 규칙 |
|---|---|---|
| `id` | UUID | PK |
| `account_id` | UUID | FK `accounts.id` |
| `provider` | VARCHAR(20) | `LOCAL`, `GITLAB` |
| `provider_subject` | VARCHAR(255) | LOCAL 로그인 ID 또는 GitLab `sub` |
| `password_hash` | VARCHAR(255) | LOCAL만 필수 |
| `last_login_at` | TIMESTAMPTZ | 최근 로그인 시각 |

유일 조건: `(provider, provider_subject)`.

이메일만 같다는 이유로 LOCAL 계정과 GitLab 계정을 자동 연결하지 않는다. 로그인한 사용자가 연결 작업을 명시적으로 수행한다.

### 7.3 `players`

| 컬럼 | 타입 | 규칙 |
|---|---|---|
| `id` | UUID | PK |
| `account_id` | UUID | FK, UNIQUE |
| `nickname` | VARCHAR(20) | UNIQUE |
| `coin_balance` | BIGINT | `CHECK (coin_balance >= 0)` |
| `last_position` | JSONB | MVP 1 위치 복원용 |
| `row_version` | BIGINT | 낙관적 잠금 |
| `created_at` | TIMESTAMPTZ | 필수 |
| `updated_at` | TIMESTAMPTZ | 필수 |

`coin_balance`는 빠른 조회용 현재값이다. 모든 변경 근거는 `coin_transactions`에 남긴다.

### 7.4 `business_operations`

| 컬럼 | 타입 | 규칙 |
|---|---|---|
| `id` | UUID | PK |
| `actor_player_id` | UUID | FK |
| `operation_type` | VARCHAR(40) | `QUEST_ACCEPT`, `COLLECT`, `QUEST_CLAIM` 등 |
| `idempotency_key` | VARCHAR(100) | 클라이언트 생성 키 |
| `request_hash` | VARCHAR(64) | 같은 키에 다른 본문 사용 방지 |
| `status` | VARCHAR(20) | `STARTED`, `COMMITTED`, `FAILED` |
| `response_status` | INTEGER | 기존 응답 재사용 |
| `response_body` | JSONB | 기존 응답 재사용 |
| `created_at` | TIMESTAMPTZ | 필수 |
| `completed_at` | TIMESTAMPTZ | 완료 시각 |

유일 조건: `(actor_player_id, operation_type, idempotency_key)`.

같은 키와 같은 요청이면 기존 결과를 반환한다. 같은 키에 다른 요청이면 `409 IDEMPOTENCY_KEY_REUSED`를 반환한다.

### 7.5 `item_definitions`

MVP 2 기본 데이터:

| code | name | item_type | stackable | tradable |
|---|---|---|---|---|
| `FRUIT` | 과일 | `RESOURCE` | true | false |

아이템 코드는 불변값이다. 기존 코드를 다른 의미로 재사용하지 않는다.

### 7.6 `inventory_stacks`

복합 PK: `(player_id, item_definition_id)`.

제약조건:

- `quantity >= 0`
- `reserved_quantity >= 0`
- `reserved_quantity <= quantity`

과일 수집은 `quantity + 1`, 퀘스트 보상 수령은 `quantity - 10`으로 처리한다.

### 7.7 `item_transactions`

아이템 증감 기록. 기존 행을 수정하거나 삭제하지 않는다.

MVP 2 사유:

- `WORLD_COLLECT`: 과일 수집 `+1`
- `QUEST_CONSUME`: 퀘스트 완료 시 과일 `-10`

유일 조건 예시: `(business_operation_id, player_id, item_definition_id, reason_type)`.

### 7.8 `coin_transactions`

코인 증감 기록. 양수는 수입, 음수는 지출이다.

MVP 2 사유:

- `QUEST_REWARD`: 과일 퀘스트 보상 `+100`
- 이후 `GAME_REWARD`, `SHOP_PURCHASE`, `TAXI_FARE`, `PROPERTY_BUY`, `MARKET_BUY` 추가

유일 조건 예시: `(business_operation_id, player_id, reason_type)`.

### 7.9 `quest_definitions`

MVP 2 기본 데이터:

```json
{
  "code": "FRUIT_DELIVERY_001",
  "title": "과일 10개 가져오기",
  "repeatType": "UNLIMITED",
  "objectiveConfig": {
    "type": "COLLECT_AND_DELIVER",
    "itemCode": "FRUIT",
    "targetCount": 10,
    "consumeOnClaim": true
  },
  "rewardCoins": 100
}
```

배포된 정의를 직접 수정하지 않는다. 규칙 변경 시 새 `content_version`을 만든다.

### 7.10 `quest_runs`

상태 전이:

```text
ACCEPTED -> IN_PROGRESS -> READY_TO_CLAIM -> CLAIMED
                     \-> FAILED / EXPIRED
```

규칙:

- 수락 시 목표 수량과 보상 값을 실행 기록에 복사한다.
- 과일 수집 이벤트가 성공할 때 `current_count`를 증가시킨다.
- `current_count >= target_count`이면 `READY_TO_CLAIM`으로 바꾼다.
- `CLAIMED` 상태에서는 다시 보상받을 수 없다.
- 반복 시 기존 행을 되돌리지 않고 `attempt_no + 1`인 새 행을 만든다.

유일 조건: `(player_id, quest_definition_id, attempt_no)`.

PostgreSQL partial unique index로 한 사용자에게 같은 퀘스트의 진행 중 실행이 동시에 둘 이상 생기지 않게 한다.

```sql
CREATE UNIQUE INDEX uq_active_quest_run
ON quest_runs (player_id, quest_definition_id)
WHERE status IN ('ACCEPTED', 'IN_PROGRESS', 'READY_TO_CLAIM');
```

### 7.11 `player_collect_events`

같은 과일 스폰을 반복 요청하는 것을 막는다.

유일 조건: `(player_id, spawn_id, spawn_cycle_key)`.

`spawn_cycle_key`는 재생성 회차를 나타낸다. 예: `2026-10-19T05:00:00Z`.

## 8. MVP 2 API 계약

기본 경로: `/api/v1`

### 8.1 인증

#### `POST /api/v1/auth/signup`

```json
{
  "loginId": "player01",
  "password": "<사용자 입력값>",
  "nickname": "모카"
}
```

성공: `201 Created`

```json
{
  "player": {
    "id": "0192...",
    "nickname": "모카",
    "coinBalance": 0
  }
}
```

비밀번호 원문은 저장하지 않는다. Spring Security `PasswordEncoder` 결과만 저장한다.

#### `POST /api/v1/auth/login`

```json
{
  "loginId": "player01",
  "password": "<사용자 입력값>"
}
```

성공하면 서버 세션을 만들고 HttpOnly 쿠키를 발급한다.

#### `POST /api/v1/auth/logout`

현재 세션을 만료한다. 성공: `204 No Content`.

#### `GET /api/v1/auth/session`

로그인 화면에서 현재 세션 유무를 확인한다. 로그인 여부와 관계없이 `200 OK`를 반환한다.
미로그인이면 `{ "authenticated": false }`, 로그인 중이면 `{ "authenticated": true }`다.
응답은 캐시하지 않는다. 로그인 중일 때만 `/api/v1/me`에서 회원 정보를 조회한다.

#### `GET /api/v1/me`

현재 로그인 사용자와 플레이어 정보를 조회한다. 미로그인이면 `401 AUTH_REQUIRED`를 반환한다.

### 8.2 퀘스트

#### `GET /api/v1/quests`

수락 가능한 현재 콘텐츠 버전 퀘스트 목록을 조회한다.

#### `POST /api/v1/quests/{questCode}/accept`

헤더:

```http
Idempotency-Key: 0192f1f0-...
```

성공: `201 Created`

```json
{
  "questRunId": "0192...",
  "questCode": "FRUIT_DELIVERY_001",
  "status": "ACCEPTED",
  "currentCount": 0,
  "targetCount": 10,
  "rewardCoins": 100
}
```

#### `GET /api/v1/me/quest-runs`

내 퀘스트 진행 목록을 조회한다. `status` 필터를 선택적으로 받는다.

#### `GET /api/v1/me/quest-runs/{runId}`

내 퀘스트 진행 상세를 조회한다. 다른 사용자의 실행 기록은 `404`로 숨긴다.

### 8.3 과일 수집

#### `POST /api/v1/collectibles/{spawnId}/collect`

헤더:

```http
Idempotency-Key: 0192f1f1-...
```

요청:

```json
{
  "questRunId": "0192..."
}
```

성공: `200 OK`

```json
{
  "itemCode": "FRUIT",
  "inventoryQuantity": 7,
  "questRun": {
    "id": "0192...",
    "status": "IN_PROGRESS",
    "currentCount": 7,
    "targetCount": 10
  }
}
```

서버 검증:

- 로그인 사용자와 퀘스트 소유자 일치
- 퀘스트 상태가 진행 가능 상태인지 확인
- 스폰 활성 여부와 서버가 계산한 현재 재생성 회차 확인
- 서버가 섬 WebSocket 으로 받아 둔 위치가 과일에서 1.2 + 4 안인지 확인 (섬 접속 없음/건물 안 `409 NOT_ON_ISLAND`, 멀면 `422 SPAWN_TOO_FAR`)
- 동일 스폰 회차 중복 수집 여부 확인
- 비정상적으로 빠른 수집 요청 제한

### 8.4 보상 수령

#### `POST /api/v1/quest-runs/{runId}/claim`

헤더:

```http
Idempotency-Key: 0192f1f2-...
```

요청 본문 없음. 보상 금액을 클라이언트가 보내지 않는다.

성공: `201 Created`

```json
{
  "operationId": "0192...",
  "questRunStatus": "CLAIMED",
  "consumedItems": [
    { "itemCode": "FRUIT", "quantity": 10 }
  ],
  "grantedCoins": 100,
  "coinBalance": 100
}
```

서버 처리 순서:

1. `quest_run` 행 잠금
2. 상태가 `READY_TO_CLAIM`인지 확인
3. `inventory_stack` 행 잠금
4. 과일 10개 보유 확인
5. 과일 10개 차감
6. `item_transaction`에 `-10` 기록
7. 플레이어 코인 100 증가
8. `coin_transaction`에 `+100`과 결과 잔액 기록
9. 퀘스트 상태를 `CLAIMED`로 변경
10. 모든 변경을 한 번에 커밋

하나라도 실패하면 전체 롤백한다.

### 8.5 인벤토리·코인

- `GET /api/v1/me/inventory`
- `GET /api/v1/me/wallet`
- `GET /api/v1/me/coin-transactions?cursor={cursor}&size=20`

예시:

```json
{
  "coinBalance": 100,
  "recentTransactions": [
    {
      "id": "0192...",
      "amount": 100,
      "reasonType": "QUEST_REWARD",
      "reasonId": "0192...",
      "balanceAfter": 100,
      "createdAt": "2026-10-19T05:30:00Z"
    }
  ]
}
```

### 8.6 택시 요금

#### `POST /api/v1/taxi-rides`

헤더: `Idempotency-Key` (같은 키로 다시 보내면 한 번만 빠진다)

```json
{ "destination": "남산타워", "fare": 30, "x": 189.0, "z": 0.0 }
```

목적지 목록은 3D 섬을 짓는 프론트가 만들어서 내릴 자리 `x, z`를 함께 보낸다. 서버는 섬 WebSocket 으로 받아 둔 지금 위치에서 그 자리까지 거리로 프론트와 같은 식(`max(5, ⌈(거리 − 4) / 6.3⌉)`)의 최소 요금을 다시 계산하고, `5~1000`벨 범위와 잔액도 확인한다. 내 부동산(`parcelId`, 무료)은 `x, z`를 보내지 않는다.

성공: `201 Created`

```json
{ "operationId": "0192...", "destination": "남산타워", "fare": 30, "coinBalance": 70 }
```

- 벨 부족: `422 INSUFFICIENT_COIN`, `details: { fare, coinBalance }`
- 범위 밖 요금: `400 INVALID_FARE` · 내릴 자리 없음/범위 밖: `400 INVALID_DESTINATION`
- 서버가 계산한 요금보다 적게 냄: `422 FARE_TOO_LOW`, `details: { fare }` · 섬 접속 없음/건물 안: `409 NOT_ON_ISLAND`
- 원장: `coin_transactions`에 `TAXI_FARE`, `-fare`, `reason_id`는 작업 id

## 9. 공통 API 규칙

### 9.1 인증과 권한

- 브라우저 세션 쿠키: `HttpOnly`, 운영 환경 `Secure`, `SameSite=Lax`
- 세션 저장: Spring Session JDBC 기본 테이블 `SPRING_SESSION`, `SPRING_SESSION_ATTRIBUTES`
- 상태 변경 요청: CSRF 방어 적용
- 본인 리소스: `/me` 사용
- 관리자 API: `/api/v1/admin`으로 분리
- AI worker API: `/internal/v1`과 별도 서비스 인증 사용

### 9.2 상태 코드

| HTTP | 사용 |
|---|---|
| `200` | 조회·일반 처리 성공 |
| `201` | 회원·퀘스트 실행·거래 등 리소스 생성 |
| `202` | AI 생성 작업 접수 |
| `204` | 로그아웃·취소 성공 |
| `400` | 요청 형식 오류 |
| `401` | 로그인 필요 |
| `403` | 권한 없음 |
| `404` | 리소스 없음 또는 타인 리소스 숨김 |
| `409` | 중복 요청·이미 처리됨·버전 충돌 |
| `422` | 코인 부족·퀘스트 조건 미달 등 업무 규칙 실패 |
| `429` | 요청 빈도 초과 |

### 9.3 오류 형식

```json
{
  "code": "QUEST_NOT_READY",
  "message": "과일 10개를 모두 모아야 합니다.",
  "requestId": "0192...",
  "details": {
    "currentCount": 9,
    "targetCount": 10
  }
}
```

### 9.4 페이지네이션

커지는 거래·결과 목록은 커서 방식을 사용한다.

```json
{
  "items": [],
  "nextCursor": "opaque-cursor-or-null"
}
```

### 9.5 ID와 시간

- 신규 ID: UUID
- 시간: UTC `TIMESTAMPTZ`, API는 ISO-8601
- 코인: 정수 `BIGINT`
- 위치·게임별 설정: PostgreSQL `JSONB`

## 10. 트랜잭션·동시성 규칙

### 10.1 퀘스트 보상

`quest_run`, `inventory_stack`, `player` 순으로 잠근다. 동일 실행 기록을 동시에 청구해도 첫 요청만 성공한다.

### 10.2 코인 변경

모든 코인 변경은 다음 작업을 한 트랜잭션으로 처리한다.

```text
player.coin_balance 변경
+ coin_transaction 추가
+ 관련 업무 상태 변경
```

원장만 생성되거나 잔액만 변경되는 상태를 허용하지 않는다.

### 10.3 아이템 변경

모든 아이템 변경은 다음 작업을 한 트랜잭션으로 처리한다.

```text
inventory_stack.quantity 변경
+ item_transaction 추가
+ 수집/퀘스트/구매 상태 변경
```

### 10.4 중복 요청

- 네트워크 재시도는 같은 `Idempotency-Key` 사용
- 서버는 기존 `business_operation` 응답 재사용
- 동일 키와 다른 요청 본문은 `409`
- 코인·아이템·소유권 작업 기록은 자동 삭제하지 않음

## 11. 개발자 도구 조작 방지

브라우저의 JavaScript와 요청은 사용자가 바꿀 수 있다. 프론트 코드를 숨기는 방식이 아니라 서버가 중요한 값을 받지 않는 방식으로 막는다.

금지할 API:

- `POST /coins/add`
- `PATCH /players/{id}/balance`
- 게임 결과 요청의 `rewardCoins`
- 구매 요청의 `price`, `sellerId`, `ownerId`

서버가 결정할 값:

- 퀘스트 보상 코인
- 상점·택시·부동산·거래소 가격
- 현재 자산 소유자
- 경기 최종 점수·순위·보상
- 과일 수집 가능 여부

솔로 카메라 게임의 실제 신체 동작 여부는 브라우저 MediaPipe만으로 완전히 증명할 수 없다. 서버는 플레이 시간, 이벤트 순서, 요청 빈도, 점수 상한, 일일 보상 상한을 검증한다. 경제 영향이 큰 경쟁 게임은 서버가 경기 상태를 계산한다.

## 12. 이후 MVP 확장 ERD·API

### 12.1 MVP 3 AI 자동차

추가 테이블:

- `uploaded_files`: 원본·worker 결과 파일 메타데이터와 7일 만료
- `generation_jobs`: 모델·템플릿·스타일 버전, 세부 상태, worker lease·재시도
- `generation_job_inputs`: FRONT 필수, BACK·LEFT·RIGHT 선택 입력
- `generation_artifacts`: 결제 전 임시 GLB·썸네일과 자동 검사 결과
- `vehicle_templates`: 바퀴·좌석·충돌·공통 주행 성능
- `asset_style_profiles`: 서울섬 셰이더·재질·팔레트 버전
- `owned_assets`, `generated_assets`, `asset_files`: 결제 후 영구 자산과 파일
- `vehicle_instances`: 생성 외형과 공통 차량 템플릿 연결
- `player_vehicle_selections`: 월드별 현재 자동차

`coin_holds`는 MVP 3 자동차 생성에 사용하지 않는다. 미리보기까지 무료이고 저장 성공 시 서버 가격으로 즉시 결제한다.

사용자 API:

- `POST /api/v1/uploads/presign`
- `POST /api/v1/uploads/{fileId}/finalize`
- `POST /api/v1/generation-jobs`
- `GET /api/v1/generation-jobs/{jobId}`
- `POST /api/v1/generation-jobs/{jobId}/retry`
- `POST /api/v1/generation-jobs/{jobId}/cancel`
- `POST /api/v1/generation-jobs/{jobId}/save`
- `GET /api/v1/me/assets?type=VEHICLE`
- `PUT /api/v1/me/worlds/{worldId}/active-vehicle`

worker API:

- `POST /internal/v1/generation-jobs/claim`
- `POST /internal/v1/generation-jobs/{jobId}/heartbeat`
- `POST /internal/v1/generation-jobs/{jobId}/complete`
- `POST /internal/v1/generation-jobs/{jobId}/fail`

생성 요청은 `inputs: [{fileId, viewRole}]`을 받으며 FRONT 1장을 필수로 한다. 저장 요청에는 `Idempotency-Key`가 필요하다. 서버는 SUCCEEDED·자동 검사 통과·미구매 상태를 확인한 뒤 코인 차감, 원장, 소유 자산, 차량 상세와 소유권 기록을 하나의 트랜잭션으로 만든다. 같은 작업 결과는 한 번만 구매된다.

생성 GLB는 외형으로만 사용한다. 바퀴·좌석·충돌·속도·가속·조향은 버전이 고정된 `vehicle_templates`가 제공한다. 임시 원본과 artifact는 7일 후 삭제하고 구매한 GLB만 영구 자산으로 승격한다.

### 12.2 MVP 4 창작 거래소

#### 제품 불변 조건

- 제작자가 원본 디자인을 계속 보유하고 검수된 immutable 버전의 영구 `PERSONAL_USE` 사용권만 판매한다.
- 사용권은 양도·재판매·재허락·만료·원본 파일 내보내기를 지원하지 않는다.
- 한 판매 글은 여러 구매자에게 사용권을 발급하며 구매 후에도 ACTIVE다.
- 자동차 디자인은 외형뿐이다. 레벨 1·2·3과 속도·가속·조향·충돌·좌석은 서버 기능 템플릿이 결정한다.
- `FURNITURE_DESIGN`, `CHARACTER_ACCESSORY`는 generic template instance 적용 경계까지만 MVP 4에 포함한다. 전체 집·치장 시스템은 각각 MVP 5·6 범위다.
- `HOUSE_EXTERIOR`는 문·창문 anchor, 출입, 충돌, 내부 연결, 재접속 PoC를 통과한 feature flag에서만 허용하고 공간 장식물은 제외한다.

#### 물리 테이블과 핵심 제약

| 테이블 | 핵심 컬럼 | 필수 제약 |
|---|---|---|
| `creator_designs` | `id`, `creator_player_id`, `category`, `status`, timestamps | creator·category 불변, 허용 category CHECK |
| `design_versions` | `id`, `design_id`, `version_no`, `source_asset_id`, `sanitized_asset_file_id`, `content_digest`, `moderation_status` | `UNIQUE(design_id, version_no)`, digest 불변 |
| `design_template_compatibility` | `design_version_id`, `template_id`, `template_version`, `slot` | 조합 UNIQUE, 서버 작성 |
| `market_listings` | `id`, `design_version_id`, `creator_player_id`, `price`, `status`, `row_version` | `price > 0`, version별 ACTIVE partial UNIQUE |
| `fee_policies` | `id`, `version`, `fee_rate`, `rounding_rule`, `active_from` | version UNIQUE, 과거 정책 수정 금지 |
| `market_purchases` | listing·design version·buyer·creator, gross·fee·net, 세 원장 ID, `fee_policy_id`, `business_operation_id` | 금액 비음수, `gross = fee + net`, operation UNIQUE |
| `design_licenses` | `design_version_id`, `licensee_player_id`, `source_purchase_id`, `grant_type`, `enforcement_status`, `granted_at` | `(design_version_id, licensee_player_id)` UNIQUE, `grant_type=PERSONAL_USE` |
| `design_applications` | license·licensee·target·template version·slot·status, timestamps | target/slot별 ACTIVE partial UNIQUE |
| `moderation_actions` | design version, actor, 이전·이후 상태, 사유·근거·시각 | append-only |
| `content_reports` | reporter, target type·ID, reason, details, status | 허용 target CHECK, reporter·target·reason UNIQUE |

판매 글 상태는 `DRAFT → ACTIVE → DELISTED`와 관리자 `ACTIVE ↔ SUSPENDED`만 허용한다. 구매는 상태를 바꾸지 않는다. 디자인 검수는 `PENDING → APPROVED/REJECTED/HIDDEN`이며 새 버전마다 다시 검수한다. 제작자 delist는 신규 구매만 막고 기존 사용권은 유지한다. 관리자 HIDDEN은 listing과 새 application을 차단하고 현재 application을 BLOCKED로 만들되 구매·사용권 이력은 보존한다.

#### 사용자 API

- `GET /api/v1/design-templates`
- `GET /api/v1/me/designs`
- `POST /api/v1/designs/{designId}/submit`
- `GET /api/v1/market/listings`
- `GET /api/v1/market/listings/{listingId}`
- `POST /api/v1/market/listings`
- `DELETE /api/v1/market/listings/{listingId}`
- `POST /api/v1/market/listings/{listingId}/purchase`
- `GET /api/v1/me/market/purchases`
- `GET /api/v1/me/market/sales`
- `GET /api/v1/me/licenses`
- `PUT /api/v1/me/design-applications/{targetType}/{targetId}`
- `DELETE /api/v1/me/design-applications/{targetType}/{targetId}`
- `POST /api/v1/reports`

관리자 API는 report 조회·처리와 design version 승인·거절·숨김·복원을 `/api/v1/admin` 아래에서 제공한다. 모든 cookie mutation은 CSRF 검증을 적용하고 검수 명령은 ACTIVE ADMIN 세션과 최근 재인증을 요구한다.

#### 구매 트랜잭션

`POST .../purchase`는 `Idempotency-Key`와 `If-Match`가 필수이며 body에 가격·제작자·category·tier·성능을 받지 않는다.

1. `(actor, operation type, idempotency key)` business operation을 확보하고 request hash에 listing ID·version·명령 의미를 포함한다.
2. listing과 immutable design version을 잠그고 ACTIVE·APPROVED·가격·version·자기 구매 금지·기존 사용권 부재를 검증한다.
3. 구매자·제작자·platform treasury 지갑을 UUID 오름차순으로 잠근다.
4. versioned fee policy와 정수 반올림 규칙으로 `gross_price`, `platform_fee`, `creator_net`을 snapshot한다.
5. purchase, 영구 license, 구매자 debit, 제작자 credit, platform credit을 하나의 트랜잭션으로 기록하고 저장 응답을 커밋한다.

같은 키·같은 요청은 같은 응답, 같은 키·다른 요청은 `409 IDEMPOTENCY_KEY_REUSED`다. 다른 키로 동시 구매해 license UNIQUE와 충돌하면 `409 ALREADY_LICENSED`이며 추가 원장 leg가 없어야 한다. stale version은 차감 전 `409 PRICE_CHANGED` 또는 `409 STALE_VERSION`이다. outbox는 커밋 후 알림·검색 cache invalidation에만 사용한다. 환불·정정은 원장을 수정·삭제하지 않고 반대 leg를 가진 새 operation과 명시적 license enforcement 상태로 기록한다.

#### 적용·파일·검수

적용 명령은 세션 actor, AVAILABLE license, target 소유권, APPROVED exact design version, category·template family/version·slot 호환성, ACTIVE template과 feature flag를 같은 트랜잭션에서 검증한다. 서버가 기록한 호환 정보만 사용하며 browser의 actor·tier·physics·category·license status를 신뢰하지 않는다.

업로드는 `PRESIGNED → UPLOADED → QUARANTINED → SCANNING → VALIDATED → SANITIZED → MODERATION_PENDING → APPROVED`를 거친다. object 소유 경로·바이트·digest·MIME을 storage에서 확인하고 sandbox resource limit, archive·polyglot·외부 URI·script·NaN/Inf·과대 geometry/texture 검사를 적용한다. 이미지 metadata를 제거하고 canonical GLB derivative를 다시 만든다. source와 storage key는 공개하지 않고 미리보기·적용은 정제된 digest와 짧은 signed URL만 사용한다. 모델·OSS·설정·template·style·입력 계보·라이선스 검토·외부 전송 동의를 버전 기록한다.

#### 측정·검증

무단 접근·위험 파일 공개·검수 우회, 원장 불균형·정산 누락, 중복·stale·재시도 후 추가 차감·사용권은 모두 0건이 Go 조건이다. 정상 완료율과 scan·purchase·application P50/P95는 checksum이 고정된 평가 세트와 내부 파일럿 기준선 이후 목표를 확정한다.

자동차·가구·액세서리별 공개→구매→적용→재접속을 실제 환경에서 실행한다. 같은 키와 다른 키로 각각 동시 20회 구매, 서로 다른 10명의 동시 구매, 가격 변경·delist·suspend와 구매 race, 응답 유실 후 서버 재시작·재시도, 트랜잭션 경계별 process kill, 비호환 template·무사용권 적용, 관리자 아닌 검수, direct URL·cache 우회를 검증한다. 결과는 각 구매당 license·debit·creator credit·platform credit 1건이고 원장 합이 0이어야 한다. house exterior는 PoC와 feature flag 검증 전 항상 거절한다.

### 12.3 MVP 5 집·부동산

추가 테이블:

- `property_parcels`, `property_instances`
- `space_instances`, `placed_assets`
- `asset_transfers`

API:

- `GET /api/v1/properties`
- `POST /api/v1/property-parcels/{parcelId}/purchase`
- `GET /api/v1/me/properties`
- `POST /api/v1/spaces/{spaceId}/placements`
- `PATCH /api/v1/placements/{placementId}`
- `DELETE /api/v1/placements/{placementId}`

동시 구매는 필지 행을 잠근다. 먼저 커밋한 사용자만 소유권을 얻고 실패한 사용자의 코인은 차감하지 않는다.

### 12.4 MVP 6 생활·치장

추가 테이블:

- `shop_offers`, `shop_purchases`
- `equipped_items`

API:

- `GET /api/v1/shop/offers`
- `POST /api/v1/shop/purchases`
- `GET /api/v1/me/equipment`
- `PUT /api/v1/me/equipment/{slot}`
- `DELETE /api/v1/me/equipment/{slot}`

### 12.5 MVP 7 콘텐츠 확장

추가 테이블:

- `transport_services`, `transport_rides`

API:

- `GET /api/v1/transport-services`
- `POST /api/v1/transport-services/{serviceId}/rides`

택시 요금은 서버가 노선 규칙으로 계산한다. 클라이언트가 완료 여부나 요금을 결정하지 않는다.

### 12.6 MVP 8 게임·멀티플레이

추가 테이블:

- `game_definitions`, `rooms`, `room_members`
- `game_sessions`, `game_participants`
- `game_events`, `game_results`

API:

- `POST /api/v1/rooms`
- `POST /api/v1/rooms/{roomId}/join`
- `POST /api/v1/rooms/{roomId}/leave`
- `POST /api/v1/rooms/{roomId}/start`
- `GET /api/v1/game-sessions/{sessionId}`
- `GET /api/v1/me/game-results`
- WebSocket `/ws/v1/rooms/{roomId}`

최종 점수·순위·코인은 서버가 확정한다. 연결 종료 후 기본 20초 재접속 유예를 둔다.

## 13. 현재 코드 전환 계획

### 13.1 의존성

백엔드 목표 의존성:

- PostgreSQL JDBC Driver
- Flyway
- Spring Security
- Spring Session JDBC
- Spring Data JPA
- Bean Validation

### 13.2 데이터 전환

| 현재 | 목표 | 처리 |
|---|---|---|
| `player.id` BIGINT | `players.id` UUID | MVP 개발 DB는 초기화 후 재생성 권장 |
| `player.nickname` 로그인 | `auth_identities` LOCAL 로그인 | 계정과 플레이어 분리 |
| `player.coins` | `players.coin_balance` | 초기 잔액 이전 후 `MIGRATION_OPENING_BALANCE` 원장 생성 |
| `player_item` | `inventory_stacks` | 아이템 코드 매핑 후 수량 이전 |
| `game_record` | 이후 `game_results`·랭킹 읽기 모델 | MVP 8에서 전환 |
| JSON 외형·집 | 정규 구조 또는 목적별 JSONB | 해당 MVP에서 단계적 전환 |

현재 데이터가 시연용뿐이면 복잡한 변환 마이그레이션보다 새 PostgreSQL 개발 DB를 만드는 편이 안전하다. 보존해야 할 사용자 데이터가 생긴 뒤에는 Flyway 데이터 마이그레이션을 작성한다.

### 13.3 API 전환

1. 기존 `/api`는 프론트 전환 동안만 유지한다.
2. 새 기능은 `/api/v1`에 구현한다.
3. 프론트를 세션 기반 `/api/v1/me` 구조로 전환한다.
4. 기존 `playerId` 기반 쓰기 API를 제거한다.
5. 기존 `records` 요청의 `coins` 필드를 제거하고 서버 보상 정책을 사용한다.

## 14. 로컬 개발 구성

초기 구성:

```text
Docker Compose
└── PostgreSQL + named volume

호스트 실행
├── Spring Boot
├── React/Vite
└── Python GPU worker (MVP 3부터)
```

원칙:

- PostgreSQL은 백엔드 컨테이너 내부에 넣지 않는다.
- named volume으로 컨테이너 재시작 후에도 데이터를 유지한다.
- 비밀번호와 OAuth secret은 환경 변수로 전달하고 Git에 저장하지 않는다.
- 로컬은 `ddl-auto=validate`, 스키마 변경은 Flyway로 수행한다.

## 15. MVP 2 구현 순서

1. Docker Compose PostgreSQL과 named volume 추가
2. PostgreSQL·Flyway·Security·Session JDBC 의존성 추가
3. 계정·인증·플레이어 마이그레이션과 엔티티 구현
4. 회원가입·로그인·로그아웃·`/me` 구현
5. 아이템 정의·인벤토리·아이템 원장 구현
6. 코인 잔액·코인 원장·업무 작업 구현
7. 퀘스트 정의·실행 구현
8. 과일 스폰·수집 중복 방지 구현
9. 보상 청구 트랜잭션 구현
10. 프론트의 닉네임 로그인과 `playerId` 요청 제거
11. 통합 테스트와 컨테이너 재시작 테스트

## 16. MVP 2 검증 기준

- 5명이 각각 회원가입·로그인하고 데이터가 섞이지 않는다.
- 과일 9개로 보상을 받을 수 없다.
- 과일 10개 청구 시 과일 10개가 차감되고 100코인이 지급된다.
- 동일 `Idempotency-Key` 재요청은 같은 응답을 반환한다.
- 다른 키로 보상 API를 동시에 호출해도 한 번만 지급된다.
- 재로그인 후 퀘스트·과일·코인이 유지된다.
- PostgreSQL 컨테이너 재시작 후 데이터가 유지된다.
- 개발자 도구에서 코인·보상 값을 바꿔도 서버 결과가 변하지 않는다.
- 모든 코인·아이템 변경에 원장 기록이 존재한다.
- 치명적 API·DB 오류가 없다.

## 17. 결정이 필요한 수치

구조 변경 없이 설정으로 조정할 값:

- 과일 스폰 개수와 재생성 시간
- 퀘스트 일일 반복 제한
- 미니게임별 보상식과 일일 코인 상한
- 자동차 생성 비용과 재시도 제한
- 택시·오리배 요금
- 부동산 가격·수수료
- 거래소 가격 범위·플랫폼 수수료율과 정수 반올림 규칙

MVP 2 기본값은 과일 10개, 과일 10개 차감, 100코인 보상, 반복 시 새 `QuestRun` 생성으로 확정한다.
