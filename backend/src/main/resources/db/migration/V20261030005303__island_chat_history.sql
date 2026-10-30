-- island_chat_history
CREATE TABLE island_chat_history (
    seq BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    message_id UUID NOT NULL UNIQUE,
    player_id UUID NOT NULL,
    public_id VARCHAR(64) NOT NULL,
    name VARCHAR(100) NOT NULL,
    place VARCHAR(100) NOT NULL,
    text VARCHAR(80) NOT NULL,
    at TIMESTAMPTZ NOT NULL
);

CREATE INDEX ix_island_chat_history_at_seq ON island_chat_history (at, seq DESC);
CREATE INDEX ix_island_chat_history_public_seq ON island_chat_history (seq DESC)
    WHERE place NOT LIKE 'space:%';
