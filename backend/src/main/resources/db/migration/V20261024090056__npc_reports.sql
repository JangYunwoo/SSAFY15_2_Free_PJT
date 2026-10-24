-- npc_reports
-- ============================================================================
--  주민 대사 신고 (docs/designs/npc-life-companion.md 14-2 · 11단계 R8)
--
--   - 대화창 주민 대답의 [신고] 한 번 = 한 줄. 관리자 화면 목록 (GET /api/v1/admin/npc/reports)
--   - speech : 신고한 대사 (화면이 받은 그대로, 160자까지) · mode : talk(대화 모드, LLM) · rest(쉬는 모드, 노트)
--   - note_id: 쉬는 모드 노트 변형 id (rangi.greet.hello.0.2 같은 것, 대화 모드면 NULL) — 노트를 바로 찾아 고치게
--   - reason : 신고 까닭 (선택, 200자)
-- ============================================================================

CREATE TABLE npc_reports (
    id          UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id   UUID          NOT NULL REFERENCES players (id),
    npc_code    VARCHAR(32)   NOT NULL,
    mode        VARCHAR(8)    NOT NULL CHECK (mode IN ('talk', 'rest')),
    note_id     VARCHAR(96),
    speech      VARCHAR(200)  NOT NULL,
    reason      VARCHAR(200),
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX ix_npc_reports_recent ON npc_reports (created_at DESC);
