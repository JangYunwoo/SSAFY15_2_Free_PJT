-- ============================================================================
--  V1 공통 기반 (MVP 3가 의존하는 MVP 2 선행 테이블)
--
--  기준 문서: docs/erd-api-design.md §6~§7, docs/mvp.md §5
--  적용 순서: V1 -> V2 -> V3 -> V4
--  이 파일은 한 방향 마이그레이션이다. 운영 적용 후에는 수정하지 않고
--  후속 버전 파일을 추가한다.
--
--  범위: MVP 3 (AI 자동차)가 실제로 필요로 하는 기반만 만든다.
--        퀘스트(quest_definitions/quest_runs), 인벤토리(inventory_stacks/
--        item_transactions), 수집(collectible_spawns/player_collect_events)은
--        MVP 2 본작업에서 추가한다.
--
--  규약
--   - enum 은 PostgreSQL ENUM 타입이 아니라 VARCHAR + 명명된 CHECK 로 둔다.
--   - 경제·소유권 테이블에는 삭제 cascade 를 쓰지 않는다 (docs/mvp.md:1003).
--   - 시간은 전부 TIMESTAMPTZ(UTC), 코인은 BIGINT, 신규 ID 는 UUID.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 콘텐츠 버전 · 월드
-- ---------------------------------------------------------------------------

CREATE TABLE content_versions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version     VARCHAR(40)  NOT NULL,
    status      VARCHAR(20)  NOT NULL DEFAULT 'DRAFT',
    published_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_content_version UNIQUE (version),
    CONSTRAINT ck_content_version_status CHECK (status IN ('DRAFT', 'PUBLISHED', 'RETIRED'))
);

CREATE TABLE worlds (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    content_version_id UUID        NOT NULL REFERENCES content_versions (id),
    code               VARCHAR(40) NOT NULL,
    name               VARCHAR(80) NOT NULL,
    status             VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_world_version_code UNIQUE (content_version_id, code),
    CONSTRAINT ck_world_status CHECK (status IN ('DRAFT', 'ACTIVE', 'RETIRED'))
);

-- ---------------------------------------------------------------------------
-- 계정 · 인증 · 플레이어
-- ---------------------------------------------------------------------------

CREATE TABLE accounts (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    role       VARCHAR(20) NOT NULL DEFAULT 'USER',
    status     VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_account_role CHECK (role IN ('USER', 'ADMIN')),
    CONSTRAINT ck_account_status CHECK (status IN ('ACTIVE', 'SUSPENDED', 'DELETED'))
);

-- provider_subject: LOCAL 로그인 ID 또는 OAuth sub. 비밀번호 원문은 저장하지 않는다.
CREATE TABLE auth_identities (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id       UUID         NOT NULL REFERENCES accounts (id),
    provider         VARCHAR(20)  NOT NULL,
    provider_subject VARCHAR(255) NOT NULL,
    password_hash    VARCHAR(255),
    last_login_at    TIMESTAMPTZ,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_auth_identity_provider_subject UNIQUE (provider, provider_subject),
    CONSTRAINT ck_auth_identity_provider CHECK (provider IN ('LOCAL', 'GITLAB')),
    CONSTRAINT ck_auth_identity_local_password CHECK (provider <> 'LOCAL' OR password_hash IS NOT NULL)
);

CREATE INDEX ix_auth_identities_account ON auth_identities (account_id);

-- coin_balance 는 빠른 조회용 현재값이다. 모든 변경 근거는 coin_transactions 에 남는다.
CREATE TABLE players (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id    UUID        NOT NULL REFERENCES accounts (id),
    nickname      VARCHAR(20) NOT NULL,
    coin_balance  BIGINT      NOT NULL DEFAULT 0,
    last_position JSONB,
    row_version   BIGINT      NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_player_account UNIQUE (account_id),
    CONSTRAINT uq_player_nickname UNIQUE (nickname),
    CONSTRAINT ck_player_coin_balance CHECK (coin_balance >= 0),
    CONSTRAINT ck_player_row_version CHECK (row_version >= 0)
);

-- ---------------------------------------------------------------------------
-- 아이템 정의 (가격 원본)
-- ---------------------------------------------------------------------------

