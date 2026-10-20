-- ============================================================================
--  V15 MVP 5 집·부동산 핵심 (docs/mvp.md §8, §13.1 "최초 부동산 구매")
--
--   - property_parcels       : 분양 필지. 가격·종류·기본 가구는 서버가 정한다.
--   - property_instances     : 팔린 필지 = 소유 자산(owned_assets PROPERTY) 한 건. parcel_id 유일 → 한 필지는 한 번만 팔린다.
--   - space_instances        : 집 안 공간. layout_version 으로 배치 저장 충돌(다른 탭·늦은 응답)을 막는다.
--   - placed_assets          : 공간 안 가구 배치. 위치는 방 안쪽, 회전은 90도 단위만.
--   - player_space_presence  : 지금 들어가 있는 공간과 나갈 때 돌아갈 섬 위치. 재접속 복구에 쓴다.
--
--  번호: 진행 중인 다른 작업이 V13·V14 를 쓰고 있어 V15 로 둔다.
--  가구는 shared/items.json 카탈로그 id(item_code)를 쓴다. 회원 가구 인벤토리는 아직 없어서
--  필지마다 정해 둔 기본 가구(furniture_allowance) 안에서만 놓을 수 있다.
-- ============================================================================

CREATE TABLE property_parcels (
    id                  UUID PRIMARY KEY,
    parcel_code         VARCHAR(40) NOT NULL,
    name                VARCHAR(60) NOT NULL,
    district            VARCHAR(40) NOT NULL,
    property_type       VARCHAR(20) NOT NULL,
    base_price          BIGINT      NOT NULL,
    sale_status         VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
    furniture_allowance JSONB       NOT NULL DEFAULT '{}'::jsonb,
    sort_order          INTEGER     NOT NULL DEFAULT 0,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_property_parcel_code UNIQUE (parcel_code),
    CONSTRAINT ck_property_parcel_type CHECK (property_type IN ('STUDIO', 'DELUXE', 'PENTHOUSE')),
    CONSTRAINT ck_property_parcel_price CHECK (base_price > 0),
    CONSTRAINT ck_property_parcel_sale_status CHECK (sale_status IN ('AVAILABLE', 'RESERVED', 'DISABLED')),
    CONSTRAINT ck_property_parcel_allowance CHECK (jsonb_typeof(furniture_allowance) = 'object')
);

CREATE TABLE property_instances (
    owned_asset_id UUID PRIMARY KEY REFERENCES owned_assets (id),
    parcel_id      UUID        NOT NULL REFERENCES property_parcels (id),
    property_type  VARCHAR(20) NOT NULL,
    purchase_price BIGINT      NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_property_instance_parcel UNIQUE (parcel_id),
    CONSTRAINT ck_property_instance_price CHECK (purchase_price > 0)
);

CREATE TABLE space_instances (
    id                UUID PRIMARY KEY,
    property_asset_id UUID        NOT NULL REFERENCES owned_assets (id),
    space_type        VARCHAR(20) NOT NULL DEFAULT 'HOME',
    layout_version    BIGINT      NOT NULL DEFAULT 0,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_space_instance_property UNIQUE (property_asset_id),
    CONSTRAINT ck_space_instance_type CHECK (space_type IN ('HOME')),
    CONSTRAINT ck_space_instance_layout_version CHECK (layout_version >= 0)
);

-- 방 크기는 프론트 interior.js HOME_HALF(4.6 × 3.6)에서 가구 놓는 칸이 닿는 범위다.
CREATE TABLE placed_assets (
    id               UUID PRIMARY KEY,
    space_id         UUID         NOT NULL REFERENCES space_instances (id),
    owned_asset_id   UUID         REFERENCES owned_assets (id),
    item_code        VARCHAR(40),
    position_x       NUMERIC(6,2) NOT NULL,
    position_z       NUMERIC(6,2) NOT NULL,
    rotation_quarter SMALLINT     NOT NULL DEFAULT 0,
    sort_order       INTEGER      NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_placed_asset_one_source CHECK ((owned_asset_id IS NULL) <> (item_code IS NULL)),
    CONSTRAINT ck_placed_asset_rotation CHECK (rotation_quarter BETWEEN 0 AND 3),
    CONSTRAINT ck_placed_asset_x CHECK (position_x BETWEEN -4.1 AND 4.1),
    CONSTRAINT ck_placed_asset_z CHECK (position_z BETWEEN -3.1 AND 3.0)
);

CREATE INDEX ix_placed_assets_space ON placed_assets (space_id, sort_order);
CREATE UNIQUE INDEX uq_placed_assets_owned_asset ON placed_assets (owned_asset_id) WHERE owned_asset_id IS NOT NULL;

CREATE TABLE player_space_presence (
    player_id       UUID PRIMARY KEY REFERENCES players (id),
    space_id        UUID        NOT NULL REFERENCES space_instances (id),
    return_position JSONB       NOT NULL,
    entered_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_space_presence_return CHECK (jsonb_typeof(return_position) = 'object')
);

-- 종로 흥인지문 옆 "내 집" 건물 안의 호실들. 가격은 과일 퀘스트(100벨) 기준으로 잡았다.
INSERT INTO property_parcels (id, parcel_code, name, district, property_type, base_price, furniture_allowance, sort_order) VALUES
 ('50000000-0000-0000-0000-000000000101', 'JONGNO-101', '종로 한옥 101호', '종로구', 'STUDIO', 1500,
  '{"bed_pink":1,"table_round":1,"chair_wood":2,"lamp_floor":1,"plant_pot":2,"rug_round":1}', 1),
 ('50000000-0000-0000-0000-000000000102', 'JONGNO-102', '종로 한옥 102호', '종로구', 'STUDIO', 1500,
  '{"bed_pink":1,"table_round":1,"chair_wood":2,"lamp_floor":1,"plant_pot":2,"rug_round":1}', 2),
 ('50000000-0000-0000-0000-000000000201', 'JONGNO-201', '흥인지문뷰 201호', '종로구', 'DELUXE', 3000,
  '{"bed_pink":1,"table_round":1,"chair_wood":2,"lamp_floor":2,"plant_pot":3,"rug_round":1,"sofa_mint":1,"tv_retro":1,"shelf_book":1,"cushion":2}', 3),
 ('50000000-0000-0000-0000-000000000202', 'JONGNO-202', '흥인지문뷰 202호', '종로구', 'DELUXE', 3000,
  '{"bed_pink":1,"table_round":1,"chair_wood":2,"lamp_floor":2,"plant_pot":3,"rug_round":1,"sofa_mint":1,"tv_retro":1,"shelf_book":1,"cushion":2}', 4),
 ('50000000-0000-0000-0000-000000000301', 'JONGNO-301', '종로 펜트하우스 301호', '종로구', 'PENTHOUSE', 8000,
  '{"bed_pink":2,"table_round":2,"chair_wood":4,"lamp_floor":2,"plant_pot":4,"rug_round":2,"sofa_mint":2,"tv_retro":1,"shelf_book":2,"cushion":4,"piano":1,"fridge":1}', 5);
