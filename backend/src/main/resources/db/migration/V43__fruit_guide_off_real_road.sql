-- 실제 서울 도로망(frontend src/data/roads.json)으로 바꾸면서 경동시장 앞 과일 안내원 자리(53.65, -15.65)가 4차선 도로 위가 됨
--  → 경동시장 출입구 동쪽 풀밭으로 (frontend quest.js 의 nearLandmark('gyeongdong', 39.5, -9.5) 와 같은 자리, 걷기 판정·차도 경계로 확인)
UPDATE npc_definitions
SET position=jsonb_build_object('x',58.25,'y',0,'z',-16.25)
WHERE code='FRUIT_GUIDE';
