-- 과일 10개 가져오기(FRUIT_DELIVERY_001)는 UNLIMITED 인데 하루 횟수 · 재수락 간격이 없어서 무한히 벨을 벌 수 있었다.
--  반복 퀘스트(V26 REPEAT_GATE_PATROL · REPEAT_RIVER_DELIVERY)와 같은 정책: 하루 5회, 완료 후 2분 간격 (QuestService.accept 가 읽음).
--  UUID · 진행 · 보상 기록은 그대로 두고 objective_config 에 두 값만 더한다.
UPDATE quest_definitions
SET objective_config = objective_config || '{"dailyLimit":5,"cooldownSeconds":120}'::jsonb,
    description = '경동시장 둘레 풀밭에서 과일 10개를 주워 청과상 보리에게 가져다주기 (하루 5회, 완료 후 2분 간격)'
WHERE code = 'FRUIT_DELIVERY_001';
