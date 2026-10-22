-- Dedicated farming land, separate from the old buildable vacant LAND type.
ALTER TABLE property_class_configs DROP CONSTRAINT ck_property_class_code;
ALTER TABLE property_class_configs ADD CONSTRAINT ck_property_class_code CHECK
 (property_class IN ('SMALL_GARAGE','WORKSHOP','SHOP','LAND','HOME','APARTMENT','FARMLAND'));
INSERT INTO property_class_configs(property_class,display_name,garage_slots,income_per_minute,maintenance_per_minute)
 VALUES ('FARMLAND','농지',0,0,0);

ALTER TABLE property_parcels DROP CONSTRAINT property_parcels_exterior_style_check;
ALTER TABLE property_parcels ADD CONSTRAINT property_parcels_exterior_style_check CHECK
 (exterior_style IN ('LAND','HANOK','COTTAGE','GARAGE','WORKSHOP','SHOP','LOFT','APT_301','APT_302','APT_501','BAKERY','FLORIST','BOOKSHOP',
 'FARM_GARDEN','FARM_RIVER','FARM_FIELD','FARM_ORCHARD'));
ALTER TABLE property_parcels DROP CONSTRAINT ck_property_development;
ALTER TABLE property_parcels ADD CONSTRAINT ck_property_development CHECK (
 (development_stage='LAND' AND property_class='LAND' AND exterior_style='LAND') OR
 (development_stage='LAND' AND property_class='FARMLAND' AND exterior_style LIKE 'FARM_%') OR
 (development_stage='BUILT' AND property_class NOT IN ('LAND','FARMLAND') AND exterior_style<>'LAND' AND exterior_style NOT LIKE 'FARM_%'));
ALTER TABLE property_parcels ADD COLUMN area_m2 INTEGER CHECK (area_m2 > 0);
ALTER TABLE property_parcels ADD COLUMN soil_type VARCHAR(30);
ALTER TABLE property_parcels ADD COLUMN water_supply VARCHAR(40);
ALTER TABLE property_parcels ADD CONSTRAINT ck_farmland_details CHECK
 (property_class<>'FARMLAND' OR (area_m2 IS NOT NULL AND soil_type IS NOT NULL AND water_supply IS NOT NULL));

INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,development_stage,exterior_style,
 income_per_minute,maintenance_per_minute,area_m2,soil_type,water_supply,description,furniture_allowance) VALUES
 ('50000000-0000-0000-0000-000000000601','NODEUL-FARM','노들 작은 텃밭','용산구','STUDIO','FARMLAND',1200,7,'LAND','FARM_GARDEN',7,3,24,'부드러운 양토','공용 급수대','작은 울타리 안에 가지런한 두둑이 놓인 입문용 농지예요. 24㎡의 경작지를 직접 소유하고 분당 4벨의 순수익을 모을 수 있어요.','{}'),
 ('50000000-0000-0000-0000-000000000602','YANGJAE-FARM','양재 물길 농지','서초구','STUDIO','FARMLAND',1800,8,'LAND','FARM_RIVER',12,4,48,'촉촉한 식양토','관개 수로','물길을 따라 길게 펼쳐진 48㎡ 농지예요. 파란 관개 수로와 초록 경작 줄이 특징이며 분당 순수익은 8벨이에요.','{}'),
 ('50000000-0000-0000-0000-000000000603','GANGDONG-FARM','강동 너른 밭','강동구','DELUXE','FARMLAND',3600,9,'LAND','FARM_FIELD',20,6,96,'비옥한 사양토','개별 급수','햇살을 넉넉히 받는 96㎡의 넓은 농지예요. 여러 줄의 두둑과 농기구 보관대가 있고 분당 순수익은 14벨이에요.','{}'),
 ('50000000-0000-0000-0000-000000000604','MAGOK-FARM','마곡 과수 농지','강서구','DELUXE','FARMLAND',5800,10,'LAND','FARM_ORCHARD',31,9,160,'배수 좋은 양토','점적 관수','과수 줄과 관수 시설을 갖춘 160㎡ 농지예요. 둥근 나무 수관이 늘어선 경작지에서 분당 22벨의 순수익을 모아 보세요.','{}');
