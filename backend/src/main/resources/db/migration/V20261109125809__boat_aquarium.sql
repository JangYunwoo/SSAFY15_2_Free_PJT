-- boat_aquarium: 내가 그린 보트 · 선착장에서 꺼내 타기 · 집 수족관 (docs/designs/boat-aquarium.md)

-- 1) 그린 탈것 종류: 자동차(기존 전부) / 보트. 그림 · 3D · 저장 흐름은 같고 쓰는 곳만 다르다.
ALTER TABLE drawn_vehicles ADD COLUMN vehicle_type VARCHAR(8) NOT NULL DEFAULT 'CAR';
ALTER TABLE drawn_vehicles ADD CONSTRAINT ck_drawn_vehicle_type CHECK (vehicle_type IN ('CAR', 'BOAT'));
CREATE INDEX ix_drawn_vehicles_owner_type ON drawn_vehicles (owner_player_id, vehicle_type) WHERE deleted_at IS NULL;

-- 2) 고른 보트 (플레이어당 하나 · 재접속해도 그대로). 자동차 소환 선택(player_drawn_vehicle_selections)과 따로 둔다.
CREATE TABLE player_boat_selections (
    player_id         UUID         PRIMARY KEY REFERENCES players (id),
    drawn_vehicle_id  UUID         NOT NULL REFERENCES drawn_vehicles (id),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- 3) 꺼낸 보트 (플레이어당 하나 — 기본 키가 중복 생성을 막는다). 선착장 · 탑승 중인지만 서버가 기억한다.
--    물 위 위치는 섬 소켓 위치로 따로 오고, 끊기면 보트는 꺼낸 선착장으로 돌아가 탑승이 풀린다.
CREATE TABLE player_active_boats (
    player_id         UUID         PRIMARY KEY REFERENCES players (id),
    drawn_vehicle_id  UUID         NOT NULL REFERENCES drawn_vehicles (id),
    pier_code         VARCHAR(24)  NOT NULL,
    aboard            BOOLEAN      NOT NULL DEFAULT false,
    launched_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- 4) 수족관에 넣은 물고기: 가방(OWNED) ↔ 수족관(AQUARIUM). 어느 집(space)에 들어 있는지 기억한다.
--    수족관 가구 id(placed_assets.id)는 배치를 저장할 때마다 새로 생기므로 집 단위로 센다.
ALTER TABLE sea_fish_catches ADD COLUMN aquarium_space_id UUID REFERENCES space_instances (id);
ALTER TABLE sea_fish_catches ADD COLUMN aquarium_at TIMESTAMPTZ;
ALTER TABLE sea_fish_catches DROP CONSTRAINT sea_fish_catches_status_check;
ALTER TABLE sea_fish_catches ADD CONSTRAINT sea_fish_catches_status_check CHECK (status IN ('CASTING','OWNED','SOLD','VOID','BUSINESS','AQUARIUM'));
ALTER TABLE sea_fish_catches DROP CONSTRAINT ck_sea_fish_lifecycle;
ALTER TABLE sea_fish_catches ADD CONSTRAINT ck_sea_fish_lifecycle CHECK (
    (status IN ('CASTING','VOID') AND caught_at IS NULL AND sold_at IS NULL AND sold_price IS NULL) OR
    (status IN ('OWNED','BUSINESS','AQUARIUM') AND caught_at IS NOT NULL AND sold_at IS NULL AND sold_price IS NULL) OR
    (status = 'SOLD' AND caught_at IS NOT NULL AND sold_at IS NOT NULL AND sold_price IS NOT NULL)
);
ALTER TABLE sea_fish_catches ADD CONSTRAINT ck_sea_fish_aquarium CHECK ((status = 'AQUARIUM') = (aquarium_space_id IS NOT NULL));
CREATE INDEX ix_sea_fish_aquarium ON sea_fish_catches (aquarium_space_id) WHERE status = 'AQUARIUM';

-- 5) 관리자 관측: 보트 · 수족관 실패와 중복 요청 기록 (성공은 표에서 바로 센다)
CREATE TABLE boat_aquarium_events (
    id          BIGSERIAL    PRIMARY KEY,
    player_id   UUID         REFERENCES players (id),
    action      VARCHAR(24)  NOT NULL,
    outcome     VARCHAR(12)  NOT NULL CHECK (outcome IN ('FAILED', 'DUPLICATE')),
    code        VARCHAR(48),
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX ix_boat_aquarium_events_time ON boat_aquarium_events (created_at DESC);
