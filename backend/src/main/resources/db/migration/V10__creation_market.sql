CREATE TABLE design_templates (
 id VARCHAR(60) PRIMARY KEY, category VARCHAR(20) NOT NULL CHECK(category IN ('VEHICLE','FURNITURE','ACCESSORY')),
 version INTEGER NOT NULL CHECK(version>0), slot VARCHAR(30) NOT NULL, name VARCHAR(100) NOT NULL,
 rules JSONB NOT NULL, enabled BOOLEAN NOT NULL DEFAULT true
);
-- 기능/성능/좌석/충돌은 버전이 고정된 서버 템플릿만 제공한다. 집 외형은 활성화하지 않는다.
INSERT INTO design_templates(id,category,version,slot,name,rules) VALUES
 ('vehicle-l1-v1','VEHICLE',1,'BODY','레벨 1 자동차','{"level":1,"maxSpeed":30,"acceleration":4,"steering":0.8,"seats":1,"bounds":[2,2,4],"origin":[0,0,0],"collision":"BOX"}'),
 ('vehicle-l2-v1','VEHICLE',1,'BODY','레벨 2 자동차','{"level":2,"maxSpeed":45,"acceleration":6,"steering":0.9,"seats":2,"bounds":[2,2,4],"origin":[0,0,0],"collision":"BOX"}'),
 ('vehicle-l3-v1','VEHICLE',1,'BODY','레벨 3 자동차','{"level":3,"maxSpeed":60,"acceleration":8,"steering":1.0,"seats":4,"bounds":[2,2,4],"origin":[0,0,0],"collision":"BOX"}'),
 ('chair-v1','FURNITURE',1,'APPEARANCE','둥근 의자','{"bounds":[1,1.5,1],"origin":[0,0,0],"collision":"BOX","seatPosition":[0,0.6,0],"style":"ROUNDED"}'),
 ('hat-v1','ACCESSORY',1,'HEAD','모자','{"bounds":[0.5,0.4,0.5],"origin":[0,0,0],"attachment":"HEAD","scale":1}');
CREATE TABLE designs (
 id UUID PRIMARY KEY, creator_player_id UUID NOT NULL REFERENCES players,
 title VARCHAR(100) NOT NULL CHECK(length(trim(title))>0), description VARCHAR(2000) NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_design_creator ON designs(creator_player_id,created_at DESC,id DESC);
CREATE TABLE design_versions (
 id UUID PRIMARY KEY, design_id UUID NOT NULL REFERENCES designs, version_no INTEGER NOT NULL CHECK(version_no>0),
 template_id VARCHAR(60) NOT NULL REFERENCES design_templates,
 artifact BYTEA NOT NULL CHECK(octet_length(artifact) BETWEEN 20 AND 10485760),
 checksum VARCHAR(64) NOT NULL,
 scan_status VARCHAR(20) NOT NULL CHECK(scan_status='PASSED'),
 moderation_status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
   CHECK(moderation_status IN ('DRAFT','PENDING_REVIEW','APPROVED','REJECTED','SUSPENDED')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(design_id,version_no)
);
CREATE TABLE market_listings (
 id UUID PRIMARY KEY, design_version_id UUID NOT NULL REFERENCES design_versions,
 seller_player_id UUID NOT NULL REFERENCES players,
 price BIGINT NOT NULL CHECK(price BETWEEN 1 AND 1000000000),
 listing_version BIGINT NOT NULL DEFAULT 1 CHECK(listing_version>0),
 status VARCHAR(20) NOT NULL CHECK(status IN ('ACTIVE','CANCELLED')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), cancelled_at TIMESTAMPTZ,
 CHECK((status='ACTIVE' AND cancelled_at IS NULL) OR (status='CANCELLED' AND cancelled_at IS NOT NULL))
);
CREATE UNIQUE INDEX uq_active_version_listing ON market_listings(design_version_id) WHERE status='ACTIVE';
CREATE INDEX idx_listing_cursor ON market_listings(created_at DESC,id DESC) WHERE status='ACTIVE';
CREATE TABLE market_trades (
 id UUID PRIMARY KEY, listing_id UUID NOT NULL REFERENCES market_listings,
 design_version_id UUID NOT NULL REFERENCES design_versions,
 buyer_player_id UUID NOT NULL REFERENCES players, seller_player_id UUID NOT NULL REFERENCES players,
 listing_version BIGINT NOT NULL, price BIGINT NOT NULL CHECK(price>0),
 creator_earnings BIGINT NOT NULL CHECK(creator_earnings>=0), platform_fee BIGINT NOT NULL CHECK(platform_fee>=0),
 fee_bps INTEGER NOT NULL CHECK(fee_bps BETWEEN 0 AND 10000),
 business_operation_id UUID NOT NULL UNIQUE REFERENCES business_operations,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(price=creator_earnings+platform_fee), CHECK(buyer_player_id<>seller_player_id),
 UNIQUE(buyer_player_id,design_version_id), UNIQUE(id,design_version_id,buyer_player_id)
);
CREATE INDEX idx_trade_buyer ON market_trades(buyer_player_id,created_at DESC,id DESC);
CREATE INDEX idx_trade_seller ON market_trades(seller_player_id,created_at DESC,id DESC);
CREATE TABLE platform_fee_transactions (
 id UUID PRIMARY KEY, trade_id UUID NOT NULL UNIQUE REFERENCES market_trades,
 amount BIGINT NOT NULL CHECK(amount>0), business_operation_id UUID NOT NULL UNIQUE REFERENCES business_operations,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE asset_licenses (
 id UUID PRIMARY KEY, trade_id UUID NOT NULL UNIQUE, design_version_id UUID NOT NULL,
 player_id UUID NOT NULL REFERENCES players,
 license_type VARCHAR(30) NOT NULL DEFAULT 'PERMANENT_PERSONAL' CHECK(license_type='PERMANENT_PERSONAL'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(trade_id,design_version_id,player_id) REFERENCES market_trades(id,design_version_id,buyer_player_id),
 UNIQUE(player_id,design_version_id)
);
CREATE INDEX idx_license_player ON asset_licenses(player_id,created_at DESC,id DESC);
CREATE TABLE design_targets (
 id UUID PRIMARY KEY, player_id UUID NOT NULL REFERENCES players,
 template_id VARCHAR(60) NOT NULL REFERENCES design_templates,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(), UNIQUE(id,player_id)
);
CREATE TABLE design_applications (
 target_id UUID PRIMARY KEY, player_id UUID NOT NULL REFERENCES players,
 design_version_id UUID NOT NULL REFERENCES design_versions,
 applied_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(target_id,player_id) REFERENCES design_targets(id,player_id)
);
CREATE TABLE content_reports (
 id UUID PRIMARY KEY, reporter_player_id UUID NOT NULL REFERENCES players,
 design_version_id UUID NOT NULL REFERENCES design_versions,
 reason VARCHAR(1000) NOT NULL CHECK(length(trim(reason))>0),
 status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','RESOLVED')),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE design_moderations (
 id UUID PRIMARY KEY, design_version_id UUID NOT NULL REFERENCES design_versions,
 moderator_player_id UUID NOT NULL REFERENCES players,
 previous_status VARCHAR(20) NOT NULL, new_status VARCHAR(20) NOT NULL,
 reason VARCHAR(1000) NOT NULL CHECK(length(trim(reason))>0),
 report_id UUID REFERENCES content_reports, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
