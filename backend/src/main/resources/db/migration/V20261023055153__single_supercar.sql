-- ============================================================================
-- 차는 두 가지만: 기본 카트(무료 · starter) + 슈퍼카 한 대(상점에서 산다 · 산 뒤엔 꾸미기만)
--
--  - open-common(starter) 은 코드 그대로 두고 이름만 '기본 카트' (프론트 OPEN 차체 = 카트)
--  - 새 모델 super-italia: SPORTS · ELITE, appearance.realModel = 'italia' (frontend/src/game/realCars.js)
--    지금 차체는 three.js 예제 페라리 458 (CC-BY 4.0 · 엠블럼 없앰) · 나중에 같은 열쇠로 다른 차 GLB 를 끼운다
--  - 나머지 모델(차종 4 × 등급 4 + 오픈카 고급 이상 + 슈퍼카 3종)은 RETIRED: 상점에서 사라지고 새로 살 수 없다
--    행은 지우지 않는다 (player_vehicle_models · road_races 기록이 가리킴)
--  - 이미 산 사람: 은퇴 모델을 하나라도 가졌으면 슈퍼카를 준다 (낸 값 중 가장 큰 값으로 기록)
--    그 차들(vehicle_instances.model_code)은 슈퍼카로 바꾼다. 꾸미기(색 · 스티커)는 그대로
-- ============================================================================

UPDATE vehicle_models SET display_name = '기본 카트' WHERE model_code = 'open-common';

INSERT INTO vehicle_models (model_code, body_class, grade_code, display_name, tuning_config, appearance_config, starter, sort_order) VALUES
 ('super-italia', 'SPORTS', 'ELITE', '이탈리아 V8', '{"speed":9,"accel":6,"brake":3}',
  '{"hubCapColor":"#ffd36b","hubShapes":["disc","spoke5","star"],"lightShapes":["round","square","bar"],"parts":[],"maxExtraMeshes":2,"realModel":"italia"}', FALSE, 30);

UPDATE vehicle_models SET status = 'RETIRED' WHERE model_code NOT IN ('open-common', 'super-italia');

-- 은퇴 모델을 가진 플레이어마다 이관 작업 한 건 (player_vehicle_models.business_operation_id 가 필수)
CREATE TEMP TABLE single_supercar_grant ON COMMIT DROP AS
SELECT pvm.player_id, max(pvm.price_paid) AS price_paid, gen_random_uuid() AS operation_id
FROM player_vehicle_models pvm JOIN vehicle_models vm ON vm.model_code = pvm.model_code
WHERE vm.status = 'RETIRED'
  AND NOT EXISTS (SELECT 1 FROM player_vehicle_models x WHERE x.player_id = pvm.player_id AND x.model_code = 'super-italia')
GROUP BY pvm.player_id;

INSERT INTO business_operations (id, actor_player_id, operation_type, idempotency_key, request_hash, status, response_status, response_body_json, completed_at)
SELECT operation_id, player_id, 'VEHICLE_MODEL_MIGRATION', 'single-supercar', encode(sha256(convert_to('single-supercar', 'UTF8')), 'hex'),
       'COMMITTED', 201, jsonb_build_object('modelCode', 'super-italia'), now()
FROM single_supercar_grant;

INSERT INTO player_vehicle_models (player_id, model_code, price_paid, business_operation_id)
SELECT player_id, 'super-italia', price_paid, operation_id FROM single_supercar_grant;

UPDATE vehicle_instances SET model_code = 'super-italia'
WHERE model_code IN (SELECT model_code FROM vehicle_models WHERE status = 'RETIRED');
