-- vehicle_no_capacity_no_parking
-- 차고 칸 · 주차 제도를 없앤다 (기획 결정 2026-10-26: 벨이 있어서 차를 사는 만큼 그냥 가질 수 있다).
--  - 차 보유 한도(기본 1 + 부동산 garage_slots 합)는 서버 코드에서 없앴다 (VehicleCapacityPolicy 삭제).
--  - 주차 API(PUT /me/vehicles/{id}/parking)와 "세워 둔 차가 있으면 판매 불가" 차단도 없앴다.
-- 남아 있던 주차 위치는 비운다 (주차 화면은 이미 없어서 이 값 때문에 부동산을 못 팔던 집이 풀린다).
-- 컬럼(vehicle_instances.parked_property_asset_id)과 property_class_configs.garage_slots 는 지우지 않고 쓰지 않는다:
-- 이미 적용된 V51 을 테스트가 다시 돌리며 parked_property_asset_id 를 쓰기 때문이다.
UPDATE vehicle_instances SET parked_property_asset_id = NULL, row_version = row_version + 1
 WHERE parked_property_asset_id IS NOT NULL;
COMMENT ON COLUMN vehicle_instances.parked_property_asset_id IS '쓰지 않음 (V20261026 차고 · 주차 제도 폐지). 늘 NULL';
COMMENT ON COLUMN property_class_configs.garage_slots IS '쓰지 않음 (V20261026 차고 칸 제도 폐지)';
