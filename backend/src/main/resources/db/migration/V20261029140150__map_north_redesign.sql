-- map_north_redesign
-- 2026-10-29 지도 정리 (references/map-target.png · frontend src/data/landmarkSites.js · roadCuts.js)
--  경복궁 · 북악 팔각정 · 서울월드컵경기장을 북쪽으로 옮기고, 은평한옥마을 · 서울역 · 스타벅스 팀버 DT 를 섬에서 뺌
--  code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾼다. 기존 UUID · 진행 · 보상은 그대로 둔다.

-- 이야기 퀘스트 목표: 건물 입구 = 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('GYEONGBOK','gyeongbok',1,-23.5),
 ('BUGAK_NIGHT','bugak',4.5,-55.7)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- 지도 안개를 걷어 내는 방문 장소: 옮긴 곳은 새 부지 가운데 (반경은 그대로)
UPDATE story_discoverable_places SET center_x=1, center_z=-35 WHERE place_code='gyeongbok';
UPDATE story_discoverable_places SET center_x=4.5, center_z=-58.5 WHERE place_code='bugak';
UPDATE story_discoverable_places SET center_x=-47, center_z=-40 WHERE place_code='worldcup';

-- 섬에서 뺀 곳: 장소와 계정별 방문 기록을 지움 (내 집 명소를 뺄 때와 같은 방식 · V20261029054614)
DELETE FROM player_place_discoveries WHERE place_code IN ('eunpyeong_hanok','seoulstation','cafe_timber');
DELETE FROM story_discoverable_places WHERE place_code IN ('eunpyeong_hanok','seoulstation','cafe_timber');
