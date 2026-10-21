-- 차량 차체 단일 색상 커스터마이징 MVP (docs/designs/vehicle-customization-mvp.md).
--
-- appearance_config_json  : 차 한 대의 외형 레이어 (v1: {"schemaVersion":1,"paint":{"primary":"#RRGGBB"|null}})
-- appearance_revision     : 외형 낙관적 동시성 리비전. 저장할 때마다 1씩 오른다 (compare-and-set)
-- appearance_capability_json : 이 차의 GLB 가 검증된 도색 마스크를 가졌는지.
--   생성 결과 검사(GlbValidator) 보고서에서만 채운다. 클라이언트는 절대 정하지 않는다.
--   기존 차는 검증된 마스크가 없으므로 전부 unsupported 로 시작한다.
ALTER TABLE vehicle_instances
    ADD COLUMN appearance_revision BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN appearance_capability_json JSONB NOT NULL
        DEFAULT '{"schemaVersion":1,"primaryPaint":"unsupported"}'::jsonb;

ALTER TABLE vehicle_instances
    ADD CONSTRAINT ck_vehicle_instance_appearance_revision CHECK (appearance_revision >= 0);
