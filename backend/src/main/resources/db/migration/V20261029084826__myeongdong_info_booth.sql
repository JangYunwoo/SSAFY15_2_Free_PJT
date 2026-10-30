-- 명동 관광안내소 (frontend src/data/landmarkSites.js myeongdong · myeongdongBooth.js)
--  가게 거리(8×5칸) 대신 작은 안내소 부스 하나라 부지를 4×3칸으로 줄임 → 가운데 (18, 10.5) 그대로 · 출입구는 남쪽 면 가운데 (18, 12.3)
--  code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾼다. 기존 UUID · 진행 · 보상 · 방문 기록은 그대로 둔다.

-- 이야기 퀘스트 목표: 건물 입구 = 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('MYEONGDONG','myeongdong',18,12.3)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- 지도 안개를 걷어 내는 방문 장소: 홍대 인형뽑기 부지를 코인노래방과 같은 5×4칸으로 넓히며 가운데가 동쪽으로 0.5칸 (-41 → -40.5, 반경은 그대로)
UPDATE story_discoverable_places
SET center_x=-40.5, center_z=13
WHERE place_code='clawshop';
