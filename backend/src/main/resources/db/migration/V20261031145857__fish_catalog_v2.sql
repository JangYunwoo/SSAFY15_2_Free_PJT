-- fish_catalog_v2 — 7번 작업: 35종 · 등급 · 구역 · 접근 방식별 등급 확률 · 기능 플래그 (원본: backend/src/main/resources/fishing/fish-catalog.v2.json)
-- 기존 6종(MINNOW ANCHOVY JACK_MACKEREL MACKEREL ROCKFISH SEA_BREAM) code · v1 값(base_price · cm_divisor · catch_weight · min/max_cm)은 그대로 둔다.
-- v2 규칙은 v2_* 칸을 쓴다. 기능 플래그 FISHING_V2 를 끄면 legacy 6종 · v1 공식으로 돌아간다.
ALTER TABLE fish_species
    ADD COLUMN grade VARCHAR(2),
    ADD COLUMN rank_order SMALLINT,
    ADD COLUMN sci_name VARCHAR(80),
    ADD COLUMN water VARCHAR(5),
    ADD COLUMN zones VARCHAR(160),
    ADD COLUMN min_access VARCHAR(16),
    ADD COLUMN v2_price BIGINT,
    ADD COLUMN v2_weight INTEGER,
    ADD COLUMN v2_min_cm SMALLINT,
    ADD COLUMN v2_max_cm SMALLINT,
    ADD COLUMN legacy BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN visible BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN toxic BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN traits VARCHAR(120),
    ADD COLUMN shape VARCHAR(16),
    ADD COLUMN sources VARCHAR(60),
    ADD COLUMN modifiers TEXT NOT NULL DEFAULT '{}',
    ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

UPDATE fish_species SET legacy = true;

INSERT INTO fish_species(code,name,min_cm,max_cm,base_price,cm_divisor,catch_weight,difficulty,color,legacy) VALUES
 ('LONGTOOTH_GROUPER','자바리(제주 다금바리)',40,100,250,1.00,10,0.95,'#6b5440',false),
 ('RED_SPOTTED_GROUPER','붉바리',25,45,220,1.00,15,0.92,'#c8553d',false),
 ('BLUEFIN_TUNA','참다랑어',80,200,190,1.00,20,0.98,'#2f4f7a',false),
 ('ROCK_BREAM','돌돔',25,55,165,1.00,25,0.90,'#3d4148',false),
 ('BROWN_CROAKER','민어',50,100,140,1.00,30,0.88,'#9aa3a6',false),
 ('SEVENBAND_GROUPER','능성어',30,80,120,1.00,10,0.86,'#5d5a52',false),
 ('BLACKTHROAT_SEAPERCH','금태(눈볼대)',15,35,105,1.00,12,0.80,'#e0473a',false),
 ('TILEFISH','옥돔',25,45,92,1.00,14,0.78,'#e79a96',false),
 ('BLACK_SEA_BREAM','감성돔',25,50,80,1.00,16,0.82,'#8c939a',false),
 ('YELLOWTAIL','대방어',60,100,60,1.00,14,0.88,'#6f8fa8',false),
 ('PUFFER','복어(자주복)',25,60,52,1.00,18,0.70,'#c9b98a',false),
 ('HAIRTAIL','갈치',60,120,46,1.00,10,0.72,'#d7dde2',false),
 ('SEA_BASS','농어',35,80,42,1.00,11,0.70,'#a7b0b6',false),
 ('OLIVE_FLOUNDER','넙치(광어)',30,70,38,1.00,12,0.62,'#7a6a55',false),
 ('LARGESCALE_BLACKFISH','벵에돔',20,45,31,1.00,12,0.66,'#4e5d66',false),
 ('FINESPOTTED_FLOUNDER','도다리',15,30,28,1.00,14,0.50,'#8a7a62',false),
 ('YELLOW_CROAKER','참조기',15,30,25,1.00,14,0.50,'#d9b85c',false),
 ('MANDARIN_FISH','쏘가리',20,45,23,1.00,14,0.68,'#b08a3e',false),
 ('SPANISH_MACKEREL','삼치',40,90,21,1.00,12,0.60,'#5f7f95',false),
 ('CONGER_EEL','붕장어',40,90,19,1.00,13,0.55,'#6b5d4a',false),
 ('FLATFISH','가자미(참가자미)',15,35,17,1.00,14,0.40,'#8b7355',false),
 ('GIZZARD_SHAD','전어',15,28,15,1.00,15,0.35,'#a9b4bd',false),
 ('MULLET','숭어',30,70,13,1.00,15,0.50,'#8f9aa3',false),
 ('MASU_SALMON','송어',25,50,12,1.00,15,0.55,'#9b8a7a',false),
 ('PACIFIC_SAURY','꽁치',25,35,8,1.00,12,0.30,'#5878a0',false),
 ('CATFISH','메기',30,70,7,1.00,13,0.40,'#5a5348',false),
 ('CARP','잉어',30,70,6,1.00,13,0.45,'#a88a4a',false),
 ('CRUCIAN_CARP','붕어',10,30,5,1.00,15,0.25,'#9a8a5a',false),
 ('GOBY','망둑어(문절망둑)',10,25,4,1.00,15,0.20,'#a39a7c',false);

