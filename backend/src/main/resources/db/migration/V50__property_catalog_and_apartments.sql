-- Ten browsable listings. World placement is intentionally deferred.
ALTER TABLE property_class_configs DROP CONSTRAINT ck_property_class_code;
ALTER TABLE property_class_configs ADD CONSTRAINT ck_property_class_code CHECK
 (property_class IN ('SMALL_GARAGE','WORKSHOP','SHOP','LAND','HOME','APARTMENT'));
INSERT INTO property_class_configs(property_class,display_name,garage_slots,income_per_minute,maintenance_per_minute)
 VALUES ('APARTMENT','아파트',1,44,16);
ALTER TABLE property_parcels DROP CONSTRAINT property_parcels_exterior_style_check;
ALTER TABLE property_parcels ADD CONSTRAINT property_parcels_exterior_style_check CHECK
 (exterior_style IN ('LAND','HANOK','COTTAGE','GARAGE','WORKSHOP','SHOP','LOFT','APT_301','APT_302','APT_501','BAKERY','FLORIST','BOOKSHOP'));
ALTER TABLE property_parcels ADD COLUMN income_per_minute BIGINT CHECK (income_per_minute BETWEEN 0 AND 1000000000);
ALTER TABLE property_parcels ADD COLUMN maintenance_per_minute BIGINT CHECK (maintenance_per_minute BETWEEN 0 AND 1000000000);
ALTER TABLE property_parcels ADD COLUMN building_code VARCHAR(40);
ALTER TABLE property_parcels ADD COLUMN unit_label VARCHAR(20);
ALTER TABLE property_parcels ADD COLUMN description VARCHAR(300);
CREATE UNIQUE INDEX uq_apartment_building_unit ON property_parcels(building_code,unit_label) WHERE unit_label IS NOT NULL;

-- Preserve earned value/fractional progress at the rate cutover, without granting
-- income for the previous zero-income home's holding period.
UPDATE property_instances pi SET income_calculated_at=CURRENT_TIMESTAMP -
 (LEAST(GREATEST(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP-pi.income_calculated_at)),0),c.offline_cap_minutes*60)
 * GREATEST(c.income_per_minute-c.maintenance_per_minute,0) / v.new_net * INTERVAL '1 second')
FROM property_parcels pp JOIN property_class_configs c ON c.property_class=pp.property_class
JOIN (VALUES ('JONGNO-301',28.0),('GARDEN-HOME',6.0)) v(code,new_net) ON pp.parcel_code=v.code
WHERE pi.parcel_id=pp.id AND pi.released_at IS NULL;

UPDATE property_parcels SET name='종로 하늘아파트 301호',property_class='APARTMENT',exterior_style='APT_301',
 building_code='JONGNO-SKY',unit_label='301호',income_per_minute=44,maintenance_per_minute=16,sort_order=4,
 description='종로 하늘아파트 3층의 햇살 가득한 집이에요. 같은 건물의 다른 호수와 별도로 소유하고 꾸밀 수 있어요.'
 WHERE parcel_code='JONGNO-301';
UPDATE property_parcels SET income_per_minute=10,maintenance_per_minute=4,sort_order=1,
 description='낮은 담장과 작은 정원이 있는 주택이에요. 나만의 가구로 꾸미며 분당 주거 수익을 모아 보세요.' WHERE parcel_code='GARDEN-HOME';
UPDATE property_parcels SET income_per_minute=40,maintenance_per_minute=15,sort_order=7,
 description='분홍 차양이 반기는 성수의 골목 상점이에요. 상품을 매입하고 보유 상품을 판매할 수 있어요.' WHERE parcel_code='SEONGSU-SHOP';
INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,exterior_style,
 income_per_minute,maintenance_per_minute,building_code,unit_label,description,furniture_allowance) VALUES
 ('50000000-0000-0000-0000-000000000501','BUKCHON-HOME','북촌 기와 주택','종로구','STUDIO','HOME',3200,2,'HANOK',16,6,NULL,NULL,'기와지붕과 나무 기둥이 어우러진 한옥이에요. 조용한 마당을 품은 생활 공간이에요.','{"chair_wood":2,"table_round":1}'),
 ('50000000-0000-0000-0000-000000000502','HANNAM-HOME','한남 테라스 주택','용산구','DELUXE','HOME',4600,3,'LOFT',23,8,NULL,NULL,'큰 창과 옥상 테라스를 갖춘 주택이에요. 녹음이 있는 넓은 외관이 특징이에요.','{"chair_wood":2,"plant_pot":2}'),
 ('50000000-0000-0000-0000-000000000503','JONGNO-302','종로 하늘아파트 302호','종로구','DELUXE','APARTMENT',8400,5,'APT_302',29,9,'JONGNO-SKY','302호','301호와 같은 아파트의 이웃 호수예요. 소유권과 실내 공간은 호수별로 분리돼요.','{"chair_wood":2,"lamp_floor":1}'),
 ('50000000-0000-0000-0000-000000000504','JONGNO-501','종로 하늘아파트 501호','종로구','PENTHOUSE','APARTMENT',12500,6,'APT_501',34,11,'JONGNO-SKY','501호','하늘아파트 최상층 호수예요. 창밖 전망을 즐기는 높은 층의 생활 공간이에요.','{"chair_wood":2,"shelf_book":1}'),
 ('50000000-0000-0000-0000-000000000505','YEONNAM-BAKERY','연남 빵집','마포구','STUDIO','SHOP',3900,8,'BAKERY',32,10,NULL,NULL,'둥근 간판과 따뜻한 벽돌색 지붕이 있는 빵집이에요. 상품 매입·판매와 분당 운영 수익을 함께 관리해 보세요.','{"chair_wood":2,"table_round":1}'),
 ('50000000-0000-0000-0000-000000000506','SEOCHON-FLORIST','서촌 꽃가게','종로구','STUDIO','SHOP',5400,9,'FLORIST',46,14,NULL,NULL,'초록 차양 아래 화분이 늘어선 꽃가게예요. 주인이 보유한 상품을 사고팔 수 있어요.','{"plant_pot":3,"chair_wood":1}'),
 ('50000000-0000-0000-0000-000000000507','MAPO-BOOKSHOP','마포 작은 책방','마포구','DELUXE','SHOP',7200,10,'BOOKSHOP',58,18,NULL,NULL,'푸른 지붕과 책 진열창이 있는 동네 책방이에요. 상품 거래와 운영 수익을 확인해 보세요.','{"shelf_book":2,"chair_wood":2}');
ALTER TABLE property_parcels ADD CONSTRAINT ck_apartment_unit CHECK
 (property_class<>'APARTMENT' OR (building_code IS NOT NULL AND unit_label IS NOT NULL));

-- Shop goods share the authoritative stack inventory; no client-side stock.
INSERT INTO item_definitions(code,name,item_type,base_price,stackable,tradable) VALUES
 ('PROPERTY_BREAD','갓 구운 빵','CONSUMABLE',30,TRUE,FALSE),
 ('PROPERTY_FLOWER','작은 꽃다발','CONSUMABLE',50,TRUE,FALSE),
 ('PROPERTY_BOOK','동네 이야기책','CONSUMABLE',80,TRUE,FALSE);
