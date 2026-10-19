# 두근두근 서울섬 MVP 1~8 ERD·API 설계

- 작성일: 2026-10-19
- 상태: APPROVED
- 대상 프로젝트: `C:\S15P31B206`
범위: MVP 1~8 전체 논리 구조, 공통 핵심 상세 설계

## 1. 목적

서울 오픈월드, 퀘스트 경제, AI 생성 자동차, 멀티플레이, 부동산, 생활·치장, 이동 콘텐츠, 창작 거래소를 순차 개발한다. 지금 모든 기능의 물리 스키마를 고정하지 않는다. 대신 전체 도메인과 관계를 먼저 확인하고, 뒤에서 구조를 갈아엎게 만드는 공통 요소를 먼저 확정한다.

핵심 원칙:

- 클라이언트는 화면과 입력 담당. 서버는 코인, 보상, 소유권, 거래 결과 확정.
- 과일 같은 수량형 아이템과 자동차·집·AI 작품 같은 고유 자산 분리.
- 현재 잔액과 변경 불가능한 거래 원장 동시 보관.
- 콘텐츠 규칙과 실제 플레이 결과 분리.
- 모든 장기 실행은 생성·검수·판매 상태를 가진 상태 머신으로 관리.
- 현재 MVP에 필요한 테이블만 실제 마이그레이션. 이후 테이블은 논리 청사진으로 유지.

## 2. 선택한 접근

### 채택: 전체 논리 ERD + 공통 핵심 상세 + 기능별 API 계약

전체 기능의 경계를 지금 잡되, 공통 기반과 가까운 MVP만 컬럼·제약조건까지 확정한다.

### 제외한 접근

- 전체 물리 ERD 선확정: 아직 결정되지 않은 게임 규칙까지 고정해 변경 비용이 커짐.
- MVP별 독립 설계: 자동차·부동산·거래소 단계에서 아이템과 경제 구조를 다시 만들 가능성이 큼.

## 3. MVP별 도메인

| MVP | 기능 | 주요 도메인 |
|---|---|---|
| 1 | 서울섬 탐험 | 플레이어, 월드, 장소, NPC, 마지막 위치 |
| 2 | 퀘스트·수입 | 퀘스트 정의·실행, 수량형 인벤토리, 코인 원장 |
| 3 | AI 자동차 | 생성 작업, 생성 파일, 고유 자산, 차량 상세, 검수 |
| 4 | 창작 거래소 | 판매 글, 소유권 이전, 사용권, 정산, 신고 |
| 5 | 집·부동산 | 필지, 부동산 자산, 공간, 가구 배치, 매매 |
| 6 | 생활·치장 | 상점 상품, 구매, 보유 아이템, 장착 슬롯 |
| 7 | 콘텐츠 확장 | 교통 서비스, 탑승 기록, 추가 게임·퀘스트 |
| 8 | 게임·멀티플레이 | 방, 참가자, 경기 세션, 이벤트, 결과, 순위 |

## 4. 전체 논리 ERD

```mermaid
erDiagram
  ACCOUNT ||--|| PLAYER : owns
  ACCOUNT ||--o{ AUTH_IDENTITY : logs_in_with
  ACCOUNT ||--o{ AUTH_SESSION : authenticates
  WORLD ||--o{ LOCATION : contains
  WORLD ||--o{ WORLD_SESSION : hosts
  PLAYER ||--o{ WORLD_SESSION : explores
  LOCATION ||--o{ COLLECTIBLE_SPAWN : contains
  COLLECTIBLE_SPAWN ||--o{ PLAYER_COLLECT_EVENT : claimed_as
  PLAYER ||--o{ PLAYER_COLLECT_EVENT : claims
  PLAYER ||--o{ COIN_TRANSACTION : has
  PLAYER ||--o{ COIN_HOLD : reserves
  PLAYER ||--o{ BUSINESS_OPERATION : initiates
  BUSINESS_OPERATION ||--o{ COIN_TRANSACTION : records
  BUSINESS_OPERATION ||--o{ ITEM_TRANSACTION : records
  BUSINESS_OPERATION ||--o{ ASSET_TRANSFER : records
  PLAYER ||--o{ INVENTORY_STACK : holds
  ITEM_DEFINITION ||--o{ INVENTORY_STACK : counted_as
  PLAYER ||--o{ ITEM_TRANSACTION : changes
  ITEM_DEFINITION ||--o{ ITEM_TRANSACTION : records

  CONTENT_VERSION ||--o{ QUEST_DEFINITION : versions
  CONTENT_VERSION ||--o{ GAME_DEFINITION : versions
  CONTENT_VERSION ||--o{ REWARD_POLICY : versions
  REWARD_POLICY ||--o{ QUEST_DEFINITION : rewards
  REWARD_POLICY ||--o{ GAME_DEFINITION : rewards
  REWARD_POLICY ||--o{ REWARD_POLICY_ITEM : grants
  ITEM_DEFINITION ||--o{ REWARD_POLICY_ITEM : rewarded_as
  NPC_DEFINITION ||--o{ QUEST_DEFINITION : gives
  PLAYER ||--o{ QUEST_RUN : performs
  QUEST_DEFINITION ||--o{ QUEST_RUN : instantiates

  PLAYER ||--o{ OWNED_ASSET : owns
  OWNED_ASSET ||--o{ ASSET_TRANSFER : changes_owner
  OWNED_ASSET ||--o| VEHICLE_INSTANCE : vehicle_detail
  OWNED_ASSET ||--o| GENERATED_ASSET : generated_detail
  OWNED_ASSET ||--o| PROPERTY_INSTANCE : property_detail
  GENERATION_JOB ||--o{ GENERATION_JOB_INPUT : receives
  UPLOADED_FILE ||--o{ GENERATION_JOB_INPUT : supplies
  UPLOADED_FILE ||--o{ GENERATION_ARTIFACT : stores
  GENERATION_JOB ||--o| GENERATION_ARTIFACT : previews
  GENERATION_ARTIFACT ||--o| GENERATED_ASSET : purchased_as
  VEHICLE_TEMPLATE ||--o{ GENERATION_JOB : constrains
  ASSET_STYLE_PROFILE ||--o{ GENERATION_JOB : styles
  ITEM_DEFINITION ||--o{ VEHICLE_TEMPLATE : prices
  VEHICLE_TEMPLATE ||--o{ VEHICLE_INSTANCE : drives
  PLAYER ||--o{ PLAYER_VEHICLE_SELECTION : selects
  WORLD ||--o{ PLAYER_VEHICLE_SELECTION : scopes
  OWNED_ASSET ||--o{ PLAYER_VEHICLE_SELECTION : active_vehicle
  BUSINESS_OPERATION o|--o{ OUTBOX_EVENT : emits
  OWNED_ASSET ||--o{ ASSET_FILE : stores
  UPLOADED_FILE ||--o{ ASSET_FILE : linked_as
  OWNED_ASSET ||--o{ ASSET_MODERATION : reviewed

  GAME_DEFINITION ||--o{ GAME_SESSION : instantiates
  ROOM ||--o{ ROOM_MEMBER : contains
  ROOM ||--o| GAME_SESSION : starts
  GAME_SESSION ||--o{ GAME_PARTICIPANT : includes
  GAME_SESSION ||--o{ GAME_EVENT : validates
  GAME_PARTICIPANT ||--o| GAME_RESULT : receives

  PROPERTY_PARCEL ||--o| PROPERTY_INSTANCE : occupied_by
  PROPERTY_INSTANCE ||--|| SPACE_INSTANCE : contains
  SPACE_INSTANCE ||--o{ PLACED_ASSET : arranges
  OWNED_ASSET ||--o{ PLACED_ASSET : placed_as

  SHOP_OFFER ||--o{ SHOP_PURCHASE : purchased
  PLAYER ||--o{ SHOP_PURCHASE : makes
  PLAYER ||--o{ EQUIPPED_ITEM : equips

  OWNED_ASSET ||--o{ MARKET_LISTING : listed
  MARKET_LISTING ||--o| MARKET_TRADE : completes
  MARKET_TRADE ||--o{ ASSET_LICENSE : grants
  PLAYER ||--o{ CONTENT_REPORT : reports
```

