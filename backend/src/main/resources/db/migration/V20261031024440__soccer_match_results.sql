-- 3:3 축구 방 경기 결과 (3번 작업 3단계: 공통 숙련 경험치 · 시즌 점수의 서버 근거)
-- 한 경기 한 사람 한 줄. 재정산은 PK 로 막는다.
CREATE TABLE soccer_match_results (
    match_id     UUID        NOT NULL,
    player_id    UUID        NOT NULL REFERENCES players(id),
    team         VARCHAR(1)  NOT NULL CHECK (team IN ('B', 'R')),
    result       VARCHAR(8)  NOT NULL CHECK (result IN ('WIN', 'DRAW', 'LOSS', 'LEFT', 'INACTIVE')),
    goals        INT         NOT NULL DEFAULT 0 CHECK (goals >= 0),
    tackles      INT         NOT NULL DEFAULT 0 CHECK (tackles >= 0),
    team_score   INT         NOT NULL DEFAULT 0,
    other_score  INT         NOT NULL DEFAULT 0,
    humans       INT         NOT NULL,
    seconds      NUMERIC(8, 2),
    season_score INT         NOT NULL DEFAULT 0,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (match_id, player_id)
);
CREATE INDEX ix_soccer_match_results_created ON soccer_match_results (created_at);
CREATE INDEX ix_soccer_match_results_player ON soccer_match_results (player_id, created_at DESC);
