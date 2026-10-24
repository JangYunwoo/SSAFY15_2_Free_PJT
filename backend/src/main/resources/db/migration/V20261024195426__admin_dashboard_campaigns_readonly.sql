-- admin_dashboard_campaigns_readonly
-- 서버 다듬기 S11 (docs/designs/server-scale-and-admin.md F-4 · F-5 · F-6 · F-7, docs/designs/admin-console.md §1 · §3)
--   1) daily_metrics      : 하루 숫자 (매일 00:05 KST 배치 · 지난 날 채우기, 다시 돌려도 같은 값)
--   2) reward_campaigns · campaign_recipients : 보상 캠페인 (명단은 실행 순간 고정, 멱등 키 campaign:{id}:{playerId})
--   3) drawn_vehicles 관리자 숨김 (콘텐츠 신고 탭)
--   4) admin_ro 스키마 : 개인정보를 뺀 읽기 전용 뷰 + DB 역할 admin_readonly (읽기 전용 SQL 창)

-- ---------------------------------------------------------------------------
-- 1) 하루 숫자. day = 한국 날짜. 화면은 이 표 + "오늘"(원본에서 바로 계산)만 읽는다
-- ---------------------------------------------------------------------------
CREATE TABLE daily_metrics (
    day                DATE PRIMARY KEY,
    dau_members        INT          NOT NULL DEFAULT 0,
    dau_guests         INT          NOT NULL DEFAULT 0,
    new_signups        INT          NOT NULL DEFAULT 0,
    peak_ccu           INT          NOT NULL DEFAULT 0,
    peak_at            TIMESTAMPTZ,
    sessions           INT          NOT NULL DEFAULT 0,
    avg_session_sec    INT          NOT NULL DEFAULT 0,
    median_session_sec INT          NOT NULL DEFAULT 0,
    -- {"WORLD": {"visitors": 3, "minutes": 120}, "MINI:fish": {...}} 체류 분 상위 40
    by_place           JSONB        NOT NULL DEFAULT '{}'::jsonb,
    -- {"fish": {"runs": 10, "players": 4, "coins": 300}} (minigame_runs, 낸 판만)
    by_minigame        JSONB        NOT NULL DEFAULT '{}'::jsonb,
    -- 그날 가입한 사람 중 다음 날 · 7일 뒤에 들어온 비율 (아직 그날이 안 왔으면 NULL)
    d1_retention       NUMERIC(5, 4),
    d7_retention       NUMERIC(5, 4),
    computed_at        TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------------
-- 2) 보상 캠페인. 대상은 ALL_MEMBERS · ACTIVE_SINCE 만 (PLAYER_LIST 는 단건 한도 우회 통로라 뺌)
-- ---------------------------------------------------------------------------
CREATE TABLE reward_campaigns (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title         VARCHAR(40)  NOT NULL,
    mail_body     VARCHAR(200) NOT NULL DEFAULT '',
    amount        BIGINT       NOT NULL,
    target        VARCHAR(20)  NOT NULL,
    -- ACTIVE_SINCE: {"days": 7}
    target_spec   JSONB        NOT NULL DEFAULT '{}'::jsonb,
    reason        VARCHAR(500) NOT NULL,
    status        VARCHAR(12)  NOT NULL DEFAULT 'DRAFT',
    created_by    UUID         NOT NULL REFERENCES players (id),
    run_by        UUID REFERENCES players (id),
    frozen_at     TIMESTAMPTZ,
    recipients    INT          NOT NULL DEFAULT 0,
    paid          INT          NOT NULL DEFAULT 0,
    skipped       INT          NOT NULL DEFAULT 0,
    paid_total    BIGINT       NOT NULL DEFAULT 0,
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    finished_at   TIMESTAMPTZ,
    CONSTRAINT ck_campaign_amount CHECK (amount > 0),
    CONSTRAINT ck_campaign_target CHECK (target IN ('ALL_MEMBERS', 'ACTIVE_SINCE')),
    CONSTRAINT ck_campaign_status CHECK (status IN ('DRAFT', 'RUNNING', 'DONE', 'CANCELLED')),
    CONSTRAINT ck_campaign_title CHECK (length(trim(title)) > 0),
    CONSTRAINT ck_campaign_reason CHECK (length(trim(reason)) > 0)
);
CREATE INDEX idx_reward_campaigns_created ON reward_campaigns (created_at DESC);

-- 실행 순간 고정한 명단. 지급 배치 · 재시작 후 이어하기는 이 명단만 돈다
CREATE TABLE campaign_recipients (
    campaign_id    UUID        NOT NULL REFERENCES reward_campaigns (id),
    player_id      UUID        NOT NULL REFERENCES players (id),
    status         VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    skip_reason    VARCHAR(20),
    transaction_id UUID,
    paid_at        TIMESTAMPTZ,
    PRIMARY KEY (campaign_id, player_id),
    CONSTRAINT ck_campaign_recipient_status CHECK (status IN ('PENDING', 'PAID', 'SKIPPED'))
);
CREATE INDEX idx_campaign_recipients_pending ON campaign_recipients (campaign_id) WHERE status = 'PENDING';