## 5. 공통 핵심 테이블

### 5.1 계정·플레이어

#### `accounts`

- `id`
- `role`: USER, ADMIN
- `status`: ACTIVE, SUSPENDED, DELETED
- `created_at`, `updated_at`

#### `auth_identities`

- `id`, `account_id`
- `provider`: LOCAL, GITLAB
- `provider_subject`: 로컬 로그인 ID 또는 GitLab `sub`
- `password_hash` nullable
- `created_at`, `last_login_at`
- 유일 조건: `(provider, provider_subject)`
- LOCAL만 `password_hash` 필수. GITLAB은 비밀번호를 저장하지 않음.

로컬 계정에서 GitLab 계정을 연결할 때 기존 로그인 상태를 다시 확인한 뒤 같은 `account_id`에 GITLAB identity를 추가한다. 이메일만 같다는 이유로 자동 연결하지 않는다.

#### `players`

- `id`, `account_id`
- `nickname`
- `coin_balance`
- `active_world_id`
- `last_position_json`
- `row_version`
- `created_at`, `updated_at`
- 제약조건: `coin_balance >= 0`

쓰기 API에서 클라이언트가 보낸 `playerId`를 신뢰하지 않는다. 인증 세션에서 플레이어를 결정한다.

#### `auth_sessions`

- `id`, `account_id`
- `token_hash`, `expires_at`, `revoked_at`
- 웹에는 HttpOnly·Secure·SameSite 쿠키를 사용한다.

#### `business_operations`

- `id`, `actor_player_id`, `operation_type`, `idempotency_key`
- `request_hash`, `response_status`, `response_body_json`
- `status`: STARTED, COMMITTED, FAILED
- `created_at`, `completed_at`
- 유일 조건: `(actor_player_id, operation_type, idempotency_key)`

같은 키와 같은 요청이면 기존 응답을 반환한다. 같은 키에 다른 요청 본문이면 `409 IDEMPOTENCY_KEY_REUSED`를 반환한다. 코인·아이템·소유권이 움직인 작업은 만료·삭제하지 않는다.

### 5.2 코인

#### `coin_transactions`

- `id`, `player_id`
- `amount`: 수입 양수, 지출 음수
- `reason_type`: QUEST_REWARD, GAME_REWARD, SHOP_PURCHASE, VEHICLE_SAVE, TAXI_FARE, PROPERTY_BUY, PROPERTY_SELL, MARKET_BUY, MARKET_SELL, CREATOR_ROYALTY, REFUND, ADMIN_ADJUSTMENT
- `reason_id`
- `balance_after`
- `business_operation_id`, `leg_type`
- `created_at`
- 유일 조건: `(business_operation_id, leg_type, player_id)`

잔액 직접 수정 금지. 서비스가 `players.coin_balance` 변경과 원장 추가를 하나의 DB 트랜잭션으로 실행한다. 과거 원장을 수정하지 않고 취소 거래를 추가한다.

#### `coin_holds`

- `id`, `player_id`, `business_operation_id`
- `amount`
- `status`: HELD, CAPTURED, RELEASED, EXPIRED
- `expires_at`, `captured_at`, `released_at`
- 유일 조건: `business_operation_id`
- 제약조건: `amount > 0`

사용 가능 코인은 `coin_balance - HELD 합계`다. hold 생성은 player 행을 잠근 뒤 사용 가능액을 원자적으로 검사한다. hold 상태 전이는 현재 상태를 조건으로 한 CAS UPDATE로 한 번만 처리한다. 상점·부동산·거래소처럼 짧은 작업은 일반 DB 트랜잭션으로 즉시 결제한다. MVP 3 자동차 생성은 미리보기까지 무료이고 저장 시 즉시 결제하므로 `coin_holds`를 사용하지 않는다. 향후 생성 시작 자체가 유료인 장기 작업에만 hold를 적용한다.

### 5.3 아이템·인벤토리

#### `item_definitions`

- `id`, `code`, `name`
- `item_type`: RESOURCE, CONSUMABLE, COSMETIC, FURNITURE, VEHICLE_TEMPLATE
- `stackable`, `tradable`
- `base_price`
- `metadata_json`
- `introduced_version_id`, `retired_version_id` nullable, `status`
- 유일 조건: `code`

아이템 코드는 전역 불변 식별자다. 사용한 코드를 다른 의미로 재사용하지 않는다.

#### `inventory_stacks`

- `player_id`, `item_definition_id`
- `quantity`, `reserved_quantity`, `row_version`
- 유일 조건: `(player_id, item_definition_id)`
- 제약조건: `quantity >= 0`, `0 <= reserved_quantity <= quantity`

#### `item_transactions`

- `id`, `player_id`, `item_definition_id`
- `quantity_delta`
- `reason_type`, `reason_id`
- `business_operation_id`, `leg_type`, `created_at`
- 유일 조건: `(business_operation_id, leg_type, player_id, item_definition_id)`

과일, 미끼, 일반 소모품은 수량형으로 관리한다.

### 5.4 고유 자산·소유권

#### `owned_assets`

- `id`
- `asset_type`: VEHICLE, PROPERTY, GENERATED_ART, UNIQUE_FURNITURE, UNIQUE_COSMETIC
- `template_item_id` nullable
- `creator_player_id` nullable
- `owner_player_id`
- `lifecycle_status`: PENDING, ACTIVE, SUSPENDED, BURNED
- `tradable`
- `row_version`
- `created_at`, `updated_at`

#### `asset_transfers`

- `id`, `asset_id`
- `from_player_id`, `to_player_id`
- `transfer_type`: CREATE, PURCHASE, SALE, GIFT, ADMIN_RECOVERY
- `business_operation_id`
- `created_at`

