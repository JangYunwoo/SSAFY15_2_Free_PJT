-- game_seasons · game_season_results
-- 게임별 시즌 랭킹 (메인스토리.MD "게임별 경험치·랭킹·칭호 설계").
--   레이싱 리그 시즌(racing_seasons, 6주 · RP)과 따로 센다. 섬 미니게임 · 서바이벌은 4주 시즌.
--   시즌 순위는 서버가 확인한 기록만 센다: minigame_runs ACCEPTED, survival_runs ranked (eligible 참가자).
--   ACTIVE 는 하나뿐이다. 끝나면 GameSeasonService 가 행을 잠그고 한 번만 정산한다 (최종 순위 → 시즌 칭호 → ENDED, 다음 시즌 ACTIVE).
--   영구 경험치(player_game_xp) · 영구 칭호(player_titles PERMANENT)는 시즌이 바뀌어도 그대로다.
CREATE TABLE game_seasons (
    id          integer PRIMARY KEY,
    starts_at   timestamptz NOT NULL,
    ends_at     timestamptz NOT NULL,
    status      varchar(8) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ENDED')),
    settled_at  timestamptz,
    CHECK (ends_at > starts_at)
);
CREATE UNIQUE INDEX uq_game_seasons_active ON game_seasons(status) WHERE status = 'ACTIVE';

-- 시즌 1: 이번 주 월요일 0시 (KST) 부터 4주
INSERT INTO game_seasons(id, starts_at, ends_at, status)
SELECT 1, w, w + interval '28 days', 'ACTIVE'
  FROM (SELECT date_trunc('week', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul' AS w) s;

-- 끝난 시즌의 게임별 최종 순위 (주민마다 시즌 안 최고 기록 하나). total = 그 게임 시즌 참가 주민 수.
CREATE TABLE game_season_results (
    season      integer NOT NULL REFERENCES game_seasons(id),
    game_id     varchar(40) NOT NULL,
    player_id   uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    rank        integer NOT NULL,
    total       integer NOT NULL,
    score       integer NOT NULL,
    nickname    text,
    PRIMARY KEY (season, game_id, player_id)
);
CREATE INDEX idx_game_season_results_rank ON game_season_results(season, game_id, rank);
