-- roulette_fifteen_second_cadence
ALTER TABLE casino_roulette_wheel_rounds
    DROP CONSTRAINT casino_roulette_wheel_rounds_check;

ALTER TABLE casino_roulette_wheel_rounds
    ADD CONSTRAINT ck_roulette_wheel_betting_duration CHECK (
        betting_closes_at IN (
            started_at + interval '9 seconds',
            started_at + interval '15 seconds',
            started_at + interval '24 seconds',
            started_at + interval '30 seconds'
        )
    );