고유 자산은 복사하지 않는다. 소유자 변경과 이전 기록을 함께 저장한다.

장착·배치·판매 상태를 `owned_assets`에 중복 저장하지 않는다. 각각 `equipped_items`, `placed_assets`, ACTIVE `market_listings` 존재 여부로 판단한다. 소유권 판매 등록 시 장착·배치 여부를 검사하지만 사용권 판매는 원본 사용을 막지 않는다.

## 5.5 월드·수집

#### `worlds`

- `id`, `code`, `name`, `content_version_id`, `status`
- 유일 조건: `(content_version_id, code)`

#### `world_sessions`

- `id`, `world_id`, `player_id`
- `status`: ACTIVE, CLOSED, EXPIRED
- `position_json`, `last_sequence_no`, `started_at`, `last_seen_at`

#### `collectible_spawns`

- `id`, `world_id`, `location_id`, `item_definition_id`
- `position_json`, `respawn_rule_json`, `active_from`, `active_until`

#### `player_collect_events`

- `id`, `world_session_id`, `player_id`, `spawn_id`
- `spawn_cycle_key`, `sequence_no`, `collected_at`
- 유일 조건: `(player_id, spawn_id, spawn_cycle_key)`

수집 성공 시 수집 이벤트, 인벤토리 증가, 아이템 원장을 하나의 트랜잭션으로 처리한다. 서버는 세션, 스폰 활성 상태, 순번, 최소 이동 시간을 검사한다.

## 6. 콘텐츠·퀘스트·게임 정의

#### `content_versions`

- `id`, `version`, `status`: DRAFT, PUBLISHED, RETIRED
- `published_at`

PUBLISHED 버전에 연결된 퀘스트·게임·보상 정책은 수정하지 않는다. 변경은 새 DRAFT 버전을 만든 뒤 PUBLISHED로 전환한다.

퀘스트·경기 시작 시 사용한 `content_version_id`를 실행 데이터에 고정한다. 규칙 변경 후에도 진행 중인 사용자는 기존 목표·보상으로 완료하고, 새 실행부터 최신 버전을 사용한다.

#### `locations`

- `id`, `world_id`, `code`, `name`, `location_type`
- `world_position_json`, `metadata_json`
- `content_version_id`
- 유일 조건: `(content_version_id, world_id, code)`

#### `npc_definitions`

- `id`, `code`, `name`, `location_id`
- `dialogue_config_json`, `content_version_id`
- 유일 조건: `(content_version_id, code)`

#### `reward_policies`

- `id`, `code`, `content_version_id`
- `reward_type`: FIXED, SCORE_FORMULA, RANK_TABLE
- `formula_config_json`
- `max_coin_reward`
- 유일 조건: `(content_version_id, code)`

#### `reward_policy_items`

- `reward_policy_id`, `item_definition_id`, `quantity`
- 유일 조건: `(reward_policy_id, item_definition_id)`

#### `quest_definitions`

- `id`, `code`, `title`, `npc_id`
- `repeat_type`: ONCE, UNLIMITED, DAILY, WEEKLY
- `objective_config_json`
- `reward_policy_id`
- `content_version_id`, `status`
- `prerequisite_config_json`, `available_from`, `available_until`
- 유일 조건: `(content_version_id, code)`

#### `quest_runs`

- `id`, `player_id`, `quest_definition_id`
- `attempt_no`
- `cycle_key`: 일일·주간 반복 주기 식별자
- `status`: ACCEPTED, IN_PROGRESS, READY_TO_CLAIM, CLAIMED, FAILED, EXPIRED
- `progress_json`
- `content_version_id`
- `accepted_at`, `claimed_at`
- 유일 조건: `(player_id, quest_definition_id, attempt_no)`

반복 규칙별 중복 방지:

- ONCE: `(player_id, quest_definition_id)` 유일
- DAILY/WEEKLY: `(player_id, quest_definition_id, cycle_key)` 유일
- UNLIMITED: `attempt_no` 증가 허용

#### `game_definitions`

- `id`, `code`, `name`, `location_id`
- `min_players`, `max_players`, `time_limit_seconds`
- `rule_config_json`, `control_config_json`
- `reward_policy_id`, `content_version_id`, `status`
- 유일 조건: `(content_version_id, code)`

JSON에는 게임별 다른 설정만 둔다. 점수, 순위, 보상, 상태처럼 조회·검증할 값은 정규 컬럼으로 유지한다.

## 7. AI 생성 자산

#### `uploaded_files`

- `id`, `uploader_player_id`
- `purpose`: GENERATION_SOURCE, GENERATION_RESULT, THUMBNAIL
- `storage_key`, `mime_type`, `size_bytes`, `checksum`
- `width_px`, `height_px`
- `scan_status`: PENDING, CLEAN, REJECTED
- `created_at`, `expires_at`

원본과 임시 결과는 저장하지 않으면 7일 후 삭제한다. object storage에는 사용자 입력 경로와 worker 결과 경로를 분리하고, DB에는 실제 파일 대신 저장 키와 무결성 정보를 기록한다.

#### `vehicle_templates`

- `id`, `template_item_id`
- `code`, `version`
- `physics_config_json`, `attachment_config_json`, `limit_config_json`
- `status`: DRAFT, ACTIVE, RETIRED
- 유일 조건: `(code, version)`

자동차 템플릿이 바퀴·좌석·충돌·속도·가속·조향을 제공한다. 생성 GLB는 외형으로만 사용하며 성능을 결정하지 않는다. 저장 가격은 `template_item_id`가 가리키는 서버 상품 설정에서 조회한다.

#### `asset_style_profiles`

- `id`, `code`, `version`
- `shader_config_json`, `material_config_json`, `palette_config_json`
- `status`: DRAFT, ACTIVE, RETIRED
- 유일 조건: `(code, version)`

생성 당시 스타일 프로필 버전을 고정해 셰이더·재질 규칙이 바뀌어도 과거 결과를 재현하고 설명할 수 있게 한다.

#### `generation_jobs`

- `id`, `requester_player_id`
- `job_type`: IMAGE_TO_VEHICLE, IMAGE_TO_FURNITURE, IMAGE_TO_COSMETIC
- `vehicle_template_id`, `style_profile_id`
- `model_name`, `model_version`
- `status`: QUEUED, PREPROCESSING, GENERATING, STYLING, OPTIMIZING, VALIDATING, SUCCEEDED, FAILED, TIMEOUT, CANCELLED
- `progress_percent`, `error_code`, `attempt_count`, `cancel_requested_at`
- `leased_by`, `lease_token_hash`, `lease_expires_at`, `heartbeat_at`
- `request_operation_id`
- `created_at`, `started_at`, `finished_at`

#### `generation_job_inputs`

- `generation_job_id`, `uploaded_file_id`
- `view_role`: FRONT, BACK, LEFT, RIGHT
- 유일 조건: `(generation_job_id, view_role)`, `(generation_job_id, uploaded_file_id)`

