-- ============================================================================
--  V63 송파 주거 단지 세대 (frontend src/data/residences.js 의 세대 코드와 같음 · tests/residences.test.js 가 대조)
--
--   - 단독주택 3채(HOME) · 송파 햇살아파트 101~501호(APARTMENT) · 송파 별빛오피스텔 201~602호(OFFICETEL) = 18개 필지
--     세대 하나 = 필지 하나 = 회원이 사서 들어가는 집 하나 (구매·입장·가구·초대·수익·판매·대출은 기존 부동산 규칙 그대로)
--     건물 묶음은 V50 의 building_code · unit_label · 지도 좌표는 프런트(residences.js)가 정본
--   - 외관 스타일 APT_SONGPA · OFFICE_SONGPA 추가: 마지막으로 이 제약을 만든 V58(농장섬 소유) 목록을 그대로 두고 두 값만 더함
--     (기존 행은 모두 새 목록 안 · 이 제약을 다시 만드는 마이그레이션이 새로 생기면 merge 전에 목록을 대조할 것)
--   - starter_layout: 처음 구매(새 소유)할 때 PropertyService 가 놓아 주는 기본 가구 배치. 기존 필지는 NULL (동작 그대로)
--   - 기존 행은 고치거나 지우지 않음 · 새 UUID 50000000-…-0901~0918 · 시세 이력은 V44 트리거가 남김
--  번호: V56~V62 는 main 과 다른 브랜치가 사용 중이라 V63 (원격 브랜치 전체 확인 · merge 직전에 다시 확인)
-- ============================================================================

ALTER TABLE property_parcels ADD COLUMN starter_layout JSONB CHECK (starter_layout IS NULL OR jsonb_typeof(starter_layout)='array');

ALTER TABLE property_parcels DROP CONSTRAINT property_parcels_exterior_style_check;
ALTER TABLE property_parcels ADD CONSTRAINT property_parcels_exterior_style_check CHECK
 (exterior_style IN ('LAND','HANOK','COTTAGE','GARAGE','WORKSHOP','SHOP','LOFT','APT_301','APT_302','APT_501','BAKERY','FLORIST','BOOKSHOP',
 'FARM_GARDEN','FARM_RIVER','FARM_FIELD','FARM_ORCHARD','FARM','FARM_ISLAND','OFFICE_601','OFFICE_602',
 'APT_SONGPA','OFFICE_SONGPA'));