UPDATE fish_species SET name='자바리(제주 다금바리)',grade='S+',rank_order=1,sci_name='Epinephelus bruneus',water='SEA',zones='JEJU_REEF',min_access='OFFSHORE_BOAT',v2_price=250,v2_weight=10,v2_min_cm=40,v2_max_cm=100,toxic=false,traits='굵은 체형, 갈색 얼룩, 큰 입',shape='grouper',sources='NIFS,NIBR',modifiers='{"baits":["SQUID"]}' WHERE code='LONGTOOTH_GROUPER';
UPDATE fish_species SET name='붉바리',grade='S+',rank_order=2,sci_name='Epinephelus akaara',water='SEA',zones='SOUTH_COAST,JEJU_REEF',min_access='COASTAL_BOAT',v2_price=220,v2_weight=15,v2_min_cm=25,v2_max_cm=45,toxic=false,traits='붉은 주황색 몸과 점무늬',shape='grouper',sources='NIFS,NIBR',modifiers='{"baits":["SHRIMP"]}' WHERE code='RED_SPOTTED_GROUPER';
UPDATE fish_species SET name='참다랑어',grade='S+',rank_order=3,sci_name='Thunnus orientalis',water='SEA',zones='OFFSHORE,EAST_COAST',min_access='OFFSHORE_BOAT',v2_price=190,v2_weight=20,v2_min_cm=80,v2_max_cm=200,toxic=false,traits='유선형 대형 몸체, 금속성 청색',shape='tuna',sources='NIFS,NIBR',modifiers='{"baits":["SQUID"]}' WHERE code='BLUEFIN_TUNA';
UPDATE fish_species SET name='돌돔',grade='S+',rank_order=4,sci_name='Oplegnathus fasciatus',water='SEA',zones='SOUTH_COAST,JEJU_REEF',min_access='COASTAL_BOAT',v2_price=165,v2_weight=25,v2_min_cm=25,v2_max_cm=55,toxic=false,traits='검은 세로줄과 단단한 입',shape='deep',sources='NIFS,NIBR',modifiers='{"baits":["SHRIMP"]}' WHERE code='ROCK_BREAM';
UPDATE fish_species SET name='민어',grade='S+',rank_order=5,sci_name='Miichthys miiuy',water='SEA',zones='WEST_TIDAL,SOUTH_COAST',min_access='COASTAL_BOAT',v2_price=140,v2_weight=30,v2_min_cm=50,v2_max_cm=100,toxic=false,traits='은회색 큰 몸체, 긴 등지느러미',shape='stout',sources='NIFS,NIBR',modifiers='{"seasons":{"SUMMER":2}}' WHERE code='BROWN_CROAKER';
UPDATE fish_species SET name='능성어',grade='S',rank_order=6,sci_name='Hyporthodus septemfasciatus',water='SEA',zones='SOUTH_COAST,JEJU_REEF',min_access='COASTAL_BOAT',v2_price=120,v2_weight=10,v2_min_cm=30,v2_max_cm=80,toxic=false,traits='묵직한 체형과 얼룩무늬',shape='grouper',sources='NIFS,NIBR',modifiers='{"baits":["SQUID"]}' WHERE code='SEVENBAND_GROUPER';
UPDATE fish_species SET name='금태(눈볼대)',grade='S',rank_order=7,sci_name='Doederleinia berycoides',water='SEA',zones='EAST_COAST,SOUTH_COAST,OFFSHORE',min_access='OFFSHORE_BOAT',v2_price=105,v2_weight=12,v2_min_cm=15,v2_max_cm=35,toxic=false,traits='선명한 붉은색과 큰 눈',shape='deep',sources='NIFS,NIBR',modifiers='{"baits":["SQUID"]}' WHERE code='BLACKTHROAT_SEAPERCH';
UPDATE fish_species SET name='옥돔',grade='S',rank_order=8,sci_name='Branchiostegus japonicus',water='SEA',zones='JEJU_REEF',min_access='COASTAL_BOAT',v2_price=92,v2_weight=14,v2_min_cm=25,v2_max_cm=45,toxic=false,traits='분홍빛 몸과 노란 줄무늬',shape='deep',sources='NIFS,NIBR',modifiers='{"baits":["LUGWORM"]}' WHERE code='TILEFISH';
UPDATE fish_species SET name='감성돔',grade='S',rank_order=9,sci_name='Acanthopagrus schlegelii',water='SEA',zones='WEST_TIDAL,SOUTH_COAST',min_access='SHORE',v2_price=80,v2_weight=16,v2_min_cm=25,v2_max_cm=50,toxic=false,traits='은회색 몸과 등지느러미',shape='deep',sources='NIFS,NIBR',modifiers='{"seasons":{"SPRING":1.3,"AUTUMN":1.3},"baits":["SHRIMP"]}' WHERE code='BLACK_SEA_BREAM';
UPDATE fish_species SET name='참돔',grade='S',rank_order=10,sci_name='Pagrus major',water='SEA',zones='SOUTH_COAST,JEJU_REEF',min_access='SHORE',v2_price=70,v2_weight=16,v2_min_cm=30,v2_max_cm=60,toxic=false,traits='붉은 몸과 푸른 반점',shape='deep',sources='NIFS,NIBR',modifiers='{"baits":["SHRIMP"]}' WHERE code='SEA_BREAM';
UPDATE fish_species SET name='대방어',grade='S',rank_order=11,sci_name='Seriola quinqueradiata',water='SEA',zones='EAST_COAST,OFFSHORE',min_access='OFFSHORE_BOAT',v2_price=60,v2_weight=14,v2_min_cm=60,v2_max_cm=100,toxic=false,traits='노란 옆줄과 강한 유선형 몸체',shape='tuna',sources='NIFS,NIBR',modifiers='{"seasons":{"WINTER":2.5,"SUMMER":0.4},"baits":["SQUID"]}' WHERE code='YELLOWTAIL';
UPDATE fish_species SET name='복어(자주복)',grade='S',rank_order=12,sci_name='Takifugu rubripes',water='SEA',zones='WEST_TIDAL,SOUTH_COAST',min_access='COASTAL_BOAT',v2_price=52,v2_weight=18,v2_min_cm=25,v2_max_cm=60,toxic=true,traits='둥근 몸과 팽창 연출 (독성 어종: 설명만, 조리 안내 없음)',shape='round',sources='NIFS,NIBR,MFDS',modifiers='{}' WHERE code='PUFFER';
UPDATE fish_species SET name='갈치',grade='A',rank_order=13,sci_name='Trichiurus japonicus',water='SEA',zones='SOUTH_COAST,JEJU_REEF,OFFSHORE',min_access='COASTAL_BOAT',v2_price=46,v2_weight=10,v2_min_cm=60,v2_max_cm=120,toxic=false,traits='길고 얇은 은색 몸체',shape='ribbon',sources='NIFS,NIBR',modifiers='{"night":2,"seasons":{"AUTUMN":1.5},"baits":["SQUID"]}' WHERE code='HAIRTAIL';
UPDATE fish_species SET name='농어',grade='A',rank_order=14,sci_name='Lateolabrax japonicus',water='SEA',zones='WEST_TIDAL,SOUTH_COAST,HAN_RIVER',min_access='SHORE',v2_price=42,v2_weight=11,v2_min_cm=35,v2_max_cm=80,toxic=false,traits='긴 은회색 몸과 큰 입',shape='stout',sources='NIFS,NIBR',modifiers='{}' WHERE code='SEA_BASS';
UPDATE fish_species SET name='넙치(광어)',grade='A',rank_order=15,sci_name='Paralichthys olivaceus',water='SEA',zones='WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF',min_access='SHORE',v2_price=38,v2_weight=12,v2_min_cm=30,v2_max_cm=70,toxic=false,traits='납작한 몸과 한쪽으로 모인 눈',shape='flat',sources='NIFS,NIBR',modifiers='{"baits":["LUGWORM"]}' WHERE code='OLIVE_FLOUNDER';
UPDATE fish_species SET name='조피볼락(우럭)',grade='A',rank_order=16,sci_name='Sebastes schlegelii',water='SEA',zones='WEST_TIDAL,SOUTH_COAST,EAST_COAST',min_access='SHORE',v2_price=34,v2_weight=13,v2_min_cm=20,v2_max_cm=40,toxic=false,traits='가시 등지느러미와 얼룩무늬',shape='stout',sources='NIFS,NIBR',modifiers='{"baits":["SHRIMP"]}' WHERE code='ROCKFISH';
UPDATE fish_species SET name='벵에돔',grade='A',rank_order=17,sci_name='Girella punctata',water='SEA',zones='SOUTH_COAST,JEJU_REEF',min_access='SHORE',v2_price=31,v2_weight=12,v2_min_cm=20,v2_max_cm=45,toxic=false,traits='둥근 청회색 몸체',shape='deep',sources='NIFS,NIBR',modifiers='{"baits":["SHRIMP"]}' WHERE code='LARGESCALE_BLACKFISH';
UPDATE fish_species SET name='도다리',grade='A',rank_order=18,sci_name='Pleuronichthys cornutus',water='SEA',zones='WEST_TIDAL,SOUTH_COAST',min_access='SHORE',v2_price=28,v2_weight=14,v2_min_cm=15,v2_max_cm=30,toxic=false,traits='광어와 반대 방향 눈',shape='flat',sources='NIFS,NIBR',modifiers='{"seasons":{"SPRING":2},"baits":["LUGWORM"]}' WHERE code='FINESPOTTED_FLOUNDER';
UPDATE fish_species SET name='참조기',grade='A',rank_order=19,sci_name='Larimichthys polyactis',water='SEA',zones='WEST_TIDAL',min_access='COASTAL_BOAT',v2_price=25,v2_weight=14,v2_min_cm=15,v2_max_cm=30,toxic=false,traits='금빛 몸과 부드러운 곡선',shape='stout',sources='NIFS,NIBR',modifiers='{"seasons":{"SPRING":1.5},"baits":["LUGWORM"]}' WHERE code='YELLOW_CROAKER';
UPDATE fish_species SET name='쏘가리',grade='A',rank_order=20,sci_name='Siniperca scherzeri',water='FRESH',zones='HAN_RIVER',min_access='SHORE',v2_price=23,v2_weight=14,v2_min_cm=20,v2_max_cm=45,toxic=false,traits='노란 갈색 호피무늬',shape='stout',sources='NIBR,NNIBR',modifiers='{}' WHERE code='MANDARIN_FISH';
UPDATE fish_species SET name='삼치',grade='B',rank_order=21,sci_name='Scomberomorus niphonius',water='SEA',zones='WEST_TIDAL,SOUTH_COAST,EAST_COAST',min_access='COASTAL_BOAT',v2_price=21,v2_weight=12,v2_min_cm=40,v2_max_cm=90,toxic=false,traits='길고 날렵한 청회색 몸',shape='stream',sources='NIFS,NIBR',modifiers='{"seasons":{"AUTUMN":1.5,"WINTER":1.3},"baits":["SQUID"]}' WHERE code='SPANISH_MACKEREL';
UPDATE fish_species SET name='붕장어',grade='B',rank_order=22,sci_name='Conger myriaster',water='SEA',zones='WEST_TIDAL,SOUTH_COAST',min_access='SHORE',v2_price=19,v2_weight=13,v2_min_cm=40,v2_max_cm=90,toxic=false,traits='긴 원통형 몸체',shape='eel',sources='NIFS,NIBR',modifiers='{"night":2,"baits":["LUGWORM"]}' WHERE code='CONGER_EEL';
UPDATE fish_species SET name='가자미(참가자미)',grade='B',rank_order=23,sci_name='Pseudopleuronectes herzensteini',water='SEA',zones='EAST_COAST,WEST_TIDAL',min_access='SHORE',v2_price=17,v2_weight=14,v2_min_cm=15,v2_max_cm=35,toxic=false,traits='갈색 납작한 몸체',shape='flat',sources='NIFS,NIBR',modifiers='{"baits":["LUGWORM"]}' WHERE code='FLATFISH';
UPDATE fish_species SET name='전어',grade='B',rank_order=24,sci_name='Konosirus punctatus',water='SEA',zones='WEST_TIDAL,SOUTH_COAST',min_access='SHORE',v2_price=15,v2_weight=15,v2_min_cm=15,v2_max_cm=28,toxic=false,traits='은색 몸과 등쪽 점',shape='stream',sources='NIFS,NIBR',modifiers='{"seasons":{"AUTUMN":2.5}}' WHERE code='GIZZARD_SHAD';
UPDATE fish_species SET name='숭어',grade='B',rank_order=25,sci_name='Mugil cephalus',water='SEA',zones='WEST_TIDAL,SOUTH_COAST,HAN_RIVER',min_access='SHORE',v2_price=13,v2_weight=15,v2_min_cm=30,v2_max_cm=70,toxic=false,traits='굵은 은색 몸과 큰 비늘',shape='stout',sources='NIFS,NIBR',modifiers='{"baits":["DOUGH"]}' WHERE code='MULLET';
UPDATE fish_species SET name='송어',grade='B',rank_order=26,sci_name='Oncorhynchus masou masou',water='FRESH',zones='HAN_RIVER',min_access='SHORE',v2_price=12,v2_weight=15,v2_min_cm=25,v2_max_cm=50,toxic=false,traits='붉은 옆줄과 반점',shape='stream',sources='NIBR,NNIBR',modifiers='{"seasons":{"SPRING":1.5}}' WHERE code='MASU_SALMON';
UPDATE fish_species SET name='고등어',grade='B',rank_order=27,sci_name='Scomber japonicus',water='SEA',zones='WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE',min_access='SHORE',v2_price=11,v2_weight=16,v2_min_cm=25,v2_max_cm=45,toxic=false,traits='푸른 등 물결무늬',shape='stream',sources='NIFS,NIBR',modifiers='{}' WHERE code='MACKEREL';
UPDATE fish_species SET name='전갱이',grade='C',rank_order=28,sci_name='Trachurus japonicus',water='SEA',zones='WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF',min_access='SHORE',v2_price=9,v2_weight=12,v2_min_cm=18,v2_max_cm=30,toxic=false,traits='은색 몸과 노란 옆줄',shape='stream',sources='NIFS,NIBR',modifiers='{}' WHERE code='JACK_MACKEREL';
UPDATE fish_species SET name='꽁치',grade='C',rank_order=29,sci_name='Cololabis saira',water='SEA',zones='EAST_COAST,OFFSHORE',min_access='COASTAL_BOAT',v2_price=8,v2_weight=12,v2_min_cm=25,v2_max_cm=35,toxic=false,traits='가늘고 긴 청색 몸체',shape='slender',sources='NIFS,NIBR',modifiers='{"seasons":{"AUTUMN":2}}' WHERE code='PACIFIC_SAURY';
UPDATE fish_species SET name='메기',grade='C',rank_order=30,sci_name='Silurus asotus',water='FRESH',zones='HAN_RIVER',min_access='SHORE',v2_price=7,v2_weight=13,v2_min_cm=30,v2_max_cm=70,toxic=false,traits='수염과 넓은 머리',shape='catfish',sources='NIBR,NNIBR',modifiers='{"night":1.5,"baits":["DOUGH"]}' WHERE code='CATFISH';
UPDATE fish_species SET name='잉어',grade='C',rank_order=31,sci_name='Cyprinus carpio',water='FRESH',zones='HAN_RIVER',min_access='SHORE',v2_price=6,v2_weight=13,v2_min_cm=30,v2_max_cm=70,toxic=false,traits='큰 비늘과 수염',shape='carp',sources='NIBR,NNIBR',modifiers='{"baits":["DOUGH"]}' WHERE code='CARP';
UPDATE fish_species SET name='붕어',grade='C',rank_order=32,sci_name='Carassius auratus',water='FRESH',zones='HAN_RIVER',min_access='SHORE',v2_price=5,v2_weight=15,v2_min_cm=10,v2_max_cm=30,toxic=false,traits='둥근 체형과 큰 비늘',shape='carp',sources='NIBR,NNIBR',modifiers='{"baits":["DOUGH"]}' WHERE code='CRUCIAN_CARP';
UPDATE fish_species SET name='망둑어(문절망둑)',grade='C',rank_order=33,sci_name='Acanthogobius flavimanus',water='SEA',zones='WEST_TIDAL,HAN_RIVER',min_access='SHORE',v2_price=4,v2_weight=15,v2_min_cm=10,v2_max_cm=25,toxic=false,traits='큰 머리와 바닥 지느러미',shape='goby',sources='NIFS,NIBR',modifiers='{"baits":["LUGWORM"]}' WHERE code='GOBY';
UPDATE fish_species SET name='멸치',grade='C',rank_order=34,sci_name='Engraulis japonicus',water='SEA',zones='SOUTH_COAST,EAST_COAST,OFFSHORE',min_access='SHORE',v2_price=3,v2_weight=16,v2_min_cm=8,v2_max_cm=15,toxic=false,traits='작고 반짝이는 은색 몸체',shape='slender',sources='NIFS,NIBR',modifiers='{}' WHERE code='ANCHOVY';
UPDATE fish_species SET name='송사리',grade='C',rank_order=35,sci_name='Oryzias sinensis',water='FRESH',zones='HAN_RIVER',min_access='SHORE',v2_price=2,v2_weight=16,v2_min_cm=3,v2_max_cm=5,toxic=false,traits='작고 투명한 몸',shape='slender',sources='NIBR,NNIBR',modifiers='{"baits":["DOUGH"]}' WHERE code='MINNOW';