FRONT는 필수이며 BACK·LEFT·RIGHT는 선택이다. 모든 파일은 같은 사용자의 CLEAN 상태여야 한다. 서로 다른 자동차, 잘린 피사체, 다중 피사체는 전처리에서 실패시킨다.

#### `generation_artifacts`

- `id`, `generation_job_id`
- `model_file_id`, `thumbnail_file_id`
- `validation_status`: PENDING, PASSED, FAILED
- `validation_report_json`
- `polygon_count`, `file_size_bytes`, `width_m`, `height_m`, `length_m`
- `created_at`, `expires_at`
- 유일 조건: `generation_job_id`

artifact는 결제 전 미리보기용 임시 결과다. GLB 형식, NaN, 축, 바닥, 크기, 8만 폴리곤 상한, 파일 크기, 템플릿 연결 가능 여부를 모두 통과해야 저장할 수 있다.

#### `generated_assets`

- `owned_asset_id`
- `generation_job_id`, `generation_artifact_id`
- `generation_metadata_json`
- 유일 조건: `generation_job_id`

저장 명령은 generation job과 artifact를 잠근 뒤에만 실행한다. 성공할 때 `owned_assets`, `generated_assets`, `vehicle_instances`, `asset_files`, `asset_transfers`, 코인 원장을 같은 트랜잭션에서 생성하고 영구 GLB의 `expires_at`을 해제한다. 만료 정리는 구매되지 않은 artifact만 삭제한다. 같은 작업 결과는 한 번만 구매할 수 있다.

#### `asset_files`

- `asset_id`, `uploaded_file_id`
- `file_role`: GLB, THUMBNAIL
- 유일 조건: `(asset_id, file_role)`

원본 이미지의 계보는 `generated_assets → generation_jobs → generation_job_inputs`로 추적한다. 영구 자산에는 검사를 통과한 GLB와 썸네일만 연결한다.

#### `asset_moderations`

- `id`, `asset_id`
- `status`: PENDING, APPROVED, REJECTED, HIDDEN
- `reason_code`, `reviewer_account_id`, `reviewed_at`

MVP 3에서 구매한 자동차는 기본 비공개다. 본인 사용에는 자동 파일 검증 통과가 필요하고, 공개·판매는 MVP 4의 콘텐츠 검수 통과 후에만 허용한다.

생성 작업은 API 서버 내부에서 직접 실행하지 않는다. 별도 worker가 queue에서 처리한다. DB 커밋 후 작업 발행 누락을 막기 위해 `outbox_events`를 사용한다. 사용자당 RUNNING 계열 작업은 1개로 제한하고 생성 횟수·대기시간 제한은 서버 설정으로 관리한다.

초기에는 NVIDIA GPU가 있는 지정 PC 1대를 worker로 사용한다. worker가 서버에 outbound 방식으로 작업을 요청하며 브라우저가 worker에 직접 접근하지 않는다. 시스템 오류는 최대 2회 재시도한다. worker 종료·heartbeat 만료·GLB 검증 실패가 계속되면 TIMEOUT 또는 FAILED 처리한다. 미리보기 전에는 코인을 차감하지 않으므로 실패 환불은 발생하지 않는다. 외부 AI 서비스로 자동 전환하지 않는다.

#### `outbox_events`

- `id`, `business_operation_id` nullable
- `event_type`, `aggregate_type`, `aggregate_id`
- `payload_json`, `status`, `attempt_count`
- `available_at`, `processed_at`, `last_error`

## 8. 차량·부동산·꾸미기

#### `vehicle_instances`

- `owned_asset_id`, `vehicle_template_id`
- `appearance_config_json`

차량 성능은 버전이 고정된 `vehicle_templates`에서 읽는다. 생성 결과나 클라이언트 입력으로 속도·가속·조향을 바꾸지 않는다.

#### `player_vehicle_selections`

- `player_id`, `world_id`, `vehicle_asset_id`
- `updated_at`
- 유일 조건: `(player_id, world_id)`

선택 시 현재 소유자, VEHICLE 유형, ACTIVE 상태를 검사한다. 자산 소유권이 이전되거나 비활성화되면 선택을 해제한다.

#### `property_parcels`

- `id`, `location_id`, `parcel_code`
- `bounds_json`, `base_price`
- `sale_status`: AVAILABLE, RESERVED, DISABLED
- 유일 조건: `parcel_code`

영구 점유 여부는 `property_instances` 존재로 판단한다. `sale_status`는 최초 분양 중 임시 예약과 운영 중단만 표현한다.

#### `property_instances`

- `owned_asset_id`
- `parcel_id`
- `property_type`, `build_limit_config_json`
- 유일 조건: `parcel_id`

#### `space_instances`

- `id`, `property_asset_id`
- `space_type`, `layout_version`

#### `placed_assets`

- `id`, `space_id`
- `owned_asset_id` nullable, `item_definition_id` nullable
- `position_json`, `rotation_json`, `scale_json`
- `row_version`
- 둘 중 정확히 하나만 존재하도록 CHECK
- 고유 자산 사용 시 `owned_asset_id` 유일

수량형 가구를 배치할 때 인벤토리에서 1개 차감하고 placement가 그 1개를 대표한다. 회수하면 placement 삭제와 인벤토리 1개 복구를 한 트랜잭션으로 처리한다. 고유 가구는 수량 차감 없이 소유권과 배치 관계만 검사한다.

#### `equipped_items`

- `player_id`, `slot`
- `item_definition_id` nullable
- `owned_asset_id` nullable
- 유일 조건: `(player_id, slot)`
- 두 자산 FK 중 정확히 하나만 존재하도록 CHECK

장착 전 해당 사용자가 수량형 아이템을 1개 이상 보유했거나 고유 자산을 소유했는지 검사한다. 수량형 장착 시 `reserved_quantity`를 1 증가시키고 해제 시 감소시킨다. 소비·판매는 `quantity - reserved_quantity` 범위에서만 허용한다. 슬롯과 아이템 유형 호환성도 서버가 검사한다.

배치·장착·판매 상태는 동시에 성립할 수 없다. 판매 등록 시 배치와 장착을 해제하거나 등록을 거절한다.

## 9. 상점·교통

#### `shop_offers`

- `id`
- `grant_type`: STACK_ITEM, UNIQUE_ASSET
- `grant_definition_id`
- `coin_price`, `stock_limit`
- `sold_quantity`
- `starts_at`, `ends_at`, `status`
- `content_version_id`

#### `shop_purchases`

- `id`, `player_id`, `shop_offer_id`
- `quantity`, `total_price`
- `business_operation_id`, `coin_transaction_id`

한정 재고 상품은 offer 행을 잠근 상태에서 `sold_quantity`를 원자적으로 증가시킨다.

#### `transport_services`

- `id`, `code`, `transport_type`: TAXI, DUCK_BOAT, SHIP
- `origin_location_id`, `destination_location_id`
- `fare_rule_json`, `status`

