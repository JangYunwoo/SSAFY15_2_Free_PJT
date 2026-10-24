-- minigame_runs_and_f1_lap_check
-- S9 (docs/designs/server-scale-and-admin.md D-4): 섬 미니게임 판 티켓 · 서버 코인 계산, F1 그랑프리 랩 교차 검증.

-- 섬 미니게임 한 판 = 티켓 한 장. start 때 OPEN 으로 생기고, 결과를 내면 ACCEPTED / REJECTED,
-- 같은 사람이 새 판을 열면 남은 OPEN 은 ABANDONED. 티켓 없는 옛 클라이언트 제출은 LEGACY (코인 0, 점수만).
-- 관리자 이상치 조회(S11 프리셋 "게임별 점수 상위 0.1% · 하루 코인 상위")가 이 표를 본다.
CREATE TABLE minigame_runs (
    id             uuid PRIMARY KEY,
    player_id      uuid        NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game_id        varchar(20) NOT NULL,
    seed           bigint      NOT NULL,
    started_at     timestamptz NOT NULL,
    status         varchar(10) NOT NULL DEFAULT 'OPEN',
    submitted_at   timestamptz,
    score          integer,
    awarded_coins  integer     NOT NULL DEFAULT 0,
    reject_reason  varchar(30),
    CONSTRAINT ck_minigame_runs_status CHECK (status IN ('OPEN', 'ACCEPTED', 'REJECTED', 'ABANDONED', 'LEGACY')),
    CONSTRAINT ck_minigame_runs_score CHECK (score IS NULL OR score >= 0),
    CONSTRAINT ck_minigame_runs_coins CHECK (awarded_coins >= 0)
);
CREATE INDEX idx_minigame_runs_player_open ON minigame_runs(player_id) WHERE status = 'OPEN';
CREATE INDEX idx_minigame_runs_player_game ON minigame_runs(player_id, game_id, score);
CREATE INDEX idx_minigame_runs_game_score ON minigame_runs(game_id, score) WHERE status IN ('ACCEPTED', 'LEGACY');
CREATE INDEX idx_minigame_runs_submitted ON minigame_runs(submitted_at) WHERE submitted_at IS NOT NULL;

-- F1 그랑프리 멀티 판: 방장이 출발할 때 하나. 방장 브라우저가 모든 사람 랩을 보고(HOST)하고,
-- 각자도 자기 랩을 보고(SELF)한다. 같은 판 · 같은 피어의 두 보고가 0.5초 안이면 둘 다 verified.
CREATE TABLE f1_races (
    id              uuid PRIMARY KEY,
    host_player_id  uuid        NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    track_id        varchar(40) NOT NULL,
    created_at      timestamptz NOT NULL
);
CREATE INDEX idx_f1_races_created ON f1_races(created_at);

CREATE TABLE f1_race_laps (
    id          uuid PRIMARY KEY,
    race_id     uuid         NOT NULL REFERENCES f1_races(id) ON DELETE CASCADE,
    -- PeerJS 피어 id (방 안에서 그 사람). SELF 보고가 처음 쓴 사람에게 묶인다.
    peer_id     varchar(64)  NOT NULL,
    source      varchar(4)   NOT NULL,
    reporter_id uuid         NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    lap_key     varchar(80),
    lap_time    numeric(8, 3) NOT NULL CHECK (lap_time > 0),
    verified    boolean      NOT NULL DEFAULT false,
    created_at  timestamptz  NOT NULL,
    CONSTRAINT ck_f1_race_laps_source CHECK (source IN ('HOST', 'SELF'))
);
CREATE INDEX idx_f1_race_laps_peer ON f1_race_laps(race_id, peer_id, source);
CREATE INDEX idx_f1_race_laps_verified ON f1_race_laps(lap_key, lap_time) WHERE verified AND source = 'SELF';

-- 최고 랩에 "검증됨" 표시. 순위(나중)에는 verified 만 쓰고, 아닌 기록은 내 화면에만.
ALTER TABLE f1_best_laps ADD COLUMN verified boolean NOT NULL DEFAULT false;
