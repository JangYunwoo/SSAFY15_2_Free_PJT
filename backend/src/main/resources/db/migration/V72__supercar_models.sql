-- ============================================================================
-- V72 슈퍼카 3종 (실제 차 모델 차체 · 스포츠카 최상급)
--
--  차종(SPORTS) · 등급(ELITE)은 그대로, 모델만 더한다 (V41: (차종, 등급) 유일 제약 없음 · 같은 묶음에 새 모델 가능).
--  성능은 ELITE 예산(9+6+3 = 18) 안에서 성격만 다르게 나눈다: 잠금 능력치(steer) 0 · 한 능력치 10 이하.
--  appearance_config.realModel = 프론트 차체 GLB 열쇠 (frontend/src/game/realCars.js REAL_CAR_MODELS).
--  상표 · 로고 없는 오픈소스 모델이고 이름도 지어낸 것이다 (frontend/public/models/vehicles/CREDITS.md).
-- ============================================================================

INSERT INTO vehicle_models (model_code, body_class, grade_code, display_name, tuning_config, appearance_config, starter, sort_order) VALUES
 ('super-silver-gt',  'SPORTS', 'ELITE', '실버 GT',   '{"speed":8,"accel":4,"brake":6}',
  '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":[],"maxExtraMeshes":2,"realModel":"silver-gt"}', FALSE, 21),
 ('super-rosso-v12',  'SPORTS', 'ELITE', '로쏘 V12',  '{"speed":10,"accel":6,"brake":2}',
  '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":[],"maxExtraMeshes":2,"realModel":"rosso-v12"}', FALSE, 22),
 ('super-volt-wedge', 'SPORTS', 'ELITE', '볼트 웨지', '{"speed":6,"accel":10,"brake":2}',
  '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":[],"maxExtraMeshes":2,"realModel":"volt-wedge"}', FALSE, 23);
