-- home_house_style
-- 배치형 단독주택 모양 세 가지 (shared/home-sites.json styles: gable 박공집 · round 둥근 오두막 · scallop 비늘 지붕집).
--  지붕 · 벽 색처럼 주인이 고르고, 바꾸면 색칠비(recolorFee)를 낸다. 이미 놓인 집은 박공집으로 시작한다.
ALTER TABLE home_placements ADD COLUMN house_style VARCHAR(16) NOT NULL DEFAULT 'gable';
