-- account_types_agent_admin_dialogue
-- 터미널 2 (2026-11-07, 문종빈/1107/개선/2_관리자_생성기_대화):
--  1) 계정 유형을 서버가 명시적으로 저장한다 (REAL_USER · AI_AGENT · GUEST_BOT · ADMIN · TEST_ACCOUNT).
--     관리자 화면은 닉네임 모양으로 추정하지 않고 이 값만 쓴다. 기존 계정은 지금 있는 표시(에이전트 카드 · 관리자 역할 ·
--     성능 도구가 예약한 로그인 ID)로 한 번만 채우고, 새 계정은 아래 트리거가 만들 때 정한다.
--  2) 관리자 출퇴근 고정(mode=fixed): 매일 같은 시각에 모두 출근 · 퇴근. 자동 교대 · 개인 행동 프로필보다 우선하고 DB 에 남는다.
--     settings_version 은 설정을 바꿀 때마다 오르고, 실행기가 그 버전을 읽었는지(agent_duty_acks)로 "실제로 전달됐는지"를 보여 준다.
--  3) 대화 상태: 답하지 못한 질문은 원문 대신 의도 코드만, 말로 한 약속(활동 · 시각 · 사회 계획 id)을 상대별로 기억한다.

-- ---------- 1. 계정 유형 ----------
ALTER TABLE accounts ADD COLUMN account_type VARCHAR(20) NOT NULL DEFAULT 'REAL_USER';
ALTER TABLE accounts ADD CONSTRAINT ck_account_type
    CHECK (account_type IN ('REAL_USER', 'AI_AGENT', 'GUEST_BOT', 'ADMIN', 'TEST_ACCOUNT'));

UPDATE accounts a SET account_type = 'ADMIN' WHERE a.role = 'ADMIN';
UPDATE accounts a SET account_type = 'TEST_ACCOUNT'
 WHERE EXISTS (SELECT 1 FROM auth_identities ai WHERE ai.account_id = a.id AND ai.provider = 'LOCAL'
                 AND (ai.provider_subject ~* '^ec2[a-z]?[rgsmb][0-9]+$' OR ai.provider_subject ~* '^syn[0-9a-z]+[ab]$'));
UPDATE accounts a SET account_type = 'GUEST_BOT'
 WHERE EXISTS (SELECT 1 FROM auth_identities ai WHERE ai.account_id = a.id AND ai.provider = 'LOCAL'
                 AND ai.provider_subject ~* '^bot([rgsmb]?[0-9]+)?$')
    OR EXISTS (SELECT 1 FROM players p WHERE p.account_id = a.id AND p.nickname ~* '^bot([rgsmb]?[0-9]+)?$');
UPDATE accounts a SET account_type = 'AI_AGENT'
 WHERE EXISTS (SELECT 1 FROM auth_identities ai WHERE ai.account_id = a.id AND ai.provider = 'LOCAL'
                 AND (ai.provider_subject IN ('daesan01', 'wakachika', 'wakanda4ever')
                      OR EXISTS (SELECT 1 FROM agent_cards c WHERE c.login_id = ai.provider_subject)));

CREATE INDEX ix_accounts_type_status ON accounts (account_type, status);

-- 새 로그인 ID: 에이전트 카드 → AI_AGENT, 성능 도구 예약 ID → GUEST_BOT · TEST_ACCOUNT. 관리자 역할은 아래 accounts 트리거.
CREATE FUNCTION account_type_from_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.provider = 'LOCAL' THEN
        IF EXISTS (SELECT 1 FROM agent_cards c WHERE c.login_id = NEW.provider_subject) THEN
            UPDATE accounts SET account_type = 'AI_AGENT' WHERE id = NEW.account_id;
        ELSIF NEW.provider_subject ~* '^bot([rgsmb]?[0-9]+)?$' THEN
            UPDATE accounts SET account_type = 'GUEST_BOT' WHERE id = NEW.account_id AND account_type = 'REAL_USER';
        ELSIF NEW.provider_subject ~* '^ec2[a-z]?[rgsmb][0-9]+$' OR NEW.provider_subject ~* '^syn[0-9a-z]+[ab]$' THEN
            UPDATE accounts SET account_type = 'TEST_ACCOUNT' WHERE id = NEW.account_id AND account_type = 'REAL_USER';
        END IF;
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER trg_account_type_from_identity AFTER INSERT ON auth_identities
    FOR EACH ROW EXECUTE FUNCTION account_type_from_identity();

