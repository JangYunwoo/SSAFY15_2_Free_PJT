-- battle_match_summary
-- 5번 추가할 일 2장 B-1: 한 판 길이 측정용 경기 요약 (모드 · 사람 수 · 실제 경기 초 · 끝난 이유).
-- 예전 줄은 NULL 그대로 둔다 (소급하지 않음).
ALTER TABLE battle_matches
    ADD COLUMN game_mode VARCHAR(8),
    ADD COLUMN humans SMALLINT,
    ADD COLUMN elapsed_seconds DOUBLE PRECISION,
    ADD COLUMN end_reason VARCHAR(16)
        CHECK (end_reason IN ('last_standing','time_limit','all_left','admin','countdown_cancel','server_stop')),
    ADD COLUMN ended_by UUID REFERENCES players (id);
ALTER TABLE battle_practice_results ADD COLUMN match_elapsed_seconds DOUBLE PRECISION;
CREATE INDEX ix_battle_matches_finished_at ON battle_matches (finished_at DESC) WHERE finished_at IS NOT NULL;
