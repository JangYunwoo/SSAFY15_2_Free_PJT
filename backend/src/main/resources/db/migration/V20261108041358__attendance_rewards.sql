-- attendance_rewards
-- 📅 7일 연속 출석 보상 (attendance 패키지 · AttendanceService)
--  하루 = 한국 시간 날짜. 하루에 한 번 [보상 받기] → 연속 n일째 보상 (냥 · 미용실 머리 · 성형외과 눈 · 옷 · 칭호)
--  어제 받았으면 +1, 하루라도 건너뛰면 1일째, 7일째를 받은 다음 날은 다시 1일째
--  attendance_claims 의 (player_id, claim_date) 기본 키가 같은 날 두 번 받기를 막는다
CREATE TABLE player_attendance (
    player_id  UUID        PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    streak     SMALLINT    NOT NULL CHECK (streak BETWEEN 1 AND 7),
    last_date  DATE        NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE attendance_claims (
    player_id  UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    claim_date DATE        NOT NULL,
    day        SMALLINT    NOT NULL CHECK (day BETWEEN 1 AND 7),
    coins      INT         NOT NULL DEFAULT 0,
    item_code  VARCHAR(64),
    title_code VARCHAR(64),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, claim_date)
);
