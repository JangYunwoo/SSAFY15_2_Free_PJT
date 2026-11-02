-- player_play_seconds
-- 누적 플레이 시간 (시작 화면 '이어하기' 카드 · GET /me player.playSeconds)
--  섬 서버가 1분마다 지금 섬에 있는 회원에게 지난 시간을 더한다 (admin/session/PlayTimeCounter)
--  play_credited_at = 마지막으로 더한 시각: 여러 탭 · 여러 서버가 같은 시간을 두 번 더하지 않게

ALTER TABLE players ADD COLUMN play_seconds BIGINT NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN play_credited_at TIMESTAMPTZ;
ALTER TABLE players ADD CONSTRAINT ck_players_play_seconds CHECK (play_seconds >= 0);

-- 이미 있는 플레이어: 남아 있는 섬 접속 기록(play_sessions, 90일 보관)으로 채운다
--  여러 탭으로 겹친 접속 구간은 하나로 합쳐 한 번만 센다 (구간 합치기: 앞 구간들의 가장 늦은 끝보다 늦게 시작하면 새 묶음)
WITH s AS (
    SELECT player_id, started_at AS a, COALESCE(ended_at, last_seen_at) AS b
    FROM play_sessions
    WHERE player_id IS NOT NULL AND COALESCE(ended_at, last_seen_at) > started_at
), o AS (
    SELECT s.*, MAX(b) OVER (PARTITION BY player_id ORDER BY a, b ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS prev_end
    FROM s
), g AS (
    SELECT o.*, SUM(CASE WHEN prev_end IS NULL OR a > prev_end THEN 1 ELSE 0 END) OVER (PARTITION BY player_id ORDER BY a, b) AS grp
    FROM o
), merged AS (
    SELECT player_id, MIN(a) AS a, MAX(b) AS b FROM g GROUP BY player_id, grp
), total AS (
    SELECT player_id, SUM(EXTRACT(EPOCH FROM (b - a)))::BIGINT AS secs FROM merged GROUP BY player_id
)
UPDATE players p
SET play_seconds = total.secs, play_credited_at = now()
FROM total
WHERE p.id = total.player_id AND total.secs > 0;
