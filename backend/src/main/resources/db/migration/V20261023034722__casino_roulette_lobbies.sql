-- Roulette lobby metadata. V59's existing roulette tables are unchanged.
ALTER TABLE casino_roulette_rooms
    ADD COLUMN room_name VARCHAR(30) NOT NULL DEFAULT '크림슨 룰렛',
    ADD COLUMN password_hash VARCHAR(255),
    ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE casino_roulette_rooms
    ADD CONSTRAINT ck_casino_roulette_room_name CHECK (room_name = btrim(room_name) AND room_name <> '');

-- Keep an existing occupied room visible, but hide empty legacy/archived sessions.
UPDATE casino_roulette_rooms r
SET active = EXISTS (SELECT 1 FROM casino_roulette_members m WHERE m.room_id = r.id);

CREATE INDEX ix_casino_roulette_rooms_lobby
    ON casino_roulette_rooms(active, created_at) WHERE active = TRUE;
