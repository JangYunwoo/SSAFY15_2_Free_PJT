-- automatic_chat_abuse_reports
-- 자동 신고에는 가짜 신고자 계정을 만들지 않는다.
ALTER TABLE player_reports ADD COLUMN source VARCHAR(20) NOT NULL DEFAULT 'PLAYER';
ALTER TABLE player_reports ALTER COLUMN reporter_player_id DROP NOT NULL;
ALTER TABLE player_reports ADD CONSTRAINT ck_player_report_source CHECK (
    (source = 'PLAYER' AND reporter_player_id IS NOT NULL)
    OR (source = 'LAYA' AND reporter_player_id IS NULL AND type = 'ABUSE')
);
