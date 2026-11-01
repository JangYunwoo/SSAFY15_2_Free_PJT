-- economy_daily_snapshots (13번 8장 · 10장 #5): 관리자 경제 지표의 하루 스냅샷.
-- 매일 05:10 KST 배치(EconomySnapshotService)가 끝난 게임 하루(05:00~다음 05:00 KST)를 계산해 그날 행 묶음을 통째로 바꾼다.
-- 관리자 화면(/api/v1/admin/economy/*)은 이 표만 읽는다 (운영 DB 원장을 화면마다 훑지 않게).
--   metric: flow_in · flow_out (dim = reason_type) · income (dim = IncomeSource) · balance · networth (dim = p10/p50/…)
--           · purchase_hours · purchase_days (dim = 목표:분위) · ledger_gap (dim = player_id) · supply 등
--   dim:    없으면 '' (PK 에 NULL 이 들어가지 않게)
CREATE TABLE economy_daily_snapshots (
    day         DATE           NOT NULL,
    metric      VARCHAR(40)    NOT NULL,
    dim         VARCHAR(80)    NOT NULL DEFAULT '',
    value       NUMERIC(24, 4) NOT NULL,
    computed_at TIMESTAMPTZ    NOT NULL DEFAULT now(),
    CONSTRAINT pk_economy_daily_snapshots PRIMARY KEY (day, metric, dim)
);

CREATE INDEX idx_economy_snapshots_metric_day ON economy_daily_snapshots (metric, day);
