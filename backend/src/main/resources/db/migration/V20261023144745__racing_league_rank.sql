-- racing_league_rank
-- 레이싱 리그 4b 랭크 (docs/designs/racing-league.md 3-1): 티어 · RP · 승급전/강등 보호전. 시즌은 첫 시즌(1) 하나로 고정 — 전환 · 정산은 6a.

CREATE TABLE racing_profiles (
    player_id    uuid PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    season       smallint NOT NULL DEFAULT 1,
    tier         varchar(16) NOT NULL CHECK (tier IN ('silver', 'gold', 'platinum', 'diamond')),
    rp           smallint NOT NULL CHECK (rp BETWEEN 0 AND 1000),
    -- 진행 중인 승급전(promotion) · 강등 보호전(relegation): 지금까지 판 수 · 통과한 판 수
    series       varchar(16) CHECK (series IN ('promotion', 'relegation')),
    series_games smallint NOT NULL DEFAULT 0,
    series_wins  smallint NOT NULL DEFAULT 0,
    -- 지금까지 오른 가장 높은 티어 (승급 보상 · 6a)
    peak_tier    varchar(16) NOT NULL CHECK (peak_tier IN ('silver', 'gold', 'platinum', 'diamond')),
    ranked_games integer NOT NULL DEFAULT 0,
    updated_at   timestamptz NOT NULL,
    CHECK (series IS NOT NULL OR (series_games = 0 AND series_wins = 0))
);
CREATE INDEX racing_profiles_board_idx ON racing_profiles (season, tier, rp DESC, updated_at);

-- 랭크전 티켓: 서버가 맵 · 랩(3) · AI(7)를 정하고, 서버 AI 실력표로 낸 AI 기록(ai_field)으로 순위를 다시 계산한다.
ALTER TABLE racing_race_tickets
    ADD COLUMN mode varchar(16) NOT NULL DEFAULT 'record' CHECK (mode IN ('record', 'ranked')),
    ADD COLUMN ai_field jsonb;

-- 랭크전 결과: 서버가 정한 순위 · RP 변화 · 승급전/강등전 결과 (response_json 에도 같이).
ALTER TABLE racing_results
    ADD COLUMN mode varchar(16) NOT NULL DEFAULT 'record' CHECK (mode IN ('record', 'ranked')),
    ADD COLUMN rank_change jsonb;
