-- home_window_style
-- 논현 홈데코 창문 (shared/home-decor.json window · HomeDecorService) — 문 · 계단 모양(V20261102010716)과 같은 칸 옆에
--  - window_style: 방에 원래 있는 창문(뒷벽 · 2층 앞벽) 모양 id (예: sage_gingham). NULL 이면 기본 흰 창
--  고를 수 있는 id 는 서버가 home-decor.json 으로 확인 (여기서는 모양만) → 창문을 더해도 마이그레이션은 필요 없음
ALTER TABLE space_instances ADD COLUMN window_style VARCHAR(40);
ALTER TABLE space_instances ADD CONSTRAINT ck_space_instance_window_style CHECK (window_style ~ '^[a-z0-9_]{1,40}$');
