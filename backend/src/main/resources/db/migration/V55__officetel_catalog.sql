-- Individual residential/work units; world placement remains deferred.
-- V53(농사) · V54(도로 레이스)와 번호가 겹쳐 V55로 옮김. 아래 제약은 V53 목록을 덮어쓰므로 V53의 FARM 등급·외관도 함께 허용한다.
ALTER TABLE property_class_configs DROP CONSTRAINT ck_property_class_code;
ALTER TABLE property_class_configs ADD CONSTRAINT ck_property_class_code CHECK
 (property_class IN ('SMALL_GARAGE','WORKSHOP','SHOP','LAND','HOME','APARTMENT','FARMLAND','FARM','OFFICETEL'));
INSERT INTO property_class_configs(property_class,display_name,garage_slots,income_per_minute,maintenance_per_minute)
 VALUES ('OFFICETEL','오피스텔',0,0,0);

ALTER TABLE property_parcels DROP CONSTRAINT property_parcels_exterior_style_check;
ALTER TABLE property_parcels ADD CONSTRAINT property_parcels_exterior_style_check CHECK
 (exterior_style IN ('LAND','HANOK','COTTAGE','GARAGE','WORKSHOP','SHOP','LOFT','APT_301','APT_302','APT_501','BAKERY','FLORIST','BOOKSHOP',
 'FARM_GARDEN','FARM_RIVER','FARM_FIELD','FARM_ORCHARD','FARM','OFFICE_601','OFFICE_602'));
ALTER TABLE property_parcels DROP CONSTRAINT ck_apartment_unit;
ALTER TABLE property_parcels ADD CONSTRAINT ck_apartment_unit CHECK
 (property_class NOT IN ('APARTMENT','OFFICETEL') OR (building_code IS NOT NULL AND unit_label IS NOT NULL));

INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,exterior_style,
 income_per_minute,maintenance_per_minute,building_code,unit_label,description,furniture_allowance) VALUES
 ('50000000-0000-0000-0000-000000000701','GANGNAM-OFFICE-601','강남 리프 오피스텔 601호','강남구','STUDIO','OFFICETEL',5200,11,'OFFICE_601',
 25,8,'GANGNAM-LEAF','601호','청록빛 유리창과 옥상 정원이 있는 오피스텔 6층의 아늑한 호실이에요. 주거와 작업을 함께하는 공간을 호수별로 소유하고 꾸밀 수 있어요. 분당 순수익은 17벨이에요.','{"chair_wood":2,"table_round":1,"plant_pot":1}'),
 ('50000000-0000-0000-0000-000000000702','GANGNAM-OFFICE-602','강남 리프 오피스텔 602호','강남구','DELUXE','OFFICETEL',6800,12,'OFFICE_602',
 35,11,'GANGNAM-LEAF','602호','같은 리프 오피스텔의 넉넉한 이웃 호실이에요. 601호와 별도의 소유권과 실내 공간을 가지며, 큰 창 앞에 나만의 작업 공간을 꾸밀 수 있어요. 분당 순수익은 24벨이에요.','{"chair_wood":2,"table_round":1,"shelf_book":1,"lamp_floor":1}');