CREATE TABLE item_definitions (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code       VARCHAR(60) NOT NULL,
    name       VARCHAR(80) NOT NULL,
    item_type  VARCHAR(30) NOT NULL,
    base_price BIGINT      NOT NULL DEFAULT 0,
    stackable  BOOLEAN     NOT NULL DEFAULT TRUE,
    tradable   BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_item_definition_code UNIQUE (code),
    CONSTRAINT ck_item_definition_type CHECK (
        item_type IN ('RESOURCE', 'CONSUMABLE', 'COSMETIC', 'FURNITURE', 'VEHICLE_TEMPLATE')),
    CONSTRAINT ck_item_definition_price CHECK (base_price >= 0)
);

-- ---------------------------------------------------------------------------
-- 업무 작업 (멱등성) · 코인 원장
-- ---------------------------------------------------------------------------

-- 같은 키 + 같은 본문 -> 기존 응답 재사용. 같은 키 + 다른 본문 -> 409.
CREATE TABLE business_operations (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_player_id    UUID         NOT NULL REFERENCES players (id),
    operation_type     VARCHAR(40)  NOT NULL,
    idempotency_key    VARCHAR(100) NOT NULL,
    request_hash       CHAR(64)     NOT NULL,
    status             VARCHAR(20)  NOT NULL DEFAULT 'STARTED',
    response_status    INTEGER,
    response_body_json JSONB,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    completed_at       TIMESTAMPTZ,
    CONSTRAINT uq_business_operation_key UNIQUE (actor_player_id, operation_type, idempotency_key),
    CONSTRAINT ck_business_operation_status CHECK (status IN ('STARTED', 'COMMITTED', 'FAILED')),
    CONSTRAINT ck_business_operation_request_hash CHECK (request_hash ~ '^[0-9a-f]{64}$')
);

-- amount: 수입 양수, 지출 음수. 과거 원장은 수정하지 않고 반대 거래를 추가한다.
CREATE TABLE coin_transactions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id             UUID        NOT NULL REFERENCES players (id),
    amount                BIGINT      NOT NULL,
    balance_after         BIGINT      NOT NULL,
    reason_type           VARCHAR(40) NOT NULL,
    reason_id             UUID,
    business_operation_id UUID        REFERENCES business_operations (id),
    leg_type              VARCHAR(30) NOT NULL DEFAULT 'PRIMARY',
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_coin_transaction_amount CHECK (amount <> 0),
    CONSTRAINT ck_coin_transaction_balance CHECK (balance_after >= 0),
    CONSTRAINT ck_coin_transaction_reason CHECK (reason_type IN (
        'QUEST_REWARD', 'GAME_REWARD', 'SHOP_PURCHASE', 'VEHICLE_SAVE', 'TAXI_FARE',
        'PROPERTY_BUY', 'PROPERTY_SELL', 'MARKET_BUY', 'MARKET_SELL', 'CREATOR_ROYALTY',
        'REFUND', 'ADMIN_ADJUSTMENT', 'MIGRATION_OPENING_BALANCE')),
    CONSTRAINT ck_coin_transaction_leg CHECK (leg_type IN ('PRIMARY', 'BUYER_DEBIT', 'CREATOR_CREDIT', 'PLATFORM_FEE'))
);

-- docs/mvp.md:195 의 (business_operation_id, leg_type, player_id) 유일 조건.
-- business_operation_id 가 NULL 인 원장(시스템 지급 등)은 제외한다.
CREATE UNIQUE INDEX uq_coin_transaction_operation_leg
    ON coin_transactions (business_operation_id, leg_type, player_id)
    WHERE business_operation_id IS NOT NULL;

CREATE INDEX ix_coin_transactions_player_created
    ON coin_transactions (player_id, created_at DESC, id DESC);

-- ---------------------------------------------------------------------------
-- 고유 자산 · 소유권 이전
-- ---------------------------------------------------------------------------

