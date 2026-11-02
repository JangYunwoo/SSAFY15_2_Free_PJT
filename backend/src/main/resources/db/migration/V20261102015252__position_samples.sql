-- position_samples
-- 관리자 섬 지도(히트맵): 섬 바깥(world)에 있는 접속자 좌표를 몇 초마다 표본으로 남긴다.
-- 누구인지는 남기지 않는다 (좌표 · 시각만). 30일 지나면 PositionSampler 가 매일 지운다.
CREATE TABLE position_samples (
    id  BIGSERIAL PRIMARY KEY,
    at  TIMESTAMPTZ NOT NULL,
    x   REAL        NOT NULL,
    z   REAL        NOT NULL
);
CREATE INDEX idx_position_samples_at ON position_samples (at);

COMMENT ON TABLE position_samples IS '관리자 섬 지도용 위치 표본 (익명, 30일 보관)';
