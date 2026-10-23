-- racing_league_records
-- 레이싱 리그 4a 기록 서버 (docs/designs/racing-league.md 8장). 옛 kart_races 는 3랩 · 4위 · 300초가 제약에 박혀 있어 새 표로 간다.

-- 티어 × 차 스탯 분배 (차고). car_key: 그린 차면 'drawn:<id>', 아니면 'default' (프런트 racing/stats.ts CarBuild 와 같은 모양)
CREATE TABLE racing_car_builds (
    player_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    tier       varchar(16) NOT NULL CHECK (tier IN ('silver', 'gold', 'platinum', 'diamond')),
    car_key    varchar(64) NOT NULL,
    stats      jsonb NOT NULL,
    source     varchar(16) NOT NULL CHECK (source IN ('recommend', 'manual')),
    updated_at timestamptz NOT NULL,
    PRIMARY KEY (player_id, tier, car_key)
);

-- 출발 티켓: 서버가 출발 · 티어 · 차 · 스탯 · 맵을 기록한 판만 결과를 받는다. 한 판에 한 번(used_at), 새로 출발하면 안 쓴 티켓은 지운다.
CREATE TABLE racing_race_tickets (
    race_id    uuid PRIMARY KEY,
    player_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    tier       varchar(16) NOT NULL,
    car_id     varchar(40) NOT NULL,
    car_key    varchar(64) NOT NULL,
    stats      jsonb NOT NULL,
    map_id     varchar(64) NOT NULL,
    laps       smallint NOT NULL,
    ai_count   smallint NOT NULL,
    started_at timestamptz NOT NULL,
    used_at    timestamptz
);
CREATE INDEX racing_race_tickets_player_idx ON racing_race_tickets (player_id) WHERE used_at IS NULL;

-- 경기 기록 (검증을 통과한 판만). 같은 Idempotency-Key 재전송은 response_json 그대로.
CREATE TABLE racing_results (
    id              uuid PRIMARY KEY,
    player_id       uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    race_id         uuid NOT NULL UNIQUE,
    idempotency_key varchar(100) NOT NULL,
    request_hash    varchar(64) NOT NULL,
    tier            varchar(16) NOT NULL,
    car_id          varchar(40) NOT NULL,
    car_key         varchar(64) NOT NULL,
    stats           jsonb NOT NULL,
    map_id          varchar(64) NOT NULL,
    laps            smallint NOT NULL,
    ai_count        smallint NOT NULL,
    dnf             boolean NOT NULL,
    finish_rank     smallint,
    finish_time     numeric(9, 3),
    best_lap_time   numeric(9, 3),
    lap_times       jsonb NOT NULL,
    response_json   jsonb NOT NULL,
    created_at      timestamptz NOT NULL,
    UNIQUE (player_id, idempotency_key),
    CHECK (dnf OR (finish_rank IS NOT NULL AND finish_time IS NOT NULL))
);
CREATE INDEX racing_results_map_idx ON racing_results (tier, map_id, best_lap_time) WHERE NOT dnf;
CREATE INDEX racing_results_player_idx ON racing_results (player_id, created_at DESC);
