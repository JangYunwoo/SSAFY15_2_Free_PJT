-- 신규 메인 스토리는 기존 계정·퀘스트·자산을 건드리지 않는 추가 스키마다.
-- 기존 사용자는 행을 만들지 않으며, 명시적으로 시작할 때만 등록된다.

CREATE TABLE main_story_progress (
    player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    story_version SMALLINT NOT NULL DEFAULT 1,
    enrollment_type VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    current_chapter SMALLINT NOT NULL DEFAULT 1,
    current_step VARCHAR(60) NOT NULL DEFAULT 'ARRIVE_GWANGHWAMUN',
    consecutive_failures SMALLINT NOT NULL DEFAULT 0,
    assist_level SMALLINT NOT NULL DEFAULT 0,
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_main_story_version CHECK (story_version > 0),
    CONSTRAINT ck_main_story_enrollment CHECK (enrollment_type IN ('NEW_ACCOUNT', 'OPT_IN')),
    CONSTRAINT ck_main_story_status CHECK (status IN ('ACTIVE', 'PAUSED', 'COMPLETED')),
    CONSTRAINT ck_main_story_chapter CHECK (current_chapter BETWEEN 1 AND 6),
    CONSTRAINT ck_main_story_failures CHECK (consecutive_failures BETWEEN 0 AND 32767),
    CONSTRAINT ck_main_story_assist CHECK (assist_level BETWEEN 0 AND 2),
    CONSTRAINT ck_main_story_completion CHECK (
        (status = 'COMPLETED' AND completed_at IS NOT NULL)
        OR (status <> 'COMPLETED' AND completed_at IS NULL)
    )
);

CREATE TABLE main_story_step_completions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    story_version SMALLINT NOT NULL,
    chapter SMALLINT NOT NULL,
    step_code VARCHAR(60) NOT NULL,
    evidence_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_main_story_step UNIQUE (player_id, story_version, step_code),
    CONSTRAINT ck_main_story_step_version CHECK (story_version > 0),
    CONSTRAINT ck_main_story_step_chapter CHECK (chapter BETWEEN 1 AND 6)
);

CREATE INDEX ix_main_story_steps_player_time
    ON main_story_step_completions(player_id, completed_at DESC);

CREATE TABLE player_place_discoveries (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    place_code VARCHAR(80) NOT NULL,
    discovery_source VARCHAR(20) NOT NULL,
    source_ref VARCHAR(80),
    discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, place_code),
    CONSTRAINT ck_place_discovery_source CHECK (discovery_source IN ('VISIT', 'NPC_INFO', 'STORY'))
);

CREATE TABLE player_treasures (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    treasure_code VARCHAR(60) NOT NULL,
    story_chapter SMALLINT NOT NULL,
    awarded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    business_operation_id UUID REFERENCES business_operations(id),
    PRIMARY KEY (player_id, treasure_code),
    CONSTRAINT ck_player_treasure_chapter CHECK (story_chapter BETWEEN 1 AND 6)
);

CREATE TABLE player_driving_licenses (
    player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    license_type VARCHAR(30) NOT NULL DEFAULT 'SEOUL_BASIC',
    issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    qualifying_race_id UUID REFERENCES racing_results(race_id),
    CONSTRAINT ck_player_license_type CHECK (license_type IN ('SEOUL_BASIC'))
);

CREATE TABLE main_story_reward_claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    reward_code VARCHAR(80) NOT NULL,
    reward_type VARCHAR(30) NOT NULL,
    owned_asset_id UUID REFERENCES owned_assets(id),
    business_operation_id UUID NOT NULL REFERENCES business_operations(id),
    claimed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_main_story_reward UNIQUE (player_id, reward_code),
    CONSTRAINT uq_main_story_reward_operation UNIQUE (business_operation_id),
    CONSTRAINT ck_main_story_reward_type CHECK (reward_type IN ('COIN', 'TREASURE', 'VEHICLE', 'LICENSE', 'UNLOCK'))
);
