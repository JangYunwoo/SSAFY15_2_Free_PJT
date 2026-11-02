-- namsan_cafe_replaces_museum
-- 용산 국립중앙박물관 건물을 섬에서 빼고 같은 자리(12×7칸)에 남산 숲속 카페를 둔다
--  (frontend src/data/landmarkSites.js namsan_cafe · src/game/namsanCafe.js)
--  지도 안개 장소 code 를 museum → namsan_cafe 로 옮긴다. 가운데 · 반경은 같은 부지라 그대로.
--  계정별 방문 기록은 새 code 로 이어 받는다 (이미 있으면 그대로 두고 옛 행만 지움).
INSERT INTO story_discoverable_places(place_code,display_name,center_x,center_z,discovery_radius) VALUES
 ('namsan_cafe','남산 카페',4,43.5,11)
ON CONFLICT(place_code) DO NOTHING;

INSERT INTO player_place_discoveries(player_id,place_code,discovery_source,source_ref,discovered_at)
SELECT player_id,'namsan_cafe',discovery_source,source_ref,discovered_at
  FROM player_place_discoveries WHERE place_code='museum'
ON CONFLICT(player_id,place_code) DO NOTHING;

DELETE FROM player_place_discoveries WHERE place_code='museum';
DELETE FROM story_discoverable_places WHERE place_code='museum';
