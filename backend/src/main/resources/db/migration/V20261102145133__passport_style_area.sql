-- passport_style_area
-- 콘텐츠 스탬프에 '꾸미기'(STYLE) 칸을 더한다: 미용실 · 옷가게 · 집 꾸미기.
--  * 판정은 ContentPassportService.evidence (서버 원장만, 보상 없음 → 소급 인정해도 중복 지급 없음).
--  * 미용실 헤어는 사람 캐릭터 전용이라 동물 캐릭터는 성형외과 눈 · 코 · 입도 인정한다.

ALTER TABLE content_passport_items DROP CONSTRAINT ck_content_passport_area;
ALTER TABLE content_passport_items ADD CONSTRAINT ck_content_passport_area CHECK (area IN
    ('MOVE', 'LIFE', 'MINIGAME', 'DRIVE', 'SOCIAL', 'COMBAT', 'COOP', 'CASINO', 'ECONOMY', 'EXPLORE', 'STYLE'));

INSERT INTO content_passport_items(code, area, title, objective, evidence_source, sort_order) VALUES
 ('STYLE_HAIR',   'STYLE', '미용실 가기',  '홍대 미용실에서 헤어 하나 사기 (동물 캐릭터는 성형외과 눈 · 코 · 입도 인정)', 'customization_stock:hair|face', 180),
 ('STYLE_OUTFIT', 'STYLE', '옷가게 쇼핑',  '성수 옷가게에서 옷이나 소품 하나 사기',                                   'customization_stock:outfit', 190),
 ('STYLE_HOME',   'STYLE', '집 꾸미기',    '내 집에 가구를 놓거나 논현 홈데코에서 벽지 · 바닥 · 문을 바꾸기',            'placed_assets|business_operations:HOME_*', 200)
ON CONFLICT (code) DO NOTHING;
