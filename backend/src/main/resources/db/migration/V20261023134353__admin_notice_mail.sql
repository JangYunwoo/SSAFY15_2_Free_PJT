-- 📢 관리자가 보내는 폰 메일 (코인 지급 · 회수, 이후 제재 · 문의 답장도 같은 종류). data.type 으로 나눈다.
ALTER TABLE player_mail DROP CONSTRAINT ck_mail_kind;
ALTER TABLE player_mail ADD CONSTRAINT ck_mail_kind CHECK (kind IN ('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'MARKET_SOLD',
    'VEHICLE_SOLD', 'LOTTERY_RESULT', 'LOAN_FORECLOSED', 'PROPERTY_INCOME_FULL', 'DESIGN_REVIEWED', 'ADMIN_NOTICE'));
