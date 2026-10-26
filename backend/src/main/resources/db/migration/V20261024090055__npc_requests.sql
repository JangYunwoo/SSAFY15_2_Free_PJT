-- npc_requests
-- ============================================================================
--  주민 부탁 · 단짝 선물 (docs/designs/npc-life-companion.md 14-2 · 11단계)
--
--   - npc_requests : 회원 한 명이 주민 하나에게서 섬 날짜 하루에 받은 부탁 = 한 줄 (섬 하루 한 번)
--       request_id : npc/requests.json 의 부탁 id ({주민}.{id}, 예: rangi.tell_mongsil)
--       kind       : tell(찾아가 전하기) · deliver(가져다주기) · go(같이 가기) · play(같이 놀기)
--       goal       : kind 마다 할 것 — tell 주민 code · deliver 작물 아이템 code · go 명소 id · play 놀이 id
--       state      : open(받음) → ready(했음, 주민에게 돌아가 알리면 끝) → done(벨 받음)
--                    deliver 는 ready 없이 주민에게 건넬 때 바로 done (그때 가방에서 뺌)
--       bells      : done 때 받은 벨 (서버가 데이터로 정함, 실제 하루 상한 안) — 상한 계산에도 씀
--     벨은 coin_transactions QUEST_REWARD (reason_id = 이 줄의 id). 같은 줄은 한 번만 done 이 된다 (멱등)
--   - npc_gifts    : 단짝(close)이 되면 주민 선물 한 번 (기존 꾸미기 가구, customization_stock +1)
-- ============================================================================

CREATE TABLE npc_requests (
    id          UUID          NOT NULL DEFAULT gen_random_uuid() UNIQUE,
    player_id   UUID          NOT NULL REFERENCES players (id),
    npc_code    VARCHAR(32)   NOT NULL,
    island_day  BIGINT        NOT NULL,
    request_id  VARCHAR(64)   NOT NULL,
    kind        VARCHAR(16)   NOT NULL CHECK (kind IN ('tell', 'deliver', 'go', 'play')),
    goal        VARCHAR(64)   NOT NULL,
    state       VARCHAR(16)   NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'ready', 'done')),
    bells       INTEGER       NOT NULL DEFAULT 0 CHECK (bells >= 0),
    asked_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    done_at     TIMESTAMPTZ,
    PRIMARY KEY (player_id, npc_code, island_day)
);

-- 찾아가 전하기 · 같이 가기를 했는지 볼 때 (회원의 열린 부탁만)
CREATE INDEX ix_npc_requests_open ON npc_requests (player_id, kind, goal) WHERE state = 'open';

CREATE TABLE npc_gifts (
    player_id   UUID          NOT NULL REFERENCES players (id),
    npc_code    VARCHAR(32)   NOT NULL,
    item_code   VARCHAR(64)   NOT NULL,
    given_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, npc_code)
);
