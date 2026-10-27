-- Server-backed resident TOP equipment. Existing market data remains the source of truth.
ALTER TABLE design_templates DROP CONSTRAINT design_templates_category_check;
ALTER TABLE design_templates ADD CONSTRAINT design_templates_category_check
    CHECK (category IN ('VEHICLE','FURNITURE','ACCESSORY','CHARACTER'));

UPDATE design_templates
SET category = 'CHARACTER',
    rules = rules || '{"characterType":"human","renderContract":"procedural-character-v1"}'::jsonb
WHERE id = 'top-v1';

ALTER TABLE design_targets ADD COLUMN slot VARCHAR(30);
ALTER TABLE design_targets ADD COLUMN character_type VARCHAR(20);

UPDATE design_targets target
SET slot = template.slot,
    character_type = CASE WHEN template.id = 'top-v1' THEN 'human' ELSE 'any' END
FROM design_templates template
WHERE target.template_id = template.id;

ALTER TABLE design_targets ALTER COLUMN slot SET NOT NULL;
ALTER TABLE design_targets ALTER COLUMN character_type SET NOT NULL;
ALTER TABLE design_targets ADD CONSTRAINT design_targets_character_type_check
    CHECK (character_type IN ('human','animal','any'));

-- Older admin tooling allowed more than one target for the same template. Keep the
-- newest equipped target (or simply the newest target) before enforcing one slot.
WITH ranked AS (
    SELECT target.id,
           row_number() OVER (
               PARTITION BY target.player_id, target.slot
               ORDER BY (application.target_id IS NOT NULL) DESC,
                        application.applied_at DESC NULLS LAST,
                        target.created_at DESC,
                        target.id DESC
           ) AS position
    FROM design_targets target
    LEFT JOIN design_applications application ON application.target_id = target.id
    WHERE target.slot IN ('TOP','BOTTOM','FACE','HAIR','FUR','HEAD','FACE_ACC','BACK')
)
DELETE FROM design_applications application
USING ranked
WHERE application.target_id = ranked.id AND ranked.position > 1;

WITH ranked AS (
    SELECT target.id,
           row_number() OVER (
               PARTITION BY target.player_id, target.slot
               ORDER BY (application.target_id IS NOT NULL) DESC,
                        target.created_at DESC,
                        target.id DESC
           ) AS position
    FROM design_targets target
    LEFT JOIN design_applications application ON application.target_id = target.id
    WHERE target.slot IN ('TOP','BOTTOM','FACE','HAIR','FUR','HEAD','FACE_ACC','BACK')
)
DELETE FROM design_targets target
USING ranked
WHERE target.id = ranked.id AND ranked.position > 1;

CREATE UNIQUE INDEX uq_design_target_resident_slot
    ON design_targets(player_id, slot)
    WHERE slot IN ('TOP','BOTTOM','FACE','HAIR','FUR','HEAD','FACE_ACC','BACK');
