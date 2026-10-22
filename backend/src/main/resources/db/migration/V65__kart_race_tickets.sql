-- 카트 레이스 출발 티켓: 서버가 출발을 기록한 판만 결과·보상을 받는다 (콘솔에서 결과만 만들어 보내 벨을 받는 것 막기)
--  결과 저장 때 이 티켓의 주인·트랙·모드가 맞아야 하고, 출발 뒤 지난 서버 시간이 완주 시간보다 짧으면 거절한다.
--  한 판에 한 번만 쓰고(used_at), 새로 출발하면 그 플레이어의 안 쓴 티켓은 지운다.
CREATE TABLE kart_race_tickets (
    race_id    uuid PRIMARY KEY,
    player_id  uuid NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    track_id   varchar(32) NOT NULL,
    mode       varchar(16) NOT NULL,
    started_at timestamptz NOT NULL,
    used_at    timestamptz
);
CREATE INDEX kart_race_tickets_player_idx ON kart_race_tickets (player_id) WHERE used_at IS NULL;