CREATE TABLE owned_assets (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_type        VARCHAR(30) NOT NULL,
    template_item_id  UUID        REFERENCES item_definitions (id),
    creator_player_id UUID        REFERENCES players (id),
    owner_player_id   UUID        NOT NULL REFERENCES players (id),
    lifecycle_status  VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    tradable          BOOLEAN     NOT NULL DEFAULT FALSE,
    row_version       BIGINT      NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_owned_asset_type CHECK (
        asset_type IN ('VEHICLE', 'PROPERTY', 'GENERATED_ART', 'UNIQUE_FURNITURE', 'UNIQUE_COSMETIC')),
    CONSTRAINT ck_owned_asset_lifecycle CHECK (
        lifecycle_status IN ('PENDING', 'ACTIVE', 'SUSPENDED', 'BURNED')),
    CONSTRAINT ck_owned_asset_row_version CHECK (row_version >= 0)
);

CREATE INDEX ix_owned_assets_owner_type
    ON owned_assets (owner_player_id, asset_type, created_at DESC, id DESC);

CREATE TABLE asset_transfers (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_id              UUID        NOT NULL REFERENCES owned_assets (id),
    from_player_id        UUID        REFERENCES players (id),
    to_player_id          UUID        NOT NULL REFERENCES players (id),
    transfer_type         VARCHAR(20) NOT NULL,
    business_operation_id UUID        REFERENCES business_operations (id),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_asset_transfer_type CHECK (
        transfer_type IN ('CREATE', 'PURCHASE', 'SALE', 'GIFT', 'ADMIN_RECOVERY')),
    CONSTRAINT ck_asset_transfer_create_origin CHECK (transfer_type <> 'CREATE' OR from_player_id IS NULL)
);

CREATE INDEX ix_asset_transfers_asset ON asset_transfers (asset_id, created_at DESC, id DESC);

-- ---------------------------------------------------------------------------
-- Transactional outbox
-- ---------------------------------------------------------------------------

CREATE TABLE outbox_events (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_operation_id UUID         REFERENCES business_operations (id),
    event_type            VARCHAR(60)  NOT NULL,
    aggregate_type        VARCHAR(40)  NOT NULL,
    aggregate_id          UUID         NOT NULL,
    payload_json          JSONB        NOT NULL DEFAULT '{}'::jsonb,
    status                VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
    attempt_count         INTEGER      NOT NULL DEFAULT 0,
    available_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    processed_at          TIMESTAMPTZ,
    last_error            VARCHAR(500),
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_outbox_event_status CHECK (status IN ('PENDING', 'PROCESSING', 'SENT', 'FAILED')),
    CONSTRAINT ck_outbox_event_attempts CHECK (attempt_count >= 0)
);

-- FOR UPDATE SKIP LOCKED 폴링용
CREATE INDEX ix_outbox_events_pending
    ON outbox_events (available_at, id)
    WHERE status IN ('PENDING', 'PROCESSING');

-- ---------------------------------------------------------------------------
-- Spring Session JDBC (docs/erd-api-design.md:649)
-- ---------------------------------------------------------------------------

CREATE TABLE spring_session (
    primary_id            CHAR(36) NOT NULL,
    session_id            CHAR(36) NOT NULL,
    creation_time         BIGINT   NOT NULL,
    last_access_time      BIGINT   NOT NULL,
    max_inactive_interval INTEGER  NOT NULL,
    expiry_time           BIGINT   NOT NULL,
    principal_name        VARCHAR(100),
    CONSTRAINT spring_session_pk PRIMARY KEY (primary_id)
);

CREATE UNIQUE INDEX spring_session_ix1 ON spring_session (session_id);
CREATE INDEX spring_session_ix2 ON spring_session (expiry_time);
CREATE INDEX spring_session_ix3 ON spring_session (principal_name);

CREATE TABLE spring_session_attributes (
    session_primary_id CHAR(36)     NOT NULL,
    attribute_name     VARCHAR(200) NOT NULL,
    attribute_bytes    BYTEA        NOT NULL,
    CONSTRAINT spring_session_attributes_pk PRIMARY KEY (session_primary_id, attribute_name),
    CONSTRAINT spring_session_attributes_fk FOREIGN KEY (session_primary_id)
        REFERENCES spring_session (primary_id) ON DELETE CASCADE
);

COMMIT;
