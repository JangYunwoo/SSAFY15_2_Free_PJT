-- remove_myhome_landmark
-- 종로 DDP 북쪽 '내 집' 명소 건물을 섬에서 뺌 (frontend 지도 · 건물에서 같이 지움)
--  집 안(가구 · 옷장)은 그대로: 폰 → 내 집으로 들어간다. 지도 안개를 걷던 장소와 계정별 방문 기록만 지운다.
DELETE FROM player_place_discoveries WHERE place_code='myhome';
DELETE FROM story_discoverable_places WHERE place_code='myhome';
