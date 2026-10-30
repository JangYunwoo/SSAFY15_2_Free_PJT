-- driving_license_tests
-- 운전면허 장내기능시험 한 판 (서버가 연 판 · 시작 시각). 완주 신고는 이 판 번호 · 최소 시간 · 시험장 위치 · 운전 중인지를 서버가 확인한 뒤 면허를 준다.
CREATE TABLE driving_license_tests (
    id UUID PRIMARY KEY,
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    status VARCHAR(12) NOT NULL DEFAULT 'OPEN',
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    reject_reason VARCHAR(30),
    CONSTRAINT ck_driving_license_test_status CHECK (status IN ('OPEN', 'PASSED', 'ABANDONED', 'REJECTED'))
);

CREATE INDEX idx_driving_license_tests_open ON driving_license_tests(player_id) WHERE status = 'OPEN';
