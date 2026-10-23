-- 도로 레이스 출발 티켓 (카트 V65 와 같은 방식): 서버가 출발을 기록한 판만 결과·보상을 받는다
--  (콘솔에서 새 raceId 로 결과만 만들어 보내 벨을 받는 것 막기)
--  결과 저장 때 이 티켓의 주인·코스가 맞아야 하고, 기록 시간(복귀 벌점 뺀 실제 달린 시간)이 출발 뒤 지난 서버 시간과 맞아야 한다.
--  한 판에 한 번만 쓰고(used_at), 새로 출발하면 그 플레이어의 안 쓴 티켓은 지운다.
CREATE TABLE road_race_tickets (
    race_id    uuid PRIMARY KEY,
    player_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    course_id  varchar(32) NOT NULL,
    started_at timestamptz NOT NULL,
    used_at    timestamptz
);
CREATE INDEX road_race_tickets_player_idx ON road_race_tickets (player_id) WHERE used_at IS NULL;

-- 하루 게임 보상 한도(app.game-reward.daily-cap): 한도를 다 채운 뒤의 완주는 기록만 남고 0 코인(또는 남은 만큼만)일 수 있다.
--  보상 상한(카트 270)은 그대로 두고 하한만 0 으로 푼다.
ALTER TABLE kart_races DROP CONSTRAINT ck_kart_race_awarded;
ALTER TABLE kart_races ADD CONSTRAINT ck_kart_race_awarded CHECK (
    ((dnf OR mode = 'TIME_ATTACK') AND awarded_coins = 0)
    OR (NOT dnf AND mode = 'GRAND_PRIX' AND awarded_coins BETWEEN 0 AND 270));

ALTER TABLE road_races DROP CONSTRAINT ck_road_race_shape;
ALTER TABLE road_races ADD CONSTRAINT ck_road_race_shape CHECK (
    (finished AND finish_time > 0 AND finish_time <= 600 AND checkpoint_count > 0 AND awarded_coins >= 0)
    OR (NOT finished AND finish_time IS NULL AND awarded_coins = 0));