-- ---------------------------------------------------------------------------
-- 3) 그린 차 관리자 숨김: 다른 주민 화면에 안 보임 (주인은 그대로 갖고 있음, 되돌릴 수 있음)
-- ---------------------------------------------------------------------------
ALTER TABLE drawn_vehicles ADD COLUMN hidden_at TIMESTAMPTZ;
ALTER TABLE drawn_vehicles ADD COLUMN hidden_by UUID REFERENCES players (id);
ALTER TABLE drawn_vehicles ADD COLUMN hidden_reason VARCHAR(500);

-- ---------------------------------------------------------------------------
-- 4) 읽기 전용 SQL 창 (F-4). admin_ro 스키마의 뷰만 보인다. 뷰에는 개인정보 칼럼이 없다:
--    로그인 아이디(provider_subject) · 비밀번호 해시 · 손님 키 · 관리자 IP · 응답 본문 · 피드백 자동 첨부
-- ---------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS admin_ro;

CREATE VIEW admin_ro.accounts AS SELECT id, role, status, created_at, updated_at FROM public.accounts;
CREATE VIEW admin_ro.auth_identities AS SELECT account_id, provider, last_login_at, created_at FROM public.auth_identities;
CREATE VIEW admin_ro.players AS
    SELECT id, account_id, nickname, coin_balance, beta_tester, created_at, updated_at FROM public.players;
CREATE VIEW admin_ro.coin_transactions AS SELECT * FROM public.coin_transactions;
CREATE VIEW admin_ro.business_operations AS
    SELECT id, actor_player_id, operation_type, status, created_at FROM public.business_operations;
CREATE VIEW admin_ro.play_sessions AS
    SELECT id, player_id, (guest_key IS NOT NULL) AS guest, started_at, last_seen_at, ended_at, end_reason FROM public.play_sessions;
CREATE VIEW admin_ro.place_visits AS SELECT * FROM public.place_visits;
CREATE VIEW admin_ro.presence_snapshots AS SELECT * FROM public.presence_snapshots;
CREATE VIEW admin_ro.daily_metrics AS SELECT * FROM public.daily_metrics;
CREATE VIEW admin_ro.minigame_runs AS SELECT * FROM public.minigame_runs;
CREATE VIEW admin_ro.player_reports AS SELECT * FROM public.player_reports;
CREATE VIEW admin_ro.sanctions AS SELECT * FROM public.sanctions;
CREATE VIEW admin_ro.feedback_tickets AS
    SELECT id, player_id, category, title, body, status, priority, assignee_player_id, duplicate_of, created_at, updated_at
      FROM public.feedback_tickets;
CREATE VIEW admin_ro.admin_actions AS
    SELECT id, admin_player_id, action, target_type, target_id, reason, payload, business_operation_id, created_at
      FROM public.admin_actions;
CREATE VIEW admin_ro.generation_jobs AS
    SELECT id, requester_player_id, job_type, status, progress_percent, error_code, error_message, attempt_count,
           user_retry_count, created_at, started_at, finished_at FROM public.generation_jobs;
CREATE VIEW admin_ro.npc_reports AS SELECT * FROM public.npc_reports;
CREATE VIEW admin_ro.content_reports AS SELECT * FROM public.content_reports;
CREATE VIEW admin_ro.drawn_vehicles AS
    SELECT id, owner_player_id, name, model_code, revision, created_at, updated_at, deleted_at, hidden_at, hidden_by
      FROM public.drawn_vehicles;
CREATE VIEW admin_ro.reward_campaigns AS SELECT * FROM public.reward_campaigns;
CREATE VIEW admin_ro.campaign_recipients AS SELECT * FROM public.campaign_recipients;

-- DB 역할. 역할은 클러스터 전체 것이라 이미 있으면 그대로 쓴다.
-- 마이그레이션 계정에 CREATEROLE 권한이 없으면 건너뛴다 (기동은 막지 않음 — 사람이 docs 의 명령으로 만든다).
-- 비밀번호는 여기서 정하지 않는다: 운영은 사람이 ALTER ROLE admin_readonly PASSWORD '…' 로 정하고
-- 같은 값을 백엔드 환경 변수 ADMIN_READONLY_DB_PASSWORD 에 넣는다. 비어 있으면 SQL 창은 꺼진 채다.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_readonly') THEN
        CREATE ROLE admin_readonly LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION CONNECTION LIMIT 3;
    END IF;
EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'admin_readonly 역할을 만들 권한이 없어 건너뜀 (docs/designs/server-scale-and-admin.md S11 결과의 명령을 사람이 실행)';
END
$$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'admin_readonly') THEN
        EXECUTE 'GRANT USAGE ON SCHEMA admin_ro TO admin_readonly';
        EXECUTE 'GRANT SELECT ON ALL TABLES IN SCHEMA admin_ro TO admin_readonly';
        EXECUTE format('GRANT CONNECT ON DATABASE %I TO admin_readonly', current_database());
        -- 다른 스키마의 표는 권한이 없어 읽을 수 없다. 기본 검색 경로 · 읽기 전용 · 5초 제한도 역할에 박아 둔다
        EXECUTE 'REVOKE CREATE ON SCHEMA public FROM admin_readonly';
        EXECUTE 'ALTER ROLE admin_readonly SET search_path = admin_ro';
        EXECUTE 'ALTER ROLE admin_readonly SET default_transaction_read_only = on';
        EXECUTE 'ALTER ROLE admin_readonly SET statement_timeout = ''5s''';
    END IF;
EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'admin_readonly 권한 주기를 건너뜀 (사람이 실행)';
END
$$;
