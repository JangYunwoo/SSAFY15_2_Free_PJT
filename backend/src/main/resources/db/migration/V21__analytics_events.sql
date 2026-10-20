-- ============================================================================
--  V21 베타 사용자 행동·오류 분석 이벤트
--
--  AI 차량 생성 -> 저장 -> 월드 운전까지의 성공률·실패 원인·이탈 지점을 잰다.
--  운영 테이블(generation_jobs 등)을 직접 집계하지 않고 별도 이벤트 테이블을 두는 이유:
--   - 작업 행은 재시도 때 상태가 덮어써져 "몇 번 실패했다가 성공했나"가 남지 않는다.
--   - 운전 시작처럼 운영 테이블에 흔적이 없는 단계가 있다.
--
--  개인정보 원칙
--   - 사용자는 player id 가 아니라 서버 비밀값으로 만든 HMAC(actor_hash)으로만 남긴다.
--   - 원본 이미지·파일 키·signed URL·이메일·토큰·자유 문장 오류 메시지는 저장하지 않는다.
--     오류는 정해진 문자 집합의 코드(failure_code)만 남긴다.
--
--  중복 방지
--   - dedup_key 는 서버가 이벤트 의미로 만든 키다 (예: vehicle_saved:{jobId}).
--     같은 사건이 재시도·재전송으로 여러 번 들어와도 한 줄만 남는다 (ON CONFLICT DO NOTHING).
--   - client_event_id 는 클라이언트가 보낸 이벤트 id 다. 같은 요청 재전송을 한 번 더 막는다.
--
--  job_id 에 FK 를 걸지 않는다. 분석 기록은 운영 데이터 정리와 생명주기가 다르고,
--  기록 실패가 운영 트랜잭션을 막으면 안 된다.
-- ============================================================================

BEGIN;

CREATE TABLE analytics_events (
    event_id          UUID PRIMARY KEY,
    event_name        VARCHAR(40)  NOT NULL,
    source            VARCHAR(10)  NOT NULL,
    stage             VARCHAR(20)  NOT NULL,
    actor_hash        CHAR(64)     NOT NULL,
    job_id            UUID,
    duration_ms       BIGINT,
    failure_code      VARCHAR(60),
    dedup_key         VARCHAR(200) NOT NULL,
    client_event_id   UUID,
    occurred_at       TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_analytics_event_dedup UNIQUE (dedup_key),
    CONSTRAINT uq_analytics_event_client_event UNIQUE (client_event_id),
    CONSTRAINT ck_analytics_event_name CHECK (event_name IN (
        'generation_started', 'generation_succeeded', 'generation_failed',
        'vehicle_save_started', 'vehicle_saved', 'vehicle_save_failed',
        'vehicle_drive_started')),
    CONSTRAINT ck_analytics_event_source CHECK (source IN ('SERVER', 'CLIENT')),
    CONSTRAINT ck_analytics_event_stage CHECK (stage IN ('GENERATION', 'SAVE', 'DRIVE')),
    CONSTRAINT ck_analytics_event_actor_hash CHECK (actor_hash ~ '^[0-9a-f]{64}$'),
    CONSTRAINT ck_analytics_event_duration CHECK (duration_ms IS NULL OR duration_ms >= 0),
    CONSTRAINT ck_analytics_event_failure_code CHECK (
        failure_code IS NULL OR failure_code ~ '^[A-Z0-9_]{1,60}$'),
    -- 실패 이벤트만 실패 코드를 갖는다
    CONSTRAINT ck_analytics_event_failure_pair CHECK (
        (event_name IN ('generation_failed', 'vehicle_save_failed')) = (failure_code IS NOT NULL))
);

COMMENT ON TABLE analytics_events IS '베타 분석 이벤트. 생성 -> 저장 -> 운전 퍼널과 실패 코드 집계용.';
COMMENT ON COLUMN analytics_events.source IS 'SERVER = 백엔드가 기록(신뢰), CLIENT = 프론트가 보냄(조작 가능)';
COMMENT ON COLUMN analytics_events.actor_hash IS 'HMAC-SHA256(서버 비밀, player id). 원래 id 로 되돌릴 수 없다.';
COMMENT ON COLUMN analytics_events.duration_ms IS '서버가 잰 처리 시간. 클라이언트가 보낸 값은 쓰지 않는다.';
COMMENT ON COLUMN analytics_events.failure_code IS '오류 코드만. 자유 문장 메시지는 개인정보가 섞일 수 있어 남기지 않는다.';

CREATE INDEX ix_analytics_events_name_time ON analytics_events (event_name, occurred_at);
CREATE INDEX ix_analytics_events_job ON analytics_events (job_id) WHERE job_id IS NOT NULL;

COMMIT;
