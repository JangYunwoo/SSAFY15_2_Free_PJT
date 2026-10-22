-- ---------------------------------------------------------------------------
-- 로드맵 9단계: 자동차 사진 업로드 안정화
--
--   - rights_confirmed_at      : 사용자가 "이 사진을 올릴 권리가 있다" 고 확인한 시각 (접수 때 필수).
--                                이 마이그레이션 전 작업은 NULL (확인 절차가 없던 때).
--   - source_metadata_stripped : 접수 때 보관 원본에서 EXIF · GPS · XMP 를 걷어냈는가 (방향만 남김).
--                                이전 작업은 FALSE — 원본은 7일 보존 정리로 사라진다.
-- 추가만. 기존 데이터 보존.
-- ---------------------------------------------------------------------------

ALTER TABLE vehicle_image_jobs
    ADD COLUMN rights_confirmed_at TIMESTAMPTZ;

ALTER TABLE vehicle_image_jobs
    ADD COLUMN source_metadata_stripped BOOLEAN NOT NULL DEFAULT FALSE;
