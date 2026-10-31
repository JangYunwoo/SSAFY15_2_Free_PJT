-- 잠실야구장을 롯데월드 동쪽 잔디(2호선 철길 동쪽)로 옮기고 조금 키운 데 맞춰 장소 발견 판정 중심 · 반경을 옮긴다.
--  부지: 9×10칸 · 반경은 다른 장소처럼 부지 반깊이 + 5 (frontend/src/data/landmarkSites.js)
UPDATE story_discoverable_places SET center_x = 134.5, center_z = 70, discovery_radius = 10 WHERE place_code = 'ballpark';
