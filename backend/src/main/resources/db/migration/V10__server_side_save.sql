-- ============================================================================
--  V10 게임 저장 데이터 · 창작 장터를 서버로
--
--  지금까지 프론트가 브라우저 localStorage 에 들고 있던 것을 DB 로 옮긴다.
--   - player_profiles   : 꾸미기(look) · 최고 기록 · 도감 · 집 배치 · 설정
--                         (마지막 위치는 이미 players.last_position 에 있다)
--   - market_listings   : 창작 장터에 올린 작품. 처음 9개는 시스템 진열품(seed_key)이다.
--   - market_purchases  : 누가 어떤 작품을 샀는지. 한 사람은 한 작품을 한 번만 산다.
--
--  JSON 칸은 서버가 모양을 정의하지 않는다. 게임 클라이언트가 쓰는 모양을 그대로 보관한다.
--  코인 이동은 기존 coin_transactions 원장(MARKET_BUY / CREATOR_ROYALTY)에 남긴다.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 플레이어 저장 데이터 (1인 1행, 처음 저장할 때 만든다)
-- ---------------------------------------------------------------------------

CREATE TABLE player_profiles (
    player_id   UUID PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    look        JSONB,
    best_scores JSONB       NOT NULL DEFAULT '{}',
    dex         JSONB       NOT NULL DEFAULT '{}',
    house       JSONB       NOT NULL DEFAULT '[]',
    settings    JSONB       NOT NULL DEFAULT '{}',
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 창작 장터 작품
-- ---------------------------------------------------------------------------

-- art 는 사용자가 그린 PNG data URL, seed_key 는 클라이언트에 내장된 시스템 그림 이름이다.
-- 둘 중 하나는 반드시 있어야 화면에 그릴 수 있다.
-- creator_player_id 가 NULL 이면 시스템 진열품이라 판매 수익을 받을 사람이 없다.
CREATE TABLE market_listings (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind              VARCHAR(20)  NOT NULL,
    name              VARCHAR(40)  NOT NULL,
    price             BIGINT       NOT NULL,
    art               TEXT,
    base_color        VARCHAR(20),
    model_url         VARCHAR(512),
    seed_key          VARCHAR(40),
    creator_player_id UUID REFERENCES players (id) ON DELETE CASCADE,
    creator_name      VARCHAR(20)  NOT NULL,
    active            BOOLEAN      NOT NULL DEFAULT true,
    review_status     VARCHAR(20)  NOT NULL DEFAULT 'PENDING',
    review_note       VARCHAR(200),
    created_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    reviewed_at       TIMESTAMPTZ,
    CONSTRAINT uq_market_listing_seed_key UNIQUE (seed_key),
    CONSTRAINT ck_market_listing_kind CHECK (kind IN ('TOP', 'FURNITURE', 'CAR')),
    CONSTRAINT ck_market_listing_price CHECK (price >= 0),
    CONSTRAINT ck_market_listing_review CHECK (review_status IN ('PENDING', 'APPROVED', 'REJECTED')),
    CONSTRAINT ck_market_listing_art CHECK (art IS NOT NULL OR seed_key IS NOT NULL)
);

-- 자동 심사(MarketReviewJob)가 오래된 대기 작품만 빠르게 집는다.
CREATE INDEX ix_market_listings_pending
    ON market_listings (review_status, created_at)
    WHERE review_status = 'PENDING';

CREATE INDEX ix_market_listings_creator ON market_listings (creator_player_id);

-- ---------------------------------------------------------------------------
-- 창작 장터 구매
-- ---------------------------------------------------------------------------

-- price = fee + net. 수수료(fee)는 어디에도 적립하지 않고 사라진다(코인 소각).
CREATE TABLE market_purchases (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    listing_id      UUID        NOT NULL REFERENCES market_listings (id) ON DELETE CASCADE,
    buyer_player_id UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    price           BIGINT      NOT NULL,
    fee             BIGINT      NOT NULL,
    net             BIGINT      NOT NULL,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_market_purchase_listing_buyer UNIQUE (listing_id, buyer_player_id),
    CONSTRAINT ck_market_purchase_amounts CHECK (price >= 0 AND fee >= 0 AND net >= 0)
);

CREATE INDEX ix_market_purchases_listing ON market_purchases (listing_id);
CREATE INDEX ix_market_purchases_buyer ON market_purchases (buyer_player_id);

-- ---------------------------------------------------------------------------
-- 시스템 진열품 9개 (프론트 MARKET_SEED 와 같은 값). 심사를 거치지 않고 바로 판다.
-- ---------------------------------------------------------------------------

INSERT INTO market_listings
    (seed_key, kind, name, price, base_color, creator_name, active, review_status, created_at, reviewed_at)
SELECT v.seed_key, v.kind, v.name, v.price, v.base_color, v.creator_name, true, 'APPROVED',
       now() - interval '1 day' + v.n * interval '1 minute',
       now() - interval '1 day' + v.n * interval '1 minute'
  FROM (VALUES
        ('heart',     'TOP',       '하트 뿅뿅 티',   240,  '#ffd6e0', '냥시장', 1),
        ('star',      'TOP',       '밤하늘 별 티',   320,  '#3a3f6b', '도토리', 2),
        ('seoul',     'TOP',       '서울섬 로고 티', 180,  '#ffffff', '모카',   3),
        ('bearchair', 'FURNITURE', '곰돌이 의자',    420,  '#ffffff', '도토리', 4),
        ('cloudsofa', 'FURNITURE', '몽글 구름 소파', 680,  '#ffffff', '냥시장', 5),
        ('flowerpot', 'FURNITURE', '해바라기 화분',  260,  '#ffffff', '모카',   6),
        ('minicar',   'CAR',       '말랑 미니카',    900,  '#ffffff', '냥시장', 7),
        ('bluevan',   'CAR',       '하늘 캠핑밴',    1400, '#ffffff', '도토리', 8),
        ('lemon',     'CAR',       '레몬 택시',      1100, '#ffffff', '모카',   9)
       ) AS v (seed_key, kind, name, price, base_color, creator_name, n);
