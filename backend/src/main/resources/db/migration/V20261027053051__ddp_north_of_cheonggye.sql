-- ddp_north_of_cheonggye
-- DDP 를 청계천을 좁히지 않게 북쪽(율곡로 쪽)으로 · 부지를 앞뒤로 줄이고 좌우로 넓힘 (frontend src/data/landmarkSites.js)
--  서버에 좌표로 저장된 퀘스트 목표만 새 출입구로. code 로 찾아 바꾸는 UPDATE 라 기존 UUID · 진행 · 보상 기록은 그대로.

-- 퀘스트 목표: 건물 입구 = 옮긴 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  이야기 퀘스트에서 복사된 데일리 · 반복 체크포인트(V26 · V27)도 code 가 같아서 함께 바뀐다.
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('DDP','ddp',30.5,-9.5)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;