ALTER TABLE fish_species
    ALTER COLUMN grade SET NOT NULL, ALTER COLUMN rank_order SET NOT NULL, ALTER COLUMN water SET NOT NULL,
    ALTER COLUMN zones SET NOT NULL, ALTER COLUMN min_access SET NOT NULL, ALTER COLUMN v2_price SET NOT NULL,
    ALTER COLUMN v2_weight SET NOT NULL, ALTER COLUMN v2_min_cm SET NOT NULL, ALTER COLUMN v2_max_cm SET NOT NULL,
    ADD CONSTRAINT ck_fish_species_grade CHECK (grade IN ('C','B','A','S','S+')),
    ADD CONSTRAINT ck_fish_species_water CHECK (water IN ('SEA','FRESH')),
    ADD CONSTRAINT ck_fish_species_access CHECK (min_access IN ('SHORE','COASTAL_BOAT','OFFSHORE_BOAT')),
    ADD CONSTRAINT ck_fish_species_v2 CHECK (v2_price >= 1 AND v2_weight >= 0 AND v2_min_cm > 0 AND v2_max_cm >= v2_min_cm);
CREATE UNIQUE INDEX ux_fish_species_name ON fish_species(name);

-- 접근 방식(물가 · 연안 배 · 먼바다 배)별 등급 확률 (%, 접근 방식마다 합 100 — 관리자 저장 때 서버가 검사)
CREATE TABLE fishing_grade_mix (
    access VARCHAR(16) NOT NULL CHECK (access IN ('SHORE','COASTAL_BOAT','OFFSHORE_BOAT')),
    grade VARCHAR(2) NOT NULL CHECK (grade IN ('C','B','A','S','S+')),
    percent NUMERIC(6,3) NOT NULL CHECK (percent >= 0 AND percent <= 100),
    PRIMARY KEY (access, grade)
);
INSERT INTO fishing_grade_mix(access,grade,percent) VALUES
 ('SHORE','C',72),
 ('SHORE','B',22),
 ('SHORE','A',5.5),
 ('SHORE','S',0.5),
 ('SHORE','S+',0),
 ('COASTAL_BOAT','C',55),
 ('COASTAL_BOAT','B',28),
 ('COASTAL_BOAT','A',13),
 ('COASTAL_BOAT','S',3.6),
 ('COASTAL_BOAT','S+',0.4),
 ('OFFSHORE_BOAT','C',45),
 ('OFFSHORE_BOAT','B',30),
 ('OFFSHORE_BOAT','A',16),
 ('OFFSHORE_BOAT','S',7),
 ('OFFSHORE_BOAT','S+',2);

-- 낚시 기능 플래그 (관리자가 켜고 끈다). FISHING_V2 끄면 예전 6종 · v1 공식 낚시.
CREATE TABLE fishing_flags (
    code VARCHAR(32) PRIMARY KEY,
    enabled BOOLEAN NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by UUID
);
INSERT INTO fishing_flags(code,enabled) VALUES ('FISHING_V2', true);

-- 잡을 때 서버가 정한 등급 · 크기 · 판매가 · 구역 · 규칙 버전 · 입질 시각 (v1 행은 모두 NULL → 판매 때 v1 공식)
ALTER TABLE sea_fish_catches
    ADD COLUMN grade VARCHAR(2),
    ADD COLUMN size_class VARCHAR(8),
    ADD COLUMN sale_price BIGINT CHECK (sale_price IS NULL OR sale_price >= 1),
    ADD COLUMN zone_code VARCHAR(24),
    ADD COLUMN access VARCHAR(16),
    ADD COLUMN bait VARCHAR(16),
    ADD COLUMN rule_version VARCHAR(40),
    ADD COLUMN table_version VARCHAR(24),
    ADD COLUMN bite_at TIMESTAMPTZ;
