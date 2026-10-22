-- ============================================================================
--  V64 아이템전 · 일일/주간 대회 · 시즌 (19단계, backend/docs/race-events.md)
--  (V62 에서 V64 로 옮김: main 에 V63__songpa_residences 가 먼저 들어가 V62 는 이미 V63 을 적용한 DB 에서 거부됨 — flyway outOfOrder 꺼짐)
--
--   - kart_room_results.kind 에 ITEM(아이템전) 추가. 아이템전 결과는 랭킹 보드(kart_races)에 들어가지 않는다.
--   - race_cup_claims : 끝난 일일·주간 대회 보상 수령. (cup_key, player_id) 유일 → 한 번만.
--     대회 순위 자체는 표가 없다: 그 기간 · 그 트랙의 타임어택 기록(kart_races)에서 계산 (아이템 없는 기록만).
--   - race_seasons : 운영자가 만들고 켜고 끄는 시즌 (트랙 규칙 · 꾸미기 보상). ACTIVE 는 하나만.
--   - race_season_results : 시즌을 끝낼 때 찍어 두는 최종 순위 (끝난 뒤에도 그대로 보존). kart_races 는 지우지 않는다.
--   - player_race_badges : 시즌 꾸미기 보상(배지). 랭킹 줄의 닉네임 옆에 보인다. 성능과 무관.
-- ============================================================================

ALTER TABLE kart_room_results DROP CONSTRAINT ck_kart_room_kind;
ALTER TABLE kart_room_results ADD CONSTRAINT ck_kart_room_kind CHECK (kind IN ('RANKED', 'FRIENDLY', 'ITEM'));

CREATE TABLE race_cup_claims (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cup_key               VARCHAR(40)  NOT NULL,
    player_id             UUID         NOT NULL REFERENCES players (id),
    business_operation_id UUID         NOT NULL UNIQUE REFERENCES business_operations (id),
    rank                  INTEGER      NOT NULL,
    best_time             NUMERIC(6, 3) NOT NULL,
    awarded_coins         BIGINT       NOT NULL,
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_race_cup_claim UNIQUE (cup_key, player_id),
    CONSTRAINT ck_race_cup_key CHECK (cup_key ~ '^(daily-[0-9]{8}|weekly-[0-9]{4}W[0-9]{2})$'),
    CONSTRAINT ck_race_cup_coins CHECK (awarded_coins > 0 AND rank > 0)
);

CREATE TABLE race_seasons (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code        VARCHAR(32)  NOT NULL UNIQUE,
    name        VARCHAR(40)  NOT NULL,
    status      VARCHAR(10)  NOT NULL DEFAULT 'SCHEDULED',
    tracks      JSONB        NOT NULL,
    badge_code  VARCHAR(32)  NOT NULL,
    badge_label VARCHAR(20)  NOT NULL,
    badge_emoji VARCHAR(8)   NOT NULL,
    reward_top  INTEGER      NOT NULL DEFAULT 10,
    started_at  TIMESTAMPTZ,
    ended_at    TIMESTAMPTZ,
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_race_season_status CHECK (status IN ('SCHEDULED', 'ACTIVE', 'ENDED')),
    CONSTRAINT ck_race_season_code CHECK (code ~ '^[a-z0-9-]{3,32}$'),
    CONSTRAINT ck_race_season_times CHECK ((status = 'SCHEDULED') OR started_at IS NOT NULL),
    CONSTRAINT ck_race_season_ended CHECK ((status = 'ENDED') = (ended_at IS NOT NULL)),
    CONSTRAINT ck_race_season_top CHECK (reward_top BETWEEN 1 AND 100)
);
-- 켜져 있는 시즌은 하나만
CREATE UNIQUE INDEX ux_race_season_active ON race_seasons ((status)) WHERE status = 'ACTIVE';

CREATE TABLE race_season_results (
    season_id   UUID         NOT NULL REFERENCES race_seasons (id),
    player_id   UUID         NOT NULL REFERENCES players (id),
    rank        INTEGER      NOT NULL,
    nickname    VARCHAR(20)  NOT NULL,
    best_time   NUMERIC(6, 3) NOT NULL,
    track_id    VARCHAR(32)  NOT NULL,
    PRIMARY KEY (season_id, player_id)
);

CREATE TABLE player_race_badges (
    player_id  UUID         NOT NULL REFERENCES players (id),
    badge_code VARCHAR(32)  NOT NULL,
    season_id  UUID         NOT NULL REFERENCES race_seasons (id),
    label      VARCHAR(20)  NOT NULL,
    emoji      VARCHAR(8)   NOT NULL,
    granted_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, badge_code)
);
