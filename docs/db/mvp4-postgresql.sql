-- MVP 4 창작 거래소 PostgreSQL 물리 스키마 계약
-- 기준 문서: docs/mvp4.md
-- 적용 순서: accounts, players, business_operations, coin_transactions,
--            owned_assets 및 asset_files가 생성된 뒤 실행한다.
-- 이 파일은 구현 전 합의를 위한 one-way migration 초안이다.
-- 운영에 적용한 뒤에는 수정하지 말고 후속 버전 파일을 추가한다.
-- 검증: PostgreSQL 16 컨테이너에서 전체 적용과 핵심 제약 위반 차단을 확인했다.
-- API 계약: docs/api/mvp4-marketplace-api.md

BEGIN;

CREATE TABLE design_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category VARCHAR(40) NOT NULL,
    code VARCHAR(80) NOT NULL,
    version INTEGER NOT NULL,
    display_name VARCHAR(120) NOT NULL,
    slot VARCHAR(40),
    configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_design_template_category CHECK (
        category IN ('VEHICLE_DESIGN', 'FURNITURE_DESIGN',
                     'CHARACTER_ACCESSORY', 'HOUSE_EXTERIOR')
    ),
    CONSTRAINT ck_design_template_version CHECK (version > 0),
    CONSTRAINT ck_design_template_status CHECK (status IN ('DRAFT', 'ACTIVE', 'RETIRED')),
    CONSTRAINT uq_design_template_code_version UNIQUE (code, version)
);

CREATE TABLE creator_designs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    creator_player_id UUID NOT NULL REFERENCES players(id),
    category VARCHAR(40) NOT NULL,
    title VARCHAR(120) NOT NULL,
    description VARCHAR(2000),
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_creator_design_category CHECK (
        category IN ('VEHICLE_DESIGN', 'FURNITURE_DESIGN',
                     'CHARACTER_ACCESSORY', 'HOUSE_EXTERIOR')
    ),
    CONSTRAINT ck_creator_design_status CHECK (status IN ('DRAFT', 'SUBMITTED', 'ACTIVE', 'ARCHIVED'))
);

CREATE INDEX ix_creator_designs_creator_created
    ON creator_designs (creator_player_id, created_at DESC, id DESC);

CREATE TABLE design_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    design_id UUID NOT NULL REFERENCES creator_designs(id),
    version_no INTEGER NOT NULL,
    source_asset_id UUID NOT NULL REFERENCES owned_assets(id),
    sanitized_asset_file_id UUID NOT NULL REFERENCES asset_files(id),
    content_digest CHAR(64) NOT NULL,
    moderation_status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    submitted_at TIMESTAMPTZ,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_design_version_no CHECK (version_no > 0),
    CONSTRAINT ck_design_version_digest CHECK (content_digest ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_design_version_moderation CHECK (
        moderation_status IN ('PENDING', 'APPROVED', 'REJECTED', 'HIDDEN')
    ),
    CONSTRAINT uq_design_version_no UNIQUE (design_id, version_no),
    CONSTRAINT uq_design_version_digest UNIQUE (design_id, content_digest)
);

CREATE INDEX ix_design_versions_moderation
    ON design_versions (moderation_status, created_at, id);

CREATE TABLE design_template_compatibility (
    design_version_id UUID NOT NULL REFERENCES design_versions(id),
    template_id UUID NOT NULL REFERENCES design_templates(id),
    template_version INTEGER NOT NULL,
    slot VARCHAR(40) NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (design_version_id, template_id, template_version, slot),
    CONSTRAINT ck_design_compatibility_version CHECK (template_version > 0)
);

CREATE TABLE fee_policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    version INTEGER NOT NULL,
    fee_rate NUMERIC(7,6) NOT NULL,
    rounding_rule VARCHAR(20) NOT NULL,
    active_from TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_fee_policy_version CHECK (version > 0),
    CONSTRAINT ck_fee_policy_rate CHECK (fee_rate >= 0 AND fee_rate <= 1),
    CONSTRAINT ck_fee_policy_rounding CHECK (rounding_rule IN ('FLOOR', 'CEIL', 'HALF_UP')),
    CONSTRAINT uq_fee_policy_version UNIQUE (version),
    CONSTRAINT uq_fee_policy_active_from UNIQUE (active_from)
);

