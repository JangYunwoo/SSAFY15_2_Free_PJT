-- ============================================================================
--  V4 MVP 3 기본 데이터
--
--  - 콘텐츠 버전 · 월드 하나
--  - 자동차 템플릿의 가격 원본이 되는 item_definition
--  - 차량 기능 템플릿 `seoul-car` v1 (ACTIVE)
--  - 서울섬 스타일 프로필 `seoul-island` v1 (ACTIVE)
--
--  physics / attachment 값은 프론트 `frontend/src/game/car.js` 의
--  DEFAULT_TEMPLATE 과 같은 필드 이름·단위를 쓴다. 프론트가 setTemplate 으로
--  그대로 받아 쓸 수 있어야 한다. 프론트 코드는 이번 작업에서 수정하지 않는다.
--
--  limit_config 는 GLB 자동 검사 기준이다. 문서에 숫자가 있는 항목은 8만 폴리곤
--  상한뿐이고(docs/mvp.md:427), 나머지 수치와 축·바닥 규약은 이번 단계에서
--  새로 정했다 (IMPLEMENTATION_CHECKLIST §0.3 D-10).
-- ============================================================================

BEGIN;

INSERT INTO content_versions (version, status, published_at)
VALUES ('2026.10-mvp3', 'PUBLISHED', now());

INSERT INTO worlds (content_version_id, code, name, status)
SELECT id, 'seoul-island', '두근두근 서울섬', 'ACTIVE'
FROM content_versions
WHERE version = '2026.10-mvp3';

-- 저장 가격의 정본. 클라이언트는 가격을 보내지 않는다.
INSERT INTO item_definitions (code, name, item_type, base_price, stackable, tradable)
VALUES ('VEHICLE_TEMPLATE_SEOUL_CAR', '서울섬 자동차', 'VEHICLE_TEMPLATE', 500, FALSE, FALSE);

INSERT INTO vehicle_templates (
    template_item_id, code, version, status,
    physics_config_json, attachment_config_json, limit_config_json)
SELECT
    item.id,
    'seoul-car',
    1,
    'ACTIVE',
    '{
       "maxSpeed": 11,
       "boostSpeed": 16,
       "accel": 1.2,
       "brake": 20,
       "reverse": 4,
       "steer": 1.9,
       "offroad": 0.5,
       "coast": 0.6
     }'::jsonb,
    '{
       "seat": [0, 0.32, -0.2],
       "wheels": [[-0.72, 0.85], [0.72, 0.85], [-0.72, -0.85], [0.72, -0.85]],
       "wheelRadius": 0.28,
       "collisionSize": { "widthM": 1.5, "lengthM": 2.6 }
     }'::jsonb,
    '{
       "geometry": {
         "upAxis": "Y",
         "frontAxis": "+Z",
         "unit": "m",
         "floorToleranceM": 0.02,
         "originToleranceM": 0.05
       },
       "bounds": {
         "lengthM": { "min": 2.0, "max": 6.5 },
         "widthM":  { "min": 1.0, "max": 2.8 },
         "heightM": { "min": 0.6, "max": 2.8 }
       },
       "budget": {
         "maxPolygonCount": 80000,
         "maxFileSizeBytes": 20971520,
         "maxNodeCount": 256,
         "maxMeshCount": 64,
         "maxMaterialCount": 16,
         "maxTextureCount": 8,
         "maxTextureDimensionPx": 2048,
         "maxAnimationCount": 0
       }
     }'::jsonb
FROM item_definitions item
WHERE item.code = 'VEHICLE_TEMPLATE_SEOUL_CAR';

INSERT INTO asset_style_profiles (
    code, version, status, shader_config_json, material_config_json, palette_config_json)
VALUES (
    'seoul-island',
    1,
    'ACTIVE',
    '{ "shading": "toon", "outline": true, "outlineWidthPx": 2, "steps": 3 }'::jsonb,
    '{ "metallicFactor": 0.0, "roughnessFactor": 0.85, "doubleSided": false }'::jsonb,
    '{ "clampSaturation": 0.82, "clampLightnessMin": 0.18, "clampLightnessMax": 0.94 }'::jsonb);

COMMIT;
