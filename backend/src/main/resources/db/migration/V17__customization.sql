CREATE TABLE player_customization (
    player_id UUID PRIMARY KEY REFERENCES players(id),
    base_look JSONB NOT NULL DEFAULT '{}'::jsonb,
    equipped JSONB NOT NULL DEFAULT '{}'::jsonb,
    house JSONB NOT NULL DEFAULT '[]'::jsonb,
    revision BIGINT NOT NULL DEFAULT 0 CHECK (revision >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE customization_stock (
    player_id UUID NOT NULL REFERENCES players(id),
    item_code VARCHAR(60) NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    PRIMARY KEY (player_id, item_code)
);
