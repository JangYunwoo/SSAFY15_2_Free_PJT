-- racing_league_rooms
-- 레이싱 리그 5단계 멀티 방 (docs/designs/racing-league.md 8장): 방 경기 결과도 racing_results 에 (랭크방 = room_ranked · RP 반영, 친선방 = room_friendly).
-- 방 경기는 출발 티켓 대신 서버가 위치 · 구간을 판정한다. race_id = 방 × 사람 (한 방 한 사람 한 줄 → RP 한 번).

ALTER TABLE racing_results DROP CONSTRAINT racing_results_mode_check;
ALTER TABLE racing_results
    ADD CONSTRAINT racing_results_mode_check CHECK (mode IN ('record', 'ranked', 'room_ranked', 'room_friendly')),
    ADD COLUMN room_id uuid;
CREATE INDEX racing_results_room_idx ON racing_results (room_id) WHERE room_id IS NOT NULL;
