-- home_placement_bans
-- 배치형 단독주택 괴롭힘 배치 대응 (2026-10-26): 운영자가 집을 철거(home_placements 행 삭제 → 주인은 집을 그대로 갖고 다시 놓을 수 있음)하면서
-- 정해 둔 시각까지 그 주민이 집을 새로 놓거나 옮기지 못하게 한다. 색만 바꾸기 · 들어가기 · 팔기는 막지 않는다.
-- 누가 · 왜 철거했는지는 admin_actions(HOME_SITE_REMOVE) 에 남는다.
CREATE TABLE home_placement_bans (
    player_id  UUID         PRIMARY KEY REFERENCES players (id),
    until      TIMESTAMPTZ  NOT NULL,
    reason     VARCHAR(500) NOT NULL,
    banned_by  UUID         NOT NULL REFERENCES players (id),
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT ck_home_ban_reason CHECK (length(trim(reason)) > 0)
);
