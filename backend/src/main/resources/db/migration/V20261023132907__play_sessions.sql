-- 📈 섬 접속 기록 (docs/designs/admin-console.md §1): 접속자 수 · 체류 시간 · 어떤 콘텐츠에서 시간을 보내나
-- 쓰기는 섬 잠금 밖에서 2초마다 모아서 한다 (admin/session/SessionRecorder). 원본은 90일 보관.

-- WebSocket 접속 하나 = 세션 하나. 회원은 player_id, 손님은 브라우저가 만든 무작위 guest_key (IP 는 저장하지 않음)
CREATE TABLE play_sessions (
    id           UUID PRIMARY KEY,
    instance_id  UUID        NOT NULL,
    player_id    UUID REFERENCES players (id) ON DELETE CASCADE,
    guest_key    UUID,
    started_at   TIMESTAMPTZ NOT NULL,
    last_seen_at TIMESTAMPTZ NOT NULL,
    ended_at     TIMESTAMPTZ,
    end_reason   VARCHAR(20),
    CONSTRAINT ck_play_session_who CHECK (player_id IS NULL OR guest_key IS NULL),
    CONSTRAINT ck_play_session_end CHECK ((ended_at IS NULL) = (end_reason IS NULL)),
    CONSTRAINT ck_play_session_reason CHECK (end_reason IN ('CLOSE', 'TIMEOUT', 'KICK', 'RECONCILED', 'SERVER_STOP'))
);
CREATE INDEX idx_play_sessions_started ON play_sessions (started_at);
CREATE INDEX idx_play_sessions_player ON play_sessions (player_id, started_at DESC) WHERE player_id IS NOT NULL;
CREATE INDEX idx_play_sessions_open ON play_sessions (instance_id) WHERE ended_at IS NULL;

-- 장소별 머문 구간. kind = WORLD · BOAT · TRAIN · TOUR · SHOP · MINI · SPACE · RACE, ref = 가게 · 게임 · 방 이름
CREATE TABLE place_visits (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    session_id UUID        NOT NULL REFERENCES play_sessions (id) ON DELETE CASCADE,
    player_id  UUID,
    place_kind VARCHAR(16) NOT NULL,
    place_ref  VARCHAR(64),
    entered_at TIMESTAMPTZ NOT NULL,
    left_at    TIMESTAMPTZ
);
CREATE INDEX idx_place_visits_entered ON place_visits (entered_at);
CREATE INDEX idx_place_visits_open ON place_visits (session_id) WHERE left_at IS NULL;

-- 1분마다 한 줄: 동시 접속자 그래프와 "지금 어디에 몇 명"
CREATE TABLE presence_snapshots (
    at       TIMESTAMPTZ PRIMARY KEY,
    online   INT   NOT NULL,
    members  INT   NOT NULL,
    guests   INT   NOT NULL,
    by_place JSONB NOT NULL DEFAULT '{}'::jsonb
);
