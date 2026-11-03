-- S10: a player-controlled, allow-listed story a resident may repeat to other players.
-- subject is never free-form input: the server only writes a token from NpcSharedStory's allow-list.
CREATE TABLE npc_shared_stories (
    id          UUID PRIMARY KEY,
    npc_code    VARCHAR(40) NOT NULL,
    player_id   UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    topic       VARCHAR(24) NOT NULL,
    subject     VARCHAR(40),
    consent     VARCHAR(12) NOT NULL CHECK (consent IN ('PENDING', 'ALLOWED', 'DENIED', 'OFF')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (npc_code, player_id, topic),
    CHECK ((consent = 'ALLOWED' AND subject IS NOT NULL) OR consent <> 'ALLOWED')
);

CREATE INDEX idx_npc_shared_stories_lookup
    ON npc_shared_stories (npc_code, updated_at DESC)
    WHERE consent = 'ALLOWED';
