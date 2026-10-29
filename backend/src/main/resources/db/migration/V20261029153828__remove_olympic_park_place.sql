-- 올림픽공원 랜드마크를 서울섬에서 지웠다 → 방문해서 발견할 장소 목록에서도 뺀다.
DELETE FROM player_place_discoveries WHERE place_code = 'olympic';
DELETE FROM story_discoverable_places WHERE place_code = 'olympic';
