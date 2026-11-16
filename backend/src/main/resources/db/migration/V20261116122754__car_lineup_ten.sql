-- car_lineup_ten
-- 자동차 매장 라인업 첫 10대 (국산 느낌 3 · 외제차 느낌 4 · 게임 차 3). 에이전트도 매장에서 사서 탄다.
--  - model_code = appearance.realModel = frontend/src/game/carLineup.js 열쇠. 모양은 프런트가 모양 값으로 만든다 (GLB 없음)
--  - 실제 회사 이름 · 로고는 쓰지 않는다 (지어낸 이름)
--  - 모두 고급 등급(4800냥 · 이탈리아 V8 과 같은 값): 가장 싼 첫 차 값은 그대로. 성능은 같은 차종 고급 모델(V41)과 같은 튜닝
--  - 이 행은 frontend/scripts/car-lineup-sql.mjs 0 10 100 으로 만들었다
INSERT INTO vehicle_models (model_code, body_class, grade_code, display_name, tuning_config, appearance_config, starter, sort_order) VALUES
 ('kr-kei-ttokttok', 'KEI', 'PREMIUM', '똑똑이 경차', '{"accel":4,"steer":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"kr-kei-ttokttok","category":"korean"}', FALSE, 100),
 ('kr-sedan-hangang', 'SEDAN', 'PREMIUM', '한강 세단', '{"speed":4,"brake":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"kr-sedan-hangang","category":"korean"}', FALSE, 101),
 ('kr-suv-bukhansan', 'SUV', 'PREMIUM', '북한산 SUV', '{"speed":4,"brake":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"kr-suv-bukhansan","category":"korean"}', FALSE, 102),
 ('de-sedan-autobahn', 'SEDAN', 'PREMIUM', '아우토반 세단', '{"speed":4,"brake":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"de-sedan-autobahn","category":"foreign"}', FALSE, 103),
 ('us-muscle-route66', 'SPORTS', 'PREMIUM', '루트66 머슬', '{"speed":4,"accel":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"us-muscle-route66","category":"foreign"}', FALSE, 104),
 ('jp-box-sakura', 'KEI', 'PREMIUM', '사쿠라 박스카', '{"accel":4,"steer":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"jp-box-sakura","category":"foreign"}', FALSE, 105),
 ('us-pickup-ranch', 'SUV', 'PREMIUM', '목장 픽업', '{"speed":4,"brake":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"us-pickup-ranch","category":"foreign"}', FALSE, 106),
 ('gm-gt-thunder', 'SPORTS', 'PREMIUM', '썬더 GT 레이서', '{"speed":4,"accel":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"gm-gt-thunder","category":"game"}', FALSE, 107),
 ('gm-future-neon', 'SPORTS', 'PREMIUM', '네온 퓨처카', '{"speed":4,"accel":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"gm-future-neon","category":"game"}', FALSE, 108),
 ('gm-jelly-bubble', 'KEI', 'PREMIUM', '젤리 버블카', '{"accel":4,"steer":2}', '{"hubCapColor":"#9fd3ff","hubShapes":["disc","spoke5"],"lightShapes":["round","square"],"parts":[],"maxExtraMeshes":2,"realModel":"gm-jelly-bubble","category":"game"}', FALSE, 109)
ON CONFLICT (model_code) DO NOTHING;
