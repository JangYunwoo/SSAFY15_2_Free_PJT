-- ============================================================================
--  V5 보존 만료 정리 표시
--
--  저장하지 않은 원본·결과는 7일 뒤 지운다 (docs/mvp.md:376, :436).
--  그런데 행까지 지우면 계보가 끊긴다. 구매한 자산의 계보는
--  generated_assets -> generation_jobs -> generation_job_inputs -> uploaded_files
--  로 따라가는데(docs/mvp.md:444), 중간의 uploaded_files 행이 사라지면
--  "이 차가 어떤 사진에서 나왔나"를 더 이상 설명할 수 없다.
--
--  그래서 **바이트만 지우고 행은 남긴다.**
--   - object storage 의 실제 파일 -> 삭제 (사용자 사진이 남지 않는다)
--   - DB 행 -> 유지 (저장 키·checksum·크기 같은 메타데이터와 계보)
--  purged_at 이 그 구분을 기록한다.
--
--  구매한 파일은 저장 트랜잭션에서 expires_at 이 NULL 로 풀리므로 애초에
--  정리 대상에 들어오지 않는다.
-- ============================================================================

BEGIN;

ALTER TABLE uploaded_files
    ADD COLUMN purged_at TIMESTAMPTZ;

COMMENT ON COLUMN uploaded_files.purged_at IS
    '보존 기간이 지나 object storage 의 실제 파일을 지운 시각. 행과 계보는 남는다.';

-- 정리 대상만 빠르게 집는다. 영구 보관(expires_at IS NULL)과 이미 지운 행은 빠진다.
CREATE INDEX ix_uploaded_files_purgeable
    ON uploaded_files (expires_at)
    WHERE expires_at IS NOT NULL AND purged_at IS NULL;

COMMIT;
