-- roulette_eight_players
ALTER TABLE casino_roulette_members
    DROP CONSTRAINT ck_casino_roulette_member_seat;

ALTER TABLE casino_roulette_members
    ADD CONSTRAINT ck_casino_roulette_member_seat CHECK (seat_no BETWEEN 1 AND 8);
