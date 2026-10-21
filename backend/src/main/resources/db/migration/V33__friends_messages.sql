-- 📱 폰 친구 · 1:1 메시지 (회원끼리만, players.id 기준)
-- 친구 한 쌍은 방향과 상관없이 한 줄: 신청하면 PENDING, 받은 쪽이 수락하면 ACCEPTED.
-- 거절 · 신청 취소 · 친구 끊기는 줄을 지운다 (다시 신청할 수 있게).
CREATE TABLE friendships (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    requester_id UUID NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    addressee_id UUID NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    status       VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at  TIMESTAMPTZ,
    CONSTRAINT ck_friendship_status CHECK (status IN ('PENDING', 'ACCEPTED')),
    CONSTRAINT ck_friendship_not_self CHECK (requester_id <> addressee_id),
    CONSTRAINT ck_friendship_accepted_at CHECK ((status = 'ACCEPTED') = (accepted_at IS NOT NULL))
);
-- 같은 두 사람 사이에는 신청이든 친구든 한 줄만 (A→B 와 B→A 가 동시에 와도 하나만 남음)
CREATE UNIQUE INDEX uq_friendship_pair ON friendships (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
CREATE INDEX idx_friendship_addressee ON friendships (addressee_id);
CREATE INDEX idx_friendship_requester ON friendships (requester_id);

CREATE TABLE direct_messages (
    id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sender_id    UUID NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    body         VARCHAR(200) NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    read_at      TIMESTAMPTZ,
    CONSTRAINT ck_dm_not_self CHECK (sender_id <> recipient_id),
    CONSTRAINT ck_dm_body CHECK (char_length(btrim(body)) BETWEEN 1 AND 200)
);
-- 대화방 하나 = 두 사람 쌍. 최근 것부터 30개씩
CREATE INDEX idx_dm_pair ON direct_messages (LEAST(sender_id, recipient_id), GREATEST(sender_id, recipient_id), id DESC);
-- 안 읽은 메시지 수
CREATE INDEX idx_dm_unread ON direct_messages (recipient_id, sender_id) WHERE read_at IS NULL;
