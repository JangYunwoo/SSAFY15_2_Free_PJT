-- 📢 게임 공지 (로또 추첨 · 상점 새 물건). 플레이 화면에 띄우고 폰 '공지' 앱에 기록으로 남는다.
--  섬에 있으면 바로 받고, 없던 동안 온 공지는 다음에 들어올 때 한꺼번에 뜬다 (회원만: 어디까지 봤는지 커서로 기억).

CREATE TABLE game_notices (
    id         BIGSERIAL    PRIMARY KEY,
    kind       VARCHAR(20)  NOT NULL,
    title      VARCHAR(60)  NOT NULL,
    body       VARCHAR(500) NOT NULL DEFAULT '',
    data       JSONB        NOT NULL DEFAULT '{}'::jsonb,
    -- 같은 소식 두 번 없게 (예: lotto:12). 서버가 여럿이어도 한 번만 들어간다
    dedupe_key VARCHAR(80)  UNIQUE,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_game_notice_kind CHECK (kind IN ('LOTTO', 'NEW_ITEM')),
    CONSTRAINT ck_game_notice_title CHECK (length(trim(title)) > 0)
);
CREATE INDEX idx_game_notices_recent ON game_notices (created_at DESC);

-- 회원이 플레이 화면에서 [확인] 한 마지막 공지 id. 행이 없으면 가입한 뒤에 온 공지부터 밀린 공지로 친다
CREATE TABLE player_notice_cursors (
    player_id  UUID        PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    seen_id    BIGINT      NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 상점에 이미 있던 물건 (items.json 물건 · 성능 차 모델). 서버가 켜질 때 여기 없는 물건이 '새 물건' 공지가 된다.
-- 처음 켤 때(종류마다 비어 있을 때)는 지금 있는 물건을 조용히 채우기만 한다
CREATE TABLE shop_items_seen (
    source  VARCHAR(20) NOT NULL,
    code    VARCHAR(80) NOT NULL,
    seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (source, code)
);
