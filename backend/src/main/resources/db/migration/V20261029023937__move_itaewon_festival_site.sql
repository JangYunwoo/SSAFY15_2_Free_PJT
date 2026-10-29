-- 이태원 지구촌 축제 마당 (frontend src/data/landmarkSites.js itaewon · itaewonFestival.js)
--  예전 자리(18, 29.5 · 8×5칸) 북동쪽 빈 잔디로 옮기며 15×8칸으로 넓힘 → 가운데 (22.5, 23) · 출입구는 남쪽 면 가운데 입구 아치 (22.5, 27.3)
--  code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾼다. 기존 UUID · 진행 · 보상 · 방문 기록은 그대로 둔다.

-- 이야기 퀘스트 목표: 건물 입구 = 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('ITAEWON','itaewon',22.5,27.3)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- 지도 안개를 걷어 내는 방문 장소: 새 부지 가운데 (반경은 그대로)
UPDATE story_discoverable_places
SET center_x=22.5, center_z=23
WHERE place_code='itaewon';
