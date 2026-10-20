-- ============================================================================
--  V23 AI Worker 생존 신호 (베타 운영)
--
--  "worker 가 살아 있나"를 작업 행의 임대 정보만으로는 알 수 없다. 작업이 없으면 임대도 없어서
--  대기 중인 worker 와 죽은 worker 가 똑같이 보인다. 그래서 worker 가 내부 API 를 부를 때마다
--  (claim·heartbeat·complete·fail) 마지막 활동 시각을 여기에 남긴다.
--  claim 은 작업이 없어도 주기적으로 오므로 대기 중인 worker 도 살아 있음이 드러난다.
--
--  비밀은 저장하지 않는다. worker 는 workerId 로만 식별하고 secret·임대 토큰은 이 표에 없다.
--  운영 데이터가 아니라 관측 데이터다. 행이 지워져도 작업 처리에는 영향이 없다.
-- ============================================================================

BEGIN;

CREATE TABLE worker_heartbeats (
    worker_id       VARCHAR(80)  PRIMARY KEY,
    first_seen_at   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    last_seen_at    TIMESTAMPTZ  NOT NULL,
    last_action     VARCHAR(20)  NOT NULL,
    current_job_id  UUID,
    CONSTRAINT ck_worker_heartbeat_action CHECK (
        last_action IN ('CLAIM', 'IDLE', 'HEARTBEAT', 'COMPLETE', 'FAIL'))
);

COMMENT ON TABLE worker_heartbeats IS 'AI Worker 마지막 활동 시각. 생존 판정(health aiWorker)용 관측 데이터.';
COMMENT ON COLUMN worker_heartbeats.last_action IS 'CLAIM=작업을 집음, IDLE=집을 작업이 없었음, HEARTBEAT/COMPLETE/FAIL=작업 보고';
COMMENT ON COLUMN worker_heartbeats.current_job_id IS '마지막으로 다룬 작업. IDLE 이면 NULL.';

COMMIT;
