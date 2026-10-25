-- ============================================================================
-- 레이싱 리그 6b — 다이아 승급 보상 F1 (racing-f1) 을 섬에서 F1 차체로
--
--  - appearance.realModel = 'f1' (frontend/src/game/realCars.js · public/models/vehicles/f1.glb)
--    레이싱 F1 차(Qvist_designs · CC-BY 4.0)를 섬 차 크기로 줄인 차체. 바퀴 · 굴림 · 꾸미기는 다른 섬 차와 같다
--  - 튜닝: 슈퍼카(speed 9 · accel 6 · brake 3)보다 직선 · 가속이 조금 더 (speed 10 · accel 8, ELITE 예산 18 안 · 스포츠카 steer 잠금)
--    섬 물리는 그대로 car.js (차종 SPORTS) — 레이싱 F1 물리를 섬에 넣지 않는다
-- ============================================================================

UPDATE vehicle_models
   SET appearance_config = appearance_config || '{"realModel":"f1","parts":[]}'::jsonb,
       tuning_config = '{"speed":10,"accel":8}'::jsonb
 WHERE model_code = 'racing-f1';
