-- market_booths_flower_gifts
-- 농부의마켓 꽃 부스 꽃다발 · 친구에게 꽃 주기 · 친한 친구 점수 (shared/marketBooths.json)

-- 꽃다발: 꽃 부스에서 냥으로 사고 친구에게 줄 수 있는 소모품 (값은 marketBooths.json 이 정본 · 여기는 표시용 기본가)
INSERT INTO item_definitions (code, name, item_type, base_price, stackable, tradable)
VALUES ('FLOWER_BOUQUET', '꽃다발', 'CONSUMABLE', 150, TRUE, FALSE)
ON CONFLICT (code) DO NOTHING;

-- 친한 친구 점수: 친구 한 쌍(한 줄)에 하나 · 꽃을 줄 때 한국 날짜로 하루 1점 · 10점이면 베스트프렌드
--  친구를 끊으면 줄이 지워지므로 점수 · 베스트프렌드도 함께 사라진다
ALTER TABLE friendships
    ADD COLUMN bond_points    INT NOT NULL DEFAULT 0,
    ADD COLUMN bond_day       DATE,
    ADD COLUMN best_friend_at TIMESTAMPTZ,
    ADD CONSTRAINT ck_friendship_bond_points CHECK (bond_points >= 0);

-- 꽃 선물 기록 (누가 · 누구에게 · 점수가 올랐는지)
CREATE TABLE flower_gifts (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender_id    UUID NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    item_code    VARCHAR(64) NOT NULL,
    bond_gained  BOOLEAN NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_flower_gift_not_self CHECK (sender_id <> recipient_id)
);
CREATE INDEX idx_flower_gifts_recipient ON flower_gifts (recipient_id, created_at DESC);

-- 메일: 꽃 선물 받음 · 베스트프렌드 축하 (접속하지 않았던 친구도 다음에 들어오면 봄)
ALTER TABLE player_mail DROP CONSTRAINT ck_mail_kind;
ALTER TABLE player_mail ADD CONSTRAINT ck_mail_kind CHECK (kind IN ('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'MARKET_SOLD',
    'VEHICLE_SOLD', 'LOTTERY_RESULT', 'LOAN_FORECLOSED', 'PROPERTY_INCOME_FULL', 'DESIGN_REVIEWED', 'ADMIN_NOTICE',
    'TICKET_REPLY', 'STORY_REWARD', 'FLOWER_GIFT', 'BEST_FRIEND'));
