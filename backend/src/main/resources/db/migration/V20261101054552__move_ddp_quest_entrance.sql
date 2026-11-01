-- DDP 건물을 비스듬한 타원으로 바꾸며 출입구(설명 E · 길찾기 자리)를 북쪽 율곡로 쪽 → 남쪽 광장(청계천 쪽)으로 옮김
--  frontend seoulMap.js LANDMARKS 'ddp' door · 이야기 퀘스트 목표 = 랜드마크 중심 + door (frontend tests/landmarkQuestTargets.test.js 가 확인)
--  code 로 찾아 바꾸는 UPDATE 라 없는 code 는 아무 행도 안 바꾸고 넘어간다 (ONCE 에서 복사된 데일리·반복 체크포인트도 code 가 같아 함께 바뀜)
UPDATE quest_checkpoints c
SET position=jsonb_build_object('x',t.x,'y',0,'z',t.z)
FROM (VALUES
 ('DDP','ddp',30.05,-4.05)
) AS t(code,landmark_id,x,z)
WHERE c.code=t.code;
