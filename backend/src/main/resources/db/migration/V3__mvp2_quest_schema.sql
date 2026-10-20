-- MVP2 quest, inventory, and collectible tables on the shared foundation schema.
BEGIN;

CREATE TABLE inventory_stacks (
    player_id UUID NOT NULL REFERENCES players,
    item_definition_id UUID NOT NULL REFERENCES item_definitions,
    quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
    reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0 AND reserved_quantity <= quantity),
    row_version BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, item_definition_id)
);

CREATE TABLE npc_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(40) NOT NULL UNIQUE,
    name VARCHAR(100) NOT NULL,
    position JSONB NOT NULL,
    content_version_id UUID NOT NULL REFERENCES content_versions
);

CREATE TABLE quest_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(40) NOT NULL UNIQUE,
    title VARCHAR(100) NOT NULL,
    npc_id UUID NOT NULL REFERENCES npc_definitions,
    repeat_type VARCHAR(20) NOT NULL,
    objective_config JSONB NOT NULL,
    reward_coins BIGINT NOT NULL CHECK (reward_coins >= 0),
    content_version_id UUID NOT NULL REFERENCES content_versions,
    status VARCHAR(20) NOT NULL
);

CREATE TABLE quest_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players,
    quest_definition_id UUID NOT NULL REFERENCES quest_definitions,
    attempt_no INTEGER NOT NULL CHECK (attempt_no > 0),
    status VARCHAR(20) NOT NULL CHECK (status IN ('ACCEPTED','IN_PROGRESS','READY_TO_CLAIM','CLAIMED','FAILED','EXPIRED')),
    current_count INTEGER NOT NULL DEFAULT 0 CHECK (current_count >= 0),
    target_count INTEGER NOT NULL CHECK (target_count > 0),
    reward_coins_snapshot BIGINT NOT NULL CHECK (reward_coins_snapshot >= 0),
    content_version_id UUID NOT NULL REFERENCES content_versions,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    claimed_at TIMESTAMPTZ,
    UNIQUE (player_id, quest_definition_id, attempt_no)
);
CREATE UNIQUE INDEX uq_active_quest_run ON quest_runs(player_id, quest_definition_id)
    WHERE status IN ('ACCEPTED','IN_PROGRESS','READY_TO_CLAIM');

CREATE TABLE collectible_spawns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    spawn_code VARCHAR(40) NOT NULL UNIQUE,
    item_definition_id UUID NOT NULL REFERENCES item_definitions,
    position JSONB NOT NULL,
    respawn_seconds INTEGER NOT NULL CHECK (respawn_seconds > 0),
    active BOOLEAN NOT NULL
);

CREATE TABLE player_collect_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players,
    spawn_id UUID NOT NULL REFERENCES collectible_spawns,
    spawn_cycle_key VARCHAR(60) NOT NULL,
    quest_run_id UUID NOT NULL REFERENCES quest_runs,
    collected_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (player_id, spawn_id, spawn_cycle_key)
);
CREATE INDEX idx_collect_player_time ON player_collect_events(player_id, collected_at DESC);

CREATE TABLE item_transactions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players,
    item_definition_id UUID NOT NULL REFERENCES item_definitions,
    quantity_delta INTEGER NOT NULL CHECK (quantity_delta <> 0),
    reason_type VARCHAR(40) NOT NULL,
    reason_id UUID NOT NULL,
    business_operation_id UUID NOT NULL REFERENCES business_operations,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (business_operation_id, player_id, item_definition_id, reason_type)
);

COMMIT;
