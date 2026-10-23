-- ---------------------------------------------------------------------------
-- 꾸미기 cache PNG 를 어느 실제 차 모델 옆면 마스크로 합성했는가 (shared/vehicle-customization/templates/chassis-sides.v2.json)
--
--   - vehicle_customization_artifacts.real_model : chassis-sides.v2.json models 열쇠 (frontend/src/game/realCars.js REAL_CAR_MODELS).
--     같은 차종 안에서도 실제 차 모델마다 차체 모양이 달라(슈퍼카 3종 등) 다른 주민에게는 지금 모델과 같은 cache 만 보낸다.
--   - NULL 은 차종 박스 영역으로 합성한 cache (이 마이그레이션 전 행 · 모델을 못 받은 화면). 같은 차종이면 그대로 보낸다.
--     기존 행은 바꾸지 않는다 (주인이 다시 저장하거나 차종 · 모델을 바꾸면 그 모델로 다시 합성해 올림).
-- ---------------------------------------------------------------------------

ALTER TABLE vehicle_customization_artifacts
    ADD COLUMN real_model VARCHAR(40);
