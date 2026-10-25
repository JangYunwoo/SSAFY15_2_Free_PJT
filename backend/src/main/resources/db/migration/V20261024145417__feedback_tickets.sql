-- 🐞 버그 · 의견 접수 + QA 보드 + QA 체크리스트 (docs/designs/admin-console.md §2, server-scale-and-admin.md F-1)

-- 스크린샷 업로드 티켓. 발급 뒤 10분 안에 티켓에 붙지 않으면 정리 배치가 파일과 행을 지운다.
CREATE TABLE feedback_screenshots (
    id           UUID PRIMARY KEY,
    player_id    UUID         NOT NULL REFERENCES players (id),
    storage_key  VARCHAR(300) NOT NULL UNIQUE,
    content_type VARCHAR(20)  NOT NULL,
    size_bytes   INT          NOT NULL,
    created_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    attached_at  TIMESTAMPTZ,
    CONSTRAINT ck_feedback_shot_type CHECK (content_type IN ('image/png', 'image/jpeg')),
    CONSTRAINT ck_feedback_shot_size CHECK (size_bytes > 0 AND size_bytes <= 2097152)
);
CREATE INDEX idx_feedback_shots_orphan ON feedback_screenshots (created_at) WHERE attached_at IS NULL;

CREATE TABLE feedback_tickets (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id          UUID          NOT NULL REFERENCES players (id),
    category           VARCHAR(16)   NOT NULL,
    title              VARCHAR(80)   NOT NULL,
    body               VARCHAR(2000) NOT NULL,
    context            JSONB         NOT NULL DEFAULT '{}'::jsonb,
    screenshot_id      UUID REFERENCES feedback_screenshots (id),
    status             VARCHAR(16)   NOT NULL DEFAULT 'NEW',
    priority           VARCHAR(2),
    assignee_player_id UUID REFERENCES players (id),
    duplicate_of       UUID REFERENCES feedback_tickets (id),
    created_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT ck_feedback_category CHECK (category IN ('BUG', 'IDEA', 'QUESTION', 'APPEAL')),
    CONSTRAINT ck_feedback_status CHECK (status IN ('NEW', 'TRIAGED', 'IN_PROGRESS', 'RESOLVED', 'WONTFIX', 'DUPLICATE')),
    CONSTRAINT ck_feedback_priority CHECK (priority IS NULL OR priority IN ('P0', 'P1', 'P2', 'P3')),
    CONSTRAINT ck_feedback_duplicate CHECK ((status = 'DUPLICATE') = (duplicate_of IS NOT NULL) AND duplicate_of <> id)
);
-- 시간당 5건 제한을 이 인덱스로 센다
CREATE INDEX idx_feedback_player_created ON feedback_tickets (player_id, created_at DESC);
CREATE INDEX idx_feedback_status ON feedback_tickets (status, created_at DESC);

-- 관리자 메모(내부)와 유저 답장(공개)
CREATE TABLE ticket_notes (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id        UUID          NOT NULL REFERENCES feedback_tickets (id),
    author_player_id UUID          NOT NULL REFERENCES players (id),
    public           BOOLEAN       NOT NULL,
    body             VARCHAR(1000) NOT NULL,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT now()
);
CREATE INDEX idx_ticket_notes_ticket ON ticket_notes (ticket_id, created_at);

-- QA 체크리스트 결과 (항목 목록은 docs/qa/checklist.json, 여기엔 배포 버전별 통과 · 실패 · 메모만)
CREATE TABLE qa_checklist_results (
    release_tag  VARCHAR(40)  NOT NULL,
    item_id      VARCHAR(80)  NOT NULL,
    status       VARCHAR(8)   NOT NULL,
    memo         VARCHAR(500),
    ticket_id    UUID REFERENCES feedback_tickets (id),
    updated_by   UUID         NOT NULL REFERENCES players (id),
    updated_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (release_tag, item_id),
    CONSTRAINT ck_qa_status CHECK (status IN ('PASS', 'FAIL', 'SKIP'))
);

-- 문의 답장 메일
ALTER TABLE player_mail DROP CONSTRAINT ck_mail_kind;
ALTER TABLE player_mail ADD CONSTRAINT ck_mail_kind CHECK (kind IN ('FRIEND_REQUEST', 'FRIEND_ACCEPTED', 'MARKET_SOLD',
    'VEHICLE_SOLD', 'LOTTERY_RESULT', 'LOAN_FORECLOSED', 'PROPERTY_INCOME_FULL', 'DESIGN_REVIEWED', 'ADMIN_NOTICE',
    'TICKET_REPLY'));
