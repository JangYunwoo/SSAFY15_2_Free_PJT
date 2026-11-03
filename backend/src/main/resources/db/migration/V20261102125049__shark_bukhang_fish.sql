-- shark_bukhang_fish — 물가에서 꽤 자주 낚이는 희귀(A) 상어 '상어 북항이' (원본: backend/src/main/resources/fishing/fish-catalog.v2.json).
-- 51종이 된다. 순위는 같은 등급 안 기준가 내림차순이라 그 아래 어종들이 한 칸씩 밀린다.
INSERT INTO fish_species(code,name,min_cm,max_cm,base_price,cm_divisor,catch_weight,difficulty,color,legacy,grade,rank_order,sci_name,water,zones,min_access,v2_price,v2_weight,v2_min_cm,v2_max_cm,toxic,traits,shape,sources,modifiers) VALUES
 ('BUKHANG_SHARK','상어 북항이',60,150,35,1.00,80,0.90,'#7d8a94',false,'A',20,'Triakis scyllium','SEA','SOUTH_COAST,WEST_TIDAL,EAST_COAST','SHORE',35,80,60,150,false,'북항 방파제를 돌아다니는 장난꾸러기 까치상어, 회색 몸에 검은 점과 높은 등지느러미','shark','NIFS,NIBR','{"night":1.5,"baits":["SQUID"]}')
ON CONFLICT (code) DO NOTHING;

-- 비싼 순 순위 다시 매기기
UPDATE fish_species f SET rank_order = r.rank_order, updated_at = now() FROM (VALUES
 ('ROCKFISH',21),
 ('LARGESCALE_BLACKFISH',22),
 ('SNAKEHEAD',23),
 ('FINESPOTTED_FLOUNDER',24),
 ('YELLOW_CROAKER',25),
 ('DARKBANDED_ROCKFISH',26),
 ('MANDARIN_FISH',27),
 ('SPANISH_MACKEREL',28),
 ('SKIPJACK_TUNA',29),
 ('CONGER_EEL',30),
 ('FAT_GREENLING',31),
 ('FLATFISH',32),
 ('REDFIN_CULTER',33),
 ('GIZZARD_SHAD',34),
 ('YELLOWHEAD_CATFISH',35),
 ('MULLET',36),
 ('MASU_SALMON',37),
 ('MACKEREL',38),
 ('JACK_MACKEREL',39),
 ('FLYING_FISH',40),
 ('PACIFIC_SAURY',41),
 ('CATFISH',42),
 ('GOLDEYE_ROCKFISH',43),
 ('CARP',44),
 ('PISCIVOROUS_CHUB',45),
 ('RED_GURNARD',46),
 ('CRUCIAN_CARP',47),
 ('STEED_BARBEL',48),
 ('GOBY',49),
 ('ANCHOVY',50),
 ('MINNOW',51)
) AS r(code, rank_order)
WHERE f.code = r.code;
