-- agent_home_demolition
-- 2026-11-13: 에이전트가 2호선 선로 · 장애물 위에 지은 배치형 단독주택을 한 번에 철거 · 보상하는 일회성 작업 기록.
-- 작업(run)을 만들 때 대상 집 id 를 확정해 items 에 적는다 → 작업 중 새로 지은 집은 대상이 아니다.
-- 집마다 한 트랜잭션: 회수 · 대출 정산 · 환급 · 이 행 DONE. 중단 뒤 다시 실행하면 PENDING 만 이어서 한다.
-- 같은 집은 어느 작업에서든 DONE 한 번뿐 (uq_agent_home_demolition_done) → 중복 환급 없음.
CREATE TABLE agent_home_demolition_runs (
    id          UUID PRIMARY KEY,
    created_by  UUID REFERENCES players(id),
    reason      TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ
);
-- 열린(끝나지 않은) 작업은 하나만
CREATE UNIQUE INDEX uq_agent_home_demolition_open ON agent_home_demolition_runs ((true)) WHERE finished_at IS NULL;

CREATE TABLE agent_home_demolition_items (
    run_id            UUID NOT NULL REFERENCES agent_home_demolition_runs(id),
    property_asset_id UUID NOT NULL REFERENCES owned_assets(id),
    owner_player_id   UUID NOT NULL REFERENCES players(id),
    space_id          UUID,
    x                 DOUBLE PRECISION,
    z                 DOUBLE PRECISION,
    rot               INT,
    status            VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    paid_buy          BIGINT,  -- PROPERTY_BUY (집 산 값 · 대출로 산 부분 포함)
    paid_build        BIGINT,  -- PROPERTY_BUILD (넓히기)
    paid_exterior     BIGINT,  -- PROPERTY_MOVE (이사 · 모양 · 색칠)
    paid_decor        BIGINT,  -- SHOP_PURCHASE reason_id = 집 안 공간 (벽지 · 바닥 · 문 · 계단 · 창문)
    gross_refund      BIGINT,  -- 위 넷의 합
    debt_settled      BIGINT,  -- 환급에서 먼저 갚은 담보 대출 (LOAN_REPAY)
    debt_written_off  BIGINT,  -- 환급보다 큰 빚 (탕감 · FORECLOSED)
    cash_refund       BIGINT,  -- 지갑에 남는 돈 = gross_refund - debt_settled
    aquarium_fish     INT,     -- 수족관에 있던 물고기 수 (건드리지 않음 · 보고만)
    hold_reason       TEXT,    -- HELD: 금액 근거가 불명확해 손대지 않은 이유
    processed_at      TIMESTAMPTZ,
    PRIMARY KEY (run_id, property_asset_id),
    CONSTRAINT ck_agent_home_demolition_status CHECK (status IN ('PENDING', 'DONE', 'HELD', 'SKIPPED')),
    CONSTRAINT ck_agent_home_demolition_money CHECK (status <> 'DONE' OR (gross_refund >= 0 AND debt_settled >= 0 AND debt_written_off >= 0
        AND cash_refund = gross_refund - debt_settled AND gross_refund = paid_buy + paid_build + paid_exterior + paid_decor))
);
CREATE UNIQUE INDEX uq_agent_home_demolition_done ON agent_home_demolition_items (property_asset_id) WHERE status = 'DONE';
