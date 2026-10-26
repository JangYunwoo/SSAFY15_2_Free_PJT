-- 🚨 주민 신고 (server-scale-and-admin S4 · admin-console §4)
-- 게임의 신고 까닭: 욕설 ABUSE · 도배 SPAM · 사기 SCAM · 부적절한 그림/이름 INAPPROPRIATE · 기타 OTHER.
-- 처음 설계의 CHAT · NAME · BEHAVIOR · CHEAT 는 남겨 둔다 (지금은 안 씀).
ALTER TABLE player_reports DROP CONSTRAINT ck_player_report_type;
ALTER TABLE player_reports ADD CONSTRAINT ck_player_report_type
    CHECK (type IN ('ABUSE', 'SPAM', 'SCAM', 'INAPPROPRIATE', 'OTHER', 'CHAT', 'NAME', 'BEHAVIOR', 'CHEAT'));

-- 같은 신고자가 같은 사람을 10분 안에 다시 신고하면 새 줄 대신 이 수를 올린다 (증거는 새로 복사)
ALTER TABLE player_reports ADD COLUMN repeat_count INT NOT NULL DEFAULT 1;
ALTER TABLE player_reports ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
