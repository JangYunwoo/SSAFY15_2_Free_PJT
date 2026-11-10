-- Keep a pool of 300 agents. Existing cards above the target are kept so the
-- workforce scheduler can rotate the whole pool instead of deleting people.
ALTER TABLE agent_workforce
    DROP CONSTRAINT agent_workforce_population_target_check;
ALTER TABLE agent_workforce
    ADD CONSTRAINT agent_workforce_population_target_check
    CHECK (population_target BETWEEN 0 AND 300);
ALTER TABLE agent_workforce
    ALTER COLUMN population_target SET DEFAULT 300;

UPDATE agent_workforce
   SET population_target = GREATEST(population_target, 300),
       target_online = GREATEST(target_online, 300),
       updated_at = now()
 WHERE id = 1;