INSERT INTO property_parcels(id,parcel_code,name,district,property_type,property_class,base_price,sort_order,development_stage,exterior_style,
 income_per_minute,maintenance_per_minute,building_code,unit_label,description,furniture_allowance,starter_layout) VALUES
 ('50000000-0000-0000-0000-000000000901','SONGPA-H1-101','송파 단독주택 1','송파구','STUDIO','HOME',3200,31,'BUILT','COTTAGE',8,3,'SONGPA-H1',NULL,
  '송파 주거단지 길가의 아담한 단독주택이에요. 침대와 식탁이 놓인 채로 입주할 수 있어요.',
  '{"bed_pink":1,"rug_round":1,"table_round":1,"chair_wood":2,"plant_pot":2,"lamp_floor":1}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"rug_round","x":-0.5,"z":0.2,"rot":0},{"itemId":"table_round","x":-2.8,"z":0.6,"rot":0},{"itemId":"chair_wood","x":-2.8,"z":-0.45,"rot":0},{"itemId":"chair_wood","x":-2.8,"z":1.75,"rot":2},{"itemId":"plant_pot","x":3.6,"z":1.8,"rot":0},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000902','SONGPA-H2-101','송파 단독주택 2','송파구','STUDIO','HOME',3400,32,'BUILT','COTTAGE',8,3,'SONGPA-H2',NULL,
  '송파 주거단지 길가의 아담한 단독주택이에요. 침대와 식탁이 놓인 채로 입주할 수 있어요.',
  '{"bed_pink":1,"rug_round":1,"table_round":1,"chair_wood":2,"plant_pot":2,"lamp_floor":1}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"rug_round","x":-0.5,"z":0.2,"rot":0},{"itemId":"table_round","x":-2.8,"z":0.6,"rot":0},{"itemId":"chair_wood","x":-2.8,"z":-0.45,"rot":0},{"itemId":"chair_wood","x":-2.8,"z":1.75,"rot":2},{"itemId":"plant_pot","x":3.6,"z":1.8,"rot":0},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000903','SONGPA-H3-101','송파 단독주택 3','송파구','STUDIO','HOME',3600,33,'BUILT','COTTAGE',8,3,'SONGPA-H3',NULL,
  '송파 주거단지 길가의 아담한 단독주택이에요. 침대와 식탁이 놓인 채로 입주할 수 있어요.',
  '{"bed_pink":1,"rug_round":1,"table_round":1,"chair_wood":2,"plant_pot":2,"lamp_floor":1}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"rug_round","x":-0.5,"z":0.2,"rot":0},{"itemId":"table_round","x":-2.8,"z":0.6,"rot":0},{"itemId":"chair_wood","x":-2.8,"z":-0.45,"rot":0},{"itemId":"chair_wood","x":-2.8,"z":1.75,"rot":2},{"itemId":"plant_pot","x":3.6,"z":1.8,"rot":0},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000904','SONGPA-APT1-101','송파 햇살아파트 101호','송파구','DELUXE','APARTMENT',7000,34,'BUILT','APT_SONGPA',24,8,'SONGPA-APT1','101호',
  '송파 햇살아파트 1층 집이에요. 소파와 TV가 있는 거실로 입주할 수 있고, 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.',
  '{"bed_pink":1,"sofa_mint":1,"tv_retro":1,"rug_round":1,"plant_pot":2,"lamp_floor":1}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"sofa_mint","x":-1.0,"z":-2.4,"rot":0},{"itemId":"tv_retro","x":-1.0,"z":-0.2,"rot":2},{"itemId":"rug_round","x":1.5,"z":1.1,"rot":0},{"itemId":"plant_pot","x":-3.6,"z":1.8,"rot":0},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000905','SONGPA-APT1-201','송파 햇살아파트 201호','송파구','DELUXE','APARTMENT',7400,35,'BUILT','APT_SONGPA',26,8,'SONGPA-APT1','201호',
  '송파 햇살아파트 2층 집이에요. 소파와 TV가 있는 거실로 입주할 수 있고, 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.',
  '{"bed_pink":1,"sofa_mint":1,"tv_retro":1,"rug_round":1,"plant_pot":2,"lamp_floor":1}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"sofa_mint","x":-1.0,"z":-2.4,"rot":0},{"itemId":"tv_retro","x":-1.0,"z":-0.2,"rot":2},{"itemId":"rug_round","x":1.5,"z":1.1,"rot":0},{"itemId":"plant_pot","x":-3.6,"z":1.8,"rot":0},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000906','SONGPA-APT1-301','송파 햇살아파트 301호','송파구','DELUXE','APARTMENT',7800,36,'BUILT','APT_SONGPA',28,9,'SONGPA-APT1','301호',
  '송파 햇살아파트 3층 집이에요. 소파와 TV가 있는 거실로 입주할 수 있고, 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.',
  '{"bed_pink":1,"sofa_mint":1,"tv_retro":1,"rug_round":1,"plant_pot":2,"lamp_floor":1}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"sofa_mint","x":-1.0,"z":-2.4,"rot":0},{"itemId":"tv_retro","x":-1.0,"z":-0.2,"rot":2},{"itemId":"rug_round","x":1.5,"z":1.1,"rot":0},{"itemId":"plant_pot","x":-3.6,"z":1.8,"rot":0},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000907','SONGPA-APT1-401','송파 햇살아파트 401호','송파구','DELUXE','APARTMENT',8200,37,'BUILT','APT_SONGPA',30,9,'SONGPA-APT1','401호',
  '송파 햇살아파트 4층 집이에요. 소파와 TV가 있는 거실로 입주할 수 있고, 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.',
  '{"bed_pink":1,"sofa_mint":1,"tv_retro":1,"rug_round":1,"plant_pot":2,"lamp_floor":1}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"sofa_mint","x":-1.0,"z":-2.4,"rot":0},{"itemId":"tv_retro","x":-1.0,"z":-0.2,"rot":2},{"itemId":"rug_round","x":1.5,"z":1.1,"rot":0},{"itemId":"plant_pot","x":-3.6,"z":1.8,"rot":0},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000908','SONGPA-APT1-501','송파 햇살아파트 501호','송파구','PENTHOUSE','APARTMENT',8800,38,'BUILT','APT_SONGPA',32,10,'SONGPA-APT1','501호',
  '송파 햇살아파트 5층 집이에요. 소파와 TV가 있는 거실로 입주할 수 있고, 같은 건물의 다른 층과 별도로 소유하고 꾸밀 수 있어요.',
  '{"bed_pink":1,"sofa_mint":1,"tv_retro":1,"rug_round":1,"plant_pot":2,"lamp_floor":1}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"sofa_mint","x":-1.0,"z":-2.4,"rot":0},{"itemId":"tv_retro","x":-1.0,"z":-0.2,"rot":2},{"itemId":"rug_round","x":1.5,"z":1.1,"rot":0},{"itemId":"plant_pot","x":-3.6,"z":1.8,"rot":0},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000909','SONGPA-OFT1-201','송파 별빛오피스텔 201호','송파구','STUDIO','OFFICETEL',4600,39,'BUILT','OFFICE_SONGPA',18,6,'SONGPA-OFT1','201호',
  '송파 별빛오피스텔 2층의 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000910','SONGPA-OFT1-202','송파 별빛오피스텔 202호','송파구','DELUXE','OFFICETEL',5000,40,'BUILT','OFFICE_SONGPA',22,7,'SONGPA-OFT1','202호',
  '송파 별빛오피스텔 2층의 넉넉한 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000911','SONGPA-OFT1-301','송파 별빛오피스텔 301호','송파구','STUDIO','OFFICETEL',4900,41,'BUILT','OFFICE_SONGPA',20,6,'SONGPA-OFT1','301호',
  '송파 별빛오피스텔 3층의 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000912','SONGPA-OFT1-302','송파 별빛오피스텔 302호','송파구','DELUXE','OFFICETEL',5300,42,'BUILT','OFFICE_SONGPA',24,7,'SONGPA-OFT1','302호',
  '송파 별빛오피스텔 3층의 넉넉한 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000913','SONGPA-OFT1-401','송파 별빛오피스텔 401호','송파구','STUDIO','OFFICETEL',5200,43,'BUILT','OFFICE_SONGPA',22,7,'SONGPA-OFT1','401호',
  '송파 별빛오피스텔 4층의 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000914','SONGPA-OFT1-402','송파 별빛오피스텔 402호','송파구','DELUXE','OFFICETEL',5600,44,'BUILT','OFFICE_SONGPA',26,8,'SONGPA-OFT1','402호',
  '송파 별빛오피스텔 4층의 넉넉한 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000915','SONGPA-OFT1-501','송파 별빛오피스텔 501호','송파구','STUDIO','OFFICETEL',5500,45,'BUILT','OFFICE_SONGPA',24,7,'SONGPA-OFT1','501호',
  '송파 별빛오피스텔 5층의 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000916','SONGPA-OFT1-502','송파 별빛오피스텔 502호','송파구','DELUXE','OFFICETEL',5900,46,'BUILT','OFFICE_SONGPA',28,8,'SONGPA-OFT1','502호',
  '송파 별빛오피스텔 5층의 넉넉한 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000917','SONGPA-OFT1-601','송파 별빛오피스텔 601호','송파구','STUDIO','OFFICETEL',5800,47,'BUILT','OFFICE_SONGPA',26,8,'SONGPA-OFT1','601호',
  '송파 별빛오피스텔 6층의 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]'),
 ('50000000-0000-0000-0000-000000000918','SONGPA-OFT1-602','송파 별빛오피스텔 602호','송파구','DELUXE','OFFICETEL',6200,48,'BUILT','OFFICE_SONGPA',30,9,'SONGPA-OFT1','602호',
  '송파 별빛오피스텔 6층의 넉넉한 호실이에요. 책상과 책장이 놓인 작업 공간으로 입주할 수 있어요.',
  '{"bed_pink":1,"table_round":1,"chair_wood":1,"shelf_book":1,"lamp_floor":1,"cushion":2}','[{"itemId":"bed_pink","x":3.0,"z":-2.2,"rot":0},{"itemId":"table_round","x":-1.2,"z":-2.6,"rot":0},{"itemId":"chair_wood","x":-1.2,"z":-1.5,"rot":2},{"itemId":"shelf_book","x":-3.4,"z":0.8,"rot":1},{"itemId":"lamp_floor","x":1.6,"z":-3.0,"rot":0},{"itemId":"cushion","x":1.2,"z":1.0,"rot":0}]');
