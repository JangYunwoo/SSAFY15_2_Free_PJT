-- 코엑스를 잠실야구장 서쪽 · 봉은사 바로 남쪽으로 옮김 (frontend src/data/landmarkSites.js coex · 12×11칸 · 출입구는 서쪽 면)
--  봉은사도 10×8칸으로 키우고 차도 출입구를 서쪽 면으로 · 이야기 퀘스트 목표 COEX · BONGEUNSA: 건물 입구 = 옮긴 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  code 로 찾아 바꾸는 UPDATE 라 데일리·반복 체크포인트도 같이 바뀌고, 진행·보상 기록은 그대로.
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('COEX','coex',69.9,88.5),
 ('BONGEUNSA','bongeunsa',63.8,78)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;
