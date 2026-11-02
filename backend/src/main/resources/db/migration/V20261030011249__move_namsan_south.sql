-- move_namsan_south
-- N서울타워(남산)를 남쪽 빈 잔디로 5칸 (frontend landmarkSites.js namsan dz 6.5 → 11.5 · 가운데 (4.5, 24))
--  언덕 비탈이 시청 정류장에 닿지 않게 · 시청 정류장은 광장 다리 바로 앞 예전 자리로
--  code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾼다. 기존 진행 · 보상 기록은 그대로 둔다.

-- 이야기 퀘스트 목표: 건물 입구 = 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('NAMSAN','namsan',-2,24)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;

-- 지도 안개를 걷어 내는 방문 장소
UPDATE story_discoverable_places SET center_x=4.5, center_z=24 WHERE place_code='namsan';
