-- racing_results_arcade_mode
-- 멀티 친선방을 아케이드방으로 교체한다. 기존 결과는 보존하고 새 결과부터 room_arcade로 기록한다.
ALTER TABLE racing_results DROP CONSTRAINT racing_results_mode_check;
ALTER TABLE racing_results
    ADD CONSTRAINT racing_results_mode_check CHECK (
        mode IN ('record', 'ranked', 'room_ranked', 'room_friendly', 'room_arcade')
    );
