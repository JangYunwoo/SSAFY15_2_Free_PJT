-- hair_design_market
-- 홍대 헤어살롱의 주민 작품 거래소: 미용실에서 그린 헤어(머리 모양 겉면 그림)를 올리고 사고팔기
--   - hair-v1 템플릿      : 사람형 주민의 HAIR 자리. GLB 는 그림을 붙인 자리 모델, 실제 착용은 미리보기 PNG 를 머리 겉면에 씌움
--   - design_versions.hair_style : 그림이 맞춰진 머리 모양 (겉면 UV 가 머리 모양마다 달라서 함께 저장)
INSERT INTO design_templates(id,category,version,slot,name,rules) VALUES
 ('hair-v1','CHARACTER',1,'HAIR','헤어','{"bounds":[0.6,0.6,0.6],"origin":[0,0,0],"attachment":"HEAD","scale":1,"characterType":"human","renderContract":"procedural-character-v1"}');

ALTER TABLE design_versions ADD COLUMN hair_style VARCHAR(40)
    CHECK (hair_style IS NULL OR hair_style ~ '^[a-zA-Z0-9_-]{1,40}$');
