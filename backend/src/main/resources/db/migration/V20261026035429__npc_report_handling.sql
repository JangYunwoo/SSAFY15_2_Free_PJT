-- npc_report_handling
-- ============================================================================
--  주민 대사 신고 처리 (NPC 운영 베타 6단계, docs/qa/npc-eval/stage6-*.md)
--
--   - 관리자가 신고를 처리하면 handled_at · handled_by · resolution 을 채운다 (비어 있으면 아직 안 봄)
--   - resolution: fixed(노트 · 프롬프트를 고침) · ignored(문제 아님) · watch(지켜봄)
--   - 처리한 사람 · 까닭은 admin_actions 감사 기록에도 한 줄 남는다
--   - 이미 있는 행은 그대로 (모두 미처리)
-- ============================================================================

ALTER TABLE npc_reports
    ADD COLUMN handled_at TIMESTAMPTZ,
    ADD COLUMN handled_by UUID REFERENCES players (id),
    ADD COLUMN resolution VARCHAR(16) CHECK (resolution IN ('fixed', 'ignored', 'watch'));

CREATE INDEX ix_npc_reports_open ON npc_reports (created_at DESC) WHERE handled_at IS NULL;
