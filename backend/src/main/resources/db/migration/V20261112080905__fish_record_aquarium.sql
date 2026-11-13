-- 판매 기록은 SOLD 상태 및 정산 기록을 유지한 채 전시 위치만 저장한다.
ALTER TABLE sea_fish_catches DROP CONSTRAINT ck_sea_fish_aquarium;
ALTER TABLE sea_fish_catches ADD CONSTRAINT ck_sea_fish_aquarium CHECK (
    (status = 'AQUARIUM' AND aquarium_space_id IS NOT NULL) OR
    (status = 'SOLD') OR
    (status NOT IN ('AQUARIUM','SOLD') AND aquarium_space_id IS NULL)
);
CREATE INDEX ix_sea_fish_record_aquarium ON sea_fish_catches (aquarium_space_id) WHERE status = 'SOLD' AND aquarium_space_id IS NOT NULL;
