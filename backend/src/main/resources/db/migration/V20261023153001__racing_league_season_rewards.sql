-- racing_league_season_rewards
-- 레이싱 리그 6a 시즌 · 보상 (docs/designs/racing-league.md 3-1 시즌, 7-1 승급 보상, 7-2 시즌 보상).
--  - racing_seasons: 6주 시즌. 끝난 시즌은 정산(최종 순위 · 보상) 뒤 ENDED, 다음 시즌을 ACTIVE 로 연다(한 번만 — 시즌 행 잠금).
--  - racing_season_results: 시즌 최종 순위 (티어마다). 명예의 전당 = 가장 최근 끝난 시즌 다이아 1위.
--  - racing_rewards: 받은 보상 (승급 · 시즌 · 오늘의 서킷). (player, code) 하나 → 같은 보상 두 번 없음, 강등돼도 지우지 않음.
--  - racing_daily_settlements: 오늘의 서킷 1위 정산을 (날짜, 티어) 한 번만.
--  - F1 차 보상: 섬 차고의 성능 모델(player_vehicle_models) 'racing-f1' 으로 준다. 상점에는 안 보이는 HIDDEN 모델, 보상이라 값 0.

CREATE TABLE racing_seasons (
    id               smallint PRIMARY KEY,
    starts_at        timestamptz NOT NULL,
    ends_at          timestamptz NOT NULL,
    status           varchar(8) NOT NULL CHECK (status IN ('ACTIVE', 'ENDED')),
    settled_at       timestamptz,
    -- 시즌 배지(player_race_badges.season_id)가 가리키는 race_seasons 행 (정산할 때 만든다)
    badge_season_id  uuid REFERENCES race_seasons(id),
    CHECK (ends_at > starts_at),
    CHECK ((status = 'ENDED') = (settled_at IS NOT NULL))
);
CREATE UNIQUE INDEX racing_seasons_active_idx ON racing_seasons ((status)) WHERE status = 'ACTIVE';

-- 첫 시즌: 2026-10-23 00:00 KST 부터 6주 (4b 의 season = 1 그대로)
INSERT INTO racing_seasons(id, starts_at, ends_at, status) VALUES (1, '2026-10-22T15:00:00Z', '2026-12-03T15:00:00Z', 'ACTIVE');

CREATE TABLE racing_season_results (
    season     smallint NOT NULL REFERENCES racing_seasons(id),
    player_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    tier       varchar(16) NOT NULL CHECK (tier IN ('silver', 'gold', 'platinum', 'diamond')),
    rank       integer NOT NULL CHECK (rank > 0),
    rp         smallint NOT NULL,
    nickname   varchar(20) NOT NULL,
    PRIMARY KEY (season, player_id)
);
CREATE INDEX racing_season_results_board_idx ON racing_season_results (season, tier, rank);

CREATE TABLE racing_rewards (
    player_id   uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    -- promo:gold · season:3:helmet · daily:gold:2026-10-24 …
    code        varchar(64) NOT NULL,
    kind        varchar(16) NOT NULL CHECK (kind IN ('item', 'livery', 'vehicle', 'title', 'badge', 'coins')),
    -- item = shared/customization.json 아이템 id, livery = 리버리 id, vehicle = vehicle_models.model_code
    ref         varchar(64),
    label       varchar(40) NOT NULL,
    season      smallint,
    coins       bigint NOT NULL DEFAULT 0 CHECK (coins >= 0),
    -- 칭호만: 이 시각까지 이름표 위에 보인다
    expires_at  timestamptz,
    granted_at  timestamptz NOT NULL,
    PRIMARY KEY (player_id, code)
);
CREATE INDEX racing_rewards_titles_idx ON racing_rewards (expires_at) WHERE kind = 'title';

CREATE TABLE racing_daily_settlements (
    day         date NOT NULL,
    tier        varchar(16) NOT NULL CHECK (tier IN ('silver', 'gold', 'platinum', 'diamond')),
    winner_id   uuid REFERENCES players(id) ON DELETE SET NULL,
    settled_at  timestamptz NOT NULL,
    PRIMARY KEY (day, tier)
);

-- 보상 모델은 값 0 으로 준다 (구매는 그대로 > 0 — VehicleModelService 는 ACTIVE 모델만 판다)
ALTER TABLE player_vehicle_models DROP CONSTRAINT ck_player_vehicle_model_price;
ALTER TABLE player_vehicle_models ADD CONSTRAINT ck_player_vehicle_model_price CHECK (price_paid >= 0);

INSERT INTO vehicle_models (model_code, body_class, grade_code, display_name, tuning_config, appearance_config, starter, status, sort_order) VALUES
 ('racing-f1', 'SPORTS', 'ELITE', '레이싱 리그 F1', '{"speed":9,"accel":6,"brake":3}',
  '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":["spoiler"],"maxExtraMeshes":2}',
  FALSE, 'HIDDEN', 100);
