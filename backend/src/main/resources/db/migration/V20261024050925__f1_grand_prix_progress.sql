-- f1_grand_prix_progress: F1 그랑프리(F1 레포 그대로, /f1/) 의 시즌 진행 · 최고 랩을 서버에 (브라우저 저장 대신).
-- 손님은 저장하지 않는다 (이번 접속 동안만).
CREATE TABLE f1_seasons (
    player_id  uuid PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    -- race/Season.ts SeasonState (version 1): 팀 · 드라이버 · 다음 라운드 · 포인트표
    state      jsonb NOT NULL,
    updated_at timestamptz NOT NULL
);

CREATE TABLE f1_best_laps (
    player_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    -- best:<carId>:<trackId> (LapTimer 키)
    lap_key    varchar(80) NOT NULL,
    lap_time   numeric(8, 3) NOT NULL CHECK (lap_time > 0),
    updated_at timestamptz NOT NULL,
    PRIMARY KEY (player_id, lap_key)
);
