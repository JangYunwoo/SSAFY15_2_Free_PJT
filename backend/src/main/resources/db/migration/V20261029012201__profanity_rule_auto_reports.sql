-- profanity_rule_auto_reports
ALTER TABLE player_reports DROP CONSTRAINT ck_player_report_source;
ALTER TABLE player_reports ADD CONSTRAINT ck_player_report_source CHECK (
    (source = 'PLAYER' AND reporter_player_id IS NOT NULL)
    OR (source = 'LAYA' AND reporter_player_id IS NULL AND type = 'ABUSE')
    OR (source = 'PROFANITY' AND reporter_player_id IS NULL AND type = 'ABUSE')
);
