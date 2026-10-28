-- mail_coin_attachment
-- 📱 우편 첨부 벨: 메일에 벨을 담아 보내고, 회원이 메일함에서 [받기] 를 눌러야 지갑에 들어간다 (생활 정착 지원금 520벨 …).
--  attachment_coins       첨부 벨 (없으면 NULL = 알림만)
--  attachment_reason      받을 때 남길 coin_transactions.reason_type (예: MAIN_STORY_REWARD)
--  attachment_operation_id 보낸 일의 business_operations.id — 받을 때 벨 내역이 같은 작업으로 묶인다
--  claimed_at             받은 시각 (한 번만)
ALTER TABLE player_mail
    ADD COLUMN attachment_coins        BIGINT,
    ADD COLUMN attachment_reason       VARCHAR(40),
    ADD COLUMN attachment_operation_id UUID REFERENCES business_operations (id),
    ADD COLUMN claimed_at              TIMESTAMPTZ;
ALTER TABLE player_mail ADD CONSTRAINT ck_mail_attachment CHECK (
    (attachment_coins IS NULL AND attachment_reason IS NULL AND claimed_at IS NULL)
    OR (attachment_coins > 0 AND attachment_reason IS NOT NULL));

-- 메인 스토리 보상 메일
ALTER TABLE player_mail DROP CONSTRAINT ck_mail_kind;
ALTER TABLE player_mail ADD CONSTRAINT ck_mail_kind CHECK (kind IN ('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'MARKET_SOLD',
    'VEHICLE_SOLD', 'LOTTERY_RESULT', 'LOAN_FORECLOSED', 'PROPERTY_INCOME_FULL', 'DESIGN_REVIEWED', 'ADMIN_NOTICE',
    'TICKET_REPLY', 'STORY_REWARD'));
