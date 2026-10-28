-- 장소 이름에서 특정 이름을 뺀다: 경동시장 → 농부의마켓 · 성수 편집샵 → 성수 옷가게 (홍대 헤어살롱 → 홍대 미용실은 장소 이름이 이미 '홍대 미용실')
--  지도 안개 장소 이름 · 퀘스트 제목 · 설명 · 대사만 바꾸고 코드 · UUID · 진행 · 보상 기록은 그대로 둔다.
UPDATE story_discoverable_places SET display_name = '농부의마켓' WHERE place_code = 'gyeongdong';
UPDATE story_discoverable_places SET display_name = '성수 옷가게' WHERE place_code = 'boutique';

-- 과일 심부름: 과일 자리가 광장 분수 둘레로 옮겨져 (V20261028063116) 설명도 같이
UPDATE quest_definitions
SET description = replace(replace(description, '경동시장 둘레 풀밭', '농부의마켓 광장 분수 둘레'), '경동시장', '농부의마켓')
WHERE description LIKE '%경동시장%';

UPDATE quest_definitions
SET title = replace(replace(replace(title, '경동시장', '농부의마켓'), '성수 편집샵', '성수 옷가게'), '홍대 헤어살롱', '홍대 미용실')
WHERE title LIKE '%경동시장%' OR title LIKE '%편집샵%' OR title LIKE '%헤어살롱%';

UPDATE quest_definitions
SET dialog = replace(replace(replace(dialog::text, '경동시장', '농부의마켓'), '성수 편집샵', '성수 옷가게'), '홍대 헤어살롱', '홍대 미용실')::jsonb
WHERE dialog::text LIKE '%경동시장%' OR dialog::text LIKE '%편집샵%' OR dialog::text LIKE '%헤어살롱%';
