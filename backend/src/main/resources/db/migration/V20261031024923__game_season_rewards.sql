-- game_season_rewards (3번 작업 5단계: 시즌 보상)
--   시즌 정산을 둘로 나눈다.
--     1) 한 트랜잭션: 최종 순위(plays 포함) 고정 + 받을 보상 줄(PENDING) 만들기 + 이전 시즌 ENDED + 새 시즌 ACTIVE
--     2) 보상 한 줄마다 따로 지급 (칭호 · 참가 냥). 서버가 도중에 꺼져도 다시 돌면 PENDING 만 지급한다.
--   rewards_done_at = 그 시즌 보상 줄이 모두 끝난 시각 (예전 시즌은 칭호를 정산 트랜잭션에서 이미 줬으므로 settled_at 으로 채운다).
--   영구 숙련(player_game_xp) · 영구 칭호는 여기서 건드리지 않는다.
ALTER TABLE game_season_results ADD COLUMN plays integer NOT NULL DEFAULT 0;
ALTER TABLE game_seasons ADD COLUMN rewards_done_at timestamptz;
UPDATE game_seasons SET rewards_done_at = settled_at WHERE status = 'ENDED';

CREATE TABLE game_season_rewards (
    id          uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    season      integer NOT NULL REFERENCES game_seasons(id),
    game_id     varchar(40) NOT NULL,
    player_id   uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind        varchar(16) NOT NULL CHECK (kind IN ('PARTICIPATION', 'TOP10', 'CHAMPION')),
    status      varchar(8) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'GRANTED', 'FAILED')),
    coins       integer NOT NULL DEFAULT 0 CHECK (coins >= 0),
    title_code  text,
    attempts    integer NOT NULL DEFAULT 0,
    last_error  text,
    created_at  timestamptz NOT NULL DEFAULT now(),
    granted_at  timestamptz,
    PRIMARY KEY (season, game_id, player_id, kind)
);
CREATE INDEX idx_game_season_rewards_pending ON game_season_rewards(season) WHERE status = 'PENDING';
