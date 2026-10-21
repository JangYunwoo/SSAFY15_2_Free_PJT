-- 📱 폰 메일: 회원에게 오는 알림함 (친구 신청 · 작품 판매 · 로또 결과 · 대출 압류 · 부동산 수익 · 작품 검수)
-- 알림을 만든 일과 같은 트랜잭션에서 넣는다. 같은 일로 두 번 오지 않게 dedupe_key 가 있으면 회원마다 한 번만.
CREATE TABLE player_mail (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    player_id  UUID         NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    kind       VARCHAR(32)  NOT NULL,
    title      VARCHAR(80)  NOT NULL,
    body       VARCHAR(300) NOT NULL,
    data       JSONB        NOT NULL DEFAULT '{}'::jsonb,
    dedupe_key VARCHAR(160),
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    read_at    TIMESTAMPTZ,
    CONSTRAINT ck_mail_kind CHECK (kind IN ('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'MARKET_SOLD', 'VEHICLE_SOLD',
        'LOTTERY_RESULT', 'LOAN_FORECLOSED', 'PROPERTY_INCOME_FULL', 'DESIGN_REVIEWED')),
    CONSTRAINT uq_mail_dedupe UNIQUE (player_id, dedupe_key)
);
CREATE INDEX idx_mail_player ON player_mail (player_id, id DESC);
CREATE INDEX idx_mail_unread ON player_mail (player_id) WHERE read_at IS NULL;
