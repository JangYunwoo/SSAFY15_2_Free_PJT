-- 주민 공개 일지 (설계 docs/designs/ai-npc-world.md 7장 · S6): 주민과 플레이어 사이의 "게임 안 사건"만 남긴다.
-- 같이 다녀옴(go) · 같이 놀이(play) · 부탁 들어줌(request). 서버가 정한 틀로만 쓰고(플레이어가 쓴 글은 들어가지 않음),
-- 다른 플레이어 B 가 "A 알아?" 하고 물으면 주민이 이 일만 말한다. 대화 기억(npc_memories)은 여전히 한 사람 몫이다.
-- subject = 장소 이름 · 놀이 이름 · 부탁 이름 (서버 데이터의 이름). 30일 지난 줄은 쓰기 때 지운다.
CREATE TABLE npc_journal (
    id          BIGSERIAL     PRIMARY KEY,
    npc_code    VARCHAR(32)   NOT NULL,
    player_id   UUID          NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind        VARCHAR(16)   NOT NULL,
    subject     VARCHAR(80)   NOT NULL,
    created_at  TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT ck_npc_journal_kind CHECK (kind IN ('go', 'play', 'request')),
    CONSTRAINT ck_npc_journal_npc CHECK (npc_code ~ '^[a-z0-9_-]+$')
);

CREATE INDEX ix_npc_journal_npc_at ON npc_journal (npc_code, created_at DESC);
