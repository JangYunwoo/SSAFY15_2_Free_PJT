-- 메인 스토리 프롬프트가 주민별로 최근 꺼낸 프로필 칸.
-- 같은 주민이 같은 칸을 3일 안에 되풀이하지 않도록 원문 대신 칸 이름과 마지막 회수 시각만 보관한다.
CREATE TABLE npc_story_profile_recalls (
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    npc_code VARCHAR(40) NOT NULL,
    profile_field VARCHAR(40) NOT NULL,
    last_recalled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, npc_code, profile_field),
    CONSTRAINT ck_npc_story_profile_recalls_npc CHECK (npc_code ~ '^[a-z0-9_-]+$'),
    CONSTRAINT ck_npc_story_profile_recalls_field CHECK (profile_field ~ '^[A-Za-z][A-Za-z0-9]*$')
);
