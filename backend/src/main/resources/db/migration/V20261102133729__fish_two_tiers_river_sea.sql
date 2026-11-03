-- fish_two_tiers_river_sea — 강 · 바다만 낚이는 어종이 다르다 (물가 · 연안 배 · 먼바다 배 구분 없음).
-- 강 · 바다 모두 고급(S+ · S · A) 45% · 저급(B · C) 55%, 같은 등급대 안에서는 어종마다 거의 같은 확률 (상어 북항이만 두 배).
-- 원본: backend/src/main/resources/fishing/fish-catalog.v2.json
UPDATE fish_species SET zones = 'WEST_TIDAL,SOUTH_COAST,EAST_COAST,JEJU_REEF,OFFSHORE', min_access = 'SHORE', v2_weight = 10, updated_at = now()
 WHERE water = 'SEA';
UPDATE fish_species SET zones = 'HAN_RIVER', min_access = 'SHORE', v2_weight = 10, updated_at = now()
 WHERE water = 'FRESH';
UPDATE fish_species SET v2_weight = 20, updated_at = now() WHERE code = 'BUKHANG_SHARK';

UPDATE fishing_grade_mix SET percent = CASE grade WHEN 'S+' THEN 15 WHEN 'S' THEN 15 WHEN 'A' THEN 15 WHEN 'B' THEN 27.5 ELSE 27.5 END;