CREATE TABLE market_listings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    design_version_id UUID NOT NULL REFERENCES design_versions(id),
    creator_player_id UUID NOT NULL REFERENCES players(id),
    price BIGINT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
    row_version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    delisted_at TIMESTAMPTZ,
    CONSTRAINT ck_market_listing_price CHECK (price > 0),
    CONSTRAINT ck_market_listing_status CHECK (status IN ('DRAFT', 'ACTIVE', 'DELISTED', 'SUSPENDED')),
    CONSTRAINT ck_market_listing_row_version CHECK (row_version >= 0)
);

CREATE UNIQUE INDEX uq_market_listing_active_version
    ON market_listings (design_version_id)
    WHERE status = 'ACTIVE';

CREATE INDEX ix_market_listings_public_feed
    ON market_listings (created_at DESC, id DESC)
    WHERE status = 'ACTIVE';

CREATE INDEX ix_market_listings_creator
    ON market_listings (creator_player_id, created_at DESC, id DESC);

CREATE TABLE market_purchases (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id UUID NOT NULL REFERENCES market_listings(id),
    design_version_id UUID NOT NULL REFERENCES design_versions(id),
    buyer_player_id UUID NOT NULL REFERENCES players(id),
    creator_player_id UUID NOT NULL REFERENCES players(id),
    gross_price BIGINT NOT NULL,
    platform_fee BIGINT NOT NULL,
    creator_net BIGINT NOT NULL,
    fee_policy_id UUID NOT NULL REFERENCES fee_policies(id),
    buyer_coin_transaction_id UUID NOT NULL REFERENCES coin_transactions(id),
    creator_coin_transaction_id UUID NOT NULL REFERENCES coin_transactions(id),
    platform_coin_transaction_id UUID NOT NULL REFERENCES coin_transactions(id),
    business_operation_id UUID NOT NULL REFERENCES business_operations(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_market_purchase_amounts CHECK (
        gross_price > 0 AND platform_fee >= 0 AND creator_net >= 0
        AND gross_price = platform_fee + creator_net
    ),
    CONSTRAINT ck_market_purchase_not_self CHECK (buyer_player_id <> creator_player_id),
    CONSTRAINT uq_market_purchase_operation UNIQUE (business_operation_id),
    CONSTRAINT uq_market_purchase_buyer_tx UNIQUE (buyer_coin_transaction_id),
    CONSTRAINT uq_market_purchase_creator_tx UNIQUE (creator_coin_transaction_id),
    CONSTRAINT uq_market_purchase_platform_tx UNIQUE (platform_coin_transaction_id)
);

CREATE INDEX ix_market_purchases_buyer
    ON market_purchases (buyer_player_id, created_at DESC, id DESC);

CREATE INDEX ix_market_purchases_creator
    ON market_purchases (creator_player_id, created_at DESC, id DESC);

CREATE TABLE design_licenses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    design_version_id UUID NOT NULL REFERENCES design_versions(id),
    licensee_player_id UUID NOT NULL REFERENCES players(id),
    source_purchase_id UUID NOT NULL REFERENCES market_purchases(id),
    grant_type VARCHAR(20) NOT NULL DEFAULT 'PERSONAL_USE',
    enforcement_status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
    granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    blocked_at TIMESTAMPTZ,
    blocked_reason VARCHAR(500),
    CONSTRAINT ck_design_license_grant CHECK (grant_type = 'PERSONAL_USE'),
    CONSTRAINT ck_design_license_enforcement CHECK (enforcement_status IN ('AVAILABLE', 'BLOCKED')),
    CONSTRAINT uq_design_license_holder UNIQUE (design_version_id, licensee_player_id),
    CONSTRAINT uq_design_license_purchase UNIQUE (source_purchase_id)
);

CREATE INDEX ix_design_licenses_licensee
    ON design_licenses (licensee_player_id, granted_at DESC, id DESC);

