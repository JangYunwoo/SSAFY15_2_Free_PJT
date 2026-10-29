-- player_tutorial
-- 신규 가입자 첫 튜토리얼 (서울섬역 도착 컷신 → 김싸피에게 말 걸기 → 섬 생활 소개 컷신) 진행 단계
--  행이 없는 플레이어 = 이 마이그레이션 뒤에 가입한 신규 → 처음 읽을 때 ACTIVE · ARRIVAL 로 만든다 (TutorialService.ensure)
--  이미 있던 플레이어는 모두 끝낸 것으로 넣어 두어 튜토리얼 없이 바로 메인으로 들어간다

CREATE TABLE player_tutorial (
    player_id    UUID        PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
    status       VARCHAR(12) NOT NULL,
    step         VARCHAR(12) NOT NULL,
    started_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_player_tutorial_status CHECK (status IN ('ACTIVE', 'COMPLETED', 'SKIPPED')),
    CONSTRAINT ck_player_tutorial_step CHECK (step IN ('ARRIVAL', 'TALK', 'TOUR', 'DONE')),
    CONSTRAINT ck_player_tutorial_done CHECK ((status = 'ACTIVE') = (completed_at IS NULL))
);

INSERT INTO player_tutorial (player_id, status, step, started_at, completed_at)
SELECT id, 'COMPLETED', 'DONE', now(), now() FROM players
ON CONFLICT (player_id) DO NOTHING;
