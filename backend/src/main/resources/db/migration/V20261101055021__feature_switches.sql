-- feature_switches (9번 2-d, 기본안 D8)
-- 행이 없으면 코드(admin/ops/FeatureSwitch)의 기본값. expires_at 이 지나면 기본값으로 돌아간다.
-- 바꾼 기록은 admin_actions (FEATURE_SWITCH_SET · FEATURE_SWITCH_RESET, before/after) 에 남는다.
CREATE TABLE feature_switches (
    code        VARCHAR(40) PRIMARY KEY,
    enabled     BOOLEAN      NOT NULL,
    expires_at  TIMESTAMPTZ,
    message     VARCHAR(200),
    reason      VARCHAR(500) NOT NULL,
    updated_by  UUID REFERENCES players (id),
    updated_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    version     INT          NOT NULL DEFAULT 0
);
