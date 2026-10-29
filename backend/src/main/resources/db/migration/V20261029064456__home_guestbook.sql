-- home_guestbook
-- 📮 단독주택 방명록: 누구나 남의 배치형 단독주택에 놀러 가고, 집 앞 우체통에 방명록을 넣는다.
--  - owner_player_id 는 쓸 때의 집주인 (받는 사람). 집이 팔려도 이미 받은 방명록은 받은 사람 것으로 남는다
--  - author_name 은 쓸 때의 닉네임 (작성자가 탈퇴해도 남김)
--  - mailed_at: 받은 사람에게 메일로 알린 시각. 받은 사람이 섬에 있으면 바로, 없으면 다음에 섬에 들어올 때 보낸다 (NULL = 아직)
CREATE TABLE home_guestbook (
    id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    property_asset_id UUID         NOT NULL REFERENCES owned_assets (id) ON DELETE CASCADE,
    owner_player_id   UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    author_player_id  UUID         REFERENCES players (id) ON DELETE SET NULL,
    author_name       VARCHAR(20)  NOT NULL,
    body              VARCHAR(200) NOT NULL,
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    mailed_at         TIMESTAMPTZ,
    CONSTRAINT ck_guestbook_body CHECK (length(btrim(body)) > 0)
);
CREATE INDEX idx_guestbook_owner ON home_guestbook (owner_player_id, id DESC);
CREATE INDEX idx_guestbook_unmailed ON home_guestbook (owner_player_id) WHERE mailed_at IS NULL;
CREATE INDEX idx_guestbook_author ON home_guestbook (author_player_id, property_asset_id, created_at);

-- 방명록 도착 메일
ALTER TABLE player_mail DROP CONSTRAINT ck_mail_kind;
ALTER TABLE player_mail ADD CONSTRAINT ck_mail_kind CHECK (kind IN ('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'MARKET_SOLD',
    'VEHICLE_SOLD', 'LOTTERY_RESULT', 'LOAN_FORECLOSED', 'PROPERTY_INCOME_FULL', 'DESIGN_REVIEWED', 'ADMIN_NOTICE',
    'TICKET_REPLY', 'STORY_REWARD', 'FLOWER_GIFT', 'BEST_FRIEND', 'GUESTBOOK'));
