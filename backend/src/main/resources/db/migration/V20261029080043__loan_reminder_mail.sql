-- loan_reminder_mail
-- 대출 상환 안내 메일 (D7 · D12 · 연체). 대출마다 단계별 한 번만 (dedupe_key 'loan:<id>:reminder:<단계>')
ALTER TABLE player_mail DROP CONSTRAINT ck_mail_kind;
ALTER TABLE player_mail ADD CONSTRAINT ck_mail_kind CHECK (kind IN ('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'MARKET_SOLD',
    'VEHICLE_SOLD', 'LOTTERY_RESULT', 'LOAN_FORECLOSED', 'PROPERTY_INCOME_FULL', 'DESIGN_REVIEWED', 'ADMIN_NOTICE',
    'TICKET_REPLY', 'STORY_REWARD', 'FLOWER_GIFT', 'BEST_FRIEND', 'GUESTBOOK', 'LOAN_REMINDER'));
