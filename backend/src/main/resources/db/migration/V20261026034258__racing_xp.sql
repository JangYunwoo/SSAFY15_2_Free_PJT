-- 레이싱 경험치 (레이싱 경험 5단계): 기록하는 판(AI 레이스 · 랭크전 · 멀티 방)마다 순위 점수를 쌓는다.
--   1위 10점, 한 순위 내려갈 때마다 1점씩 적게 (11위 이하 · 미완주 0점). 레벨 = 1 + xp / 50.
--   RP(랭크 · 승급)와 따로: RP 는 그대로, 경험치는 쌓이기만 한다.
--   같은 판을 두 번 주지 않게: 결과(racing_results) 저장과 같은 트랜잭션에서만 올린다 (결과 재전송은 저장된 응답이라 다시 안 줌).
CREATE TABLE racing_xp (
    player_id   uuid PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    xp          integer NOT NULL DEFAULT 0 CHECK (xp >= 0),
    races       integer NOT NULL DEFAULT 0 CHECK (races >= 0),
    wins        integer NOT NULL DEFAULT 0 CHECK (wins >= 0),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

-- 결과마다 받은 점수 (지난 판 다시 보기 · 감사)
ALTER TABLE racing_results ADD COLUMN xp_points smallint CHECK (xp_points IS NULL OR xp_points BETWEEN 0 AND 10);
