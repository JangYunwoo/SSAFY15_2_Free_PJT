-- ---------------------------------------------------------------------------
-- 로드맵 7단계: 모든 차종 스티커 (shared/vehicle-customization/templates/chassis-sides.v1.json)
--
--   - vehicle_customizations.compatible_body_classes : 저장할 때 서버가 계산한 "이 꾸미기 스티커가 맞는 차종" (쉼표 목록).
--     템플릿 코드·버전은 기존 template_code · template_version 열에 그대로 있다. NULL 은 이 마이그레이션 전 행 —
--     읽을 때 다시 계산한다 (기존 데이터 보존, 일괄 갱신 없음).
--   - vehicle_customization_artifacts.body_class : 그 cache PNG 를 어느 차종 옆면 마스크로 합성했는가.
--     다른 주민에게는 지금 차종과 같은 cache 만 보낸다. 기존 행은 모두 seoul-car(OPEN) 합성이었으므로 OPEN.
-- ---------------------------------------------------------------------------

ALTER TABLE vehicle_customizations
    ADD COLUMN compatible_body_classes VARCHAR(64);

ALTER TABLE vehicle_customizations
    ADD CONSTRAINT ck_vehicle_customization_compatible CHECK (
        compatible_body_classes IS NULL
        OR compatible_body_classes ~ '^((OPEN|KEI|SEDAN|SUV|SPORTS)(,(OPEN|KEI|SEDAN|SUV|SPORTS))*)?$');

ALTER TABLE vehicle_customization_artifacts
    ADD COLUMN body_class VARCHAR(16) NOT NULL DEFAULT 'OPEN';

ALTER TABLE vehicle_customization_artifacts
    ADD CONSTRAINT ck_customization_artifact_body_class CHECK (body_class IN ('OPEN', 'KEI', 'SEDAN', 'SUV', 'SPORTS'));