#### `transport_rides`

- `id`, `player_id`, `transport_service_id`
- `charged_fare`, `charge_coin_transaction_id`, `refund_coin_transaction_id` nullable
- `status`: REQUESTED, CHARGED, IN_PROGRESS, COMPLETED, CANCELLED, REFUNDED, FAILED
- `business_operation_id`, `started_at`, `completed_at`

클라이언트가 가격을 제출하지 않는다. 서버가 현재 상품·노선 규칙으로 가격을 계산한다.

교통 완료는 서버 타이머·도착 이벤트로 확정한다. 클라이언트가 완료 여부를 직접 결정하지 않는다. 출발 전 실패는 전액 환불, 출발 후 이탈은 서비스별 환불 정책을 적용한다.

## 10. 멀티플레이·게임 결과

#### `rooms`

- `id`, `game_definition_id`, `host_player_id`
- `status`: WAITING, STARTING, PLAYING, FINISHED, CLOSED
- `capacity`, `join_code`, `created_at`

#### `room_members`

- `room_id`, `player_id`
- `member_status`: JOINED, READY, PLAYING, DISCONNECTED, LEFT, KICKED
- `joined_at`, `join_sequence`
- 유일 조건: `(room_id, player_id)`
- 유일 조건: `(room_id, join_sequence)`

#### `game_sessions`

- `id`, `game_definition_id`, `room_id` nullable
- `mode`: SOLO, MULTIPLAYER
- `content_version_id`
- `status`: CREATED, COUNTDOWN, RUNNING, FINISHING, FINISHED, CANCELLED
- `started_at`, `ended_at`

#### `game_participants`

- `id`, `game_session_id`, `player_id`
- `selected_asset_id` nullable
- `status`: JOINED, READY, PLAYING, DISCONNECTED, FINISHED, FORFEITED
- `joined_at`, `finished_at`
- 유일 조건: `(game_session_id, player_id)`

#### `game_events`

- `id`, `game_session_id`, `participant_id`
- `event_type`, `sequence_no`, `event_payload_json`
- `server_received_at`
- 유일 조건: `(participant_id, sequence_no)`

매 프레임 위치를 DB에 저장하지 않는다. 득점, 체크포인트, 완주, 탈락처럼 결과 검증에 필요한 이벤트만 저장한다.

#### `game_results`

- `id`, `game_session_id`, `participant_id`
- `score`, `rank`, `duration_ms`
- `result_stats_json`
- `coin_reward`, `coin_transaction_id`
- 유일 조건: `(game_session_id, participant_id)`

서버가 경기 상태·순위·보상을 확정한다. 클라이언트는 입력과 표시를 담당한다.

방장이 나가도 방은 유지하고 가장 먼저 들어온 READY 멤버에게 표시용 host 역할만 넘긴다. 서버가 경기 소유자이므로 경기 권한은 이동하지 않는다. 연결이 끊기면 짧은 재접속 유예 후 게임별 이탈 정책을 적용한다. 동점·몰수·부분 보상 규칙은 `game_definitions.rule_config_json`에 버전 고정한다.

재접속 유예는 기본 20초다. 레이싱·축구는 유예 종료 후 AI 대체 또는 기권, 1대1 게임은 기권패 처리한다. 서버 전체 장애로 경기 결과를 확정할 수 없으면 경기를 무효화하고 참가비가 있다면 환불한다.

WebSocket 메시지는 `{type, sessionId, sequenceNo, clientTime, payload}` 형식을 사용한다. 서버는 ack와 증가하는 `sequenceNo`를 반환한다. 재접속 시 마지막 ack 이후 중요 이벤트 또는 최신 상태 스냅샷을 보낸다.

## 11. 거래소·창작물 사용권

#### `market_listings`

- `id`, `asset_id`, `seller_player_id`
- `listing_type`: OWNERSHIP_TRANSFER, USAGE_LICENSE
- `price`
- `status`: ACTIVE, SOLD, CANCELLED, EXPIRED, SUSPENDED
- `row_version`, `created_at`, `expires_at`
- 한 자산의 ACTIVE 소유권 판매 글은 최대 1개

#### `market_trades`

- `id`, `listing_id`, `buyer_player_id`, `seller_player_id`
- `price`, `seller_amount`, `creator_royalty`, `platform_fee`
- `buyer_coin_transaction_id`, `seller_coin_transaction_id`
- `creator_coin_transaction_id` nullable
- `business_operation_id`, `created_at`

#### `asset_licenses`

- `id`, `source_asset_id`, `licensee_player_id`
- `license_type`: PERSONAL_USE, REUSABLE_COPY
- `source_trade_id`, `status`, `granted_at`, `expires_at` nullable
- 유일 조건: `(source_asset_id, licensee_player_id, license_type)`

#### `content_reports`

- `id`, `reporter_player_id`
- `target_type`, `target_id`, `reason_code`, `details`
- `status`, `created_at`, `resolved_at`

소유권 판매와 사용권 판매를 구분한다. 사용권 구매에서는 원본 소유자가 바뀌지 않는다. 소유권 이전이 확정되면 기존 소유자가 등록한 ACTIVE 사용권 판매 글은 같은 트랜잭션에서 취소한다. 새 소유자가 다시 등록해야 한다. 판매 글 생성도 asset 행을 먼저 잠근 뒤 현재 소유자를 검사한다. 소유권 이전은 같은 asset 잠금 아래 기존 소유자의 ACTIVE 사용권 판매 글을 모두 취소해 동시 등록을 막는다.

사용권 판매량, 만료, 철회, 재판매 허용 정책은 MVP 4에서 확정한다. 현재는 논리 청사진이며 물리 마이그레이션 대상이 아니다.

## 12. API 원칙

- 버전 경로: `/api/v1`
- 사용자 본인 컬렉션 조회는 `/me`를 사용한다. 다른 리소스에 대한 명령도 actor ID는 인증에서 파생하며 요청 본문의 `playerId`를 받지 않는다.
- 코인·아이템·소유권 변경 요청에 `Idempotency-Key` 필수.
- 가격·보상·순위·현재 소유자는 서버가 조회하고 계산.
- 오래 걸리는 AI 생성은 `202 Accepted`와 작업 ID 반환.
- 동시 구매는 DB 행 잠금 또는 `row_version` 낙관적 잠금 사용.
- 오류 형식 통일: `code`, `message`, `requestId`, `details`.
- 거래소·거래 내역처럼 커지는 목록만 커서 페이지네이션 사용. 작은 정적 목록은 일반 배열 반환.
- 관리자 콘텐츠·검수 API는 사용자 API와 권한 분리.
- PostgreSQL partial unique index, JSONB CHECK, 복합 유일 조건은 JPA가 아니라 Flyway SQL로 관리.

## 13. MVP별 API 초안

### MVP 1: 월드

