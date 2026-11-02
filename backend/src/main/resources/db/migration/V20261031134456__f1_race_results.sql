-- f1_race_results
-- 6번 작업 1장 (F1 2안): P2P 는 그대로 두고 서버가 인정한 결과만 포인트 · 시즌 · 보상에 쓴다.
--  * f1_races: 판 랩 수 · 끝난 시각 (서버 시계). created_at 이 출발 시각.
--  * f1_race_entries: 판마다 고정한 참가 피어 목록. 방장 피어는 만들 때 방장에게, 다른 피어는 처음 SELF 보고한 회원에게 묶인다.
--  * f1_race_results: 판 + 회원 하나에 한 줄. 서버 인정 완주(검증 랩 수 = 판 랩 수, 랩 합 ≤ 판 시간 + 여유)와
--    서버가 랩 합으로 다시 매긴 순위. 포인트 · 시즌 · 보상은 이 표만 본다 (f1_seasons 는 화면 표시용).
ALTER TABLE f1_races ADD COLUMN laps smallint CHECK (laps IS NULL OR laps BETWEEN 1 AND 80);
ALTER TABLE f1_races ADD COLUMN ended_at timestamptz;

CREATE TABLE f1_race_entries (
    race_id    uuid        NOT NULL REFERENCES f1_races(id) ON DELETE CASCADE,
    peer_id    varchar(64) NOT NULL,
    player_id  uuid        REFERENCES players(id) ON DELETE CASCADE,
    PRIMARY KEY (race_id, peer_id)
);
-- 한 판에서 회원 한 명은 피어 하나만
CREATE UNIQUE INDEX ux_f1_race_entries_player ON f1_race_entries(race_id, player_id) WHERE player_id IS NOT NULL;

CREATE TABLE f1_race_results (
    race_id      uuid          NOT NULL REFERENCES f1_races(id) ON DELETE CASCADE,
    player_id    uuid          NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    peer_id      varchar(64)   NOT NULL,
    track_id     varchar(40)   NOT NULL,
    finished     boolean       NOT NULL,
    verified_laps smallint     NOT NULL CHECK (verified_laps >= 0),
    -- 완주자만: 앞 laps 개 검증 랩의 합
    total_time   numeric(10, 3) CHECK (total_time IS NULL OR total_time > 0),
    -- 서버가 완주자끼리 랩 합으로 매긴 순위 (미완주 NULL)
    position     smallint      CHECK (position IS NULL OR position >= 1),
    -- 서버 인정 완주자 수 (사람만, AI 제외)
    finishers    smallint      NOT NULL CHECK (finishers >= 0),
    points       smallint      NOT NULL DEFAULT 0 CHECK (points >= 0),
    created_at   timestamptz   NOT NULL,
    CONSTRAINT uq_f1_race_results UNIQUE (race_id, player_id),
    CONSTRAINT ck_f1_race_results_finish CHECK ((finished AND total_time IS NOT NULL AND position IS NOT NULL)
                                                OR (NOT finished AND position IS NULL AND points = 0))
);
CREATE INDEX idx_f1_race_results_player ON f1_race_results(player_id, created_at DESC);

-- 방장이 참가 피어 목록을 보낸 판이면 true: 목록 밖 피어의 보고는 거절. 옛 화면이 만든 판은 false (보고하면서 피어가 생김).
ALTER TABLE f1_races ADD COLUMN fixed_entries boolean NOT NULL DEFAULT false;
-- 트랙 리밋 · 리셋으로 지워진 랩: 완주 판정(랩 수 · 합)에는 세고 최고 랩 · 순위에는 안 쓴다.
ALTER TABLE f1_race_laps ADD COLUMN valid boolean NOT NULL DEFAULT true;