CREATE TABLE design_applications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    design_license_id UUID NOT NULL REFERENCES design_licenses(id),
    licensee_player_id UUID NOT NULL REFERENCES players(id),
    target_type VARCHAR(40) NOT NULL,
    target_id UUID NOT NULL,
    target_template_id UUID NOT NULL REFERENCES design_templates(id),
    target_template_version INTEGER NOT NULL,
    slot VARCHAR(40) NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    removed_at TIMESTAMPTZ,
    CONSTRAINT ck_design_application_target_type CHECK (
        target_type IN ('VEHICLE', 'FURNITURE', 'CHARACTER', 'HOUSE')
    ),
    CONSTRAINT ck_design_application_template_version CHECK (target_template_version > 0),
    CONSTRAINT ck_design_application_status CHECK (status IN ('ACTIVE', 'REMOVED', 'BLOCKED'))
);

CREATE UNIQUE INDEX uq_design_application_active_target_slot
    ON design_applications (licensee_player_id, target_type, target_id, slot)
    WHERE status = 'ACTIVE';

CREATE INDEX ix_design_applications_license
    ON design_applications (design_license_id, status);

CREATE TABLE moderation_actions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    design_version_id UUID NOT NULL REFERENCES design_versions(id),
    actor_account_id UUID NOT NULL REFERENCES accounts(id),
    previous_status VARCHAR(20) NOT NULL,
    next_status VARCHAR(20) NOT NULL,
    reason_code VARCHAR(60) NOT NULL,
    evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_moderation_action_previous CHECK (
        previous_status IN ('PENDING', 'APPROVED', 'REJECTED', 'HIDDEN')
    ),
    CONSTRAINT ck_moderation_action_next CHECK (
        next_status IN ('APPROVED', 'REJECTED', 'HIDDEN')
    ),
    CONSTRAINT ck_moderation_action_changed CHECK (previous_status <> next_status)
);

CREATE INDEX ix_moderation_actions_version
    ON moderation_actions (design_version_id, created_at DESC, id DESC);

CREATE TABLE content_reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_player_id UUID NOT NULL REFERENCES players(id),
    target_type VARCHAR(30) NOT NULL,
    target_id UUID NOT NULL,
    reason_code VARCHAR(60) NOT NULL,
    details VARCHAR(2000),
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN',
    resolver_account_id UUID REFERENCES accounts(id),
    resolution_note VARCHAR(2000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    resolved_at TIMESTAMPTZ,
    CONSTRAINT ck_content_report_target CHECK (target_type IN ('DESIGN_VERSION', 'MARKET_LISTING')),
    CONSTRAINT ck_content_report_status CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
    CONSTRAINT ck_content_report_resolution CHECK (
        (status = 'OPEN' AND resolver_account_id IS NULL AND resolved_at IS NULL)
        OR (status IN ('RESOLVED', 'DISMISSED') AND resolver_account_id IS NOT NULL AND resolved_at IS NOT NULL)
    ),
    CONSTRAINT uq_content_report_duplicate UNIQUE (
        reporter_player_id, target_type, target_id, reason_code
    )
);

CREATE INDEX ix_content_reports_admin_queue
    ON content_reports (created_at, id)
    WHERE status = 'OPEN';