- `GET /api/v1/worlds/{worldCode}/bootstrap`
- `GET /api/v1/locations`
- `GET /api/v1/npcs`
- `PUT /api/v1/me/world-position`

마지막 위치는 서버가 맵 경계와 이동 가능 구역을 검증한다. 실시간 이동 전체를 DB에 기록하지 않는다.

### MVP 2: 퀘스트·수입

- `GET /api/v1/quests`
- `GET /api/v1/me/quest-runs`
- `POST /api/v1/quests/{questCode}/accept`
- `POST /api/v1/collectibles/{spawnId}/collect`
- `POST /api/v1/quest-runs/{runId}/claim`
- `GET /api/v1/me/inventory`
- `GET /api/v1/me/wallet`
- `GET /api/v1/me/coin-transactions`

보상 요청에는 코인 값을 넣지 않는다. 서버가 퀘스트 정의와 인벤토리를 읽고 보상을 계산한다.

### MVP 3: AI 자동차

- `POST /api/v1/uploads/presign`
- `POST /api/v1/uploads/{fileId}/finalize`
- `POST /api/v1/generation-jobs`
- `GET /api/v1/generation-jobs/{jobId}`
- `POST /api/v1/generation-jobs/{jobId}/retry`
- `POST /api/v1/generation-jobs/{jobId}/cancel`
- `POST /api/v1/generation-jobs/{jobId}/save`
- `GET /api/v1/me/assets?type=VEHICLE`
- `PUT /api/v1/me/worlds/{worldId}/active-vehicle`
- worker 전용 `POST /internal/v1/generation-jobs/claim`
- worker 전용 `POST /internal/v1/generation-jobs/{jobId}/heartbeat`
- worker 전용 `POST /internal/v1/generation-jobs/{jobId}/complete`
- worker 전용 `POST /internal/v1/generation-jobs/{jobId}/fail`

생성 요청은 `inputs: [{fileId, viewRole}]`을 받는다. FRONT 1장은 필수이고 BACK·LEFT·RIGHT는 선택이다. 서버는 파일 소유권·CLEAN 상태·중복 방향·동시 작업 제한을 검사하고 `202 Accepted`로 작업 ID를 반환한다. 상태 조회는 진행률, 오류 코드, 자동 검사 결과와 권한이 제한된 임시 미리보기 URL을 반환한다.

저장은 `Idempotency-Key`가 필수인 경제 명령이다. 서버가 현재 템플릿 가격을 계산하고 SUCCEEDED·검사 통과·미구매 작업인지 확인한 뒤 코인 차감, 원장, 고유 자산, 차량 상세, 소유권 생성까지 한 트랜잭션으로 처리한다. 생성과 미리보기는 무료이며 저장에 성공할 때만 코인을 차감한다.

취소는 QUEUED면 즉시 완료하고 실행 중이면 `cancel_requested_at`을 기록한다. worker는 heartbeat 응답에서 취소 요청을 확인한다. 시스템 오류로 실패한 작업만 최대 2회 재시도하며 사용자 변심 재생성은 별도 생성 횟수 제한을 적용한다.

worker API는 사용자 세션과 분리된 service identity를 사용한다. 초기에는 회전 가능한 worker credential과 TLS를 적용하고, claim 응답의 lease token·worker ID가 일치할 때만 heartbeat·완료·실패를 허용한다. 결과 파일 업로드는 해당 작업과 경로가 제한된 signed URL만 발급한다.

### MVP 4: 창작 거래소

- `GET /api/v1/market/listings`
- `GET /api/v1/market/listings/{listingId}`
- `POST /api/v1/market/listings`
- `DELETE /api/v1/market/listings/{listingId}`
- `POST /api/v1/market/listings/{listingId}/purchase`
- `GET /api/v1/me/market/trades`
- `GET /api/v1/me/licenses`
- `POST /api/v1/reports`

구매 요청에는 가격·판매자·소유자를 넣지 않는다. 화면의 가격이 바뀌었으면 서버가 `409 PRICE_CHANGED`와 현재 가격을 반환하고 사용자가 다시 확인한다.

거래소 구매에는 `If-Match: "{listingVersion}"` 헤더를 보낸다. 버전이 다르면 결제하지 않고 `409 PRICE_CHANGED` 또는 `409 STALE_VERSION`을 반환한다. 가격은 서버 DB 값만 사용한다.

구매자와 판매자가 같으면 `422 SELF_PURCHASE_NOT_ALLOWED`로 거절한다. creator와 seller가 같은 정상 판매는 허용하되 정산 leg만 합쳐 중복 지급하지 않는다.

### MVP 5: 집·부동산

- `GET /api/v1/properties`
- `GET /api/v1/properties/{propertyId}`
- `POST /api/v1/property-parcels/{parcelId}/purchase`
- `GET /api/v1/me/properties`
- `GET /api/v1/spaces/{spaceId}/placements`
- `POST /api/v1/spaces/{spaceId}/placements`
- `PATCH /api/v1/placements/{placementId}`
- `DELETE /api/v1/placements/{placementId}`

### MVP 6: 생활·치장

- `GET /api/v1/shop/offers`
- `POST /api/v1/shop/purchases`
- `GET /api/v1/me/equipment`
- `PUT /api/v1/me/equipment/{slot}`
- `DELETE /api/v1/me/equipment/{slot}`

### MVP 7: 콘텐츠 확장

- `GET /api/v1/transport-services`
- `POST /api/v1/transport-services/{serviceId}/rides`
- 교통 완료는 서버 내부 처리. 클라이언트 완료 API 없음.
- 추가 활동은 `game_definitions`, `game_sessions`, `game_results` 재사용

### MVP 8: 게임·멀티플레이

- `POST /api/v1/rooms`
- `POST /api/v1/rooms/{roomId}/join`
- `POST /api/v1/rooms/{roomId}/leave`
- `POST /api/v1/rooms/{roomId}/start`
- `GET /api/v1/game-sessions/{sessionId}`
- `GET /api/v1/me/game-results`
- `GET /api/v1/games/{gameCode}/rankings`
- WebSocket `/ws/v1/rooms/{roomId}`: 참가, 준비, 입력, 중요 이벤트, 상태 스냅샷

클라이언트가 최종 점수·순위·보상 코인을 직접 저장하는 API는 만들지 않는다.

## 13.1 핵심 명령 계약

| 명령 | 클라이언트 입력 | 서버 계산·검증 | 잠금 순서 | 성공 결과 |
|---|---|---|---|---|
| 퀘스트 보상 | `runId` | 상태, 목표 수량, 보상 정책 | quest run → inventory → player wallet | 목표 아이템 차감, 보상 아이템·코인 원장, CLAIMED |
| 상점 구매 | `offerId`, `quantity` | 현재 가격, 판매 기간, 재고 | offer → player wallet → inventory/asset | 결제 원장, 아이템 지급 |
| AI 자동차 저장 | `jobId` | SUCCEEDED, 검사 통과, 미구매, 템플릿 가격, 현재 소유자 | generation job → artifact → player wallet | 결제 원장, 고유 자산·차량·소유권 기록 |
| 최초 부동산 구매 | `parcelId` | 분양 가능, 서버 가격 | parcel → buyer wallet | 자산·부동산 생성, 소유권 기록 |
| 거래소 구매 | `listingId`, `If-Match` | ACTIVE, 현재 소유자, 서버 가격·버전 | listing → asset → 관련 wallet UUID 오름차순 | 결제·정산 원장, 소유권/사용권 처리 |
| 게임 보상 | `sessionId` | 서버 결과, 정책, 지급 여부 | game result → player wallet | 결과와 코인 원장 연결 |