-- 카드를 나중에 만든 경우(이미 가입한 로그인 ID)도 에이전트로
CREATE FUNCTION account_type_from_agent_card() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE accounts a SET account_type = 'AI_AGENT'
      FROM auth_identities ai
     WHERE ai.account_id = a.id AND ai.provider = 'LOCAL' AND ai.provider_subject = NEW.login_id;
    RETURN NEW;
END
$$;
CREATE TRIGGER trg_account_type_from_agent_card AFTER INSERT ON agent_cards
    FOR EACH ROW EXECUTE FUNCTION account_type_from_agent_card();

-- 관리자 역할을 주거나 빼면 유형도 따라간다 (에이전트 · 시험 계정은 그대로)
CREATE FUNCTION account_type_from_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.role = 'ADMIN' AND NEW.account_type = 'REAL_USER' THEN
        NEW.account_type := 'ADMIN';
    ELSIF NEW.role = 'USER' AND NEW.account_type = 'ADMIN' THEN
        NEW.account_type := 'REAL_USER';
    END IF;
    RETURN NEW;
END
$$;
CREATE TRIGGER trg_account_type_from_role BEFORE INSERT OR UPDATE OF role ON accounts
    FOR EACH ROW EXECUTE FUNCTION account_type_from_role();

-- ---------- 2. 관리자 출퇴근 고정 ----------
ALTER TABLE agent_workforce DROP CONSTRAINT agent_workforce_mode_check;
ALTER TABLE agent_workforce ADD CONSTRAINT agent_workforce_mode_check CHECK (mode IN ('auto', 'all_in', 'all_out', 'fixed'));
ALTER TABLE agent_workforce ADD COLUMN fixed_on_minute INTEGER NOT NULL DEFAULT 540 CHECK (fixed_on_minute BETWEEN 0 AND 1439);
ALTER TABLE agent_workforce ADD COLUMN fixed_off_minute INTEGER NOT NULL DEFAULT 1320 CHECK (fixed_off_minute BETWEEN 0 AND 1439);
ALTER TABLE agent_workforce ADD COLUMN settings_version BIGINT NOT NULL DEFAULT 1;

-- 실행기가 마지막으로 읽은 출퇴근 설정 버전 (값이 바뀔 때만 쓴다)
CREATE TABLE agent_duty_acks (
    player_id  UUID        PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    version    BIGINT      NOT NULL,
    on_duty    BOOLEAN     NOT NULL,
    seen_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- 3. 대화 상태: 원문 대신 의도 · 약속 ----------
UPDATE agent_conversation_state SET unanswered_question = NULL;
ALTER TABLE agent_conversation_state ADD COLUMN unanswered_intent VARCHAR(40);
ALTER TABLE agent_conversation_state ADD COLUMN promise_activity VARCHAR(40);
ALTER TABLE agent_conversation_state ADD COLUMN promise_at TIMESTAMPTZ;
ALTER TABLE agent_conversation_state ADD COLUMN promise_plan_id UUID;
ALTER TABLE agent_conversation_state ADD COLUMN promise_status VARCHAR(20);
ALTER TABLE agent_conversation_state ADD CONSTRAINT ck_agent_conv_promise_status
    CHECK (promise_status IS NULL OR promise_status IN ('proposed', 'accepted', 'declined', 'done', 'missed'));
