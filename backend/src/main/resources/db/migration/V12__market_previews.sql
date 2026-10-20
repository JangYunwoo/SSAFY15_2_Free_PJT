-- ============================================================================
--  V12 거래소 ↔ 게임 화면 연결
--
--   - design_versions.preview : 주민이 그린 원본 그림(PNG). 상점 목록에 보여 줄 미리보기다.
--                               GLB 는 사용권이 있어야 받을 수 있어서 목록에는 이 그림을 쓴다.
--   - top-v1 템플릿           : 게임의 '윗옷' 창작물. 앞판 그림을 붙이는 얇은 판 모양이다.
-- ============================================================================

ALTER TABLE design_versions
    ADD COLUMN preview BYTEA CHECK (preview IS NULL OR octet_length(preview) BETWEEN 8 AND 524288);

INSERT INTO design_templates(id,category,version,slot,name,rules) VALUES
 ('top-v1','ACCESSORY',1,'TOP','윗옷','{"bounds":[1,1,0.2],"origin":[0,0,0],"attachment":"BODY","scale":1}');
