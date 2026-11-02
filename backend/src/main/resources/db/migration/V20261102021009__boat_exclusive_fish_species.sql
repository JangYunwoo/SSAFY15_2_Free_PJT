-- boat_exclusive_fish_species — 물가 · 연안 배 · 먼바다 배가 서로 다른 어종을 낚는다 (원본: backend/src/main/resources/fishing/fish-catalog.v2.json).
-- min_access 는 이제 '그 어종을 낚는 접근 방식' 하나다 (FishingRules.Access#catches). 배 전용 어종 15종을 더하고(35 → 50종) 비싼 순 순위를 다시 매긴다.
-- 한강 소형 보트 전용 민물 6종 · 연안 낚싯배 전용 5종 · 먼바다 낚싯배 전용 4종.

INSERT INTO fish_species(code,name,min_cm,max_cm,base_price,cm_divisor,catch_weight,difficulty,color,legacy,grade,rank_order,sci_name,water,zones,min_access,v2_price,v2_weight,v2_min_cm,v2_max_cm,toxic,traits,shape,sources,modifiers) VALUES
 ('GREATER_AMBERJACK','잿방어',60,150,75,1.00,12,0.90,'#8a8470',false,'S',10,'Seriola dumerili','SEA','JEJU_REEF,OFFSHORE','OFFSHORE_BOAT',75,12,60,150,false,'머리에 비스듬한 검은 띠, 굵은 방추형 몸','tuna','NIFS,NIBR','{"seasons":{"AUTUMN":1.5},"baits":["SQUID"]}'),
 ('JAPANESE_EEL','뱀장어(민물장어)',40,90,65,1.00,12,0.84,'#4a4a3a',false,'S',12,'Anguilla japonica','FRESH','HAN_RIVER','COASTAL_BOAT',65,12,40,90,false,'길고 미끈한 몸, 작은 가슴지느러미','eel','NIBR,NNIBR','{"night":2,"baits":["LUGWORM"]}'),
 ('YELLOWTAIL_AMBERJACK','부시리',60,120,44,1.00,12,0.80,'#7f9a8a',false,'A',16,'Seriola lalandi','SEA','JEJU_REEF,OFFSHORE,SOUTH_COAST,EAST_COAST','OFFSHORE_BOAT',44,12,60,120,false,'노란 세로띠가 있는 긴 방추형 몸','tuna','NIFS,NIBR','{"seasons":{"SUMMER":1.5},"baits":["SQUID"]}'),
 ('PACIFIC_COD','대구',40,90,36,1.00,12,0.66,'#8b8068',false,'A',19,'Gadus macrocephalus','SEA','EAST_COAST','COASTAL_BOAT',36,12,40,90,false,'큰 머리와 턱수염 한 가닥, 얼룩 갈색 몸','stout','NIFS,NIBR','{"seasons":{"WINTER":2.5,"SUMMER":0.5}}'),
 ('SNAKEHEAD','가물치',40,80,30,1.00,12,0.72,'#4f5a3c',false,'A',22,'Channa argus','FRESH','HAN_RIVER','COASTAL_BOAT',30,12,40,80,false,'길쭉한 원통형 몸과 뱀 같은 얼룩무늬','stream','NIBR,NNIBR','{"seasons":{"SUMMER":1.5}}'),
 ('DARKBANDED_ROCKFISH','볼락',15,30,24,1.00,14,0.58,'#6b5a4a',false,'A',25,'Sebastes inermis','SEA','SOUTH_COAST,JEJU_REEF','COASTAL_BOAT',24,14,15,30,false,'큰 눈과 검은 가로 띠, 짧은 몸','stout','NIFS,NIBR','{"night":1.5,"baits":["SHRIMP"]}'),
 ('SKIPJACK_TUNA','가다랑어',40,80,20,1.00,14,0.62,'#3f5f86',false,'B',28,'Katsuwonus pelamis','SEA','JEJU_REEF,OFFSHORE,SOUTH_COAST,EAST_COAST','OFFSHORE_BOAT',20,14,40,80,false,'배에 검은 세로줄, 방추형 몸','tuna','NIFS,NIBR','{"seasons":{"SUMMER":1.5}}'),
 ('FAT_GREENLING','쥐노래미',20,45,18,1.00,13,0.50,'#7d6b4f',false,'B',30,'Hexagrammos otakii','SEA','WEST_TIDAL,SOUTH_COAST,EAST_COAST','COASTAL_BOAT',18,13,20,45,false,'얼룩 갈색 몸, 옆줄 여러 개','stream','NIFS,NIBR','{"seasons":{"WINTER":1.3},"baits":["LUGWORM"]}'),
 ('REDFIN_CULTER','강준치',40,80,16,1.00,14,0.56,'#b9c2c8',false,'B',32,'Chanodichthys erythropterus','FRESH','HAN_RIVER','COASTAL_BOAT',16,14,40,80,false,'위로 향한 입과 은백색 납작한 몸','stream','NIBR,NNIBR','{}'),
 ('YELLOWHEAD_CATFISH','동자개(빠가사리)',15,30,14,1.00,14,0.48,'#b89a4a',false,'B',34,'Tachysurus fulvidraco','FRESH','HAN_RIVER','COASTAL_BOAT',14,14,15,30,false,'노란 몸에 짙은 얼룩, 네 쌍 수염','catfish','NIBR,NNIBR','{"night":1.5,"baits":["LUGWORM"]}'),
 ('FLYING_FISH','날치',25,35,9,1.00,14,0.40,'#4f7ea8',false,'C',39,'Cheilopogon agoo','SEA','JEJU_REEF,OFFSHORE,SOUTH_COAST,EAST_COAST','OFFSHORE_BOAT',9,14,25,35,false,'날개처럼 큰 가슴지느러미, 푸른 등','slender','NIFS,NIBR','{"seasons":{"SUMMER":1.5}}'),
 ('GOLDEYE_ROCKFISH','불볼락(열기)',15,30,7,1.00,14,0.34,'#c4513f',false,'C',42,'Sebastes thompsoni','SEA','SOUTH_COAST,EAST_COAST,JEJU_REEF','COASTAL_BOAT',7,14,15,30,false,'붉은 몸과 큰 눈','stout','NIFS,NIBR','{"baits":["SQUID"]}'),
 ('PISCIVOROUS_CHUB','끄리',20,35,6,1.00,14,0.38,'#7f95a0',false,'C',44,'Opsariichthys uncirostris amurensis','FRESH','HAN_RIVER','COASTAL_BOAT',6,14,20,35,false,'ㅅ자로 굽은 큰 입, 은청색 몸','stream','NIBR,NNIBR','{}'),
 ('RED_GURNARD','성대',20,40,6,1.00,13,0.30,'#c96a4f',false,'C',45,'Chelidonichthys spinosus','SEA','WEST_TIDAL,SOUTH_COAST','COASTAL_BOAT',6,13,20,40,false,'큰 머리, 푸른 날개 같은 가슴지느러미','stout','NIFS,NIBR','{"baits":["LUGWORM"]}'),
 ('STEED_BARBEL','누치',20,50,5,1.00,14,0.32,'#a8a38c',false,'C',47,'Hemibarbus labeo','FRESH','HAN_RIVER','COASTAL_BOAT',5,14,20,50,false,'길쭉한 주둥이와 한 쌍 수염','carp','NIBR,NNIBR','{"baits":["DOUGH"]}')
ON CONFLICT (code) DO NOTHING;

-- 비싼 순 순위 (같은 등급 안 기준가 내림차순)
UPDATE fish_species f SET rank_order = r.rank_order, updated_at = now() FROM (VALUES
 ('SEA_BREAM',11),
 ('YELLOWTAIL',13),
 ('PUFFER',14),
 ('HAIRTAIL',15),
 ('SEA_BASS',17),
 ('OLIVE_FLOUNDER',18),
 ('ROCKFISH',20),
 ('LARGESCALE_BLACKFISH',21),
 ('FINESPOTTED_FLOUNDER',23),
 ('YELLOW_CROAKER',24),
 ('MANDARIN_FISH',26),
 ('SPANISH_MACKEREL',27),
 ('CONGER_EEL',29),
 ('FLATFISH',31),
 ('GIZZARD_SHAD',33),
 ('MULLET',35),
 ('MASU_SALMON',36),
 ('MACKEREL',37),
 ('JACK_MACKEREL',38),
 ('PACIFIC_SAURY',40),
 ('CATFISH',41),
 ('CARP',43),
 ('CRUCIAN_CARP',46),
 ('GOBY',48),
 ('ANCHOVY',49),
 ('MINNOW',50)
) AS r(code, rank_order) WHERE f.code = r.code;
