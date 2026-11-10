-- remove_hwarangdae_and_starbucks
-- 노원 화랑대 철도공원 · 화곡 스타벅스 커브 DT · 마곡 스타벅스 가든 DT 를 섬에서 뺌 (frontend 지도 · 건물에서 같이 지움)
--  지도 안개를 걷던 장소와 계정별 방문 기록만 지운다 (V20261029054614__remove_myhome_landmark 와 같은 방식)
DELETE FROM player_place_discoveries WHERE place_code IN ('hwarangdae','cafe_curve','cafe_garden');
DELETE FROM story_discoverable_places WHERE place_code IN ('hwarangdae','cafe_curve','cafe_garden');
