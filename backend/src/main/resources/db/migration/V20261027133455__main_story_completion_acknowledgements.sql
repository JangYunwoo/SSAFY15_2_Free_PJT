CREATE TABLE main_story_completion_acknowledgements (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    story_version INTEGER NOT NULL DEFAULT 1,
    chapter SMALLINT NOT NULL,
    acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, story_version, chapter),
    CONSTRAINT ck_main_story_completion_ack_chapter CHECK (chapter BETWEEN 1 AND 6)
);
