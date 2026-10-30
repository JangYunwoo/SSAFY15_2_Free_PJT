-- racing_arcade_solo_mode
-- 혼자 하기 아케이드(아이템전)도 출발 티켓 → 서버 검증 결과로 완주 경험치를 받는다.
-- 아이템 · 부스트가 있어 기록 · 맵 랭킹에는 쓰지 않는다 (아케이드 결과는 best_lap_time 을 비우고 최고 기록 쿼리에서 뺀다).
ALTER TABLE racing_race_tickets DROP CONSTRAINT racing_race_tickets_mode_check;
ALTER TABLE racing_race_tickets
    ADD CONSTRAINT racing_race_tickets_mode_check CHECK (mode IN ('record', 'ranked', 'arcade'));

ALTER TABLE racing_results DROP CONSTRAINT racing_results_mode_check;
ALTER TABLE racing_results
    ADD CONSTRAINT racing_results_mode_check CHECK (
        mode IN ('record', 'ranked', 'room_ranked', 'room_friendly', 'room_arcade', 'arcade')
    );

-- 혼자 하기 하루 경험치 상한 계산 (KST 하루 · 플레이어별 합)
CREATE INDEX IF NOT EXISTS racing_results_player_created_idx ON racing_results (player_id, created_at);
