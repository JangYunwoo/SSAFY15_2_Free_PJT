-- agent_spot_queue
-- 작업지시 1번 "좁은 입구 · 카운터 · 자동차 주변 혼잡 → 대기열 또는 슬롯": 자리(activity_spots)가 모두 차면
-- 에이전트가 같은 (장소, 활동) 줄에 선다. 빈자리가 나면 줄 맨 앞부터만 받는다 (새치기 없음).
-- 줄 자리는 lease 로 유지 (실행기가 끊기면 lease 만료 뒤 자동으로 빠짐). 사람은 줄과 상관없이 늘 먼저다 (기존 humanReserve · yield).
CREATE TABLE agent_spot_queue (
    place       VARCHAR(80)  NOT NULL,
    activity    VARCHAR(40)  NOT NULL,
    player_id   UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    joined_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    lease_until TIMESTAMPTZ  NOT NULL,
    PRIMARY KEY (place, activity, player_id)
);
CREATE INDEX ix_agent_spot_queue_order ON agent_spot_queue (place, activity, joined_at);
CREATE INDEX ix_agent_spot_queue_player ON agent_spot_queue (player_id);
