-- Selected input evidence for camera-capable minigames.
ALTER TABLE minigame_runs ADD COLUMN input_mode VARCHAR(20);
ALTER TABLE minigame_runs ADD CONSTRAINT ck_minigame_runs_input_mode
    CHECK (input_mode IS NULL OR input_mode IN ('KEYBOARD', 'MEDIAPIPE'));

CREATE INDEX idx_item_transactions_story_farm
    ON item_transactions(player_id, reason_type, item_definition_id, created_at)
    WHERE reason_type IN ('FARM_HARVEST', 'FARM_CROP_SELL');
