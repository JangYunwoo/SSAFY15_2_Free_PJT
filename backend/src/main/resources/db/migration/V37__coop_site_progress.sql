-- 🏗️ 협동 건설 퀘스트: 공사 현장 완공도 (서버 전체가 함께 쌓음, 시즌 초기화 없음)
-- docs/designs/coop-build-quest.md "정산 트랜잭션"
--  site_progress      현장마다 한 줄. 판이 끝나면 그 판의 조립 수만큼 progress 가 오른다 (max_progress 에서 멈춤)
--  site_contributions 판 하나당 한 줄. 같은 판을 두 번 정산해도 한 번만 반영되게 막는 열쇠
-- stage: 0 빈 터 · 1 골조 · 2 완공 (구간은 서버 코드가 progress 로 계산해서 같이 저장)
CREATE TABLE site_progress (
    site_id      VARCHAR(40) PRIMARY KEY,
    progress     INT         NOT NULL DEFAULT 0,
    max_progress INT         NOT NULL,
    stage        SMALLINT    NOT NULL DEFAULT 0,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_site_progress_range CHECK (progress BETWEEN 0 AND max_progress),
    CONSTRAINT ck_site_stage CHECK (stage BETWEEN 0 AND 2)
);

CREATE TABLE site_contributions (
    session_id UUID        PRIMARY KEY,
    site_id    VARCHAR(40) NOT NULL REFERENCES site_progress (site_id),
    delta      INT         NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_site_contribution_delta CHECK (delta > 0)
);
CREATE INDEX idx_site_contribution_site ON site_contributions (site_id, created_at);

-- 첫 현장: 광화문 옆 공사 현장 (app.coop.sites 의 id 와 같아야 함 · 서버 시작 때 확인)
INSERT INTO site_progress (site_id, max_progress) VALUES ('gwanghwa-site', 300);
