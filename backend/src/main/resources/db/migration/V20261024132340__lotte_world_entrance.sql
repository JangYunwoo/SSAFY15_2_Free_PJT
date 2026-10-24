-- 롯데월드 부지를 넓힘 (frontend src/data/landmarkSites.js lotte · 석촌호수와 함께 송파 빈 땅을 채움)
--  이야기 퀘스트 목표 LOTTE: 건물 입구 = 옮긴 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  code 로 찾아 바꾸는 UPDATE 라 데일리·반복 체크포인트도 같이 바뀌고, 진행·보상 기록은 그대로.
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('LOTTE','lotte',118,85.2)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;
