-- 🛡️ 관리자 행동 감사 로그 (docs/designs/admin-console.md §0)
-- 관리자가 유저에게 한 일(코인 조정 · 제재 · 검수 · 시즌 운영 · 개인정보 보기)을 누가 · 언제 · 왜 했는지 남긴다.
-- 한 번 쓴 줄은 고치거나 지울 수 없다 (트리거로 막음). 사유는 비울 수 없다.
CREATE TABLE admin_actions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    admin_player_id       UUID         NOT NULL REFERENCES players (id),
    action                VARCHAR(40)  NOT NULL,
    target_type           VARCHAR(30),
    target_id             VARCHAR(64),
    reason                VARCHAR(500) NOT NULL,
    payload               JSONB        NOT NULL DEFAULT '{}'::jsonb,
    business_operation_id UUID REFERENCES business_operations (id),
    request_ip            VARCHAR(64),
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_admin_action_name CHECK (action ~ '^[A-Z][A-Z0-9_]{1,39}$'),
    CONSTRAINT ck_admin_action_reason CHECK (length(trim(reason)) > 0)
);
CREATE INDEX idx_admin_actions_created ON admin_actions (created_at DESC);
CREATE INDEX idx_admin_actions_target ON admin_actions (target_type, target_id, created_at DESC);
CREATE INDEX idx_admin_actions_admin ON admin_actions (admin_player_id, created_at DESC);

CREATE FUNCTION admin_actions_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'admin_actions is append-only';
END
$$;
CREATE TRIGGER trg_admin_actions_append_only
    BEFORE UPDATE OR DELETE ON admin_actions
    FOR EACH ROW EXECUTE FUNCTION admin_actions_append_only();