모든 경제 명령은 인증 사용자와 `Idempotency-Key`를 사용한다. 코인·아이템 원장은 `business_operation_id` 아래 여러 leg를 기록한다. seller와 creator가 같으면 판매 대금과 로열티 계산 항목은 유지하되 실제 입금 원장은 `SELLER_AND_CREATOR` 한 leg로 합산해 중복 지급을 막는다. 이때 `seller_coin_transaction_id`가 합산 원장을 참조하고 `creator_coin_transaction_id`는 NULL이다. 서로 다를 때만 두 입금 원장을 각각 참조한다. 여러 wallet은 역할이 아니라 player UUID 오름차순으로 잠근다. 존재하지 않는 inventory stack은 UPSERT와 복합 유일 조건으로 생성한다.

### 핵심 요청·응답 예시

```http
POST /api/v1/quest-runs/{runId}/claim
Idempotency-Key: 018f...

201 Created
{
  "operationId": "...",
  "questRunStatus": "CLAIMED",
  "consumedItems": [{"itemCode":"FRUIT","quantity":10}],
  "grantedItems": [{"itemCode":"FISHING_BAIT","quantity":2}],
  "grantedCoins": 100,
  "coinBalance": 350
}
```

```http
POST /api/v1/generation-jobs/{jobId}/save
Idempotency-Key: 018f...

201 Created
{
  "operationId": "...",
  "assetId": "...",
  "vehicleTemplateVersion": "seoul-car-v1",
  "chargedCoins": 500,
  "coinBalance": 700
}
```

```http
POST /api/v1/market/listings/{listingId}/purchase
Idempotency-Key: 018f...
If-Match: "7"

201 Created
{
  "operationId": "...",
  "tradeId": "...",
  "assetId": "...",
  "listingStatus": "SOLD",
  "coinBalance": 1200
}
```

AI 생성 시작은 `202 Accepted`, 삭제·취소 성공은 `204 No Content`, 생성·구매 성공은 `201 Created`, 조회 성공은 `200 OK`를 사용한다.

## 13.2 공통 오류 계약

| HTTP | 코드 예시 | 의미 | 재시도 |
|---|---|---|---|
| 400 | `INVALID_REQUEST`, `INVALID_VIEW_SET`, `UNSUPPORTED_FILE` | 형식·범위·입력 방향·파일 오류 | 수정 후 가능 |
| 401 | `AUTH_REQUIRED` | 인증 없음·만료 | 재인증 후 가능 |
| 403 | `NOT_OWNER` | 소유권·권한 없음 | 불가 |
| 404 | `RESOURCE_NOT_FOUND` | 대상 없음 | 불가 |
| 409 | `ALREADY_CLAIMED`, `ALREADY_PURCHASED`, `PRICE_CHANGED`, `ASSET_BUSY`, `JOB_NOT_RETRYABLE`, `STALE_VERSION` | 현재 상태 충돌 | 최신 상태 조회 후 가능 |
| 422 | `ARTIFACT_NOT_READY`, `QUEST_NOT_READY`, `INSUFFICIENT_COIN`, `INVALID_STATE_TRANSITION` | 업무 규칙 불충족 | 조건 충족 후 가능 |
| 429 | `RATE_LIMITED`, `GENERATION_LIMIT_EXCEEDED` | 반복·동시 생성 제한 초과 | 대기 후 가능 |

시간은 UTC ISO-8601, 코인은 정수형, ID는 UUID를 기본으로 한다. 목록 응답은 `items`, `nextCursor` 형식을 사용한다.

## 14. 개발자도구 조작 방지 기준

브라우저 코드·화면·요청은 사용자가 바꿀 수 있다. 이를 숨기려 하지 않고 서버가 신뢰하지 않는다.

금지 API 예시:

- `POST /coins/add`
- `PATCH /players/{id}/balance`
- `POST /games/result`에 클라이언트가 `rewardCoins`, `rank` 제출
- `POST /market/purchase`에 클라이언트가 `sellerId`, `price`, `ownerId` 확정

서버 검증:

- 인증 세션의 사용자와 대상 자원의 소유자 일치
- 상태 전이 허용 여부 확인
- 보유 코인·아이템·퀘스트 진행 조건 확인
- 중복 키와 이벤트 순번 확인
- 요청 빈도 제한
- 거래 중 행 잠금과 DB 제약조건 적용
- 보상 상한과 비정상 게임 시간 검사
- 카메라 프레임은 클라이언트 MediaPipe에서 처리하고 서버에 업로드하지 않음

보안 한계도 명시한다. 클라이언트 MediaPipe만 사용하는 솔로 게임에서는 실제 몸동작 여부를 서버가 완전히 증명할 수 없다. 서버는 세션 시간, 이벤트 순서·빈도, 물리적으로 불가능한 점수, 일일 보상 상한을 검증한다. 경쟁성과 경제 영향이 큰 게임은 서버가 입력을 받아 점수 상태를 직접 계산한다. 화면 조작과 직접 코인 변경은 차단할 수 있지만 브라우저 자동화까지 완전히 제거한다고 약속하지 않는다.

## 14.1 주요 상태 전이

| 대상 | 허용 전이 | 전이 주체·조건 |
|---|---|---|
| 퀘스트 | ACCEPTED → IN_PROGRESS → READY_TO_CLAIM → CLAIMED | 서버가 이벤트와 인벤토리로 판단 |
| 생성 작업 | QUEUED → PREPROCESSING → GENERATING → STYLING → OPTIMIZING → VALIDATING → SUCCEEDED | worker lease 소유자만 진행. 어느 실행 상태에서도 제한 횟수 내 재시도 후 FAILED/TIMEOUT, 취소 요청 시 CANCELLED |
| 생성 artifact | PENDING → PASSED/FAILED | 서버가 GLB 규격·크기·폴리곤·축·NaN·템플릿 연결 가능 여부 검사 |
| 생성 자산 | PENDING → ACTIVE/SUSPENDED | 저장 트랜잭션과 파일 검사로 본인 사용 ACTIVE. 공개·판매는 별도 moderation APPROVED 필요 |
| 판매 글 | ACTIVE → SOLD/CANCELLED/EXPIRED/SUSPENDED | 구매 트랜잭션, 판매자 취소, 서버 만료, 관리자 제재 |
| 방 | WAITING → STARTING → PLAYING → FINISHED/CLOSED | 서버가 정원·READY·게임 상태 확인 |
| 탑승 | REQUESTED → CHARGED → IN_PROGRESS → COMPLETED | 서버가 결제·출발·도착 확정. 실패 시 REFUNDED/FAILED |

