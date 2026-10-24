-- 🚫 제재와 🚨 주민 신고 (docs/designs/admin-console.md §4)

-- 주민 신고: 증거(최근 채팅 등)는 신고 순간 서버가 복사한다. 클라이언트가 보낸 증거는 받지 않는다.
CREATE TABLE player_reports (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_player_id UUID         NOT NULL REFERENCES players (id),
    target_player_id   UUID         NOT NULL REFERENCES players (id),
    type               VARCHAR(20)  NOT NULL,
    description        VARCHAR(300) NOT NULL DEFAULT '',
    evidence           JSONB        NOT NULL DEFAULT '{}'::jsonb,
    place              VARCHAR(80),
    status             VARCHAR(20)  NOT NULL DEFAULT 'OPEN',
    handled_by         UUID REFERENCES players (id),
    handled_at         TIMESTAMPTZ,
    handle_note        VARCHAR(500),
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_player_report_type CHECK (type IN ('CHAT', 'NAME', 'BEHAVIOR', 'CHEAT', 'OTHER')),
    CONSTRAINT ck_player_report_status CHECK (status IN ('OPEN', 'RESOLVED', 'DISMISSED')),
    CONSTRAINT ck_player_report_self CHECK (reporter_player_id <> target_player_id)
);
CREATE INDEX idx_player_reports_open ON player_reports (status, created_at DESC);
CREATE INDEX idx_player_reports_target ON player_reports (target_player_id, created_at DESC);
CREATE INDEX idx_player_reports_reporter ON player_reports (reporter_player_id, created_at DESC);

-- 제재: 기간이 있는 기록이 유일한 진실. accounts.status 는 제재에 쓰지 않는다.
-- 유효 제재 = starts_at <= now() < ends_at(NULL 이면 영구) 이고 revoked_at IS NULL
CREATE TABLE sanctions (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id       UUID         NOT NULL REFERENCES players (id),
    type            VARCHAR(20)  NOT NULL,
    starts_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    ends_at         TIMESTAMPTZ,
    reason          VARCHAR(500) NOT NULL,
    public_reason   VARCHAR(200),
    report_id       UUID REFERENCES player_reports (id),
    issued_by       UUID         NOT NULL REFERENCES players (id),
    revoked_by      UUID REFERENCES players (id),
    revoked_at      TIMESTAMPTZ,
    revoke_reason   VARCHAR(500),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_sanction_type CHECK (type IN ('WARNING', 'CHAT_MUTE', 'GAME_BAN')),
    CONSTRAINT ck_sanction_reason CHECK (length(trim(reason)) > 0),
    CONSTRAINT ck_sanction_window CHECK (ends_at IS NULL OR ends_at > starts_at),
    CONSTRAINT ck_sanction_revoke CHECK ((revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE INDEX idx_sanctions_player ON sanctions (player_id, created_at DESC);
CREATE INDEX idx_sanctions_live ON sanctions (type, player_id) WHERE revoked_at IS NULL;

ALTER TABLE player_reports ADD COLUMN resolution_sanction_id UUID REFERENCES sanctions (id);