-- 거래소 kill switch와 HOUSE_EXTERIOR feature flag의 현재 상태.
-- 조회는 계속 허용하고 신규 등록·구매·적용만 차단한다.
CREATE TABLE marketplace_flags (
    flag_key VARCHAR(60) PRIMARY KEY,
    enabled BOOLEAN NOT NULL DEFAULT false,
    reason VARCHAR(500),
    updated_by_account_id UUID NOT NULL REFERENCES accounts(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_marketplace_flag_key CHECK (
        flag_key IN ('MARKETPLACE_KILL_SWITCH', 'HOUSE_EXTERIOR_DESIGN')
    )
);

-- 디자인 버전의 파일·digest·소속은 생성 후 바꿀 수 없다.
CREATE FUNCTION guard_design_version_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.design_id <> OLD.design_id
       OR NEW.version_no <> OLD.version_no
       OR NEW.source_asset_id <> OLD.source_asset_id
       OR NEW.sanitized_asset_file_id <> OLD.sanitized_asset_file_id
       OR NEW.content_digest <> OLD.content_digest
       OR NEW.created_at <> OLD.created_at THEN
        RAISE EXCEPTION 'immutable design_version fields cannot be changed';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_design_version_immutable_fields
BEFORE UPDATE ON design_versions
FOR EACH ROW EXECUTE FUNCTION guard_design_version_immutable_fields();

-- 판매 글 상태 전이와 낙관적 잠금 버전을 DB에서도 강제한다.
CREATE FUNCTION guard_market_listing_transition()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.design_version_id <> OLD.design_version_id
       OR NEW.creator_player_id <> OLD.creator_player_id
       OR NEW.created_at <> OLD.created_at THEN
        RAISE EXCEPTION 'listing ownership and design version are immutable';
    END IF;

    IF NEW.row_version <> OLD.row_version + 1 THEN
        RAISE EXCEPTION 'row_version must increase by exactly one';
    END IF;

    IF NEW.status <> OLD.status AND NOT (
        (OLD.status = 'DRAFT' AND NEW.status IN ('ACTIVE', 'DELISTED'))
        OR (OLD.status = 'ACTIVE' AND NEW.status IN ('DELISTED', 'SUSPENDED'))
        OR (OLD.status = 'SUSPENDED' AND NEW.status IN ('ACTIVE', 'DELISTED'))
    ) THEN
        RAISE EXCEPTION 'invalid market listing status transition: % -> %', OLD.status, NEW.status;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_market_listing_transition
BEFORE UPDATE ON market_listings
FOR EACH ROW EXECUTE FUNCTION guard_market_listing_transition();

-- 원장·구매·검수 이력은 append-only다. 정정은 반대 원장의 새 operation으로 남긴다.
CREATE FUNCTION reject_update_or_delete()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    RAISE EXCEPTION '% is append-only', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER trg_fee_policies_append_only
BEFORE UPDATE OR DELETE ON fee_policies
FOR EACH ROW EXECUTE FUNCTION reject_update_or_delete();

CREATE TRIGGER trg_market_purchases_append_only
BEFORE UPDATE OR DELETE ON market_purchases
FOR EACH ROW EXECUTE FUNCTION reject_update_or_delete();

CREATE TRIGGER trg_moderation_actions_append_only
BEFORE UPDATE OR DELETE ON moderation_actions
FOR EACH ROW EXECUTE FUNCTION reject_update_or_delete();

-- 영구 사용권은 삭제하지 않는다. 제재는 enforcement_status로 표현한다.
CREATE FUNCTION guard_design_license_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.design_version_id <> OLD.design_version_id
       OR NEW.licensee_player_id <> OLD.licensee_player_id
       OR NEW.source_purchase_id <> OLD.source_purchase_id
       OR NEW.grant_type <> OLD.grant_type
       OR NEW.granted_at <> OLD.granted_at THEN
        RAISE EXCEPTION 'license grant fields are immutable';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_design_license_update
BEFORE UPDATE ON design_licenses
FOR EACH ROW EXECUTE FUNCTION guard_design_license_update();

CREATE TRIGGER trg_design_license_no_delete
BEFORE DELETE ON design_licenses
FOR EACH ROW EXECUTE FUNCTION reject_update_or_delete();

COMMENT ON TABLE market_purchases IS
    '구매자 차감, 제작자 지급, 플랫폼 수수료와 영구 사용권을 같은 DB 트랜잭션에서 생성한다.';
COMMENT ON COLUMN design_applications.target_id IS
    'target_type별 실제 인스턴스 ID. 서비스가 대상 소유권을 검증하며 polymorphic FK는 두지 않는다.';
COMMENT ON COLUMN market_listings.row_version IS
    'If-Match 값. 가격 또는 상태를 바꿀 때 정확히 1 증가시킨다.';

COMMIT;
