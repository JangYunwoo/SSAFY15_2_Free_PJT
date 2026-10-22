-- ============================================================================
--  V47 카트 트랙 · 싱글 모드 (15단계, backend/docs/kart-races.md)
--
--   - kart_races.track_id : shared/kart-tracks.json 의 트랙 id. 예전 기록은 모두 초보 코스(rookie).
--   - kart_races.mode     : GRAND_PRIX(AI 3대와 순위 경쟁) · TIME_ATTACK(혼자, 기록만). 연습은 저장하지 않는다.
--   - 최고 기록은 (player, track, mode) 마다 따로 본다 → 부분 인덱스도 트랙·모드를 앞에 둔다.
--   - 타임어택은 보상 0 (혼자 달려 늘 1위라 순위 보상을 주면 반복 파밍이 된다).
--  트랙 id 의 존재 여부는 서버(KartTracks)가 본다. DB 는 형식만 막는다 (트랙을 추가할 때 마이그레이션이 필요 없게).
-- ============================================================================

ALTER TABLE kart_races
    ADD COLUMN track_id VARCHAR(32) NOT NULL DEFAULT 'rookie',
    ADD COLUMN mode     VARCHAR(20) NOT NULL DEFAULT 'GRAND_PRIX';

ALTER TABLE kart_races
    ADD CONSTRAINT ck_kart_race_track_id CHECK (track_id ~ '^[a-z0-9_-]{1,32}$'),
    ADD CONSTRAINT ck_kart_race_mode CHECK (mode IN ('GRAND_PRIX', 'TIME_ATTACK')),
    -- 타임어택은 혼자 달림: 완주 순위는 1
    ADD CONSTRAINT ck_kart_race_time_attack_rank CHECK (mode <> 'TIME_ATTACK' OR dnf OR finish_rank = 1);

-- 보상: 그랑프리 완주만 30~270, 그 밖(DNF · 타임어택)은 0
ALTER TABLE kart_races DROP CONSTRAINT ck_kart_race_awarded;
ALTER TABLE kart_races ADD CONSTRAINT ck_kart_race_awarded CHECK (
    ((dnf OR mode = 'TIME_ATTACK') AND awarded_coins = 0)
    OR (NOT dnf AND mode = 'GRAND_PRIX' AND awarded_coins BETWEEN 30 AND 270));

DROP INDEX ix_kart_races_best_finish;
DROP INDEX ix_kart_races_best_lap;

-- 트랙·모드별 최고 완주 기록: 작은 시간 → 이른 서버 시각 → 작은 race_id
CREATE INDEX ix_kart_races_best_finish
    ON kart_races (player_id, track_id, mode, finish_time, created_at, race_id)
    WHERE NOT dnf;

-- 트랙·모드별 최고 랩 기록 (DNF 제외)
CREATE INDEX ix_kart_races_best_lap
    ON kart_races (player_id, track_id, mode, best_lap_time, created_at, race_id)
    WHERE NOT dnf AND best_lap_time IS NOT NULL;
