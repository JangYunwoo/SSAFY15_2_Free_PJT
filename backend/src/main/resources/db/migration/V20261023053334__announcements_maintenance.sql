-- 📢 공지 · 🛠️ 점검 모드 (docs/designs/admin-console.md §4.5)

-- TOAST: 지금 접속한 모두에게 한 번. BANNER: starts_at ~ ends_at 동안 화면 위 띠 (동시에 하나만)
CREATE TABLE announcements (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    kind         VARCHAR(10)  NOT NULL,
    title        VARCHAR(40)  NOT NULL,
    body         VARCHAR(200) NOT NULL DEFAULT '',
    starts_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    ends_at      TIMESTAMPTZ,
    announced_at TIMESTAMPTZ,
    cancelled_at TIMESTAMPTZ,
    created_by   UUID         NOT NULL REFERENCES players (id),
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_announcement_kind CHECK (kind IN ('TOAST', 'BANNER')),
    CONSTRAINT ck_announcement_title CHECK (length(trim(title)) > 0),
    CONSTRAINT ck_announcement_window CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE INDEX idx_announcements_recent ON announcements (created_at DESC);

-- 점검: 예약 → 시작 30 · 10 · 1분 전 자동 알림 → 시작 시각에 ON → 관리자가 "점검 끝" 을 눌러야 OFF.
-- 예상 종료(ends_at)가 지나도 저절로 풀지 않는다 (작업이 덜 끝났는데 사람이 들어오면 안 됨).
CREATE TABLE maintenance_windows (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    starts_at    TIMESTAMPTZ  NOT NULL,
    ends_at      TIMESTAMPTZ  NOT NULL,
    message      VARCHAR(200) NOT NULL,
    warned_until INT,
    began_at     TIMESTAMPTZ,
    ended_at     TIMESTAMPTZ,
    created_by   UUID         NOT NULL REFERENCES players (id),
    ended_by     UUID REFERENCES players (id),
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_maintenance_window CHECK (ends_at > starts_at),
    CONSTRAINT ck_maintenance_message CHECK (length(trim(message)) > 0)
);
-- 끝나지 않은 점검은 하나만
CREATE UNIQUE INDEX uq_maintenance_open ON maintenance_windows ((true)) WHERE ended_at IS NULL;
