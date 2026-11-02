-- 홍대 거리 재배치에 맞춰 장소 발견 판정 중심을 옮긴다 (반경은 그대로).
--  홍대 거리 한 줄: 서쪽부터 홍대 놀이터 · 코인노래방 · 인형뽑기 (frontend/src/data/landmarkSites.js)
--  홍대 미용실: 2호선 철길 북쪽 잔디로
UPDATE story_discoverable_places SET center_x = -44.5, center_z = 13 WHERE place_code = 'hongdaepark';
UPDATE story_discoverable_places SET center_x = -37.5, center_z = 14 WHERE place_code = 'karaoke';
UPDATE story_discoverable_places SET center_x = -31.5, center_z = 14 WHERE place_code = 'clawshop';
UPDATE story_discoverable_places SET center_x = -40, center_z = -8.5 WHERE place_code = 'salon';