업로드 finalize는 object storage의 실제 크기·checksum·MIME·해상도를 확인한다. CLEAN 파일만 생성 작업에 사용할 수 있다. 생성 artifact가 PASSED여야 저장할 수 있고, 사용자는 검수 상태를 직접 바꿀 수 없다.

## 15. 먼저 잡아야 할 오류

| 위험 | 방지책 |
|---|---|
| 보상 API 연속 호출 | business operation 유일 조건 + 기존 응답 재사용 |
| 코인 음수·hold 초과 예약 | DB CHECK + player 행 잠금 + 사용 가능액 검사 + hold 상태 CAS 전이 |
| 집·자동차 동시 구매 | 판매 글/자산 행 잠금 + 버전 검사 |
| 같은 자산 중복 판매 | ACTIVE 판매 글 유일 조건 |
| 판매 중인 자산 장착·배치 | 관계 검사 + listing/asset 잠금 + ACTIVE 판매 글 partial unique index |
| 클라이언트가 가격 변경 | 서버가 DB 가격 재조회 |
| 클라이언트가 승리·점수 조작 | 서버 경기 세션에서 결과 계산 |
| 재접속 후 규칙 변경 | 세션에 콘텐츠 버전 고정 |
| AI 생성 실패·중복 요청 | 작업 상태 머신 + idempotency 키 |
| 악성·깨진 3D 파일 | 크기·형식·검사·검수 통과 후 활성화 |
| 원작자 수익 누락 | 거래 한 건에서 구매·판매·로열티 원장 동시 생성 |
| 사용권 구매가 원본 이전으로 처리 | listing_type과 asset_license 분리 |
| 경기 중 이탈 | 게임별 이탈·몰수·부분 보상 정책 저장 |
| JSON 규칙 오류 | JSON Schema 검증 + 콘텐츠 버전 배포 절차 |
| DB 반영 후 작업·알림 발행 실패 | transactional outbox + worker 재시도 |
| 멀티 서버에서 방 상태 분리 | 초기 단일 인스턴스, 확장 시 sticky session + broker/pub-sub |
| 과도한 GLB로 브라우저 정지 | 용량·폴리곤·텍스처·노드·재질 상한과 로드 타임아웃 |

활성 위치의 정본은 `world_sessions.position_json`이다. 세션 종료 또는 체크포인트 도달 때만 `players.last_position_json`을 복구용으로 갱신한다.

초기 멀티플레이 검증 예산은 방당 4명, 서버 인스턴스당 동시 25방, 입력 15Hz, 상태 스냅샷 10Hz다. 부하 테스트 실패 시 입력 빈도 조정 또는 방 서버 분리를 검토한다.

GLB 검사는 별도 worker에서 수행한다. 실패·시간 초과 파일은 ACTIVE 자산에 연결하지 않고 보존 기간 후 정리한다. 초기 queue는 별도 broker를 고정하지 않고 PostgreSQL outbox와 `FOR UPDATE SKIP LOCKED` polling으로 시작할 수 있다.

경제·소유권·경기 결과 테이블은 삭제 cascade를 사용하지 않는다. 계정 삭제는 개인정보를 익명화하고 원장·거래 참조는 유지한다. 임시 방 멤버처럼 감사 가치가 없는 종속 데이터만 제한적으로 cascade한다.

## 16. 개발·배포 구성

초기 2차 MVP:

```text
Docker Compose
└─ PostgreSQL + named volume

호스트 실행
├─ Spring Boot
├─ React/Vite
└─ Python GPU worker
```

PostgreSQL은 백엔드 컨테이너와 분리하고 named volume으로 영구 저장한다. 이후 배포 단계에서 `backend`, `ai-worker`, object storage를 Compose 서비스로 옮긴다. 모델 가중치는 이미지에 포함하지 않고 별도 캐시 볼륨으로 관리한다.

로그인은 Spring Security와 Spring Session JDBC를 사용한다. 2차 MVP는 LOCAL identity로 회원가입·로그인·로그아웃·세션 복원을 구현한다. 이후 GitLab OIDC의 `openid profile email` 범위로 전환하고, 기존 로그인 상태에서 명시적으로 GitLab identity를 연결한다.

## 17. 구현 순서

1. PostgreSQL 마이그레이션 체계, 인증, 공통 오류 형식.
2. `worlds`, 위치, 월드 세션, 수집 스폰·중복 수집 방지.
3. `players`, 코인 원장, 아이템 정의, 수량 인벤토리, idempotency.
4. 퀘스트 정의·실행·보상 청구.
5. 고유 자산과 소유권 이전 기반.
6. 업로드·AI 생성 worker·파일·차량 상세·검수.
7. 방·경기 세션·결과와 WebSocket.
8. 부동산·공간·가구 배치.
9. 상점·치장·교통.
10. 거래소·사용권·제작자 정산·신고.

각 단계에서 필요한 테이블만 실제 생성한다. 논리 ERD와 API 계약은 유지하되 사용성 검증 결과에 따라 상세 컬럼을 바꾼다.

## 18. 완료 기준

- MVP 1~8의 데이터 소유자가 모두 식별됨.
- 모든 코인 증감이 원장으로 추적됨.
- 수량 아이템과 고유 자산이 구분됨.
- 자동차·집·AI 작품의 소유권 이전이 하나의 흐름을 사용함.
- 서버가 퀘스트 보상·게임 결과·가격·소유권을 확정함.
- 중복 요청과 동시 구매가 이중 지급·이중 소유를 만들지 않음.
- 콘텐츠 버전 변경 후에도 과거 경기 결과를 해석할 수 있음.
- 사용권 판매와 소유권 판매가 구분됨.

## 19. 아직 수치만 미확정인 항목

- 퀘스트·게임별 보상액과 일일 상한
- 부동산 공급량, 최초 가격, 재판매 수수료
- 거래소 수수료와 제작자 로열티율
- 게임별 이탈·무승부·부분 보상 정책
- AI 생성 횟수·대기시간 제한과 자동차 저장 가격
- 자산별 사용권 범위

이 값들은 `reward_policies`, 상품·노선·거래 설정으로 관리한다. ERD 구조 변경 없이 조정 가능하다.

## 20. 다음 실제 과제

2차 MVP 구현 전 `business_operations`, `content_versions`, `players`, `coin_transactions`, `item_definitions`, `inventory_stacks`, `item_transactions`, `reward_policies`, `reward_policy_items`, `quest_definitions`, `quest_runs` 11개 테이블의 물리 ERD와 API 요청·응답 예시를 확정한다. 동시에 기존 클라이언트 입력형 코인 보상 로직을 서버 계산형으로 교체한다.
