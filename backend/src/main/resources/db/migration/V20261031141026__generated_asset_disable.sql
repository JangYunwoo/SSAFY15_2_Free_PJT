-- generated_asset_disable
--
-- 8번 작업 추가할 일 3단계: 관리자가 생성 자산을 끈다 (게임에서 바로 기본 모양으로).
--   - AI 차량 자산(generated_assets): 끄면 섬 · 내 자산 · 활성 차 응답에서 GLB 주소가 빠지고 보는 쪽은 기본 차로 그린다.
--     자산 · 소유권 · 계보 행은 그대로 둔다 (다시 켤 수 있다).
--   - 물고기 같은 운영자 미리 만들기 결과는 generated_content_assets.status = 'DISABLED' (2단계 표에 이미 있음).
--   - 관리자 작업 검색 (사용자 · 프로필 · 상태 · 기간) 인덱스.

ALTER TABLE generated_assets
    ADD COLUMN disabled_at     TIMESTAMPTZ,
    ADD COLUMN disabled_by     UUID REFERENCES players (id),
    ADD COLUMN disabled_reason VARCHAR(500);

ALTER TABLE generated_assets ADD CONSTRAINT ck_generated_asset_disabled CHECK (
    (disabled_at IS NULL AND disabled_by IS NULL AND disabled_reason IS NULL)
    OR (disabled_at IS NOT NULL AND disabled_by IS NOT NULL AND disabled_reason IS NOT NULL));

COMMENT ON COLUMN generated_assets.disabled_at IS '관리자가 끈 시각. 있으면 게임은 GLB 대신 기본 모양을 쓴다.';

CREATE INDEX ix_generation_jobs_status_created ON generation_jobs (status, created_at DESC);
