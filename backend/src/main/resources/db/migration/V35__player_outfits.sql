-- 👕 옷장 코디: 회원이 지금 입은 옷 조합을 이름 붙여 저장해 두고 한 번에 입는다 (회원마다 10개까지)
-- outfit = { top, hat, faceAcc, backAcc, shoe, pants } — 아이템 id 와 신발 · 바지 색
CREATE TABLE player_outfits (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id  UUID        NOT NULL REFERENCES players (id) ON DELETE CASCADE,
    name       VARCHAR(20) NOT NULL,
    outfit     JSONB       NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_outfit_name CHECK (char_length(btrim(name)) BETWEEN 1 AND 20)
);
CREATE INDEX idx_outfit_player ON player_outfits (player_id, created_at);
